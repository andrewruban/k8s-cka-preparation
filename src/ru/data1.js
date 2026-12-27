const L = (...a) => a.join("\n");
const C = String.raw;

/* ============================================================ карта кластера */
R.push({
  id: "map", dom: "", title: "Карта кластера: путь одного Deployment",
  lead: "Почти любое задание экзамена — это одно из звеньев этой цепочки. Если видеть, кто кому передаёт работу, симптом сам указывает на сломанный компонент.",
  task: "Что происходит между `kubectl create deployment web --image=nginx --replicas=2` и ответом пода на запрос? Пройди пять шагов и запомни, какой симптом даёт отказ каждого звена.",
  scene: { w: 680, h: 400, alt: "Компоненты control plane и рабочего узла",
    groups: [{ x: 122, y: 10, w: 548, h: 150, label: "control plane" }, { x: 122, y: 185, w: 548, h: 205, label: "рабочий узел" }],
    nodes: [
      { id: "kubectl", x: 8, y: 58, w: 96, h: 46, t: "kubectl", s: "ты" },
      { id: "api", x: 140, y: 55, w: 140, h: 50, t: "kube-apiserver", s: ":6443" },
      { id: "etcd", x: 330, y: 28, w: 110, h: 46, t: "etcd", s: ":2379" },
      { id: "kcm", x: 330, y: 98, w: 170, h: 46, t: "controller-manager", s: "Deployment → RS → Pod" },
      { id: "sched", x: 525, y: 60, w: 132, h: 46, t: "kube-scheduler", s: "выбирает узел" },
      { id: "kubelet", x: 140, y: 225, w: 130, h: 46, t: "kubelet", s: "служба systemd" },
      { id: "cri", x: 310, y: 225, w: 120, h: 46, t: "containerd", s: "CRI" },
      { id: "cni", x: 470, y: 225, w: 120, h: 46, t: "CNI", s: "сеть пода" },
      { id: "pod", x: 310, y: 318, w: 120, h: 50, t: "Pod", s: "10.244.1.5" },
      { id: "proxy", x: 470, y: 320, w: 150, h: 46, t: "kube-proxy", s: "правила Service" },
    ],
    edges: [
      { id: "e1", a: "kubectl", b: "api" }, { id: "e2", a: "api", b: "etcd" }, { id: "e3", a: "kcm", b: "api" }, { id: "e4", a: "sched", b: "api" },
      { id: "e5", a: "kubelet", b: "api" }, { id: "e6", a: "kubelet", b: "cri" }, { id: "e7", a: "cri", b: "pod" }, { id: "e8", a: "cni", b: "pod" }, { id: "e9", a: "proxy", b: "api", dash: 1 },
    ] },
  steps: [
    { t: "API-сервер принимает объект и пишет его в etcd", on: ["kubectl", "api", "etcd"], eg: { e1: "flow", e2: "flow" },
      x: L("Запрос проходит аутентификацию, авторизацию (RBAC) и admission-контроллеры (квоты, LimitRange, Pod Security). Только после этого объект Deployment попадает в etcd.",
        "**Если сломано:** `kubectl` отвечает `connection refused` или зависает. API-сервер и etcd — статические поды, смотреть их нужно на узле через `crictl`."),
      code: C`kubectl create deployment web --image=nginx:1.27-alpine --replicas=2
kubectl get deploy web          # объект уже есть, подов ещё нет` },
    { t: "Controller-manager создаёт ReplicaSet и поды", on: ["kcm", "api"], eg: { e3: "flow" },
      x: L("Контроллер Deployment видит новый объект и создаёт ReplicaSet, контроллер ReplicaSet — два пода. Поды пока без узла: `spec.nodeName` пуст, статус `Pending`.",
        "**Если сломано:** Deployment есть, а ReplicaSet и подов нет вообще. Масштабирование тоже не работает."),
      code: C`kubectl get deploy,rs,pods -l app=web
kubectl -n kube-system get pods | grep controller-manager` },
    { t: "Планировщик выбирает узел", on: ["sched", "api"], eg: { e4: "flow" },
      x: L("Планировщик отфильтровывает узлы (taints, affinity, свободные ресурсы, привязка томов), оценивает оставшиеся и записывает имя узла в под.",
        "**Если сломано:** поды висят в `Pending`, и в `describe pod` нет ни одного события. Если событие `FailedScheduling` есть — планировщик работает, просто не нашёл узел."),
      code: C`kubectl get pods -o wide                      # колонка NODE пуста
kubectl describe pod <под> | sed -n '/Events/,$p'` },
    { t: "kubelet запускает контейнеры", on: ["kubelet", "cri", "cni", "pod"], eg: { e5: "flow", e6: "flow", e7: "flow", e8: "flow" },
      x: L("kubelet на выбранном узле видит «свой» под, просит containerd скачать образ и запустить контейнеры; CNI-плагин выдаёт поду IP и подключает его к сети.",
        "**Если сломано:** узел `NotReady` (kubelet или containerd), `ImagePullBackOff` (образ), `CreateContainerConfigError` (нет ConfigMap или Secret), `ContainerCreating` надолго (CNI, тома)."),
      code: C`kubectl get nodes
kubectl describe pod <под> | sed -n '/Events/,$p'
# на узле:
systemctl status kubelet containerd
crictl ps -a` },
    { t: "Под становится Ready и попадает в Service", on: ["pod", "proxy", "kubelet"], eg: { e9: "flow" }, st: { pod: "ok" },
      x: L("kubelet выполняет пробы и сообщает статус. Готовый под попадает в EndpointSlice сервиса, а kube-proxy на каждом узле превращает ClusterIP в адрес пода.",
        "**Если сломано:** под `Running`, но `0/1` (readiness); сервис без адресов (селектор); новый сервис недоступен при живых старых (kube-proxy)."),
      code: C`kubectl expose deploy web --port=80
kubectl get endpointslices -l kubernetes.io/service-name=web
kubectl -n kube-system get pods -l k8s-app=kube-proxy` },
  ],
  traps: [
    "Deployment без ReplicaSet — это controller-manager. Под `Pending` без событий — планировщик. Не путай их с нехваткой ресурсов: там событие `FailedScheduling` есть.",
    "Компоненты control plane — не службы systemd, а статические поды. `systemctl restart kube-apiserver` не существует.",
    "kubelet и containerd — наоборот, службы: их состояние смотрят `systemctl` и `journalctl`, а не `kubectl logs`.",
  ],
  verify: C`kubectl get nodes
kubectl -n kube-system get pods -o wide
kubectl get --raw='/readyz?verbose' | tail -3`,
  link: ["Компоненты Kubernetes", K8S + "concepts/overview/components/"],
});

