/* =================================================================== etcd */
R.push({
  id: "etcd", dom: "ar", title: "etcd: снимок и восстановление",
  lead: "Две утилиты и один манифест. `etcdctl` ходит в работающий etcd по сети, `etcdutl` работает с файлами, а переключение на восстановленные данные — это одна строка в `etcd.yaml`.",
  task: L("На узле `cp-1`:", "1. Сохрани снимок etcd в `/opt/backup/etcd.db`.", "2. Восстанови кластер из этого снимка, используя каталог данных `/var/lib/etcd-restore`.", "", "Сертификаты etcd лежат в `/etc/kubernetes/pki/etcd/`."),
  scene: { w: 680, h: 340, alt: "etcd: манифест, каталог данных, снимок и восстановление",
    groups: [{ x: 8, y: 8, w: 664, h: 324, label: "узел cp-1" }],
    nodes: [
      { id: "man", x: 24, y: 40, w: 220, h: 50, t: "etcd.yaml", s: "/etc/kubernetes/manifests/", k: "file" },
      { id: "etcd", x: 296, y: 40, w: 160, h: 50, t: "etcd", s: "статический под, :2379" },
      { id: "api", x: 510, y: 40, w: 148, h: 50, t: "kube-apiserver", s: "клиент etcd" },
      { id: "ctl", x: 24, y: 144, w: 220, h: 50, t: "etcdctl snapshot save", s: "по сети, нужны 3 сертификата", k: "cmd" },
      { id: "data", x: 296, y: 144, w: 160, h: 50, t: "/var/lib/etcd", s: "hostPath, данные", k: "file" },
      { id: "snap", x: 24, y: 254, w: 220, h: 50, t: "/opt/backup/etcd.db", s: "снимок", k: "file" },
      { id: "util", x: 296, y: 254, w: 140, h: 50, t: "etcdutl", s: "status, restore", k: "cmd" },
      { id: "newd", x: 474, y: 254, w: 190, h: 50, t: "/var/lib/etcd-restore", s: "новый каталог", k: "file" },
    ],
    edges: [
      { id: "m", a: "man", b: "etcd", t: "описывает" }, { id: "a", a: "api", b: "etcd" }, { id: "d", a: "etcd", b: "data", t: "том etcd-data", dy: 4 },
      { id: "c", a: "ctl", b: "etcd", t: "TLS" }, { id: "s", a: "ctl", b: "snap" }, { id: "u", a: "snap", b: "util" }, { id: "r", a: "util", b: "newd" },
      { id: "n", a: "etcd", b: "newd", t: "после переключения", off: 1 },
    ] },
  steps: [
    { t: "Возьми адрес и сертификаты из манифеста", on: ["man", "etcd"], eg: { m: "flow" },
      x: "Ничего не нужно помнить наизусть: все четыре значения записаны во флагах etcd. Сопоставление: `--trusted-ca-file` → `--cacert`, `--cert-file` → `--cert`, `--key-file` → `--key`.",
      code: C`ssh cp-1; sudo -i
grep -E 'listen-client-urls|cert-file|key-file|trusted-ca-file' /etc/kubernetes/manifests/etcd.yaml
#   - --cert-file=/etc/kubernetes/pki/etcd/server.crt
#   - --key-file=/etc/kubernetes/pki/etcd/server.key
#   - --listen-client-urls=https://127.0.0.1:2379,https://172.18.0.2:2379
#   - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt` },
    { t: "Сделай снимок", on: ["ctl", "etcd", "snap"], eg: { c: "flow", s: "flow" }, st: { snap: "new" },
      x: "`etcdctl` — сетевой клиент: без сертификатов команда зависнет, не сообщив об ошибке.",
      code: C`etcdctl snapshot save /opt/backup/etcd.db \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key
# Snapshot saved at /opt/backup/etcd.db` },
    { t: "Проверь снимок", on: ["snap", "util"], eg: { u: "flow" },
      x: "Проверка — уже работа с файлом, поэтому `etcdutl` и никаких сертификатов. Подкоманда `etcdctl snapshot status` удалена в etcd 3.6.",
      code: C`etcdutl snapshot status /opt/backup/etcd.db -w table
# +----------+----------+------------+------------+
# |   HASH   | REVISION | TOTAL KEYS | TOTAL SIZE |` },
    { t: "Восстанови снимок в новый каталог", on: ["snap", "util", "newd"], eg: { u: "flow", r: "flow" }, st: { newd: "new" },
      x: "Восстановление не трогает работающий etcd: оно создаёт новый каталог данных. Каталог не должен существовать заранее.",
      code: C`>> etcdutl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore
ls /var/lib/etcd-restore          # member` },
    { t: "Переключи etcd на новый каталог", on: ["man", "etcd", "newd"], st: { man: "warn", data: "off", newd: "new" }, eg: { d: "off", n: "flow" },
      x: "Меняется только `hostPath` тома `etcd-data`. Внутри контейнера путь остаётся `/var/lib/etcd`, поэтому флаг `--data-dir` и `mountPath` трогать не нужно.",
      code: C`vim /etc/kubernetes/manifests/etcd.yaml
#   volumes:
#   - hostPath:
>> #       path: /var/lib/etcd-restore      # было /var/lib/etcd
#       type: DirectoryOrCreate
#     name: etcd-data` },
    { t: "Дождись перезапуска и проверь", on: ["etcd", "api", "newd"], st: { etcd: "ok", api: "ok", newd: "ok", data: "off" }, eg: { d: "off", n: "ok", a: "ok" },
      x: "kubelet пересоздаёт etcd, следом переподключается API-сервер. Минуту-две `kubectl` будет недоступен — это ожидаемо. Затем перезапусти компоненты control plane и kubelet на всех узлах: документация советует это, чтобы они не работали с устаревшими данными. Перезапуск kubelet заодно сбрасывает паузу CrashLoopBackOff: любую остановку kubelet считает падением и каждый раз ждёт дольше, до 5 минут.",
      code: C`watch crictl ps --name 'etcd|kube-apiserver'
>> for c in kube-apiserver kube-controller-manager kube-scheduler; do crictl stop $(crictl ps --name "$c" -q); done
>> systemctl restart kubelet
exit; exit
>> ssh node-1 'sudo systemctl restart kubelet'        # kubelet на остальных узлах
kubectl get nodes; kubectl get pods -A | head` },
  ],
  traps: [
    "Набрал `etcdctl snapshot restore`. В etcd 3.6 (Kubernetes 1.34 и новее) подкоманды `restore` и `status` остались только в `etcdutl`.",
    "Восстановил поверх существующего `/var/lib/etcd`. Команда откажется работать с непустым каталогом — нужен новый.",
    "Изменил `--data-dir` во флагах, но не `hostPath`. Контейнер продолжит видеть старый каталог узла.",
    "Забыл сертификаты у `snapshot save` — команда молча зависает и съедает время.",
    "Перезапустил kubelet только на control plane. После восстановления kubelet рабочих узлов может ждать более новую ревизию, чем есть в etcd, и пропускать изменения: удалённые поды висят в `Terminating`. Перезапусти kubelet на каждом узле.",
    "Забыл про ConfigMap `kubeadm-config`. Если каталог сменился навсегда, запиши его и в `etcd.local.dataDir`: иначе следующий `kubeadm upgrade` вернёт в манифест старый каталог.",
    "Принял минутную недоступность API за поломку и начал править дальше. Сначала посмотри `crictl ps`.",
  ],
  verify: C`ssh cp-1 'ls -l /opt/backup/etcd.db; grep -A1 hostPath /etc/kubernetes/manifests/etcd.yaml | grep etcd-restore'
kubectl get --raw=/readyz                                   # ok`,
  link: ["Резервное копирование etcd", K8S + "tasks/administer-cluster/configure-upgrade-etcd/"],
});

