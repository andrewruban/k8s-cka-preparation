#!/usr/bin/env bash
# Practice for the "Rolling update and rollback" walkthrough. Commands: start [1-2] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=rollout
TITLE="Rolling update and rollback"
COUNT=2
NS=apps

image() { jp "$NS" deploy/web '{.spec.template.spec.containers[0].image}'; }
strategy() { jp "$NS" deploy/web '{.spec.strategy.rollingUpdate.maxSurge}/{.spec.strategy.rollingUpdate.maxUnavailable}'; }
bad_image() { k -n "$NS" get pods -l app=web --no-headers | grep -qE 'ErrImagePull|ImagePullBackOff'; }
history_has() { k -n "$NS" rollout history deploy/web | grep -q "$1"; }

setup() {
  new_ns "$NS"
  k -n "$NS" create deploy web --image=nginx:1.25-alpine --replicas=4 >/dev/null
  wait_for "web is ready" 240 deploy_ready "$NS" web
  if [ "$1" = 2 ]; then
    k -n "$NS" patch deploy web -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}' >/dev/null
    k -n "$NS" set image deploy/web nginx=nginx:1.27-alpne >/dev/null
    wait_for "the rollout is stuck" 120 bad_image
  fi
}

task() {
  if [ "$1" = 1 ]; then
    say "Namespace $NS runs Deployment web (4 replicas, image nginx:1.25-alpine)."
    say "1. Set the update strategy to maxSurge: 1, maxUnavailable: 0."
    say "2. Update the image to nginx:1.27-alpine and record the change cause \"release 1.27\"."
    say "3. Roll the Deployment back to revision 1."
  else
    say "In namespace $NS the update of Deployment web to nginx:1.27-alpine is stuck."
    say "Find the cause and complete the update."
  fi
}

verify() {
  if [ "$1" = 1 ]; then
    test_that "maxSurge 1, maxUnavailable 0" eq "$(strategy)" 1/0
    test_that "history contains release 1.27" history_has 'release 1.27'
    test_that "image is back to nginx:1.25-alpine" eq "$(image)" nginx:1.25-alpine
  else
    test_that "image is nginx:1.27-alpine" eq "$(image)" nginx:1.27-alpine
  fi
  test_that "the rollout is complete" deploy_ready "$NS" web
  test_that "4 replicas are ready" eq "$(jp "$NS" deploy/web '{.status.readyReplicas}')" 4
}

fix() {
  if [ "$1" = 1 ]; then cat <<'TXT'
kubectl -n apps patch deploy web -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'
kubectl -n apps set image deploy/web nginx=nginx:1.27-alpine
kubectl -n apps annotate deploy/web kubernetes.io/change-cause='release 1.27'
kubectl -n apps rollout status deploy web --timeout=180s
kubectl -n apps rollout history deploy web
kubectl -n apps rollout undo deploy web --to-revision=1
kubectl -n apps rollout status deploy web --timeout=180s
TXT
  else cat <<'TXT'
kubectl -n apps get pods -l app=web                        # one new pod in ImagePullBackOff
kubectl -n apps set image deploy/web nginx=nginx:1.27-alpine
kubectl -n apps rollout status deploy web --timeout=180s
TXT
  fi
}

cleanup() { del_ns "$NS"; }

run_lab "$@"
