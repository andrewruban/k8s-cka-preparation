#!/usr/bin/env bash
# Practice for the "Service does not respond" walkthrough. Commands: start [1-5] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=service
TITLE="Service does not respond"
COUNT=5
NS=shop
URL=http://web.shop.svc.cluster.local

svc() { # svc <selector> <targetPort>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Service
metadata: {name: web}
spec:
  selector: {app: $1}
  ports: [{port: 80, targetPort: $2}]
YAML
}

policies() {
  k -n "$NS" apply -f - >/dev/null <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny}
spec: {podSelector: {}, policyTypes: [Ingress]}
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: allow-frontend}
spec:
  podSelector: {matchLabels: {app: web}}
  policyTypes: [Ingress]
  ingress:
  - from: [{podSelector: {matchLabels: {app: fronted}}}]
    ports: [{protocol: TCP, port: 80}]
YAML
}

web_running() { k -n "$NS" get pods -l app=web --no-headers | grep -q ' Running '; }
nodeport_ok() { on_cp "curl -s -m 5 http://$W1:30080" | grep -q web; }

setup() {
  new_ns "$NS"
  bb "$NS" web 2 "$(web_cmd web)"
  bb "$NS" frontend 1 "$SLEEP"
  bb "$NS" stranger 1 "$SLEEP"
  wait_for "pods are running" 180 deploy_ready "$NS" web
  wait_for "clients are running" 120 deploy_ready "$NS" frontend
  wait_for "clients are running" 120 deploy_ready "$NS" stranger
  case "$1" in
    1) svc web-v1 8080 ;;
    2) svc web 8000 ;;
    3)
      svc web 8080
      k -n "$NS" scale deploy web --replicas=0 >/dev/null
      k -n "$NS" patch deploy web --type=json -p='[{"op":"add","path":"/spec/template/spec/containers/0/readinessProbe","value":{"httpGet":{"path":"/ready","port":8080},"periodSeconds":3}}]' >/dev/null
      k -n "$NS" scale deploy web --replicas=2 >/dev/null
      wait_for "pods are Running" 90 web_running
      ;;
    4) svc web 8080; policies ;;
    5)
      new_ns legacy
      k -n legacy apply -f - >/dev/null <<'YAML'
apiVersion: v1
kind: Service
metadata: {name: old-web}
spec:
  type: NodePort
  selector: {app: old-web}
  ports: [{port: 80, targetPort: 8080, nodePort: 30080}]
YAML
      return 0
      ;;
  esac
  wait_for "the service does not respond" 60 blocked "$NS" frontend "$URL"
}

task() {
  if [ "$1" = 5 ]; then
    say "Expose Deployment web (namespace $NS) as a NodePort Service web-np: port 80, node port 30080,"
    say "the application listens on 8080. Service old-web in namespace legacy must stay, but its port may change."
    return 0
  fi
  say "Application web runs in namespace $NS, but requests from frontend pods to $URL fail."
  say "Find and fix the cause."
  case "$1" in
    3) say "Only the probe parameters in Deployment web may be changed." ;;
    4) say "Policy default-deny must stay; stranger pods must not get access." ;;
    *) say "The Deployment must not be changed." ;;
  esac
  say "Test:     kubectl -n $NS exec deploy/frontend -- wget -qO- -T 3 $URL"
}

verify() {
  if [ "$1" = 5 ]; then
    test_that "web-np uses node port 30080" eq "$(jp "$NS" svc/web-np '{.spec.ports[0].nodePort}')" 30080
    test_that "the node port answers" nodeport_ok
    test_that "service old-web is still there" k -n legacy get svc old-web
    return 0
  fi
  test_that "frontend gets a response from the service" reach "$NS" frontend "$URL"
  test_that "Deployment web is ready" deploy_ready "$NS" web
  if [ "$1" = 3 ]; then test_that "readinessProbe is kept" test -n "$(jp "$NS" deploy/web '{.spec.template.spec.containers[0].readinessProbe}')"; fi
  if [ "$1" = 4 ]; then
    test_that "default-deny is still there" k -n "$NS" get netpol default-deny
    test_that "stranger has no access" blocked "$NS" stranger "$URL"
  fi
}

fix() {
  case "$1" in
    1) say "kubectl -n shop patch svc web -p '{\"spec\":{\"selector\":{\"app\":\"web\"}}}'" ;;
    2) say "kubectl -n shop patch svc web --type=json -p='[{\"op\":\"replace\",\"path\":\"/spec/ports/0/targetPort\",\"value\":8080}]'" ;;
    3)
      say "kubectl -n shop patch deploy web --type=json -p='[{\"op\":\"replace\",\"path\":\"/spec/template/spec/containers/0/readinessProbe/httpGet/path\",\"value\":\"/\"}]'"
      say "kubectl -n shop rollout status deploy web"
      ;;
    4) cat <<'TXT'
kubectl -n shop patch netpol allow-frontend --type=json -p='[
  {"op":"replace","path":"/spec/ingress/0/from/0/podSelector/matchLabels/app","value":"frontend"},
  {"op":"replace","path":"/spec/ingress/0/ports/0/port","value":8080}]'
TXT
      ;;
    5) cat <<'TXT'
kubectl get svc -A | grep 30080       # the port is taken by legacy/old-web
kubectl -n legacy patch svc old-web --type=json -p='[{"op":"replace","path":"/spec/ports/0/nodePort","value":30081}]'
kubectl -n shop apply -f - <<'YAML'
apiVersion: v1
kind: Service
metadata: {name: web-np}
spec:
  type: NodePort
  selector: {app: web}
  ports: [{port: 80, targetPort: 8080, nodePort: 30080}]
YAML
TXT
      ;;
  esac
}

cleanup() { del_ns "$NS" legacy; }

run_lab "$@"
