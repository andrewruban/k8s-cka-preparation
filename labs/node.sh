#!/usr/bin/env bash
# Practice for the "Node NotReady" walkthrough. Commands: start [1-6] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=node
TITLE="Node NotReady"
COUNT=6
N=$W1
CFG=/var/lib/kubelet/config.yaml
FLAGS=/var/lib/kubelet/kubeadm-flags.env
CONF=/etc/kubernetes/kubelet.conf

node_status() { k get node "$N" -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}'; }
not_ready() { case "$(node_status)" in False | Unknown) return 0 ;; *) return 1 ;; esac; }
no_kindnet() { ! k -n kube-system get pods -l app=kindnet --no-headers 2>/dev/null | grep -q .; }

setup() {
  case "$1" in
    1) on_node "$N" 'systemctl disable --now kubelet >/dev/null 2>&1' ;;
    2) on_node "$N" "sed -i 's#pki/ca.crt#pki/ca-root.crt#' $CFG && grep -q ca-root.crt $CFG && systemctl restart kubelet" ;;
    3) on_node "$N" "sed -i 's/KUBELET_KUBEADM_ARGS=\"/&--network-plugin=cni /' $FLAGS && grep -q network-plugin $FLAGS && systemctl restart kubelet" ;;
    4) on_node "$N" "sed -i 's/:6443/:6433/' $CONF && grep -q :6433 $CONF && systemctl restart kubelet" ;;
    5) on_node "$N" 'systemctl disable --now containerd >/dev/null 2>&1' ;;
    6)
      on_cp "cp $(obj_file ds/kindnet) /root/cni.yaml"
      k -n kube-system delete ds kindnet >/dev/null
      wait_for "network plugin pods are gone" 90 no_kindnet
      local n
      for n in "$CP" "$W1" "$W2"; do on_node "$n" 'rm -f /etc/cni/net.d/* && systemctl restart containerd'; done
      ;;
  esac
  wait_for "the node became NotReady" 180 not_ready
}

task() {
  if [ "$1" = 6 ]; then
    say "All cluster nodes are NotReady. Find the cause and bring them back."
    say "The network plugin manifest, if you need it: /root/cni.yaml on node $CP."
  else
    say "Node $N is NotReady. Find the cause and bring the node back."
    say "The fix must survive a node reboot."
    say "Node:     docker exec -it $N bash"
  fi
}

verify() {
  test_that "node $N is Ready" eq "$(node_status)" True
  test_that "kubelet is running and enabled" on_node "$N" 'systemctl is-active kubelet && systemctl is-enabled kubelet'
  test_that "containerd is running and enabled" on_node "$N" 'systemctl is-active containerd && systemctl is-enabled containerd'
  if [ "$1" = 6 ]; then
    test_that "all nodes are Ready" all_nodes_ready
    test_that "CoreDNS is ready" deploy_ready kube-system coredns
  fi
}

fix() {
  case "$1" in
    1) say "docker exec $N systemctl enable --now kubelet" ;;
    2)
      say "docker exec $N sed -i 's#pki/ca-root.crt#pki/ca.crt#' $CFG"
      say "docker exec $N systemctl restart kubelet"
      ;;
    3)
      say "docker exec $N sed -i 's/--network-plugin=cni //' $FLAGS"
      say "docker exec $N systemctl restart kubelet"
      ;;
    4)
      say "docker exec $N sed -i 's/:6433/:6443/' $CONF"
      say "docker exec $N systemctl restart kubelet"
      ;;
    5)
      say "docker exec $N systemctl enable --now containerd"
      say "docker exec $N systemctl restart kubelet"
      ;;
    6) say "docker exec $CP cat /root/cni.yaml | kubectl apply -f -" ;;
  esac
}

cleanup() {
  has_backup || return 0
  k -n kube-system get ds kindnet >/dev/null 2>&1 || restore_obj ds/kindnet
  local n
  for n in "$CP" "$W1" "$W2"; do restore_node "$n"; done
  on_cp 'rm -f /root/cni.yaml'
  wait_for "nodes are Ready" 180 all_nodes_ready
}

run_lab "$@"
