# Shared functions for the labs/ scripts. Sourced; compatible with bash 3.2 (macOS).
# shellcheck shell=bash

CLUSTER="cka-labs"
CTX="kind-$CLUSTER"
CP="$CLUSTER-control-plane"

say() { printf '%s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# Every call goes to the lab cluster only, whatever context kubeconfig has selected.
k() { kubectl --context "$CTX" --request-timeout=15s "$@"; }

# Run a command, or a script from stdin, on the control plane node.
on_cp() { docker exec -i "$CP" bash -euo pipefail -c "$1"; }

need_tools() {
  local t
  for t in docker kind kubectl; do
    command -v "$t" >/dev/null 2>&1 || die "$t not found. On macOS: brew install kind kubectl (Docker: Docker Desktop, OrbStack or colima)"
  done
  docker info >/dev/null 2>&1 || die "Docker does not respond. Start Docker and try again."
}

need_cluster() {
  need_tools
  kind get clusters 2>/dev/null | grep -qx "$CLUSTER" || die "cluster $CLUSTER does not exist. Run first: ./labs/cluster.sh up"
}

# wait_for "<what>" <seconds> <command...>
wait_for() {
  local what=$1 limit=$2 i=0
  shift 2
  printf 'Waiting: %s' "$what"
  while ! "$@" >/dev/null 2>&1; do
    i=$((i + 3))
    if [ "$i" -ge "$limit" ]; then printf ' : not reached in %s s\n' "$limit"; return 1; fi
    printf '.'
    sleep 3
  done
  printf ' done\n'
}

api_ready() { k get --raw=/readyz; }

DIR=$(cd "$(dirname "$0")" && pwd)
W1="$CLUSTER-worker"
W2="$CLUSTER-worker2"
NS_STATE=/root/cka-labs   # directory on the control plane node: the active lab and original copies

on_node() { local n=$1; shift; docker exec -i "$n" bash -euo pipefail -c "$1"; }

# ---------- checks ----------
FAILED=0
test_that() {
  local label=$1
  shift
  if "$@" >/dev/null 2>&1; then say "  OK    $label"; else say "  FAIL  $label"; FAILED=1; fi
}
eq() { [ "$1" = "$2" ]; }
broken() { ! "$@"; }
# jp <namespace> <object> <jsonpath>
jp() { k -n "$1" get "$2" -o jsonpath="$3" 2>/dev/null; }
deploy_ready() { k -n "$1" rollout status "deploy/$2" --timeout=5s; }
# Ready, and still healthy a few seconds later: catches CrashLoopBackOff and OOMKilled.
deploy_stable() {
  deploy_ready "$1" "$2" || return 1
  sleep 8
  deploy_ready "$1" "$2" || return 1
  ! k -n "$1" get pods -l "app=$2" --no-headers | grep -Ev ' Running | Terminating '
}
# reach <namespace> <source deployment> <url>
reach() { k -n "$1" exec "deploy/$2" -- wget -qO- -T 3 "$3"; }
# The source is alive but cannot reach the address.
blocked() { k -n "$1" exec "deploy/$2" -- true || return 1; ! reach "$@"; }
all_nodes_ready() { k wait --for=condition=Ready nodes --all --timeout=5s; }

# ---------- building blocks ----------
new_ns() { local n; for n in "$@"; do k create namespace "$n" >/dev/null; done; }
del_ns() { k delete namespace "$@" --ignore-not-found --wait=true --timeout=120s >/dev/null; }

# bb <namespace> <name> <replicas> <command>: a busybox Deployment labelled app=<name>
bb() {
  k -n "$1" apply -f - >/dev/null <<YAML
apiVersion: apps/v1
kind: Deployment
metadata: {name: $2}
spec:
  replicas: $3
  selector: {matchLabels: {app: $2}}
  template:
    metadata: {labels: {app: $2}}
    spec:
      terminationGracePeriodSeconds: 1
      containers:
      - name: $2
        image: busybox:1.36
        command:
        - sh
        - -c
        - |
          $4
YAML
}
# shellcheck disable=SC2034  # used by the lab scripts
SLEEP='exec sleep 360000'
# web_cmd <response text>: an HTTP server on 8080
web_cmd() { printf 'mkdir -p /www && echo %s > /www/index.html && exec httpd -f -p 8080 -h /www' "$1"; }

# ---------- original copies of system files and objects ----------
SYS_OBJECTS="cm/coredns cm/kube-proxy ds/kube-proxy ds/kindnet svc/kube-dns deploy/coredns"
obj_file() { printf '%s/orig/%s.yaml' "$NS_STATE" "$(printf '%s' "$1" | tr / -)"; }

ensure_backup() {
  on_cp "[ -f $NS_STATE/orig/done ]" 2>/dev/null && return 0
  on_cp '! grep -q etcd-restor /etc/kubernetes/manifests/etcd.yaml' || die "restore etcd first: ./labs/etcd.sh reset"
  wait_for "nodes are Ready" 120 all_nodes_ready
  say "Saving the original state of nodes and system objects..."
  local n o
  for n in "$W1" "$W2" "$CP"; do
    on_node "$n" "mkdir -p $NS_STATE/orig && cp -a --parents /var/lib/kubelet/config.yaml /var/lib/kubelet/kubeadm-flags.env /etc/kubernetes/kubelet.conf /etc/cni/net.d $NS_STATE/orig/"
  done
  on_cp "cp -a --parents /etc/kubernetes/manifests $NS_STATE/orig/ && mkdir -p $NS_STATE/orig/pki && cp -a /etc/kubernetes/pki/apiserver.crt /etc/kubernetes/pki/apiserver.key $NS_STATE/orig/pki/"
  for o in $SYS_OBJECTS; do
    k -n kube-system get "$o" -o yaml | grep -vE '^  (uid|resourceVersion|creationTimestamp|generation):' | on_cp "cat > $(obj_file "$o")"
    on_cp "grep -q '^kind:' $(obj_file "$o")" || die "could not save $o"
  done
  on_cp "touch $NS_STATE/orig/done"
}

has_backup() { on_cp "[ -f $NS_STATE/orig/done ]" 2>/dev/null; }

restore_obj() {
  local f
  f=$(obj_file "$1")
  if k -n kube-system get "$1" >/dev/null 2>&1; then
    on_cp "cat $f" | k replace -f - >/dev/null
  else
    on_cp "cat $f" | k create -f - >/dev/null
  fi
}

# shellcheck disable=SC2016  # expands on the node
restore_node() {
  on_node "$1" "cd $NS_STATE/orig"'
    changed=0
    for f in $(find etc var -type f); do
      cmp -s "$f" "/$f" || { mkdir -p "$(dirname "/$f")"; cp -a "$f" "/$f"; changed=1; }
    done
    systemctl enable containerd kubelet >/dev/null 2>&1
    systemctl is-active -q containerd || systemctl start containerd
    if [ "$changed" = 1 ] || ! systemctl is-active -q kubelet; then systemctl restart kubelet; fi'
}

# edit_cm <name> <sed expression>: edit a ConfigMap in kube-system and make sure the edit took effect
edit_cm() {
  local before after
  before=$(k -n kube-system get cm "$1" -o yaml)
  after=$(printf '%s\n' "$before" | sed -E "$2")
  [ "$before" != "$after" ] || die "could not edit ConfigMap $1: its format is not what the lab expects"
  printf '%s\n' "$after" | k replace -f - >/dev/null
}

# ---------- one active lab per cluster ----------
leave_other() {
  local prev
  prev=$(on_cp "cat $NS_STATE/active 2>/dev/null || { [ -f /root/etcd-lab/scenario ] && echo etcd; } || true")
  prev=${prev%% *}
  if [ -n "$prev" ] && [ "$prev" != "$1" ]; then
    say "Restoring the cluster after lab $prev first."
    "$DIR/$prev.sh" reset
  fi
}
mark_active() { on_cp "mkdir -p $NS_STATE && echo '$1 $2' > $NS_STATE/active"; }
clear_active() { on_cp "rm -f $NS_STATE/active"; }

# ---------- common frame ----------
# A lab script defines LAB, TITLE, COUNT and these functions:
#   setup N: prepare and break;  task N: the assignment;  verify N: checks;
#   fix N: the solution as command text;   cleanup: put everything back.
lab_variant() {
  local a
  a=$(on_cp "cat $NS_STATE/active" 2>/dev/null) || a=""
  [ "${a%% *}" = "$LAB" ] || die "the lab is not started: ./labs/$LAB.sh start"
  printf '%s' "${a##* }"
}

lab_reset() {
  need_cluster
  cleanup
  wait_for "the API responds" 180 api_ready
  clear_active
  say "The cluster is back in its original state."
}

lab_start() {
  local n=${1:-$((RANDOM % COUNT + 1))}
  case "$n" in *[!0-9]*) die "the variant must be a number from 1 to $COUNT" ;; esac
  if [ "$n" -lt 1 ] || [ "$n" -gt "$COUNT" ]; then die "the variant must be a number from 1 to $COUNT"; fi
  need_cluster
  leave_other "$LAB"
  if [ -n "$(on_cp "cat $NS_STATE/active 2>/dev/null || true")" ]; then lab_reset; fi
  ensure_backup
  mark_active "$LAB" "$n"
  say "Preparing: $TITLE, variant $n..."
  setup "$n"
  say ""
  say "=== TASK ==="
  task "$n"
  say ""
  say "Check:    ./labs/$LAB.sh check      Hint: ./labs/$LAB.sh solution"
}

lab_check() {
  need_cluster
  local n
  n=$(lab_variant)
  say "Checking $LAB, variant $n:"
  verify "$n"
  if [ "$FAILED" -eq 0 ]; then say "Solved."; else say "Not solved yet."; return 1; fi
}

lab_solution() { need_cluster; local n; n=$(lab_variant); fix "$n"; }

# Runs exactly the text that solution prints.
lab_solve() {
  need_cluster
  local n text
  n=$(lab_variant)
  text=$(fix "$n")
  # shellcheck disable=SC2329  # called by the evaluated text
  kubectl() { command kubectl --context "$CTX" "$@"; }
  eval "$text"
}

run_lab() {
  case "${1:-}" in
    start) lab_start "${2:-}" ;;
    check) lab_check ;;
    solution) lab_solution ;;
    reset) lab_reset ;;
    _solve) lab_solve ;;
    _count) say "$COUNT" ;;
    *) say "$TITLE"; say "Usage: $0 start [1-$COUNT] | check | solution | reset"; exit 1 ;;
  esac
}
