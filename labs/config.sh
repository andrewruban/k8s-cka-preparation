#!/usr/bin/env bash
# Practice for the "ConfigMap and Secret: variables and files" walkthrough. Commands: start [1-4] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=config
TITLE="ConfigMap and Secret: variables and files"
COUNT=4
NS=apps
C0=/spec/template/spec/containers/0

env_of() { k -n "$NS" exec "$1" -- sh -c "printf %s \"\$$2\"" 2>/dev/null; }
has_state() { k -n "$NS" get pods -l "app=$1" --no-headers | grep -qE "$2"; }
cm() { k -n "$1" create configmap app-config --from-literal=APP_ENV="$2" --dry-run=client -o yaml | k apply -f - >/dev/null 2>&1; }

app() { # app <ConfigMap key>
  bb "$NS" app 0 "$SLEEP"
  k -n "$NS" patch deploy app --type=json -p="[{\"op\":\"add\",\"path\":\"$C0/env\",\"value\":[{\"name\":\"APP_ENV\",\"valueFrom\":{\"configMapKeyRef\":{\"name\":\"app-config\",\"key\":\"$1\"}}}]},{\"op\":\"replace\",\"path\":\"/spec/replicas\",\"value\":1}]" >/dev/null
}

setup() {
  new_ns "$NS"
  case "$1" in
    2)
      cm "$NS" production
      app APP_ENVV
      wait_for "CreateContainerConfigError" 90 has_state app CreateContainerConfigError
      ;;
    3)
      cm default production
      app APP_ENV
      wait_for "CreateContainerConfigError" 90 has_state app CreateContainerConfigError
      ;;
    4)
      cm "$NS" production
      app APP_ENV
      wait_for "app is ready" 120 deploy_ready "$NS" app
      cm "$NS" staging
      ;;
  esac
}

task() {
  case "$1" in
    1)
      say "In namespace $NS:"
      say "1. Create ConfigMap app-config with key APP_ENV=production and key app.properties containing db.pool=10."
      say "2. Create Secret db-creds with key password=S3cret."
      say "3. Create Pod app (busybox:1.36, sleep 3600): APP_ENV comes from the ConfigMap, DB_PASSWORD from the Secret,"
      say "   and app.properties is available as the file /etc/app/app.properties."
      ;;
    2) say "Deployment app in namespace $NS does not start. Fix the Deployment; the ConfigMap must not change." ;;
    3) say "Deployment app in namespace $NS does not start. The Deployment itself is correct: find what is missing."
       say "Leave no stray objects in other namespaces." ;;
    4) say "ConfigMap app-config in namespace $NS was changed to APP_ENV=staging, but Deployment app still uses the old value."
       say "Make the application pick up the new value." ;;
  esac
}

verify() {
  if [ "$1" = 1 ]; then
    test_that "Pod app is Running" eq "$(jp "$NS" pod/app '{.status.phase}')" Running
    test_that "APP_ENV=production" eq "$(env_of pod/app APP_ENV)" production
    test_that "APP_ENV comes from the ConfigMap" eq "$(jp "$NS" pod/app '{.spec.containers[0].env[?(@.name=="APP_ENV")].valueFrom.configMapKeyRef.name}')" app-config
    test_that "DB_PASSWORD=S3cret" eq "$(env_of pod/app DB_PASSWORD)" S3cret
    test_that "DB_PASSWORD comes from the Secret" eq "$(jp "$NS" pod/app '{.spec.containers[0].env[?(@.name=="DB_PASSWORD")].valueFrom.secretKeyRef.name}')" db-creds
    test_that "the file contains db.pool=10" k -n "$NS" exec app -- grep -q db.pool=10 /etc/app/app.properties
    return 0
  fi
  local want=production
  [ "$1" = 4 ] && want=staging
  test_that "Deployment app is ready" deploy_ready "$NS" app
  test_that "the container sees APP_ENV=$want" eq "$(env_of deploy/app APP_ENV)" "$want"
  test_that "the ConfigMap has APP_ENV=$want" eq "$(jp "$NS" cm/app-config '{.data.APP_ENV}')" "$want"
  test_that "the value comes from the ConfigMap" eq "$(jp "$NS" deploy/app '{.spec.template.spec.containers[0].env[0].valueFrom.configMapKeyRef.name}')" app-config
  if [ "$1" = 3 ]; then test_that "no ConfigMap app-config left in default" broken k -n default get cm app-config; fi
}

fix() {
  case "$1" in
    1) cat <<'TXT'
printf 'db.pool=10\n' > /tmp/app.properties
kubectl -n apps create configmap app-config --from-literal=APP_ENV=production --from-file=/tmp/app.properties
kubectl -n apps create secret generic db-creds --from-literal=password=S3cret
kubectl -n apps apply -f - <<'YAML'
apiVersion: v1
kind: Pod
metadata: {name: app}
spec:
  terminationGracePeriodSeconds: 1
  containers:
  - name: app
    image: busybox:1.36
    command: [sleep, "3600"]
    env:
    - name: APP_ENV
      valueFrom: {configMapKeyRef: {name: app-config, key: APP_ENV}}
    - name: DB_PASSWORD
      valueFrom: {secretKeyRef: {name: db-creds, key: password}}
    volumeMounts:
    - {name: cfg, mountPath: /etc/app}
  volumes:
  - name: cfg
    configMap:
      name: app-config
      items: [{key: app.properties, path: app.properties}]
YAML
kubectl -n apps wait --for=condition=Ready pod/app --timeout=120s
TXT
      ;;
    2) say "kubectl -n apps patch deploy app --type=json -p='[{\"op\":\"replace\",\"path\":\"$C0/env/0/valueFrom/configMapKeyRef/key\",\"value\":\"APP_ENV\"}]'" ;;
    3) cat <<'TXT'
kubectl get cm -A | grep app-config                        # created in default by mistake
kubectl -n apps create configmap app-config --from-literal=APP_ENV=production
kubectl -n default delete cm app-config
TXT
      ;;
    4) cat <<'TXT'
kubectl -n apps rollout restart deploy app
kubectl -n apps rollout status deploy app --timeout=120s
TXT
      ;;
  esac
}

cleanup() {
  k -n default delete cm app-config --ignore-not-found >/dev/null
  del_ns "$NS"
}

run_lab "$@"
