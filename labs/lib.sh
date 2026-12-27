# Общие функции для скриптов labs/. Подключается через source, совместим с bash 3.2 (macOS).
# shellcheck shell=bash

CLUSTER="cka-labs"
CTX="kind-$CLUSTER"
CP="$CLUSTER-control-plane"

say() { printf '%s\n' "$*"; }
die() { printf 'ОШИБКА: %s\n' "$*" >&2; exit 1; }

# Все вызовы идут только в учебный кластер, что бы ни было выбрано в kubeconfig.
k() { kubectl --context "$CTX" --request-timeout=15s "$@"; }

# Выполнить команду или скрипт (из stdin) на узле control plane.
on_cp() { docker exec -i "$CP" bash -euo pipefail -c "$1"; }

need_tools() {
  local t
  for t in docker kind kubectl; do
    command -v "$t" >/dev/null 2>&1 || die "не найден $t. На macOS: brew install kind kubectl (Docker — Docker Desktop, OrbStack или colima)"
  done
  docker info >/dev/null 2>&1 || die "Docker не отвечает. Запусти Docker и повтори."
}

need_cluster() {
  need_tools
  kind get clusters 2>/dev/null | grep -qx "$CLUSTER" || die "кластера $CLUSTER нет. Сначала: ./labs/cluster.sh up"
}

# wait_for "<что ждём>" <секунд> <команда...>
wait_for() {
  local what=$1 limit=$2 i=0
  shift 2
  printf 'Жду: %s' "$what"
  while ! "$@" >/dev/null 2>&1; do
    i=$((i + 3))
    if [ "$i" -ge "$limit" ]; then printf ' — не дождался за %s с\n' "$limit"; return 1; fi
    printf '.'
    sleep 3
  done
  printf ' готово\n'
}

api_ready() { k get --raw=/readyz; }