/* ================================================================ upgrade */
R.push({
  id: "upgrade", dom: "ar", title: "Обновление кластера kubeadm", cum: true,
  lead: "Порядок важнее команд: сначала репозиторий, потом kubeadm, потом компоненты, потом kubelet. На control plane — `upgrade apply`, на остальных узлах — `upgrade node`.",
  task: "Кластер из узлов `cp-1` и `node-1` работает на v1.36.2. Обнови его до v1.37.0. Поды с узлов перед обновлением kubelet нужно эвакуировать.",
  scene: { w: 680, h: 320, alt: "Версии компонентов на двух узлах по шагам обновления",
    groups: [{ x: 8, y: 86, w: 324, h: 226, label: "cp-1, control plane" }, { x: 348, y: 86, w: 324, h: 226, label: "node-1, рабочий узел" }],
    nodes: [
      { id: "repo", x: 8, y: 14, w: 250, h: 50, t: "apt: pkgs.k8s.io", s: "ветка v1.36", k: "file" },
      { id: "cpadm", x: 24, y: 122, w: 138, h: 50, t: "kubeadm", s: "v1.36.2" },
      { id: "cppods", x: 178, y: 122, w: 140, h: 50, t: "apiserver, etcd…", s: "v1.36.2" },
      { id: "cplet", x: 24, y: 220, w: 138, h: 50, t: "kubelet, kubectl", s: "v1.36.2" },
      { id: "cpst", x: 178, y: 220, w: 140, h: 50, t: "узел", s: "Ready" },
      { id: "wadm", x: 364, y: 122, w: 138, h: 50, t: "kubeadm", s: "v1.36.2" },
      { id: "wcfg", x: 518, y: 122, w: 140, h: 50, t: "конфиг kubelet", s: "от v1.36" },
      { id: "wlet", x: 364, y: 220, w: 138, h: 50, t: "kubelet", s: "v1.36.2" },
      { id: "wst", x: 518, y: 220, w: 140, h: 50, t: "узел", s: "Ready" },
    ], edges: [] },
  steps: [
    { t: "Зафиксируй исходное состояние", on: ["cpadm", "cppods", "cplet", "wadm", "wlet"],
      x: "Запиши текущие версии и убедись, что цель — следующая минорная версия: перескакивать через минор нельзя.",
      code: C`kubectl get nodes
ssh cp-1; sudo -i
kubeadm version -o short` },
    { t: "Переключи репозиторий пакетов", on: ["repo"], st: { repo: "new" }, sub: { repo: "ветка v1.37" },
      x: "У каждой минорной версии свой репозиторий. Пока в `kubernetes.list` стоит `v1.36`, пакетов 1.37 для `apt` не существует. Этот шаг чаще всего пропускают.",
      code: C`>> sed -i 's#/v1.36/#/v1.37/#' /etc/apt/sources.list.d/kubernetes.list
apt-get update
apt-cache madison kubeadm | head -3
#   kubeadm | 1.37.0-1.1 | https://pkgs.k8s.io/core:/stable:/v1.37/deb` },
    { t: "cp-1: обнови kubeadm", on: ["cpadm"], st: { cpadm: "new" }, sub: { cpadm: "v1.37.0" },
      x: "Пакеты зафиксированы через `apt-mark hold`, поэтому до установки фиксацию нужно снять, а после — вернуть.",
      code: C`apt-mark unhold kubeadm
apt-get install -y kubeadm='1.37.0-*'
apt-mark hold kubeadm
kubeadm version -o short        # v1.37.0` },
    { t: "cp-1: обнови компоненты control plane", on: ["cpadm", "cppods"], st: { cppods: "new" }, sub: { cppods: "v1.37.0" },
      x: "`plan` показывает, до каких версий можно обновиться, `apply` переписывает манифесты статических подов, обновляет CoreDNS и kube-proxy. В выводе жди строку `SUCCESS! Your cluster was upgraded`.",
      code: C`kubeadm upgrade plan
>> kubeadm upgrade apply v1.37.0` },
    { t: "cp-1: эвакуируй поды", on: ["cpst"], st: { cpst: "warn" }, sub: { cpst: "SchedulingDisabled" },
      x: "kubelet обновляется на освобождённом узле. `drain` выполняется там, где работает `kubectl`.",
      code: C`kubectl drain cp-1 --ignore-daemonsets` },
    { t: "cp-1: обнови kubelet и kubectl", on: ["cplet"], st: { cplet: "new", cpst: "warn" }, sub: { cplet: "v1.37.0" },
      x: "После установки пакета служба продолжает работать на старом бинарнике, пока её не перезапустить.",
      code: C`apt-mark unhold kubelet kubectl
apt-get install -y kubelet='1.37.0-*' kubectl='1.37.0-*'
apt-mark hold kubelet kubectl
>> systemctl daemon-reload && systemctl restart kubelet` },
    { t: "cp-1: верни узел в работу", on: ["cpst", "cplet"], st: { cpst: "ok" }, sub: { cpst: "Ready, v1.37.0" },
      x: "Control plane обновлён. Проверь версию узла, прежде чем переходить к следующему.",
      code: C`kubectl uncordon cp-1
kubectl get nodes` },
    { t: "node-1: drain, репозиторий, kubeadm, upgrade node", on: ["wadm", "wcfg", "wst"], st: { wadm: "new", wcfg: "new", wst: "warn" }, sub: { wadm: "v1.37.0", wcfg: "от v1.37", wst: "SchedulingDisabled" },
      x: "`drain` выполняется с `cp-1`, остальное — на самом `node-1`. На рабочем узле команда другая: `kubeadm upgrade node` только обновляет локальную конфигурацию kubelet.",
      code: C`kubectl drain node-1 --ignore-daemonsets --delete-emptydir-data     # на cp-1
ssh node-1; sudo -i
sed -i 's#/v1.36/#/v1.37/#' /etc/apt/sources.list.d/kubernetes.list && apt-get update
apt-mark unhold kubeadm && apt-get install -y kubeadm='1.37.0-*' && apt-mark hold kubeadm
>> kubeadm upgrade node` },
    { t: "node-1: kubelet, перезапуск, uncordon", on: ["wlet", "wst"], st: { wlet: "new", wst: "ok" }, sub: { wlet: "v1.37.0", wst: "Ready, v1.37.0" },
      x: "Последний шаг снова выполняется с `cp-1`. Забытый `uncordon` — потерянные баллы при полностью обновлённом кластере.",
      code: C`apt-mark unhold kubelet kubectl && apt-get install -y kubelet='1.37.0-*' kubectl='1.37.0-*' && apt-mark hold kubelet kubectl
systemctl daemon-reload && systemctl restart kubelet
exit; exit
>> kubectl uncordon node-1          # на cp-1
kubectl get nodes` },
  ],
  traps: [
    "Не сменил ветку репозитория — `apt` сообщает, что версии `1.37.0-*` не существует.",
    "Выполнил `kubeadm upgrade apply` на рабочем узле. Там нужен `kubeadm upgrade node`.",
    "Установил пакет kubelet и не перезапустил службу: `kubectl get nodes` показывает старую версию.",
    "Оставил узел в `SchedulingDisabled`.",
    "Обновил kubelet раньше kubeadm и компонентов. kubelet не должен быть новее API-сервера.",
  ],
  verify: C`kubectl get nodes        # оба узла: Ready, v1.37.0, без SchedulingDisabled
kubectl -n kube-system get pods -l tier=control-plane -o jsonpath='{range .items[*]}{.spec.containers[0].image}{"\n"}{end}'`,
  link: ["Обновление кластера kubeadm", K8S + "tasks/administer-cluster/kubeadm/kubeadm-upgrade/"],
});