/* ================================================================== узел */
R.push({
  id: "node", dom: "ts", title: "Узел NotReady",
  lead: "Самое частое задание домена. Узел перестаёт отчитываться, когда рвётся одно из звеньев: systemd → kubelet → containerd или kubelet → API.",
  task: L("Узел `node-1` находится в состоянии `NotReady`. Найди причину и верни узел в работу. Исправление должно сохраниться после перезагрузки.", "", "Подключение: `ssh node-1`."),
  scene: { w: 680, h: 320, alt: "Узел: systemd, kubelet, containerd и файлы конфигурации",
    groups: [{ x: 8, y: 10, w: 190, h: 110, label: "control plane" }, { x: 222, y: 10, w: 450, h: 300, label: "узел node-1" }],
    nodes: [
      { id: "api", x: 24, y: 48, w: 158, h: 50, t: "kube-apiserver", s: ":6443" },
      { id: "systemd", x: 240, y: 40, w: 150, h: 36, t: "systemd" },
      { id: "kubelet", x: 240, y: 122, w: 150, h: 50, t: "kubelet", s: "kubelet.service" },
      { id: "cri", x: 240, y: 232, w: 150, h: 50, t: "containerd", s: "containerd.service" },
      { id: "f1", x: 446, y: 40, w: 212, h: 46, t: "config.yaml", s: "/var/lib/kubelet/", k: "file" },
      { id: "f2", x: 446, y: 100, w: 212, h: 46, t: "kubeadm-flags.env", s: "/var/lib/kubelet/", k: "file" },
      { id: "f3", x: 446, y: 160, w: 212, h: 46, t: "kubelet.conf", s: "/etc/kubernetes/", k: "file" },
      { id: "pods", x: 446, y: 235, w: 212, h: 44, t: "контейнеры подов", s: "crictl ps" },
    ],
    edges: [
      { id: "s", a: "systemd", b: "kubelet", t: "запускает", dy: 4 }, { id: "h", a: "kubelet", b: "api", t: "статус узла" }, { id: "c", a: "kubelet", b: "cri", t: "CRI", dy: 4 },
      { id: "p", a: "cri", b: "pods" }, { id: "a1", a: "f1", b: "kubelet", dash: 1 }, { id: "a2", a: "f2", b: "kubelet", dash: 1 }, { id: "a3", a: "f3", b: "kubelet", dash: 1 },
    ] },
  steps: [
    { t: "Посмотри, что говорит API", on: ["api", "kubelet"], eg: { h: "bad" },
      x: L("`NotReady` значит, что kubelet перестал присылать статус или сам сообщил о проблеме. Раздел Conditions подскажет, какой из двух случаев перед тобой:",
        "- `Kubelet stopped posting node status` — kubelet не работает или не достаёт до API;", "- `container runtime is down` — kubelet жив, не отвечает containerd."),
      code: C`kubectl get nodes
kubectl describe node node-1 | sed -n '/Conditions/,/Addresses/p'` },
    { t: "Зайди на узел и проверь службу kubelet", on: ["systemd", "kubelet"], eg: { s: "flow" },
      x: L("Три возможных ответа `systemctl status` сразу сужают поиск:", "- `inactive (dead)` — службу остановили; смотри ещё `disabled`;", "- `activating (auto-restart)` — kubelet падает при старте: ошибка в его файлах;", "- `active (running)` — kubelet работает, проблема в связи с API или в containerd."),
      code: C`ssh node-1
sudo -i
systemctl status kubelet --no-pager` },
    { t: "Прочитай журнал: он называет файл", on: ["kubelet", "f1", "f2", "f3"],
      x: "kubelet пишет в журнал конкретную причину — имя файла, флаг или адрес. Читай последние строки, а не весь журнал.",
      code: C`journalctl -u kubelet --no-pager | tail -30
# примеры того, что там бывает:
#   failed to load kubelet config file ... /var/lib/kubelet/config.yaml
#   unable to load client CA file /etc/kubernetes/pki/ca-root.crt: no such file
#   dial tcp 172.18.0.2:6433: connect: connection refused
#   unknown flag: --container-runtime-endpointt` },
    { t: "Исправь найденное", on: ["f1", "f2", "f3", "cri"],
      x: "Правится ровно то, что назвал журнал. Сравнить файл с эталоном можно на соседнем исправном узле. Варианты поломок — в блоке ниже.",
      code: C`vim /var/lib/kubelet/config.yaml          # конфигурация kubelet
vim /var/lib/kubelet/kubeadm-flags.env    # флаги запуска
vim /etc/kubernetes/kubelet.conf          # адрес API и сертификат
systemctl status containerd               # среда выполнения` },
    { t: "Запусти службу так, чтобы она пережила перезагрузку", on: ["systemd", "kubelet", "api"], st: { kubelet: "ok" }, eg: { s: "ok", h: "ok" },
      x: "`enable --now` и запускает службу, и возвращает её в автозапуск. После правки unit-файла или drop-in сначала нужен `daemon-reload`. В конце вернись на исходный хост.",
      code: C`systemctl daemon-reload
>> systemctl enable --now kubelet
systemctl is-active kubelet; systemctl is-enabled kubelet
exit; exit
kubectl get nodes -w` },
  ],
  traps: [
    "Исправил файл, но не перезапустил kubelet. Свою конфигурацию kubelet читает только при старте.",
    "Сделал `systemctl start` без `enable` — служба не переживёт перезагрузку.",
    "Остался на узле после задания. Следующая задача начинается с исходного хоста: выйди через `exit`.",
    "Искал причину в `kubectl logs`. kubelet — служба systemd, его журнал — `journalctl -u kubelet`.",
  ],
  verify: C`kubectl get node node-1 -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}{"\n"}'   # True
ssh node-1 'systemctl is-enabled kubelet; systemctl is-active kubelet'                       # enabled, active`,
  link: ["Отладка кластера", K8S + "tasks/debug/debug-cluster/"],
});

