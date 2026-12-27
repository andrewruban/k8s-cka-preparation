#!/usr/bin/env bash
# Практика по разбору «etcd: снимок и восстановление».
#   ./labs/etcd.sh start [1|2|3]   подготовить задание (без номера — случайное)
#   ./labs/etcd.sh check           проверить решение
#   ./labs/etcd.sh solution        показать решение
#   ./labs/etcd.sh reset           вернуть кластер в исходное состояние
# Команды в одинарных кавычках намеренно раскрываются на узле, а не здесь.
# shellcheck disable=SC2016
set -eu
# shellcheck source=lib.sh
. "$(cd "$(dirname "$0")" && pwd)/lib.sh"

NS=etcd-lab
STATE=/root/etcd-lab
MANIFEST=/etc/kubernetes/manifests/etcd.yaml
SNAP=/opt/backup/etcd.db
RESTORE=/var/lib/etcd-restore
TYPO=/var/lib/etcd-restor
CERTS="--endpoints=https://127.0.0.1:2379 --cacert=/etc/kubernetes/pki/etcd/ca.crt --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key"

# Ставит etcdctl и etcdutl на узел: в образе kind их нет.
install_tools() {
  on_cp 'command -v etcdctl >/dev/null && command -v etcdutl >/dev/null' 2>/dev/null && return 0
  say "Ставлю etcdctl и etcdutl на узел..."
  on_cp '
    img=$(awk "\$1==\"image:\"{print \$2; exit}" /etc/kubernetes/manifests/etcd.yaml)
    m=$(mktemp -d)
    if ctr -n k8s.io images mount "$img" "$m" >/dev/null 2>&1 && [ -x "$m/usr/local/bin/etcdutl" ]; then
      cp "$m/usr/local/bin/etcdctl" "$m/usr/local/bin/etcdutl" /usr/local/bin/
      ctr -n k8s.io images unmount "$m" >/dev/null
    else
      ctr -n k8s.io images unmount "$m" >/dev/null 2>&1 || true
      ver=${img##*:}; ver=${ver%%-*}; arch=$(dpkg --print-architecture)
      curl -fsSL "https://github.com/etcd-io/etcd/releases/download/v$ver/etcd-v$ver-linux-$arch.tar.gz" |
        tar -xz -C /usr/local/bin --strip-components=1 "etcd-v$ver-linux-$arch/etcdctl" "etcd-v$ver-linux-$arch/etcdutl"
    fi
    etcdutl version >/dev/null'
  on_cp 'command -v vim >/dev/null || { apt-get update -qq && apt-get install -y -qq vim; } >/dev/null 2>&1' 2>/dev/null ||
    say "vim поставить не удалось: правь манифест через sed."
}

# Каталог узла, который реально смонтирован в работающий контейнер etcd.
etcd_mounts() { on_cp 'id=$(crictl ps --name "^etcd$" -q | head -1); [ -n "$id" ]; crictl inspect "$id"' | grep -qE "\"(hostPath|host_path)\": *\"$1\""; }

manifest_dir() {
  on_cp "awk '\$1==\"path:\" && \$2 ~ /^\\/var\\/lib\\/etcd/ {print \$2; exit}' $MANIFEST"
}

set_data_dir() { on_cp "sed -i 's#^\\([[:space:]]*path:\\) /var/lib/etcd[^[:space:]]*\$#\\1 $1#' $MANIFEST"; }

restart_control_plane() {
  on_cp 'for c in kube-apiserver kube-controller-manager kube-scheduler; do
    for id in $(crictl ps --name "^$c\$" -q); do crictl stop "$id" >/dev/null; done
  done'
}

wait_etcd_on() {
  wait_for "etcd с каталогом $1" 180 etcd_mounts "$1"
  wait_for "API отвечает" 180 api_ready
}

snapshot() {
  on_cp "mkdir -p /opt/backup && rm -f $SNAP && ETCDCTL_API=3 etcdctl snapshot save $SNAP $CERTS >/dev/null"
}

restore() { on_cp "rm -rf $RESTORE && etcdutl snapshot restore $SNAP --data-dir $RESTORE >/dev/null 2>&1"; }

marker_ok() { k -n "$NS" get configmap marker; }

reset() {
  need_cluster
  if on_cp "[ -f $STATE/etcd.yaml.orig ]" 2>/dev/null; then
    if ! on_cp "cmp -s $STATE/etcd.yaml.orig $MANIFEST"; then
      say "Возвращаю исходный манифест etcd..."
      on_cp "cp $STATE/etcd.yaml.orig $MANIFEST"
      sleep 20
      wait_for "etcd с исходным каталогом" 180 etcd_mounts /var/lib/etcd
      restart_control_plane
    fi
  fi
  wait_for "API отвечает" 240 api_ready
  k delete namespace "$NS" --ignore-not-found --wait=true --timeout=90s >/dev/null
  on_cp "rm -rf $RESTORE $TYPO $SNAP $STATE/scenario"
  say "Кластер в исходном состоянии."
}

start() {
  need_cluster
  local n=${1:-$((RANDOM % 3 + 1))}
  case "$n" in 1 | 2 | 3) ;; *) die "вариант 1, 2 или 3" ;; esac
  reset
  install_tools
  # Копия манифеста снимается только из исходного состояния.
  on_cp "mkdir -p $STATE && { [ -f $STATE/etcd.yaml.orig ] || cp $MANIFEST $STATE/etcd.yaml.orig; }"
  k create namespace "$NS" >/dev/null
  k -n "$NS" create configmap marker --from-literal=owner=cka >/dev/null
  k -n "$NS" create deployment web --image=nginx:1.27-alpine --replicas=2 >/dev/null
  say "Готовлю вариант $n..."
  case "$n" in
    1) on_cp "mkdir -p /opt/backup" ;;
    2)
      snapshot
      k delete namespace "$NS" --wait=true --timeout=90s >/dev/null
      ;;
    3)
      snapshot
      restore
      set_data_dir "$TYPO"
      sleep 20
      wait_for "etcd перезапустился с новым каталогом" 180 etcd_mounts "$TYPO"
      ;;
  esac
  on_cp "echo $n > $STATE/scenario"
  say ""
  say "=== ЗАДАНИЕ ==="
  case "$n" in
    1)
      say "1. Сохрани снимок etcd в $SNAP."
      say "2. Восстанови кластер из этого снимка в каталог $RESTORE."
      say "Объекты namespace $NS после восстановления должны быть на месте."
      ;;
    2)
      say "Кто-то удалил namespace $NS. Снимок etcd, снятый до этого, лежит в $SNAP."
      say "Верни namespace: восстанови снимок в каталог $RESTORE и переключи на него etcd."
      ;;
    3)
      say "Кластер восстанавливали из снимка в $RESTORE, после этого все объекты «пропали»,"
      say "а kubectl отвечает Forbidden. Найди причину и верни объекты."
      ;;
  esac
  say ""
  say "Узел:     docker exec -it $CP bash"
  say "Проверка: ./labs/etcd.sh check"
}