/* =================================================================== RBAC */
R.push({
  id: "rbac", dom: "ar", title: "RBAC: кому, что и где разрешено",
  lead: "Три объекта отвечают на три вопроса: субъект — кому, роль — что, привязка — где. Область действия прав задаёт привязка, а не роль.",
  task: L("В namespace `dev` создай ServiceAccount `deployer`, который может создавать и изменять Deployment-ы и читать поды — и только в этом namespace.", "", "Имена: Role `deploy-manager`, RoleBinding `deployer-binding`."),
  scene: { w: 680, h: 240, alt: "Субъект, привязка, роль и правила",
    groups: [{ x: 4, y: 6, w: 672, h: 228, label: "namespace dev" }],
    nodes: [
      { id: "sa", x: 20, y: 92, w: 150, h: 54, t: "ServiceAccount", s: "deployer" },
      { id: "rb", x: 208, y: 92, w: 150, h: 54, t: "RoleBinding", s: "deployer-binding" },
      { id: "role", x: 396, y: 92, w: 126, h: 54, t: "Role", s: "deploy-manager" },
      { id: "r1", x: 548, y: 36, w: 120, h: 54, t: "deployments", s: "get list create…" },
      { id: "r2", x: 548, y: 150, w: 120, h: 54, t: "pods", s: "get list" },
    ],
    edges: [{ id: "s", a: "rb", b: "sa", t: "subjects" }, { id: "r", a: "rb", b: "role", t: "roleRef" }, { id: "a", a: "role", b: "r1" }, { id: "b", a: "role", b: "r2" }] },
  steps: [
    { t: "Кому: ServiceAccount", on: ["sa"], st: { sa: "new" },
      x: "Субъектом может быть `ServiceAccount`, `User` или `Group`. Объектов «пользователь» в API нет: пользователь — это CN клиентского сертификата, группа — поле O.",
      code: C`kubectl -n dev create serviceaccount deployer` },
    { t: "Что: Role с двумя правилами", on: ["role", "r1", "r2"], st: { role: "new" }, eg: { a: "flow", b: "flow" },
      x: "Ресурсы из групп, отличных от базовой, пишутся с группой: `deployments.apps`. Одной командой задаётся одно правило, второе проще дописать патчем или в YAML из `--dry-run`.",
      code: C`kubectl -n dev create role deploy-manager \
  --verb=get,list,watch,create,update,patch --resource=deployments.apps
kubectl -n dev patch role deploy-manager --type=json \
  -p='[{"op":"add","path":"/rules/-","value":{"apiGroups":[""],"resources":["pods"],"verbs":["get","list"]}}]'
kubectl -n dev describe role deploy-manager` },
    { t: "Где: RoleBinding связывает субъекта с ролью", on: ["sa", "rb", "role"], st: { rb: "new" }, eg: { s: "flow", r: "flow" },
      x: "Привязка живёт в namespace и ограничивает права им же. Формат для ServiceAccount — `<namespace>:<имя>`.",
      code: C`kubectl -n dev create rolebinding deployer-binding \
>>   --role=deploy-manager --serviceaccount=dev:deployer` },
    { t: "Проверь от имени субъекта", on: ["sa", "rb", "role", "r1", "r2"], st: { sa: "ok", rb: "ok", role: "ok" }, eg: { s: "ok", r: "ok", a: "ok", b: "ok" },
      x: "`auth can-i` с `--as` отвечает за другого субъекта. Проверяй и то, что должно быть разрешено, и то, что должно быть запрещено.",
      code: C`SA=system:serviceaccount:dev:deployer
kubectl -n dev     auth can-i create deployments --as=$SA    # yes
kubectl -n dev     auth can-i list pods          --as=$SA    # yes
kubectl -n dev     auth can-i delete deployments --as=$SA    # no
kubectl -n default auth can-i list pods          --as=$SA    # no` },
  ],
  extra: "rbacScope",
  traps: [
    "Написал `--serviceaccount=deployer` без namespace. Формат — `dev:deployer`.",
    "Создал ClusterRoleBinding вместо RoleBinding — права выданы во всех namespace. Задание с условием «только в этом namespace» не засчитают.",
    "Указал ресурс без группы (`deployments` вместо `deployments.apps`) в YAML: в `apiGroups` должно быть `apps`, а для подов — пустая строка.",
    "Проверил `can-i` без `-n dev` и получил `no` — проверка шла в namespace по умолчанию.",
    "Пытался сменить роль в существующей привязке. `roleRef` неизменяем: привязку удаляют и создают заново.",
  ],
  verify: C`kubectl -n dev get role,rolebinding,sa
kubectl -n dev auth can-i --list --as=system:serviceaccount:dev:deployer | grep -E 'deployments|pods'`,
  link: ["RBAC", K8S + "reference/access-authn-authz/rbac/"],
});

