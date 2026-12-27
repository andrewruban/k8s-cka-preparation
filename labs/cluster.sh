#!/usr/bin/env bash
# Учебный кластер kind для скриптов labs/: 1 control plane + 2 worker.
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

up() {
  need_tools
  if kind get clusters 2>/dev/null | grep -qx "$CLUSTER"; then
    say "Кластер $CLUSTER уже есть."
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
  wait_for "узлы Ready" 180 k wait --for=condition=Ready nodes --all --timeout=5s
  k get nodes
  say ""
  say "Контекст: $CTX. Зайти на control plane: docker exec -it $CP bash"
}

down() {
  need_tools
  kind delete cluster --name "$CLUSTER"
}

case "${1:-}" in
  up) up ;;
  down) down ;;
  status) need_cluster; k get nodes -o wide ;;
  *) say "Использование: $0 up | down | status"; exit 1 ;;
esac