FAILED=0
verdict() { if [ "$1" -eq 0 ]; then say "  OK    $2"; else say "  FAIL  $2"; FAILED=1; fi; }
test_that() {
  local label=$1 rc=0
  shift
  "$@" >/dev/null 2>&1 || rc=1
  verdict "$rc" "$label"
}

check() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario" 2>/dev/null) || die "задание не запущено: ./labs/etcd.sh start"
  say "Проверяю вариант $n:"
  if [ "$n" != 3 ]; then
    test_that "снимок $SNAP читается" on_cp "etcdutl snapshot status $SNAP"
  fi
  test_that "манифест etcd смотрит на $RESTORE" test "$(manifest_dir)" = "$RESTORE"
  test_that "работающий etcd смонтировал $RESTORE" etcd_mounts "$RESTORE"
  test_that "API отвечает" api_ready
  test_that "объекты namespace $NS на месте" marker_ok
  if [ "$FAILED" -eq 0 ]; then say "Задание решено."; else say "Пока не решено."; return 1; fi
}

solution() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario" 2>/dev/null) || die "задание не запущено: ./labs/etcd.sh start"
  say "# на узле: docker exec -it $CP bash"
  if [ "$n" = 1 ]; then
    say "etcdctl snapshot save $SNAP $CERTS"
    say "etcdutl snapshot status $SNAP -w table"
  fi
  if [ "$n" = 3 ]; then
    say "grep -n 'path: /var/lib' $MANIFEST      # опечатка: $TYPO"
    say "sed -i 's#path: $TYPO\$#path: $RESTORE#' $MANIFEST"
  else
    say "etcdutl snapshot restore $SNAP --data-dir $RESTORE"
    say "sed -i 's#path: /var/lib/etcd\$#path: $RESTORE#' $MANIFEST"
  fi
  say "watch crictl ps --name 'etcd|kube-apiserver'"
  say "# затем перезапустить компоненты control plane, чтобы они не работали со старым кешем:"
  say "for c in kube-apiserver kube-controller-manager kube-scheduler; do crictl stop \$(crictl ps --name \"^\$c\\\$\" -q); done"
}

# Решение без участия человека, для selftest.sh.
solve() {
  need_cluster
  local n
  n=$(on_cp "cat $STATE/scenario")
  [ "$n" = 1 ] && snapshot
  [ "$n" != 3 ] && restore
  set_data_dir "$RESTORE"
  sleep 20
  wait_etcd_on "$RESTORE"
  restart_control_plane
  sleep 10
  wait_for "API отвечает после перезапуска" 180 api_ready
}

case "${1:-}" in
  start) start "${2:-}" ;;
  check) check ;;
  solution) solution ;;
  reset) reset ;;
  _solve) solve ;;
  *) say "Использование: $0 start [1|2|3] | check | solution | reset"; exit 1 ;;
esac