/* ========================================================== NetworkPolicy */
R.push({
  id: "netpol", dom: "nw", title: "NetworkPolicy: кто до кого достучится", sim: "netpol",
  lead: "Политика — это белый список. Пока под не выбран ни одной политикой, к нему пускают всех; как только выбран — только то, что разрешено явно. Меняй правила на схеме и смотри, какие стрелки гаснут.",
  task: L("В namespace `shop` работает `api` (метка `app=api`, порты 8080 и 9090). Настрой входящий трафик:", "1. Запрети весь входящий трафик ко всем подам namespace.", "2. Разреши к `api` порт 8080 только от подов `app=web` из этого же namespace.", "3. Разреши к `api` порт 9090 только от подов `app=prometheus` из namespace с меткой `team=monitoring`."),
  steps: [
    { t: "Исходное состояние: политик нет", preset: {},
      x: "Без политик сеть плоская: любой под из любого namespace достаёт до `api` по обоим портам. Все стрелки зелёные.",
      code: C`kubectl -n shop get netpol
# No resources found in shop namespace.
kubectl -n shop get pods --show-labels; kubectl get ns --show-labels` },
    { t: "Запрети всё: default deny", preset: { deny: true },
      x: "Пустой `podSelector` выбирает все поды namespace, а отсутствие правил `ingress` означает «разрешённых источников нет». Исходящий трафик не затронут — в `policyTypes` только `Ingress`.",
      code: C`cat <<EOF | kubectl -n shop apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
spec:
>>   podSelector: {}
>>   policyTypes: [Ingress]
EOF` },
    { t: "Разреши web → api:8080", preset: { deny: true, pol: true, r1: true },
      x: "Политики складываются: к запрету добавляется разрешение. `podSelector` в `from` без `namespaceSelector` действует только внутри namespace политики — под `web` из `default` не проходит, хотя метка у него та же.",
      code: C`  ingress:
  - from:
>>     - podSelector:
>>         matchLabels: {app: web}
    ports:
    - {protocol: TCP, port: 8080}` },
    { t: "Разреши prometheus из monitoring → api:9090", preset: { deny: true, pol: true, r1: true, r2: true, mode: "and" },
      x: "Оба селектора стоят в **одном** элементе списка `from` — это «И»: под с меткой `app=prometheus` в namespace с меткой `team=monitoring`. Под `other` из того же namespace не проходит.",
      code: C`  - from:
>>     - namespaceSelector:
>>         matchLabels: {team: monitoring}
>>       podSelector:
>>         matchLabels: {app: prometheus}
    ports:
    - {protocol: TCP, port: 9090}` },
    { t: "Ошибка одного дефиса", preset: { deny: true, pol: true, r1: true, r2: true, mode: "or" },
      x: "Стоит поставить дефис перед `podSelector` — элементов становится два, и это уже «ИЛИ»: любой под из `monitoring` **или** под `app=prometheus` из `shop`. На схеме `other` получил доступ к порту 9090. YAML при этом валиден, и `kubectl apply` ничего не скажет.",
      code: C`  - from:
    - namespaceSelector:
        matchLabels: {team: monitoring}
>>     - podSelector:                  # лишний дефис: теперь это отдельный источник
        matchLabels: {app: prometheus}
    ports:
    - {protocol: TCP, port: 9090}` },
    { t: "Проверь из подов-источников", preset: { deny: true, pol: true, r1: true, r2: true, mode: "and" },
      x: "Проверяй обе стороны: разрешённое проходит, запрещённое упирается в таймаут. `describe netpol` показывает правила в читаемом виде — удобно ловить ошибку с «И» и «ИЛИ».",
      code: C`kubectl -n shop describe netpol api-ingress
kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api:8080                              # ответ
kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api:9090                              # таймаут
kubectl -n monitoring exec deploy/prometheus -- wget -qO- -T 3 http://api.shop:9090            # ответ
kubectl -n monitoring exec deploy/other -- wget -qO- -T 3 http://api.shop:9090                 # таймаут` },
  ],
  traps: [
    "Лишний дефис перед `podSelector` превращает «И» в «ИЛИ». Проверяй через `kubectl describe netpol`.",
    "Указал порт сервиса вместо порта пода. Политика применяется к трафику пода — нужен `targetPort`.",
    "Ограничил исходящий трафик (`Egress`) и забыл DNS: имена перестают резолвиться. Нужно правило на порт 53 по UDP и TCP к подам CoreDNS.",
    "Ждал, что `podSelector` в `from` найдёт поды в другом namespace. Без `namespaceSelector` он смотрит только в свой.",
    "Выбирал namespace по имени, хотя условие говорит о метке. По имени тоже можно: у каждого namespace есть метка `kubernetes.io/metadata.name`.",
  ],
  verify: C`kubectl -n shop get netpol
kubectl -n shop describe netpol api-ingress | sed -n '/Allowing ingress/,$p'`,
  link: ["Network Policies", K8S + "concepts/services-networking/network-policies/"],
});

