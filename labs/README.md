# labs — практика на локальном кластере

Скрипт готовит кластер и вносит поломку, дальше решаешь руками по разбору на странице.

Нужны Docker, `kind`, `kubectl` (macOS: `brew install kind kubectl`).

```bash
./labs/cluster.sh up        # кластер cka-labs: 1 control plane + 2 worker
./labs/etcd.sh start        # случайный вариант (или start 1|2|3)
./labs/etcd.sh check        # решено ли
./labs/etcd.sh solution     # подсказка
./labs/etcd.sh reset        # исходное состояние
./labs/cluster.sh down      # удалить кластер
```

Скрипты работают только с контекстом `kind-cka-labs`.

## Готово

| Разбор | Скрипт | Варианты |
|---|---|---|
| etcd: снимок и восстановление | `etcd.sh` | 1 — снимок и восстановление; 2 — вернуть удалённый namespace; 3 — опечатка в `hostPath` |

Вместо `ssh cp-1` из разбора: `docker exec -it cka-labs-control-plane bash`.

## Самопроверка

`./labs/selftest.sh` прогоняет все варианты и пишет `labs/selftest-etcd.log`. `etcd.sh` проверен 27.12.2026 на macOS (kind, узлы v1.37.0, etcd 3.7.0): все три варианта прошли.