/* ========================================================= control plane */
R.push({
  id: "cplane", dom: "ts", title: "Сломан компонент control plane",
  lead: "Компоненты control plane — статические поды: kubelet читает их манифесты из каталога на узле. Чинить их нужно правкой файла, а искать причину — без kubectl.",
  task: L("После правки конфигурации кластер перестал отвечать: `kubectl get nodes` возвращает `connection refused`. Восстанови работу control plane на узле `cp-1`.", "", "Подключение: `ssh cp-1`."),
  scene: { w: 680, h: 372, alt: "Статические поды control plane и kubelet",
    groups: [{ x: 122, y: 10, w: 550, h: 352, label: "узел cp-1" }],
    nodes: [
      { id: "kubectl", x: 8, y: 42, w: 100, h: 46, t: "kubectl", s: "с хоста" },
      { id: "api", x: 290, y: 40, w: 160, h: 50, t: "kube-apiserver", s: "статический под" },
      { id: "etcd", x: 510, y: 40, w: 148, h: 50, t: "etcd", s: "статический под" },
      { id: "sched", x: 290, y: 140, w: 160, h: 50, t: "kube-scheduler", s: "статический под" },
      { id: "kcm", x: 480, y: 140, w: 178, h: 50, t: "controller-manager", s: "статический под" },
      { id: "kubelet", x: 140, y: 250, w: 116, h: 50, t: "kubelet", s: "systemd" },
      { id: "man", x: 290, y: 240, w: 250, h: 46, t: "/etc/kubernetes/manifests/", s: "staticPodPath: 4 манифеста", k: "file" },
      { id: "pki", x: 290, y: 302, w: 250, h: 46, t: "/etc/kubernetes/pki, *.conf", s: "сертификаты и kubeconfig", k: "file" },
    ],
    edges: [
      { id: "k", a: "kubectl", b: "api" }, { id: "ae", a: "api", b: "etcd", t: ":2379" }, { id: "sa", a: "sched", b: "api" }, { id: "ka", a: "kcm", b: "api" },
      { id: "km", a: "kubelet", b: "man", t: "читает" },
    ] },
  steps: [
    { t: "Симптом: API недоступен", on: ["kubectl", "api"], st: { api: "bad" }, eg: { k: "bad" },
      x: "`connection refused` на порту 6443 означает, что процесс kube-apiserver не слушает порт. `kubectl` дальше бесполезен — работай на узле.",
      code: C`kubectl get nodes
# The connection to the server cp-1:6443 was refused
ssh cp-1; sudo -i` },
    { t: "Найди контейнер и его состояние", on: ["api", "kubelet"], st: { api: "bad" },
      x: L("`crictl ps -a` показывает и работающие, и упавшие контейнеры. Два случая:", "- контейнер есть и перезапускается — читай его лог;", "- контейнера нет совсем — kubelet не смог разобрать манифест (ошибка YAML): смотри `journalctl -u kubelet`."),
      code: C`crictl ps -a | grep kube-apiserver
# 3f1c...  Exited  kube-apiserver  12  ...` },
    { t: "Прочитай лог контейнера", on: ["api", "etcd"], st: { api: "bad" }, eg: { ae: "bad" },
      x: "Лог называет причину прямо. Здесь API-сервер стучится в etcd не на тот порт.",
      code: C`crictl logs $(crictl ps -a --name kube-apiserver -q | head -1) 2>&1 | tail -5
#   dial tcp 127.0.0.1:2377: connect: connection refused
# если crictl недоступен — файлы логов:
ls /var/log/pods/kube-system_kube-apiserver-*/kube-apiserver/` },
    { t: "Сверь манифест с действительностью", on: ["man", "api", "etcd"], st: { man: "warn" },
      x: "Правильное значение почти всегда можно взять из соседнего манифеста: адрес etcd — из `etcd.yaml`, пути сертификатов — из каталога `pki`.",
      code: C`grep -n etcd-servers /etc/kubernetes/manifests/kube-apiserver.yaml
>> #   - --etcd-servers=https://127.0.0.1:2377
grep -n listen-client-urls /etc/kubernetes/manifests/etcd.yaml
#   - --listen-client-urls=https://127.0.0.1:2379,https://172.18.0.2:2379` },
    { t: "Исправь файл — kubelet сделает остальное", on: ["man", "kubelet", "api"], st: { man: "ok", api: "new" }, eg: { km: "flow" },
      x: "kubelet следит за каталогом и сам пересоздаёт под при изменении файла. Перезапускать ничего не нужно, но подождать до минуты придётся. Перед правкой сделай копию манифеста — только не в том же каталоге, иначе kubelet прочитает и её.",
      code: C`cp /etc/kubernetes/manifests/kube-apiserver.yaml /root/kube-apiserver.yaml.bak
sed -i 's#127.0.0.1:2377#127.0.0.1:2379#' /etc/kubernetes/manifests/kube-apiserver.yaml
watch crictl ps --name kube-apiserver` },
    { t: "Проверь", on: ["kubectl", "api", "etcd"], st: { api: "ok" }, eg: { k: "ok", ae: "ok" },
      x: "Если под не появился за минуту-две: `systemctl restart kubelet` и ещё раз `journalctl -u kubelet`.",
      code: C`exit; exit
kubectl get nodes
kubectl -n kube-system get pods` },
  ],
  traps: [
    "Ждал мгновенного результата. kubelet пересоздаёт статический под за 20–60 секунд.",
    "Исправил причину, а компонент всё равно не стартует: после нескольких падений kubelet делает паузу до 5 минут. `systemctl restart kubelet` сбрасывает её.",
    "Оставил резервную копию манифеста в `/etc/kubernetes/manifests`. kubelet запускает всё, что лежит в каталоге, включая `*.bak`; пропускает только файлы, имя которых начинается с точки.",
    "Пытался удалить сломанный под через `kubectl delete`. Статический под пересоздаётся из файла — править нужно файл.",
    "Перезапускал kubelet после правки манифеста, но забыл перезапустить после правки `config.yaml`. Правило обратное: манифесты подхватываются сами, конфигурация kubelet — нет.",
  ],
  verify: C`kubectl get --raw=/readyz                       # ok
kubectl -n kube-system get pods -l tier=control-plane
kubectl run check --image=registry.k8s.io/pause:3.10 --restart=Never && kubectl get pod check -o wide`,
  link: ["Статические поды", K8S + "tasks/configure-pod-container/static-pod/"],
});

