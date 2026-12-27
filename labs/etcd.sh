#!/usr/bin/env bash
# Practice for the "etcd: snapshot and restore" walkthrough.
#   ./labs/etcd.sh start [1|2|3]   prepare the task (random without a number)
#   ./labs/etcd.sh check           check your solution
#   ./labs/etcd.sh solution        show the solution
#   ./labs/etcd.sh reset           return the cluster to its original state
# Commands in single quotes are meant to expand on the node, not here.
# shellcheck disable=SC2016
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

NS=etcd-lab
STATE=/root/etcd-lab
MANIFEST=/etc/kubernetes/manifests/etcd.yaml
SNAP=/opt/backup/etcd.db
RESTORE=/var/lib/etcd-restore
TYPO=/var/lib/etcd-restor
CERTS="--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key"

# Installs etcdctl and etcdutl on the node: the kind image does not have them.
install_tools() {
  on_cp 'command -v etcdctl >/dev/null && command -v etcdutl >/dev/null' 2>/dev/null && return 0
  say "Installing etcdctl and etcdutl on the node..."
  on_cp '
    img=$(awk "\$1==\"image:\"{print \$2; exit}" /etc/kubernetes/manifests/etcd.yaml)
    m=$(mktemp -d)
    if ctr -n k8s.io images mount "$img" "$m" >/dev/null 2>&1 && [ -x "$m/usr/local/bin/etcdutl" ]; then
      cp "$m/usr/local/bin/etcdctl" "$m/usr/local/bin/etcdutl" /usr/local/bin/
      ctr -n k8s.io images unmount "$m" >/dev/null
    else
      ctr -n k8s.io images unmount "$m" >/dev/null 2>&1 || true
      ver=${img##*:}; ver=${ver%%-*}; arch=$(dpkg --print-architecture)
      curl -fsSL "https://github.com/etcd-io/etcd/releases/download/v$ver/etcd-v$ver-linux-$arch.tar.gz" |
        tar -xz -C /usr/local/bin --strip-components=1 "etcd-v$ver-linux-$arch/etcdctl" "etcd-v$ver-linux-$arch/etcdutl"
    fi
    etcdutl version >/dev/null'
  on_cp 'command -v vim >/dev/null || { apt-get update -qq && apt-get install -y -qq vim; } >/dev/null 2>&1' 2>/dev/null ||
    say "could not install vim: edit the manifest with sed."
}

# The node directory that is really mounted into the running etcd container.
etcd_mounts() { on_cp 'id=$(crictl ps --name "^etcd$" -q | head -1); [ -n "$id" ]; crictl inspect "$id"' | grep -qE "\"(hostPath|host_path)\": *\"$1\""; }

manifest_dir() {
  on_cp "awk '\$1==\"path:\" && \$2 ~ /^\\/var\\/lib\\/etcd/ {print \$2; exit}' $MANIFEST"
}

set_data_dir() { on_cp "sed -i 's#^\\([[:space:]]*path:\\) /var/lib/etcd[^[:space:]]*\$#\\1 $1#' $MANIFEST"; }

# The kubelet counts every stop as a crash and doubles the pause before the next start, up to
# 5 minutes. The counter is kept in its memory, so restarting the kubelet clears the pause.
restart_control_plane() {
  on_cp 'for c in kube-apiserver kube-controller-manager kube-scheduler; do
    for id in $(crictl ps --name "^$c\$" -q); do crictl stop "$id" >/dev/null; done
  done
  systemctl restart kubelet'
}

sys_ready() {
  k -n kube-system rollout status ds/kube-proxy --timeout=5s && k -n kube-system rollout status ds/kindnet --timeout=5s &&
    deploy_ready kube-system coredns
}

# After the switch the revision in etcd may be lower than the one clients have already seen. A kubelet that
# waits for a higher revision misses changes: pods deleted in the API stay Terminating on its node.
# The same goes for kube-proxy, the network plugin and CoreDNS.
restart_clients() {
  local n
  for n in "$W1" "$W2"; do on_node "$n" 'systemctl restart kubelet'; done
  wait_for "nodes are Ready" 180 all_nodes_ready
  for n in k8s-app=kube-proxy app=kindnet k8s-app=kube-dns; do
    k -n kube-system delete pod -l "$n" --wait=true --timeout=90s >/dev/null
  done
  wait_for "system pods are ready" 180 sys_ready
}

wait_etcd_on() {
  wait_for "etcd uses directory $1" 180 etcd_mounts "$1"
  wait_for "the API responds" 180 api_ready
}

snapshot() {
  on_cp "mkdir -p /opt/backup && rm -f $SNAP && etcdctl snapshot save $SNAP $CERTS >/dev/null 2>&1"
}

restore() { on_cp "rm -rf $RESTORE && etcdutl snapshot restore $SNAP --data-dir $RESTORE >/dev/null 2>&1"; }

forbidden() { k get deploy -A 2>&1 | grep -qi forbidden; }

marker_ok() { k -n "$NS" get configmap marker; }

reset() {
  need_cluster
  if on_cp "[ -f $STATE/etcd.yaml.orig ]" 2>/dev/null; then
    if ! on_cp "cmp -s $STATE/etcd.yaml.orig $MANIFEST"; then
      say "Restoring the original etcd manifest..."
      on_cp "cp $STATE/etcd.yaml.orig $MANIFEST"
      sleep 20
      wait_for "etcd uses the original directory" 180 etcd_mounts /var/lib/etcd
      restart_control_plane
      sleep 10
      wait_for "the API responds" 240 api_ready
      restart_clients
    fi
  fi
  wait_for "the API responds" 240 api_ready
  k delete namespace "$NS" --ignore-not-found --wait=true --timeout=90s >/dev/null
  on_cp "rm -rf $RESTORE $TYPO $SNAP $STATE/scenario"
  clear_active
  say "The cluster is back in its original state."
}

start() {
  need_cluster
  local n=${1:-$((RANDOM % 3 + 1))}
  case "$n" in 1 | 2 | 3) ;; *) die "variant 1, 2 or 3" ;; esac
  leave_other etcd
  reset
  install_tools
  # The manifest is copied only while the cluster is in its original state.
  on_cp "mkdir -p $STATE && { [ -f $STATE/etcd.yaml.orig ] || cp $MANIFEST $STATE/etcd.yaml.orig; }"
  mark_active etcd "$n"
  k create namespace "$NS" >/dev/null
  k -n "$NS" create configmap marker --from-literal=owner=cka >/dev/null
  k -n "$NS" create deployment web --image=nginx:1.27-alpine --replicas=2 >/dev/null
  say "Preparing variant $n..."
  case "$n" in
    1) on_cp "mkdir -p /opt/backup" ;;
    2)
      snapshot
      k delete namespace "$NS" --wait=true --timeout=90s >/dev/null
      ;;
    3)
      snapshot
      restore
      set_data_dir "$TYPO"
      sleep 20
      wait_for "etcd restarted with the new directory" 180 etcd_mounts "$TYPO"
      restart_control_plane
      wait_for "kubectl answers Forbidden" 240 forbidden
      ;;
  esac
  on_cp "echo $n > $STATE/scenario"
  say ""
  say "=== TASK ==="
  case "$n" in
    1)
      say "1. Save an etcd snapshot to $SNAP."
      say "2. Restore the cluster from that snapshot into directory $RESTORE."
      say "Objects in namespace $NS must still be there after the restore."
      ;;
    2)
      say "Someone deleted namespace $NS. An etcd snapshot taken before that is in $SNAP."
      say "Bring the namespace back: restore the snapshot into $RESTORE and switch etcd to it."
      ;;
    3)
      say "The cluster was being restored from a snapshot in $RESTORE; after that all objects are gone"
      say "and kubectl answers Forbidden. Find the cause and bring the objects back."
      ;;
  esac
  say ""
  say "Node:     docker exec -it $CP bash"
  say "Check:    ./labs/etcd.sh check"
}

check() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario" 2>/dev/null) || die "the lab is not started: ./labs/etcd.sh start"
  say "Checking variant $n:"
  if [ "$n" != 3 ]; then
    test_that "snapshot $SNAP is readable" on_cp "etcdutl snapshot status $SNAP"
  fi
  test_that "the etcd manifest points to $RESTORE" test "$(manifest_dir)" = "$RESTORE"
  test_that "the running etcd has mounted $RESTORE" etcd_mounts "$RESTORE"
  test_that "the API responds" api_ready
  test_that "objects in namespace $NS are present" marker_ok
  if [ "$FAILED" -eq 0 ]; then say "Solved."; else say "Not solved yet."; return 1; fi
}

solution() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario" 2>/dev/null) || die "the lab is not started: ./labs/etcd.sh start"
  say "# on the node: docker exec -it $CP bash"
  if [ "$n" = 1 ]; then
    say "etcdctl snapshot save $SNAP $CERTS"
    say "etcdutl snapshot status $SNAP -w table"
  fi
  if [ "$n" = 3 ]; then
    say "grep -n 'path: /var/lib' $MANIFEST      # typo: $TYPO"
    say "sed -i 's#path: $TYPO\$#path: $RESTORE#' $MANIFEST"
  else
    say "etcdutl snapshot restore $SNAP --data-dir $RESTORE"
    say "sed -i 's#path: /var/lib/etcd\$#path: $RESTORE#' $MANIFEST"
  fi
  say "watch crictl ps --name 'etcd|kube-apiserver'"
  say "# then restart the control plane components so they do not work with stale caches:"
  say "for c in kube-apiserver kube-controller-manager kube-scheduler; do crictl stop \$(crictl ps --name \"^\$c\\\$\" -q); done"
  say "systemctl restart kubelet      # also clears the CrashLoopBackOff pause"
  say "# and the kubelet on the workers (from your machine), or deleted pods may stay Terminating there:"
  say "for n in $W1 $W2; do docker exec \$n systemctl restart kubelet; done"
}

# Solves the task without a human, for selftest.sh.
solve() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario")
  [ "$n" = 1 ] && snapshot
  [ "$n" != 3 ] && restore
  set_data_dir "$RESTORE"
  sleep 20
  wait_etcd_on "$RESTORE"
  restart_control_plane
  sleep 10
  wait_for "the API responds after the restart" 180 api_ready
  restart_clients
}

case "${1:-}" in
  start) start "${2:-}" ;;
  check) check ;;
  solution) solution ;;
  reset) reset ;;
  _solve) solve ;;
  _count) say 3 ;;
  *) say "Usage: $0 start [1|2|3] | check | solution | reset"; exit 1 ;;
esac