/* ============================================================ Gateway API */
R.push({
  id: "gateway", dom: "nw", title: "Перенос Ingress на Gateway API",
  lead: "Один объект Ingress раскладывается на два: Gateway отвечает на вопрос «где слушать», HTTPRoute — «куда направлять». Каждое поле Ingress имеет точное соответствие.",
  task: L("В namespace `web` трафик хоста `shop.example.com` обслуживает Ingress `legacy-site`: `/shop` → сервис `shop:80`, `/blog` → сервис `blog:80`.", "", "Перенеси конфигурацию на Gateway API: создай Gateway `site-gw` и HTTPRoute `site-route` с теми же правилами, проверь маршруты и удали Ingress. GatewayClass в кластере уже есть."),
  scene: { w: 680, h: 300, alt: "Gateway, HTTPRoute и сервисы",
    nodes: [
      { id: "client", x: 8, y: 116, w: 100, h: 54, t: "клиент", s: "Host: shop…" },
      { id: "gc", x: 146, y: 14, w: 160, h: 50, t: "GatewayClass", s: "кто реализует" },
      { id: "gw", x: 146, y: 110, w: 160, h: 66, t: "Gateway site-gw", s: "listener HTTP :80\nshop.example.com" },
      { id: "rt", x: 346, y: 110, w: 160, h: 66, t: "HTTPRoute", s: "/shop → shop\n/blog → blog" },
      { id: "s1", x: 548, y: 60, w: 124, h: 50, t: "Service shop", s: ":80" },
      { id: "s2", x: 548, y: 180, w: 124, h: 50, t: "Service blog", s: ":80" },
      { id: "ing", x: 146, y: 232, w: 160, h: 50, t: "Ingress legacy-site", s: "старые правила" },
    ],
    edges: [
      { id: "c", a: "client", b: "gw" }, { id: "g", a: "gw", b: "gc", t: "gatewayClassName", dash: 1 }, { id: "p", a: "rt", b: "gw", t: "parentRefs" },
      { id: "b1", a: "rt", b: "s1", t: "backendRefs" }, { id: "b2", a: "rt", b: "s2" },
    ] },
  steps: [
    { t: "Прочитай существующий Ingress", on: ["ing", "s1", "s2"], st: { gw: "off", rt: "off" }, eg: { c: "off", g: "off", p: "off", b1: "off", b2: "off" },
      x: "Выпиши четыре вещи: хост, пути с типами, сервисы с портами, TLS-секрет (если есть). Это всё, что нужно перенести.",
      code: C`kubectl -n web get ingress legacy-site -o yaml
kubectl -n web describe ingress legacy-site` },
    { t: "Найди GatewayClass", on: ["gc"], st: { gw: "off", rt: "off" }, eg: { c: "off", g: "off", p: "off", b1: "off", b2: "off" },
      x: "Класс уже создан контроллером. Его имя понадобится в `gatewayClassName` — не придумывай своё.",
      code: C`kubectl get gatewayclass
# NAME    CONTROLLER                      ACCEPTED
# nginx   gateway.nginx.org/nginx-gateway-controller   True` },
    { t: "Создай Gateway: где слушать", on: ["gw", "gc"], st: { gw: "new", rt: "off" }, eg: { g: "flow", p: "off", b1: "off", b2: "off" },
      x: "Listener — это протокол, порт и (необязательно) имя хоста. Сюда же переезжает TLS: `protocol: HTTPS`, `port: 443` и `tls.certificateRefs` с секретом из Ingress.",
      code: C`cat <<EOF | kubectl -n web apply -f -
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: site-gw
spec:
>>   gatewayClassName: nginx
  listeners:
  - name: http
    protocol: HTTP
    port: 80
    hostname: shop.example.com
EOF` },
    { t: "Создай HTTPRoute: куда направлять", on: ["rt", "gw", "s1", "s2"], st: { rt: "new" }, eg: { p: "flow", b1: "flow", b2: "flow" },
      x: "`parentRefs` привязывает маршрут к Gateway. `pathType: Prefix` из Ingress становится `type: PathPrefix`.",
      code: C`cat <<EOF | kubectl -n web apply -f -
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: site-route
spec:
>>   parentRefs:
>>   - name: site-gw
  hostnames: [shop.example.com]
  rules:
  - matches:
    - path: {type: PathPrefix, value: /shop}
    backendRefs:
    - {name: shop, port: 80}
  - matches:
    - path: {type: PathPrefix, value: /blog}
    backendRefs:
    - {name: blog, port: 80}
EOF` },
    { t: "Проверь статусы и маршруты", on: ["client", "gw", "rt", "s1", "s2"], st: { gw: "ok", rt: "ok" }, eg: { c: "ok", p: "ok", b1: "ok", b2: "ok" },
      x: "У Gateway должны быть `PROGRAMMED True` и адрес, у HTTPRoute — условия `Accepted` и `ResolvedRefs`. Пока Ingress на месте, старый маршрут продолжает работать — можно сравнить ответы.",
      code: C`kubectl -n web get gateway site-gw
kubectl -n web get httproute site-route -o jsonpath='{.status.parents[0].conditions[*].type}{"\n"}'
IP=$(kubectl -n web get gateway site-gw -o jsonpath='{.status.addresses[0].value}')
curl -s -H 'Host: shop.example.com' http://$IP/shop` },
    { t: "Удали Ingress", on: ["gw", "rt", "s1", "s2", "client"], st: { ing: "off", gw: "ok", rt: "ok" }, eg: { c: "ok", p: "ok", b1: "ok", b2: "ok" },
      x: "Только после того, как новые маршруты проверены.",
      code: C`kubectl -n web delete ingress legacy-site` },
  ],
  extra: "gwMap",
  traps: [
    "Придумал имя класса вместо того, чтобы взять его из `kubectl get gatewayclass`. Gateway создаётся, но остаётся без адреса.",
    "Оставил в HTTPRoute `pathType: Prefix` из Ingress. В Gateway API поле называется `type`, значение — `PathPrefix`.",
    "Забыл `parentRefs` — маршрут ни к чему не привязан и молча не работает.",
    "Удалил Ingress до проверки нового маршрута.",
    "Создал HTTPRoute в другом namespace. По умолчанию listener принимает маршруты только из namespace самого Gateway (`allowedRoutes.namespaces.from: Same`).",
  ],
  verify: C`kubectl -n web get gateway,httproute,ingress
kubectl -n web describe httproute site-route | sed -n '/Conditions/,$p'`,
  link: ["Gateway API", K8S + "concepts/services-networking/gateway/"],
});

