#!/usr/bin/env bash
# Прогон всех вариантов без участия человека: start -> check должен падать ->
# решение -> check должен проходить. Лог: labs/selftest-etcd.log
set -u
DIR=$(cd "$(dirname "$0")" && pwd)
LOG="$DIR/selftest-etcd.log"
bad=0

run() { echo "\$ etcd.sh $*"; "$DIR/etcd.sh" "$@"; }

{
  "$DIR/cluster.sh" up || exit 1
  for n in 1 2 3; do
    echo "===== вариант $n ====="
    run start "$n" || { echo "ИТОГ $n: start упал"; bad=1; continue; }
    if run check; then echo "ИТОГ $n: check прошёл ДО решения"; bad=1; fi
    run _solve || { echo "ИТОГ $n: решение упало"; bad=1; }
    if run check; then echo "ИТОГ $n: OK"; else echo "ИТОГ $n: check не прошёл после решения"; bad=1; fi
  done
  run reset || bad=1
  if [ "$bad" -eq 0 ]; then echo "ВСЁ ПРОШЛО"; else echo "ЕСТЬ ОШИБКИ"; fi
  exit "$bad"
} 2>&1 | tee "$LOG"
exit "${PIPESTATUS[0]}"
