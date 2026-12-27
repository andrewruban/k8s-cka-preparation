#!/usr/bin/env bash
# Practice for the "kube-proxy does not program services" walkthrough. Commands: start [1-4] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=kproxy
TITLE="kube-proxy does not program services"
COUNT=4
NS=shop
KS="kubectl -n kube-system"

kick_proxy() { k -n kube-system delete pod -l k8s-app=kube-proxy --wait=true --timeout=60s >/dev/null; }
proxy_pods() { k -n kube-system get pods -l k8s-app=kube-proxy --no-headers 2>/dev/null; }
proxy_state() { proxy_pods | grep -qE "$1"; }
no_proxy() { ! proxy_pods | grep -q .; }
proxy_ready() {
  k -n kube-system rollout status ds/kube-proxy --timeout=5s || return 1
  [ "$(jp kube-system ds/kube-proxy '{.status.numberReady}')" = 3 ]
}
orig_image() { on_cp "awk '\$1==\"image:\"{print \$2; exit}' $(obj_file ds/kube-proxy)"; }

setup() {
  new_ns "$NS"
  bb "$NS" web 1 "$(web_cmd web)"
  bb "$NS" client 1 "$SLEEP"
  wait_for "pods are running" 180 deploy_ready "$NS" web
  wait_for "pods are running" 120 deploy_ready "$NS" client
  case "$1" in
    1)
      edit_cm kube-proxy 's/^( *)mode: .*/\1mode: ipvz/'
      kick_proxy
      wait_for "kube-proxy crashes" 120 proxy_state 'CrashLoopBackOff|Error'
      ;;
    2)
      k -n kube-system patch ds kube-proxy --type=json -p='[{"op":"replace","path":"/spec/template/spec/nodeSelector","value":{"kubernetes.io/os":"linuxx"}}]' >/dev/null
      wait_for "there are no kube-proxy pods" 120 no_proxy
      ;;
    3)
      local img
      img=$(orig_image)
      k -n kube-system set image ds/kube-proxy "kube-proxy=${img%:*}:v1.37.99" >/dev/null
      kick_proxy
      wait_for "image pull fails" 120 proxy_state 'ErrImagePull|ImagePullBackOff'
      ;;
    4)
      edit_cm kube-proxy 's/^( *server: .*):6443/\1:6433/'
      kick_proxy
      wait_for "kube-proxy is running" 120 proxy_state Running
      ;;
  esac
  k -n "$NS" expose deploy web --port=80 --target-port=8080 >/dev/null
  sleep 5
  wait_for "the new service does not respond" 60 blocked "$NS" client http://web
}

task() {
  say "Service web (port 80) was created in namespace $NS. It has endpoints and the pod answers on its own IP,"
  say "but requests to the ClusterIP and to the name time out. Services created earlier work."
  say "Find and fix the cause; the service itself is fine."
  say "Test:     kubectl -n $NS exec deploy/client -- wget -qO- -T 3 http://web"
}

verify() {
  test_that "kube-proxy is ready on all nodes" proxy_ready
  test_that "service web responds" reach "$NS" client http://web
}

fix() {
  case "$1" in
    1) say "$KS get cm kube-proxy -o yaml | sed 's/mode: ipvz/mode: iptables/' | kubectl replace -f -" ;;
    2) say "$KS patch ds kube-proxy --type=json -p='[{\"op\":\"replace\",\"path\":\"/spec/template/spec/nodeSelector\",\"value\":{\"kubernetes.io/os\":\"linux\"}}]'" ;;
    3) say "$KS set image ds/kube-proxy kube-proxy=$(orig_image)      # version = cluster version" ;;
    4) say "$KS get cm kube-proxy -o yaml | sed 's/:6433/:6443/' | kubectl replace -f -" ;;
  esac
  case "$1" in 1 | 4) say "$KS rollout restart ds kube-proxy" ;; esac
  say "$KS rollout status ds kube-proxy --timeout=180s"
}

cleanup() {
  if has_backup; then
    restore_obj cm/kube-proxy
    restore_obj ds/kube-proxy
    kick_proxy
    wait_for "kube-proxy is ready" 180 proxy_ready
  fi
  del_ns "$NS"
}

run_lab "$@"