/* ================================================================ rollout */
R.push({
  id: "rollout", dom: "wl", title: "Rolling update и откат", sim: "rollout",
  lead: "Два числа управляют всем обновлением: `maxSurge` — сколько подов можно создать сверх нормы, `maxUnavailable` — скольких можно недосчитаться. Поменяй их и пройди обновление по тактам.",
  task: L("В namespace `apps` работает Deployment `web` (4 реплики, образ `nginx:1.25-alpine`).", "1. Настрой обновление без потери доступности: `maxSurge: 1`, `maxUnavailable: 0`.", "2. Обнови образ до `nginx:1.27-alpine` и запиши причину изменения `release 1.27`.", "3. Откати Deployment на ревизию 1."),
  steps: [
    { t: "Настрой стратегию", preset: { R: 4, S: 1, U: 0 },
      x: "С `maxUnavailable: 0` контроллер не удалит старый под, пока не станет готовым новый: доступных всегда не меньше четырёх. Изменение стратегии новую ревизию не создаёт — шаблон пода не тронут.",
      code: C`kubectl -n apps patch deploy web \
  -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'` },
    { t: "Обнови образ и запиши причину", preset: { R: 4, S: 1, U: 0 },
      x: "Нажимай «Такт» на схеме: один новый под, ожидание готовности, один старый удалён — и так четыре раза. Флаг `--record` объявлен устаревшим, причину записывает аннотация.",
      code: C`kubectl -n apps set image deploy/web web=nginx:1.27-alpine
>> kubectl -n apps annotate deploy web kubernetes.io/change-cause="release 1.27"
kubectl -n apps rollout status deploy web` },
    { t: "Посмотри историю", preset: { R: 4, S: 1, U: 0 },
      x: "Каждая ревизия — это ReplicaSet. Старый ReplicaSet не удаляется, а остаётся с нулём реплик: откат просто масштабирует его обратно.",
      code: C`kubectl -n apps rollout history deploy web
# REVISION  CHANGE-CAUSE
# 1         <none>
# 2         release 1.27
kubectl -n apps get rs -l app=web
kubectl -n apps rollout history deploy web --revision=1     # шаблон ревизии` },
    { t: "Откати на ревизию 1", preset: { R: 4, S: 1, U: 0 },
      x: "Откат — такое же обновление, только в обратную сторону и с теми же ограничениями. Ревизия 1 получает новый номер 3: в истории останутся 2 и 3.",
      code: C`>> kubectl -n apps rollout undo deploy web --to-revision=1
kubectl -n apps rollout status deploy web
kubectl -n apps rollout history deploy web
# REVISION  CHANGE-CAUSE
# 2         release 1.27
# 3         <none>` },
    { t: "Для сравнения: быстрое обновление с просадкой", preset: { R: 4, S: 0, U: 2 },
      x: "`maxSurge: 0`, `maxUnavailable: 2`: лишних подов не создаётся, зато доступных остаётся только два. Так обновляют, когда на узлах нет запаса ресурсов. Оба нуля одновременно API не примет.",
      code: C`kubectl -n apps patch deploy web \
  -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":0,"maxUnavailable":2}}}}'` },
  ],
  traps: [
    "Положился на `--record`. Флаг устарел и будет удалён; причину записывает `kubectl annotate ... kubernetes.io/change-cause`.",
    "Ждал новую ревизию после `kubectl scale` или смены стратегии. Ревизию создаёт только изменение `spec.template`.",
    "Сделал `rollout undo` без `--to-revision`, когда просили конкретную ревизию: без флага откат идёт на предыдущую.",
    "Не дождался `rollout status` и проверял, пока работали старые поды.",
    "Обновление зависло: новый под не становится Ready (образ, проба), и при `maxUnavailable: 0` контроллер дальше не идёт. Смотри `kubectl get pods` и `describe` нового пода.",
  ],
  verify: C`kubectl -n apps get deploy web -o jsonpath='{.spec.template.spec.containers[0].image} {.metadata.annotations.deployment\.kubernetes\.io/revision}{"\n"}'
# nginx:1.25-alpine 3
kubectl -n apps get deploy web -o jsonpath='{.spec.strategy.rollingUpdate}{"\n"}'`,
  link: ["Deployment", K8S + "concepts/workloads/controllers/deployment/"],
});

