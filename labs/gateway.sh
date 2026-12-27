#!/usr/bin/env bash
# Practice for the "Moving an Ingress to Gateway API" walkthrough. Commands: start [1-4] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=gateway
TITLE="Moving an Ingress to Gateway API"
COUNT=4
NS=web
CLASS=cloud-provider-kind
CPK="$CLUSTER-cpk"
CPK_IMAGE=registry.k8s.io/cloud-provider-kind/cloud-controller-manager:v0.12.0
HOST=shop.example.com

class_ready() { k get gatewayclass "$CLASS"; }

# cloud-provider-kind installs the Gateway API CRDs, a GatewayClass and runs the data plane.
start_provider() {
  if ! docker ps --format '{{.Names}}' | grep -qx "$CPK"; then
    say "Starting cloud-provider-kind (container $CPK)..."
    docker rm -f "$CPK" >/dev/null 2>&1 || true
    docker run -d --name "$CPK" --network kind -v /var/run/docker.sock:/var/run/docker.sock "$CPK_IMAGE" >/dev/null
  fi
  wait_for "GatewayClass $CLASS" 240 class_ready
}

app() {
  bb "$NS" "$1" 1 "mkdir -p /www && echo $1 > /www/$1 && exec httpd -f -p 8080 -h /www"
  k -n "$NS" expose deploy "$1" --port=80 --target-port=8080 >/dev/null
}

gateway() { # gateway <class>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata: {name: site-gw}
spec:
  gatewayClassName: $1
  listeners:
  - {name: http, protocol: HTTP, port: 80, hostname: $HOST}
YAML
}

route() { # route <gateway> <shop backend>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata: {name: site-route}
spec:
  parentRefs: [{name: $1}]
  hostnames: [$HOST]
  rules:
  - matches: [{path: {type: PathPrefix, value: /shop}}]
    backendRefs: [{name: $2, port: 80}]
  - matches: [{path: {type: PathPrefix, value: /blog}}]
    backendRefs: [{name: blog, port: 80}]
YAML
}

programmed() { [ "$(jp "$NS" gateway/site-gw '{.status.conditions[?(@.type=="Programmed")].status}')" = True ]; }
unresolved() { [ "$(jp "$NS" httproute/site-route '{.status.parents[0].conditions[?(@.type=="ResolvedRefs")].status}')" = False ]; }
answers() { # answers <path>: the request goes from the control plane node to the Gateway address
  local ip
  ip=$(jp "$NS" gateway/site-gw '{.status.addresses[0].value}')
  [ -n "$ip" ] || return 1
  [ "$(on_cp "curl -s -m 5 -H 'Host: $HOST' http://$ip/$1")" = "$1" ]
}

setup() {
  start_provider
  new_ns "$NS"
  app shop
  app blog
  wait_for "shop is ready" 180 deploy_ready "$NS" shop
  wait_for "blog is ready" 120 deploy_ready "$NS" blog
  case "$1" in
    1)
      # The class has no controller on purpose: only the object to migrate matters.
      k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata: {name: legacy-site}
spec:
  ingressClassName: legacy
  rules:
  - host: $HOST
    http:
      paths:
      - {path: /shop, pathType: Prefix, backend: {service: {name: shop, port: {number: 80}}}}
      - {path: /blog, pathType: Prefix, backend: {service: {name: blog, port: {number: 80}}}}
YAML
      ;;
    2) gateway nginxx; route site-gw shop ;;
    3)
      gateway "$CLASS"; route site-gw shopp
      wait_for "the Gateway is Programmed" 180 programmed
      wait_for "the route reports a missing backend" 60 unresolved
      ;;
    4)
      gateway "$CLASS"; route site-gateway shop
      wait_for "the Gateway is Programmed" 180 programmed
      ;;
  esac
}

task() {
  if [ "$1" = 1 ]; then
    say "In namespace $NS Ingress legacy-site serves host $HOST: /shop -> shop:80, /blog -> blog:80."
    say "Move it to Gateway API: create Gateway site-gw and HTTPRoute site-route with the same rules,"
    say "check the routes, then delete the Ingress. The GatewayClass already exists."
  else
    say "In namespace $NS Gateway site-gw and HTTPRoute site-route must serve http://$HOST/shop and /blog."
    case "$1" in
      2) say "The Gateway gets no address. Find the cause and fix it." ;;
      3) say "/blog works, /shop returns an error. Find the cause and fix it." ;;
      4) say "The Gateway has an address, but neither path works. Find the cause and fix it." ;;
    esac
  fi
  say "Test:     IP=\$(kubectl -n $NS get gateway site-gw -o jsonpath='{.status.addresses[0].value}')"
  say "          docker exec $CP curl -s -H 'Host: $HOST' http://\$IP/shop"
}

verify() {
  test_that "Gateway site-gw is Programmed" programmed
  test_that "/shop answers" answers shop
  test_that "/blog answers" answers blog
  if [ "$1" = 1 ]; then test_that "Ingress legacy-site is deleted" broken k -n "$NS" get ingress legacy-site; fi
}

fix() {
  case "$1" in
    1) cat <<'TXT'
kubectl get gatewayclass
kubectl -n web apply -f - <<'YAML'
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata: {name: site-gw}
spec:
  gatewayClassName: cloud-provider-kind
  listeners:
  - {name: http, protocol: HTTP, port: 80, hostname: shop.example.com}
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata: {name: site-route}
spec:
  parentRefs: [{name: site-gw}]
  hostnames: [shop.example.com]
  rules:
  - matches: [{path: {type: PathPrefix, value: /shop}}]
    backendRefs: [{name: shop, port: 80}]
  - matches: [{path: {type: PathPrefix, value: /blog}}]
    backendRefs: [{name: blog, port: 80}]
YAML
kubectl -n web wait --for=condition=Programmed gateway/site-gw --timeout=180s
kubectl -n web delete ingress legacy-site
TXT
      ;;
    2) cat <<'TXT'
kubectl get gatewayclass
kubectl -n web patch gateway site-gw --type=merge -p '{"spec":{"gatewayClassName":"cloud-provider-kind"}}'
kubectl -n web wait --for=condition=Programmed gateway/site-gw --timeout=180s
TXT
      ;;
    3) cat <<'TXT'
kubectl -n web describe httproute site-route | grep -A3 BackendNotFound
kubectl -n web patch httproute site-route --type=json -p='[{"op":"replace","path":"/spec/rules/0/backendRefs/0/name","value":"shop"}]'
TXT
      ;;
    4) cat <<'TXT'
kubectl -n web get httproute site-route -o jsonpath='{.spec.parentRefs}{"\n"}{.status.parents}{"\n"}'
kubectl -n web patch httproute site-route --type=json -p='[{"op":"replace","path":"/spec/parentRefs/0/name","value":"site-gw"}]'
TXT
      ;;
  esac
}

cleanup() {
  k -n "$NS" delete gateway --all --timeout=60s >/dev/null 2>&1 || true
  del_ns "$NS"
  sleep 3
  docker rm -f "$CPK" >/dev/null 2>&1 || true
}

run_lab "$@"
