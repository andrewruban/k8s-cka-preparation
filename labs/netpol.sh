#!/usr/bin/env bash
# Practice for the "NetworkPolicy: who can reach whom" walkthrough. Commands: start [1-3] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=netpol
TITLE="NetworkPolicy: who can reach whom"
COUNT=3
NS=shop
MON=monitoring

svc() { # svc <name> <port:targetPort>...
  local name=$1 p
  shift
  { printf 'apiVersion: v1\nkind: Service\nmetadata: {name: %s}\nspec:\n  selector: {app: %s}\n  ports:\n' "$name" "$name"
    for p in "$@"; do printf '  - {name: p%s, port: %s, targetPort: %s}\n' "${p%%:*}" "${p%%:*}" "${p##*:}"; done; } |
    k -n "$NS" apply -f - >/dev/null
}

wait_deploys() { # wait_deploys <namespace> <name>...
  local n=$1 d
  shift
  for d in "$@"; do wait_for "$d is ready" 180 deploy_ready "$n" "$d"; done
}

setup() {
  new_ns "$NS"
  case "$1" in
    1)
      new_ns "$MON"
      k label ns "$MON" team=monitoring >/dev/null
      bb "$NS" api 1 'mkdir -p /www && echo api > /www/index.html && httpd -p 9090 -h /www && exec httpd -f -p 8080 -h /www'
      bb "$NS" web 1 "$SLEEP"
      bb "$NS" batch 1 "$SLEEP"
      bb "$MON" prometheus 1 "$SLEEP"
      bb "$MON" other 1 "$SLEEP"
      svc api 8080:8080 9090:9090
      wait_deploys "$NS" api web batch
      wait_deploys "$MON" prometheus other
      wait_for "api answers" 60 reach "$NS" web http://api.shop:8080
      ;;
    2)
      bb "$NS" db 1 'mkdir -p /www && echo db > /www/index.html && exec httpd -f -p 5432 -h /www'
      bb "$NS" app 1 "$SLEEP"
      bb "$NS" web 1 "$(web_cmd web)"
      svc db 5432:5432
      svc web 8080:8080
      wait_deploys "$NS" db app web
      k -n "$NS" apply -f - >/dev/null <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: app-egress}
spec:
  podSelector: {matchLabels: {app: app}}
  policyTypes: [Egress]
  egress:
  - to: [{podSelector: {matchLabels: {app: db}}}]
    ports: [{protocol: TCP, port: 5432}]
YAML
      wait_for "the name db stopped resolving" 60 blocked "$NS" app http://db:5432
      ;;
    3)
      bb "$NS" api 1 "$(web_cmd api)"
      bb "$NS" web 1 "$SLEEP"
      bb "$NS" batch 1 "$SLEEP"
      svc api 80:8080
      wait_deploys "$NS" api web batch
      k -n "$NS" apply -f - >/dev/null <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: api-ingress}
spec:
  podSelector: {matchLabels: {app: api}}
  policyTypes: [Ingress]
  ingress:
  - from: [{podSelector: {matchLabels: {app: web}}}]
    ports: [{protocol: TCP, port: 80}]
YAML
      wait_for "web is blocked" 60 blocked "$NS" web http://api
      ;;
  esac
}

task() {
  case "$1" in
    1)
      say "Namespace $NS runs api (label app=api, ports 8080 and 9090). Configure ingress traffic:"
      say "1. Deny all ingress to every pod in the namespace (policy default-deny)."
      say "2. Allow api port 8080 only from pods app=web in the same namespace."
      say "3. Allow api port 9090 only from pods app=prometheus in namespaces labelled team=monitoring."
      say "Test:     kubectl -n $NS exec deploy/web -- wget -qO- -T 3 http://api.shop:8080"
      ;;
    2)
      say "In namespace $NS pod app must reach http://db:5432 and nothing else. After policy app-egress was added,"
      say "the name db stopped resolving. Fix the policy; do not delete it."
      say "Test:     kubectl -n $NS exec deploy/app -- wget -qO- -T 3 http://db:5432"
      ;;
    3)
      say "In namespace $NS policy api-ingress must let web reach http://api, but requests time out."
      say "Fix the policy; nobody else may get access."
      say "Test:     kubectl -n $NS exec deploy/web -- wget -qO- -T 3 http://api"
      ;;
  esac
}

verify() {
  case "$1" in
    1)
      test_that "web reaches api:8080" reach "$NS" web http://api.shop:8080
      test_that "prometheus reaches api:9090" reach "$MON" prometheus http://api.shop:9090
      test_that "web is blocked on 9090" blocked "$NS" web http://api.shop:9090
      test_that "prometheus is blocked on 8080" blocked "$MON" prometheus http://api.shop:8080
      test_that "batch is blocked on 8080" blocked "$NS" batch http://api.shop:8080
      test_that "other pods in $MON are blocked on 9090" blocked "$MON" other http://api.shop:9090
      test_that "a policy selects every pod in $NS" eq "$(jp "$NS" netpol/default-deny '{.spec.podSelector}{.spec.ingress}')" '{}'
      ;;
    2)
      test_that "app reaches db by name" reach "$NS" app http://db:5432
      test_that "policy app-egress is still there" k -n "$NS" get netpol app-egress
      test_that "other egress is still blocked" blocked "$NS" app http://web:8080
      ;;
    3)
      test_that "web reaches the api service" reach "$NS" web http://api
      test_that "policy api-ingress is still there" k -n "$NS" get netpol api-ingress
      test_that "batch is blocked" blocked "$NS" batch http://api
      ;;
  esac
}

fix() {
  case "$1" in
    1) cat <<'TXT'
kubectl -n shop apply -f - <<'YAML'
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: default-deny}
spec:
  podSelector: {}
  policyTypes: [Ingress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata: {name: api-ingress}
spec:
  podSelector: {matchLabels: {app: api}}
  policyTypes: [Ingress]
  ingress:
  - from:
    - podSelector: {matchLabels: {app: web}}
    ports: [{protocol: TCP, port: 8080}]
  - from:
    - namespaceSelector: {matchLabels: {team: monitoring}}      # one list item: AND
      podSelector: {matchLabels: {app: prometheus}}
    ports: [{protocol: TCP, port: 9090}]
YAML
TXT
      ;;
    2) cat <<'TXT'
kubectl -n shop patch netpol app-egress --type=json -p='[{"op":"add","path":"/spec/egress/-","value":
  {"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"kube-system"}},
          "podSelector":{"matchLabels":{"k8s-app":"kube-dns"}}}],
   "ports":[{"protocol":"UDP","port":53},{"protocol":"TCP","port":53}]}}]'
TXT
      ;;
    3) cat <<'TXT'
kubectl -n shop get svc api -o jsonpath='{.spec.ports[0].port} -> {.spec.ports[0].targetPort}{"\n"}'     # 80 -> 8080
kubectl -n shop patch netpol api-ingress --type=json -p='[{"op":"replace","path":"/spec/ingress/0/ports/0/port","value":8080}]'
TXT
      ;;
  esac
}

cleanup() { del_ns "$NS" "$MON"; }

run_lab "$@"