/* ================================================================== sched */
R.push({
  id: "sched", dom: "wl", title: "Планирование: taints, tolerations, affinity", sim: "sched",
  lead: "Планировщик сначала отсеивает узлы фильтрами, потом выбирает лучший из оставшихся. Taint отталкивает, toleration снимает запрет, affinity притягивает — это три разных механизма.",
  task: L("Узел `worker-2` выделен под пакетные задачи: на нём метка `disk=ssd` и taint `dedicated=batch:NoSchedule`.", "", "Создай в namespace `batch` Deployment `crunch` (образ `busybox:1.36`, запрос CPU `100m`), поды которого запускаются **только** на узлах с `disk=ssd`."),
  steps: [
    { t: "Под без ограничений", preset: {},
      x: "У `worker-2` и у control plane есть taints `NoSchedule` — обычный под их не переносит и попадает на `worker-1`. Пока всё логично, но задача требует обратного.",
      code: C`kubectl describe node worker-2 | grep -E 'Taints|disk='
kubectl get nodes -L disk
kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints[*].key` },
    { t: "Только toleration — мало", preset: { tol: true },
      x: "Toleration снимает запрет, но не притягивает: теперь под **может** попасть на `worker-2`, однако `worker-1` тоже подходит. Условие «только на ssd» не выполнено.",
      code: C`      tolerations:
      - key: dedicated
        operator: Equal
        value: batch
        effect: NoSchedule` },
    { t: "Только affinity — под зависнет", preset: { aff: true },
      x: "Обязательное правило оставляет единственный подходящий узел, а его taint под не переносит. Результат — `Pending` с событием `FailedScheduling`, где причины перечислены по узлам.",
      code: C`      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
            - matchExpressions:
              - {key: disk, operator: In, values: [ssd]}` },
    { t: "Оба механизма вместе", preset: { tol: true, aff: true },
      x: "Affinity отсекает узлы без `disk=ssd`, toleration пропускает через taint. Остаётся ровно `worker-2`.",
      code: C`kubectl -n batch create deploy crunch --image=busybox:1.36 --dry-run=client -o yaml -- sleep 3600000 > crunch.yaml
# в spec.template.spec добавить:
>>       affinity:
>>         nodeAffinity:
>>           requiredDuringSchedulingIgnoredDuringExecution:
>>             nodeSelectorTerms:
>>             - matchExpressions:
>>               - {key: disk, operator: In, values: [ssd]}
>>       tolerations:
>>       - {key: dedicated, operator: Equal, value: batch, effect: NoSchedule}
#       containers: … resources: {requests: {cpu: 100m}}
kubectl apply -f crunch.yaml` },
    { t: "Запрос больше свободного CPU", preset: { tol: true, aff: true, cpu: 4000 },
      x: "Фильтр ресурсов сравнивает `requests` с тем, что ещё не запрошено на узле, а не с текущей загрузкой. Узел подходит по taint и affinity, но места на нём нет.",
      code: C`kubectl describe node worker-2 | sed -n '/Allocated resources/,/Events/p'
kubectl -n batch describe pod -l app=crunch | sed -n '/Events/,$p'
#   0/3 nodes are available: ... 1 Insufficient cpu ...` },
  ],
  traps: [
    "Поставил toleration и решил, что под закреплён за узлом. Toleration только разрешает.",
    "Использовал `nodeSelector`, когда условие требует affinity (или наоборот). Читай формулировку: проверяют конкретное поле.",
    "Перепутал `required…` и `preferred…`: предпочтительное правило не гарантирует узел.",
    "Задал `nodeName`. Поле обходит планировщик целиком, включая taints `NoSchedule`. Если ресурсов на узле не хватит, под не будет ждать, а завершится с ошибкой `OutOfcpu` или `OutOfmemory`.",
    "Эффекты taint: `NoSchedule` — не планировать новые, `PreferNoSchedule` — избегать, `NoExecute` — ещё и выселить работающие без toleration.",
  ],
  verify: C`kubectl -n batch get pods -l app=crunch -o wide                   # NODE: worker-2
kubectl -n batch get deploy crunch -o jsonpath='{.spec.template.spec.tolerations}{"\n"}'`,
  link: ["Taints и tolerations", K8S + "concepts/scheduling-eviction/taint-and-toleration/"],
});