/* ================================================================= сервис */
R.push({
  id: "service", dom: "ts", title: "Сервис не отвечает",
  lead: "Запрос к сервису проходит пять звеньев. Три пробных запроса из пода-клиента показывают, на каком из них он теряется.",
  task: "В namespace `shop` приложение `web` работает, но запросы на `http://web.shop.svc.cluster.local` не доходят. Найди и устрани причину. Deployment изменять нельзя.",
  scene: { w: 680, h: 320, alt: "Путь запроса: клиент, CoreDNS, Service, EndpointSlice, Pod",
    nodes: [
      { id: "client", x: 8, y: 126, w: 104, h: 50, t: "client", s: "под-клиент" },
      { id: "dns", x: 150, y: 20, w: 140, h: 50, t: "CoreDNS", s: "имя → ClusterIP" },
      { id: "svc", x: 170, y: 120, w: 180, h: 64, t: "Service web", s: "selector: app=web\nport 80 → targetPort 8080" },
      { id: "eps", x: 400, y: 20, w: 160, h: 50, t: "EndpointSlice", s: "10.244.1.5:8080" },
      { id: "pod", x: 520, y: 120, w: 152, h: 64, t: "Pod web-7c9", s: "метка app=web\n:8080, Ready" },
      { id: "proxy", x: 170, y: 250, w: 180, h: 50, t: "kube-proxy", s: "ClusterIP → IP пода" },
      { id: "np", x: 520, y: 250, w: 152, h: 50, t: "NetworkPolicy", s: "фильтр у пода" },
    ],
    edges: [
      { id: "d", a: "client", b: "dns", t: "1. имя" }, { id: "c", a: "client", b: "svc", t: "2." }, { id: "p", a: "svc", b: "pod", t: "3. :8080" },
      { id: "se", a: "svc", b: "eps", t: "selector", dash: 1 }, { id: "ep", a: "eps", b: "pod", dash: 1 }, { id: "ps", a: "proxy", b: "svc", t: "правила", dash: 1 }, { id: "n", a: "np", b: "pod", dash: 1 },
    ] },
  steps: [
    { t: "Три запроса, которые локализуют проблему", on: ["client", "dns", "svc", "pod"],
      x: L("Запусти временный под и обратись к приложению тремя способами. Сравни результаты:", "- имя не резолвится, а по ClusterIP работает → **DNS**;", "- по ClusterIP не работает, по IP пода работает → **селектор, targetPort или kube-proxy**;", "- по IP пода не работает → **само приложение или NetworkPolicy**.", "Обрати внимание на тип ошибки: `Connection refused` приходит сразу, таймаут — признак отброшенных пакетов."),
      code: C`kubectl -n shop get svc web -o wide; kubectl -n shop get pods -o wide
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- sh
  wget -qO- -T 3 http://web                 # по имени
  wget -qO- -T 3 http://10.96.120.7         # по ClusterIP
  wget -qO- -T 3 http://10.244.1.5:8080     # по IP пода` },
    { t: "Есть ли у сервиса адреса", on: ["svc", "eps", "pod"], eg: { se: "flow", ep: "flow" },
      x: "EndpointSlice — список готовых подов, подошедших под селектор. Пусто — значит, селектор не совпал с метками или поды не Ready.",
      code: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS     ENDPOINTS
>> # web-x7k2p   IPv4          <unset>   <unset>` },
    { t: "Сравни селектор с метками подов", on: ["svc", "pod"], st: { svc: "warn" }, eg: { se: "bad" },
      x: "Селектор должен совпасть с метками **пода** (из `spec.template.metadata.labels` у Deployment), а не с метками самого Deployment.",
      code: C`kubectl -n shop get svc web -o jsonpath='{.spec.selector}{"\n"}'
>> # {"app":"web-v1"}
kubectl -n shop get pods --show-labels
# web-7c9...  1/1  Running  app=web,pod-template-hash=7c9
kubectl -n shop patch svc web -p '{"spec":{"selector":{"app":"web"}}}'` },
    { t: "Сравни targetPort с портом контейнера", on: ["svc", "pod", "eps"], st: { svc: "warn" }, eg: { p: "bad" }, sub: { eps: "10.244.1.5:8000" },
      x: "Адреса появились, но ответа нет — значит, сервис шлёт трафик не на тот порт. `targetPort` должен равняться порту, который слушает процесс в контейнере.",
      code: C`kubectl -n shop get svc web -o jsonpath='{.spec.ports}{"\n"}'
>> # [{"port":80,"targetPort":8000}]
kubectl -n shop get pod -l app=web -o jsonpath='{.items[0].spec.containers[0].ports}{"\n"}'
# [{"containerPort":8080}]
kubectl -n shop patch svc web --type=json -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'` },
    { t: "Проверь результат тем же запросом", on: ["client", "svc", "pod", "eps"], st: { svc: "ok", pod: "ok" }, eg: { c: "ok", p: "ok" },
      x: "Повтори запрос по имени сервиса. Если по-прежнему тишина — в блоке ниже остальные звенья: NetworkPolicy, kube-proxy, CoreDNS.",
      code: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  ],
  traps: [
    "Смотрел метки Deployment вместо меток подов. Селектор сервиса сравнивается с `spec.template.metadata.labels`.",
    "Изменил порт сервиса вместо `targetPort`. `port` — то, куда стучится клиент, `targetPort` — то, что слушает контейнер.",
    "Проверял с узла или со своей машины. Имя `web` резолвится только внутри кластера и только из того же namespace; из другого нужен `web.shop`.",
    "Использовал `kubectl get endpoints`. Команда работает, но API Endpoints объявлен устаревшим с v1.33 — привыкай к `endpointslices`.",
  ],
  verify: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web     # адреса с портом 8080
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web.shop.svc.cluster.local`,
  link: ["Отладка сервисов", K8S + "tasks/debug/debug-application/debug-service/"],
});

/* ========================================================== состояния пода */
R.push({
  id: "podstate", dom: "ts", title: "Под не запускается: что означает статус",
  lead: "Статус пода — это название этапа, на котором он застрял. Этапов шесть, и у каждого своя первая команда.",
  task: L("В namespace `apps` Deployment `api` не может поднять ни одной реплики. Добейся двух готовых реплик:", "- образ — `busybox:1.36`;", "- переменная `APP_MODE` приходит из ConfigMap `app-config`;", "- сам ConfigMap изменять нельзя."),
  scene: { w: 680, h: 236, alt: "Этапы запуска пода и статусы",
    nodes: [
      { id: "api", x: 8, y: 92, w: 86, h: 54, t: "API", s: "под создан" },
      { id: "sch", x: 106, y: 92, w: 120, h: 54, t: "Планировщик", s: "выбор узла" },
      { id: "img", x: 238, y: 92, w: 92, h: 54, t: "Образ", s: "загрузка" },
      { id: "cfg", x: 342, y: 92, w: 124, h: 54, t: "Конфигурация", s: "env, тома" },
      { id: "run", x: 478, y: 92, w: 86, h: 54, t: "Запуск", s: "процесс" },
      { id: "rdy", x: 576, y: 92, w: 96, h: 54, t: "Пробы", s: "Ready" },
      { id: "x1", x: 104, y: 186, w: 142, h: 34, t: "Pending", k: "tag" },
      { id: "x2", x: 216, y: 16, w: 156, h: 34, t: "ImagePullBackOff", k: "tag" },
      { id: "x3", x: 290, y: 186, w: 240, h: 34, t: "CreateContainerConfigError", k: "tag" },
      { id: "x4", x: 446, y: 16, w: 166, h: 34, t: "CrashLoopBackOff", k: "tag" },
      { id: "x5", x: 562, y: 186, w: 110, h: 34, t: "Running 0/1", k: "tag" },
    ],
    edges: [
      { id: "a", a: "api", b: "sch" }, { id: "b", a: "sch", b: "img" }, { id: "c", a: "img", b: "cfg" }, { id: "d", a: "cfg", b: "run" }, { id: "e", a: "run", b: "rdy" },
      { id: "t1", a: "x1", b: "sch", dash: 1 }, { id: "t2", a: "x2", b: "img", dash: 1 }, { id: "t3", a: "x3", b: "cfg", dash: 1 }, { id: "t4", a: "x4", b: "run", dash: 1 }, { id: "t5", a: "x5", b: "rdy", dash: 1 },
    ] },
  steps: [
    { t: "Посмотри статус — он называет этап", on: ["img", "x2"], st: { x2: "bad" }, eg: { a: "ok", b: "ok", t2: "bad" },
      x: "`ImagePullBackOff`: под уже на узле, но kubelet не смог скачать образ. Точную причину даёт событие в `describe pod`.",
      code: C`kubectl -n apps get pods
# api-5d8f...   0/1   ImagePullBackOff   0   40s
kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Failed to pull image "busybox:1.36.99": ... not found` },
    { t: "Исправь образ", on: ["img"], st: { img: "ok" }, eg: { a: "ok", b: "ok" },
      x: "Имя контейнера для `set image` смотри в `kubectl get deploy -o wide` (колонка CONTAINERS).",
      code: C`kubectl -n apps get deploy api -o wide
kubectl -n apps set image deploy/api api=busybox:1.36` },
    { t: "Статус сменился — значит, этап пройден", on: ["cfg", "x3"], st: { img: "ok", x3: "bad" }, eg: { a: "ok", b: "ok", c: "ok", t3: "bad" },
      x: "Теперь `CreateContainerConfigError`: образ скачан, но kubelet не может собрать конфигурацию контейнера. Это всегда отсутствующий ConfigMap, Secret или ключ в них.",
      code: C`kubectl -n apps get pods
# api-7b6c...   0/1   CreateContainerConfigError   0   15s
kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Error: couldn't find key APP_MODE in ConfigMap apps/app-config` },
    { t: "Сверь ссылку с содержимым ConfigMap", on: ["cfg"], st: { img: "ok", cfg: "warn" }, eg: { a: "ok", b: "ok", c: "ok" },
      x: "ConfigMap менять нельзя — значит, правится ссылка в Deployment. Ключ в ConfigMap называется `mode`.",
      code: C`kubectl -n apps get cm app-config -o jsonpath='{.data}{"\n"}'
# {"mode":"production"}
kubectl -n apps edit deploy api
#        env:
#        - name: APP_MODE
#          valueFrom:
#            configMapKeyRef:
#              name: app-config
>> #              key: mode            # было: APP_MODE` },
    { t: "Дождись готовности и проверь значение", on: ["run", "rdy"], st: { img: "ok", cfg: "ok", run: "ok", rdy: "ok" }, eg: { a: "ok", b: "ok", c: "ok", d: "ok", e: "ok" },
      x: "`rollout status` завершится, когда обе реплики пройдут все этапы.",
      code: C`kubectl -n apps rollout status deploy api
kubectl -n apps exec deploy/api -- printenv APP_MODE      # production` },
  ],
  traps: [
    "Исправил первую ошибку и ушёл. В таких заданиях ошибок обычно две, и вторая видна только после устранения первой.",
    "Искал причину `OOMKilled` в логах. Процесс убивает ядро — он ничего не успевает написать; причина видна в `describe pod`, раздел Last State.",
    "Смотрел `kubectl logs` без `--previous` у перезапускающегося контейнера и видел пустой лог нового экземпляра.",
    "Изменил ConfigMap, хотя условие это запрещало. Читай ограничения: правится тот объект, который разрешён.",
  ],
  verify: C`kubectl -n apps get deploy api                    # READY 2/2
kubectl -n apps get pods -l app=api -o jsonpath='{.items[*].status.containerStatuses[*].restartCount}{"\n"}'`,
  link: ["Отладка подов", K8S + "tasks/debug/debug-application/debug-pods/"],
});
