#!/usr/bin/env bash
# Practice for the "Cluster DNS does not work" walkthrough. Commands: start [1-5] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=dns
TITLE="Cluster DNS does not work"
COUNT=5
NS=dns-lab
NAME=kubernetes.default.svc.cluster.local
KS="kubectl -n kube-system"

resolve() { k -n "$NS" exec deploy/client -- nslookup "$NAME"; }
no_resolve() { k -n "$NS" exec deploy/client -- true || return 1; ! resolve; }
kick_dns() { k -n kube-system delete pod -l k8s-app=kube-dns --wait=true --timeout=60s >/dev/null; }
no_dns_pods() { ! k -n kube-system get pods -l k8s-app=kube-dns --no-headers 2>/dev/null | grep -q .; }

setup() {
  new_ns "$NS"
  bb "$NS" client 1 "$SLEEP"
  bb "$NS" web 1 "$(web_cmd web)"
  k -n "$NS" expose deploy web --port=8080 >/dev/null
  wait_for "pods are running" 180 deploy_ready "$NS" client
  wait_for "pods are running" 120 deploy_ready "$NS" web
  case "$1" in
    1)
      edit_cm coredns 's/kubernetes cluster\.local/kubernetes cluster.lokal/'
      kick_dns
      wait_for "CoreDNS is running" 120 deploy_ready kube-system coredns
      ;;
    2) edit_cm coredns 's/^( *)forward /\1forwardd /'; kick_dns ;;
    3) k -n kube-system patch svc kube-dns -p '{"spec":{"selector":{"k8s-app":"kube-dnss"}}}' >/dev/null ;;
    4)
      k -n kube-system scale deploy coredns --replicas=0 >/dev/null
      wait_for "CoreDNS pods are gone" 90 no_dns_pods
      ;;
    5)
      k -n "$NS" apply -f - >/dev/null <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: client-egress}
spec:
  podSelector: {matchLabels: {app: client}}
  policyTypes: [Egress]
  egress:
  - to: [{podSelector: {matchLabels: {app: db}}}]
    ports: [{protocol: TCP, port: 5432}]
YAML
      ;;
  esac
  wait_for "names do not resolve" 120 no_resolve
}

task() {
  if [ "$1" = 5 ]; then
    say "In namespace $NS pod client cannot resolve any name, while DNS works in other namespaces."
    say "Fix it without deleting policy client-egress and without opening anything except DNS."
  else
    say "Applications in every namespace can no longer find services by name. Restore cluster DNS."
  fi
  say "Test:     kubectl -n $NS exec deploy/client -- nslookup $NAME"
}

verify() {
  test_that "$NAME resolves" resolve
  test_that "CoreDNS is ready: 2 replicas" eq "$(jp kube-system deploy/coredns '{.status.readyReplicas}')" 2
  test_that "Deployment coredns is fully rolled out" deploy_ready kube-system coredns
  if [ "$1" = 5 ]; then
    test_that "policy client-egress is still there" k -n "$NS" get netpol client-egress
    test_that "other traffic is still blocked" blocked "$NS" client http://web:8080
  fi
}

fix() {
  case "$1" in
    1)
      say "$KS get cm coredns -o yaml | sed 's/cluster.lokal/cluster.local/' | kubectl replace -f -"
      say "$KS rollout restart deploy coredns"
      say "$KS rollout status deploy coredns"
      ;;
    2)
      say "$KS get cm coredns -o yaml | sed 's/forwardd /forward /' | kubectl replace -f -"
      say "$KS rollout restart deploy coredns"
      say "$KS rollout status deploy coredns"
      ;;
    3) say "$KS patch svc kube-dns -p '{\"spec\":{\"selector\":{\"k8s-app\":\"kube-dns\"}}}'" ;;
    4) say "$KS scale deploy coredns --replicas=2" ;;
    5) cat <<'TXT'
kubectl -n dns-lab patch netpol client-egress --type=json -p='[{"op":"add","path":"/spec/egress/-","value":
  {"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"kube-system"}},
          "podSelector":{"matchLabels":{"k8s-app":"kube-dns"}}}],
   "ports":[{"protocol":"UDP","port":53},{"protocol":"TCP","port":53}]}}]'
TXT
      ;;
  esac
}

cleanup() {
  if has_backup; then
    restore_obj cm/coredns
    restore_obj svc/kube-dns
    restore_obj deploy/coredns
    kick_dns
    wait_for "CoreDNS is ready" 180 deploy_ready kube-system coredns
  fi
  del_ns "$NS"
}

run_lab "$@"