/* ================================================================ storage */
R.push({
  id: "storage", dom: "st", title: "PV и PVC: почему заявка не привязывается", sim: "pv",
  lead: "Привязка — это сравнение трёх полей. Поменяй параметры заявки и посмотри, при каких она находит том, а при каких остаётся в Pending.",
  task: L("В namespace `data` под `db` не запускается: PVC `data` в состоянии `Pending`. Для него подготовлен том `pv-data`.", "", "Добейся, чтобы PVC привязался к `pv-data`, а под перешёл в `Running`. Том изменять нельзя."),
  steps: [
    { t: "Сравни заявку с томом", preset: { cls: "fast", mode: "RWX", size: 5 },
      x: "Под ждёт заявку, заявка ждёт том. Выведи оба объекта рядом и сравни три поля: класс, режим доступа, размер. На схеме несовпавшие поля отмечены красным.",
      code: C`kubectl -n data describe pod db | sed -n '/Events/,$p'
#   pod has unbound immediate PersistentVolumeClaims
kubectl get pv pv-data
# NAME      CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      STORAGECLASS
# pv-data   1Gi        RWO            Retain           Available   manual
kubectl -n data get pvc data
# NAME   STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS
# data   Pending                                      fast` },
    { t: "Сохрани под и удали заявку", preset: { cls: "fast", mode: "RWX", size: 5 },
      x: "Спецификация PVC неизменяема: класс и режим доступа через `edit` не поменять. Заявку придётся создать заново, а пока она занята подом — удалить нельзя. Поэтому сначала сохрани манифест пода.",
      code: C`kubectl -n data get pod db -o yaml > db.yaml
kubectl -n data delete pod db --now
kubectl -n data delete pvc data` },
    { t: "Создай заявку, совпадающую с томом", preset: { cls: "manual", mode: "RWO", size: 1 },
      x: "Класс и режим доступа должны совпасть точно, размер — быть не больше размера тома. Заявка на 500Mi тоже привяжется и получит весь том целиком.",
      code: C`cat <<EOF | kubectl -n data apply -f -
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: data
spec:
>>   storageClassName: manual
>>   accessModes: [ReadWriteOnce]
  resources:
    requests:
>>       storage: 1Gi
EOF
kubectl -n data get pvc data          # Bound, VOLUME pv-data` },
    { t: "Верни под", preset: { cls: "manual", mode: "RWO", size: 1 },
      x: "Под ссылается на заявку по имени, поэтому манифест менять не нужно.",
      code: C`kubectl apply -f db.yaml
kubectl -n data get pod db -w` },
    { t: "Ловушка: класс не указан", preset: { cls: "none", mode: "RWO", size: 1 },
      x: "Если `storageClassName` в заявке опущен, подставится класс по умолчанию — и вместо привязки к `pv-data` динамически создастся новый том. Чтобы привязаться к тому без класса, пишут `storageClassName: \"\"`.",
      code: C`kubectl get sc
# NAME                 PROVISIONER             VOLUMEBINDINGMODE
# standard (default)   rancher.io/local-path   WaitForFirstConsumer` },
    { t: "После удаления заявки: Released", preset: { cls: "manual", mode: "RWO", size: 1, released: true },
      x: "У тома политика `Retain`: после удаления PVC он не освобождается, а переходит в `Released` и помнит прежнюю заявку в `spec.claimRef`. Новая заявка к нему не привяжется, пока ссылку не убрать.",
      code: C`kubectl get pv pv-data                 # STATUS Released
>> kubectl patch pv pv-data --type json -p '[{"op":"remove","path":"/spec/claimRef"}]'
kubectl get pv pv-data                 # STATUS Available` },
  ],
  traps: [
    "Пытался изменить PVC через `kubectl edit`. Менять можно только размер (и то, если класс разрешает расширение) — остальное требует пересоздания.",
    "Удалил PVC, не удалив под: заявка зависла в `Terminating` из-за защиты `pvc-protection`.",
    "Опустил `storageClassName` и получил динамический том вместо подготовленного.",
    "Запросил `ReadWriteMany` у тома `ReadWriteOnce`. Режим должен входить в список режимов тома.",
    "Принял `Pending` у заявки с классом `WaitForFirstConsumer` за ошибку. Такая заявка привязывается только при появлении пода.",
  ],
  verify: C`kubectl -n data get pvc data -o jsonpath='{.status.phase} {.spec.volumeName} {.status.capacity.storage}{"\n"}'   # Bound pv-data 1Gi
kubectl -n data get pod db -o jsonpath='{.status.phase}{"\n"}'                                                   # Running`,
  link: ["Persistent Volumes", K8S + "concepts/storage/persistent-volumes/"],
});
