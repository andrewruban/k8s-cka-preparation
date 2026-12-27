#!/usr/bin/env bash
# Practice for the "RBAC: who can do what, and where" walkthrough. Commands: start [1-3] | check | solution | reset
# shellcheck disable=SC2016,SC2034
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"
LAB=rbac
TITLE="RBAC: who can do what, and where"
COUNT=3
NS=dev
SA=system:serviceaccount:dev:deployer

can() { k auth can-i "$1" "$2" --as="$SA" -n "$3"; }
cannot() { [ "$(k auth can-i "$1" "$2" --as="$SA" -n "$3" 2>/dev/null)" = no ]; }

role() { # role <apiGroup for deployments>
  k -n "$NS" apply -f - >/dev/null <<YAML
apiVersion: rbac.authorization.k8s.io/v1
kind: Role
metadata: {name: deploy-manager}
rules:
- {apiGroups: ["$1"], resources: [deployments], verbs: [get, list, watch, create, update, patch]}
- {apiGroups: [""], resources: [pods], verbs: [get, list, watch]}
YAML
}

setup() {
  new_ns "$NS"
  case "$1" in
    2)
      k -n "$NS" create sa deployer >/dev/null
      role apps
      k -n "$NS" create rolebinding deployer-binding --role=deploy-manager --serviceaccount=default:deployer >/dev/null
      ;;
    3)
      k -n "$NS" create sa deployer >/dev/null
      role ""
      k -n "$NS" create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer >/dev/null
      ;;
  esac
}

task() {
  if [ "$1" = 1 ]; then
    say "In namespace $NS create a ServiceAccount named deployer that can get, list, watch, create, update"
    say "and patch Deployments, and get, list and watch Pods, in this namespace only."
    say "Names: Role deploy-manager, RoleBinding deployer-binding."
  else
    say "ServiceAccount deployer in namespace $NS must manage Deployments, but it gets Forbidden."
    say "Find the cause and fix it without granting more than needed."
  fi
  say "Test:     kubectl -n $NS auth can-i create deployments --as=$SA"
}

verify() {
  test_that "ServiceAccount deployer exists" k -n "$NS" get sa deployer
  test_that "can create Deployments in $NS" can create deployments.apps "$NS"
  test_that "can patch Deployments in $NS" can patch deployments.apps "$NS"
  test_that "can list Pods in $NS" can list pods "$NS"
  test_that "cannot delete Deployments" cannot delete deployments.apps "$NS"
  test_that "cannot read Secrets" cannot get secrets "$NS"
  test_that "has no access in namespace default" cannot create deployments.apps default
}

fix() {
  case "$1" in
    1) cat <<'TXT'
kubectl -n dev create serviceaccount deployer
kubectl -n dev create role deploy-manager --verb=get,list,watch,create,update,patch --resource=deployments.apps
kubectl -n dev patch role deploy-manager --type=json -p='[{"op":"add","path":"/rules/-","value":{"apiGroups":[""],"resources":["pods"],"verbs":["get","list","watch"]}}]'
kubectl -n dev create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer
TXT
      ;;
    2) cat <<'TXT'
kubectl -n dev describe rolebinding deployer-binding       # the subject is default/deployer
kubectl -n dev delete rolebinding deployer-binding
kubectl -n dev create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer
TXT
      ;;
    3) cat <<'TXT'
kubectl -n dev describe role deploy-manager                # deployments are in the wrong API group
kubectl -n dev patch role deploy-manager --type=json -p='[{"op":"replace","path":"/rules/0/apiGroups","value":["apps"]}]'
TXT
      ;;
  esac
}

cleanup() { del_ns "$NS"; }

run_lab "$@"
