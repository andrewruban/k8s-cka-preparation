#!/usr/bin/env bash
# kind cluster for the labs/ scripts: 1 control plane + 2 workers.
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

up() {
  need_tools
  if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
    say "Cluster $CLUSTER already exists."
  else
    local image_args=""
    [ -n "${KIND_NODE_IMAGE:-}" ] && image_args="--image=$KIND_NODE_IMAGE"
    # shellcheck disable=SC2086
    kind create cluster --name "$CLUSTER" $image_args --config - <<'YAML'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
nodes:
- role: control-plane
- role: worker
- role: worker
YAML
  fi
  wait_for "nodes are Ready" 180 k wait --for=condition=Ready nodes --all --timeout=5s
  k get nodes
  say ""
  say "Context: $CTX. Control plane shell: docker exec -it $CP bash"
}

down() {
  need_tools
  docker rm -f "$CLUSTER-cpk" >/dev/null 2>&1 || true
  kind delete cluster --name "$CLUSTER"
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) need_cluster; k get nodes -o wide ;;
  *) say "Usage: $0 up | down | status"; exit 1 ;;
esac
