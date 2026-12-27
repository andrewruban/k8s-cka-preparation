#!/usr/bin/env bash
# Runs the labs without a human: start -> check must fail -> solution -> check must pass.
#   ./labs/selftest.sh              all labs
#   ./labs/selftest.sh dns rbac     only these
# Log: labs/selftest.log
set -u
DIR=$(cd "$(dirname "$0")" && pwd)
LOG="$DIR/selftest.log"
ALL="etcd node cplane service podstate dns kproxy rbac netpol gateway rollout sched config storage"
LABS=${*:-$ALL}
bad=0
SUMMARY=""

note() { SUMMARY="$SUMMARY$1
"; echo "RESULT $1"; }

# Kubernetes converges with a delay, so the final check is retried.
check_until_ok() {
  local i=0 out
  while [ "$i" -lt 30 ]; do
    if out=$("$DIR/$1.sh" check 2>&1); then printf '%s\n' "$out"; return 0; fi
    i=$((i + 1))
    sleep 5
  done
  printf '%s\n' "$out"
  return 1
}

one() { # one <lab> <variant>
  echo "===== $1, variant $2 ====="
  "$DIR/$1.sh" start "$2" || { note "$1 $2: FAIL (start)"; return 1; }
  if "$DIR/$1.sh" check; then note "$1 $2: FAIL (check passed before the fix)"; return 1; fi
  "$DIR/$1.sh" _solve || { note "$1 $2: FAIL (solution)"; return 1; }
  check_until_ok "$1" || { note "$1 $2: FAIL (check after the fix)"; return 1; }
  note "$1 $2: OK"
}

main() {
  [ -n "${SKIP_CLUSTER_UP:-}" ] || "$DIR/cluster.sh" up || return 1
  local lab n count
  for lab in $LABS; do
    [ -x "$DIR/$lab.sh" ] || { note "$lab: FAIL (no such lab)"; bad=1; continue; }
    count=$("$DIR/$lab.sh" _count)
    n=1
    while [ "$n" -le "$count" ]; do
      one "$lab" "$n" || bad=1
      n=$((n + 1))
    done
    "$DIR/$lab.sh" reset || { note "$lab: FAIL (reset)"; bad=1; }
  done
  echo
  echo "===== SUMMARY ====="
  printf '%s' "$SUMMARY"
  if [ "$bad" -eq 0 ]; then echo "ALL PASSED"; else echo "THERE ARE FAILURES"; fi
  return "$bad"
}

main 2>&1 | tee "$LOG"
exit "${PIPESTATUS[0]}"
