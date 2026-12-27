#!/usr/bin/env bash
# Practice for the "Pod does not start: what the status means" walkthrough. Commands: start [1-6] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=podstate
TITLE="Pod does not start: what the status means"
COUNT=6
NS=apps

# has_state <deployment> <status pattern>
has_state() { k -n "$NS" get pods -l "app=$1" --no-headers | grep -qE "$2"; }
patch() { k -n "$NS" patch deploy "$1" --type=json -p="$2" >/dev/null; }
C0=/spec/template/spec/containers/0

name_of() { case "$1" in 1) say render ;; 2 | 3) say api ;; 4) say worker ;; 5) say cruncher ;; 6) say orders ;; esac; }

setup() {
  new_ns "$NS"
  case "$1" in
    1)
      bb "$NS" render 0 "$SLEEP"
      patch render '[{"op":"add","path":"/spec/template/spec/nodeSelector","value":{"disktype":"nvme"}},{"op":"replace","path":"/spec/replicas","value":2}]'
      wait_for "pods are Pending" 60 has_state render Pending
      ;;
    2)
      bb "$NS" api 0 "$SLEEP"
      patch api "[{\"op\":\"replace\",\"path\":\"$C0/image\",\"value\":\"busybox:1.36.99\"},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":2}]"
      wait_for "image pull fails" 90 has_state api 'ErrImagePull|ImagePullBackOff'
      ;;
    3)
      k -n "$NS" create secret generic db-creds --from-literal=password=S3cret >/dev/null
      bb "$NS" api 0 "$SLEEP"
      patch api "[{\"op\":\"add\",\"path\":\"$C0/env\",\"value\":[{\"name\":\"DB_PASSWORD\",\"valueFrom\":{\"secretKeyRef\":{\"name\":\"db-credentials\",\"key\":\"password\"}}}]},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":2}]"
      wait_for "CreateContainerConfigError" 90 has_state api CreateContainerConfigError
      ;;
    4)
      bb "$NS" worker 2 'sleeep 3600'
      wait_for "the container crashes" 120 has_state worker 'CrashLoopBackOff|Error'
      ;;
    5)
      bb "$NS" cruncher 0 'x=$(head -c 40000000 /dev/zero | tr "\0" a); echo loaded; sleep 360000'
      patch cruncher "[{\"op\":\"add\",\"path\":\"$C0/resources\",\"value\":{\"requests\":{\"memory\":\"16Mi\"},\"limits\":{\"memory\":\"32Mi\"}}},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":1}]"
      wait_for "OOMKilled" 120 has_state cruncher 'OOMKilled|CrashLoopBackOff'
      ;;
    6)
      bb "$NS" orders 0 'mkdir -p /www && echo ok > /www/healthz && exec httpd -f -p 8080 -h /www'
      patch orders "[{\"op\":\"add\",\"path\":\"$C0/readinessProbe\",\"value\":{\"httpGet\":{\"path\":\"/healthz\",\"port\":8000},\"periodSeconds\":3}},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":2}]"
      wait_for "pods are Running but not Ready" 90 has_state orders '0/1 +Running'
      ;;
  esac
}

task() {
  say "In namespace $NS Deployment $(name_of "$1") has no ready replicas."
  say "Find the cause and get every replica Ready."
  case "$1" in
    1) say "Constraint: the Deployment must not be changed." ;;
    2) say "Constraint: the right image is busybox:1.36." ;;
    3) say "Constraint: the password must come from a Secret; do not create new Secrets." ;;
    4) say "Constraint: the container must run sleep 3600." ;;
    5) say "Constraint: do not change the container command; a memory limit must stay set." ;;
    6) say "Constraint: readinessProbe must stay; the application listens on 8080." ;;
  esac
}

verify() {
  local d c
  d=$(name_of "$1")
  c='{.spec.template.spec.containers[0]'
  test_that "Deployment $d is ready and does not restart" deploy_stable "$NS" "$d"
  case "$1" in
    1) test_that "nodeSelector is kept" eq "$(jp "$NS" deploy/render '{.spec.template.spec.nodeSelector.disktype}')" nvme ;;
    2) test_that "image is busybox:1.36" eq "$(jp "$NS" deploy/api "$c.image}")" busybox:1.36 ;;
    3)
      test_that "the password comes from db-creds" eq "$(jp "$NS" deploy/api "$c.env[0].valueFrom.secretKeyRef.name}")" db-creds
      test_that "Secret db-credentials was not created" broken k -n "$NS" get secret db-credentials
      ;;
    5) test_that "a memory limit is set" test -n "$(jp "$NS" deploy/cruncher "$c.resources.limits.memory}")" ;;
    6) test_that "readinessProbe is kept" test -n "$(jp "$NS" deploy/orders "$c.readinessProbe}")" ;;
  esac
}

fix() {
  case "$1" in
    1) say "kubectl label node $W1 disktype=nvme" ;;
    2) say "kubectl -n apps set image deploy/api api=busybox:1.36" ;;
    3) say "kubectl -n apps patch deploy api --type=json -p='[{\"op\":\"replace\",\"path\":\"$C0/env/0/valueFrom/secretKeyRef/name\",\"value\":\"db-creds\"}]'" ;;
    4) say "kubectl -n apps patch deploy worker --type=json -p='[{\"op\":\"replace\",\"path\":\"$C0/command\",\"value\":[\"sh\",\"-c\",\"sleep 3600\"]}]'" ;;
    5) say "kubectl -n apps set resources deploy/cruncher --limits=memory=256Mi --requests=memory=128Mi" ;;
    6) say "kubectl -n apps patch deploy orders --type=json -p='[{\"op\":\"replace\",\"path\":\"$C0/readinessProbe/httpGet/port\",\"value\":8080}]'" ;;
  esac
}

cleanup() {
  k label nodes --all disktype- >/dev/null
  del_ns "$NS"
}

run_lab "$@"
