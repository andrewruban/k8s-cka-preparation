#!/usr/bin/env bash
# Practice for the "Scheduling: taints, tolerations, affinity" walkthrough. Commands: start [1-3] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=sched
TITLE="Scheduling: taints, tolerations, affinity"
COUNT=3
NS="batch"
SPEC=/spec/template/spec

pending() { k -n "$NS" get pods -l app=crunch --no-headers | grep -q ' Pending '; }
nodes_of() { jp "$NS" "pods" '{range .items[*]}{.metadata.labels.app}{" "}{.spec.nodeName}{"\n"}{end}' | awk '$1=="crunch"{print $2}' | sort -u; }
pinned() { jp "$NS" deploy/crunch '{.spec.template.spec.affinity}{.spec.template.spec.nodeSelector}' | grep -q '"disk"'; }

AFFINITY='{"nodeAffinity":{"requiredDuringSchedulingIgnoredDuringExecution":{"nodeSelectorTerms":[{"matchExpressions":[{"key":"disk","operator":"In","values":["ssd"]}]}]}}}'
TOLERATION='[{"key":"dedicated","operator":"Equal","value":"batch","effect":"NoSchedule"}]'

setup() {
  k label node "$W2" disk=ssd --overwrite >/dev/null
  k taint node "$W2" dedicated=batch:NoSchedule --overwrite >/dev/null
  new_ns "$NS"
  [ "$1" = 1 ] && return 0
  bb "$NS" crunch 0 "$SLEEP"
  case "$1" in
    2) k -n "$NS" patch deploy crunch --type=json -p="[{\"op\":\"add\",\"path\":\"$SPEC/affinity\",\"value\":$AFFINITY},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":2}]" >/dev/null ;;
    3) k -n "$NS" patch deploy crunch --type=json -p="[{\"op\":\"add\",\"path\":\"$SPEC/affinity\",\"value\":$AFFINITY},{\"op\":\"add\",\"path\":\"$SPEC/tolerations\",\"value\":$TOLERATION},{\"op\":\"add\",\"path\":\"$SPEC/containers/0/resources\",\"value\":{\"requests\":{\"cpu\":\"100\"}}},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":2}]" >/dev/null ;;
  esac
  wait_for "pods are Pending" 60 pending
}

task() {
  say "Node $W2 is dedicated to batch jobs: label disk=ssd, taint dedicated=batch:NoSchedule."
  case "$1" in
    1) say "In namespace $NS create Deployment crunch (image busybox:1.36, command sleep, CPU request 100m)"
       say "whose pods run only on nodes with disk=ssd." ;;
    2) say "Deployment crunch in namespace $NS must run there, but its pods are Pending. Fix the Deployment, not the node." ;;
    3) say "Deployment crunch in namespace $NS must run there, but its pods are Pending. It needs a CPU request of 100m." ;;
  esac
}

verify() {
  test_that "Deployment crunch is ready" deploy_ready "$NS" crunch
  test_that "all its pods are on $W2" eq "$(nodes_of)" "$W2"
  test_that "the pod template requires the disk label" pinned
  test_that "the taint is still on the node" eq "$(k get node "$W2" -o jsonpath='{.spec.taints[?(@.key=="dedicated")].effect}')" NoSchedule
  if [ "$1" != 2 ]; then test_that "CPU request is 100m" eq "$(jp "$NS" deploy/crunch '{.spec.template.spec.containers[0].resources.requests.cpu}')" 100m; fi
}

fix() {
  case "$1" in
    1) cat <<'TXT'
kubectl -n batch apply -f - <<'YAML'
apiVersion: apps/v1
kind: Deployment
metadata: {name: crunch}
spec:
  selector: {matchLabels: {app: crunch}}
  template:
    metadata: {labels: {app: crunch}}
    spec:
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
            - matchExpressions:
              - {key: disk, operator: In, values: [ssd]}
      tolerations:
      - {key: dedicated, operator: Equal, value: batch, effect: NoSchedule}
      containers:
      - name: busybox
        image: busybox:1.36
        command: [sleep, "360000"]
        resources: {requests: {cpu: 100m}}
YAML
TXT
      ;;
    2) cat <<'TXT'
kubectl -n batch describe pod -l app=crunch | sed -n '/Events/,$p'      # untolerated taint
kubectl -n batch patch deploy crunch --type=json -p='[{"op":"add","path":"/spec/template/spec/tolerations","value":[{"key":"dedicated","operator":"Equal","value":"batch","effect":"NoSchedule"}]}]'
TXT
      ;;
    3) cat <<'TXT'
kubectl -n batch describe pod -l app=crunch | sed -n '/Events/,$p'      # Insufficient cpu
kubectl -n batch set resources deploy crunch --requests=cpu=100m
TXT
      ;;
  esac
}

cleanup() {
  k taint node "$W2" dedicated- >/dev/null 2>&1 || true
  k label node "$W2" disk- >/dev/null
  del_ns "$NS"
}

run_lab "$@"
