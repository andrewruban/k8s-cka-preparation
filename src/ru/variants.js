/* Варианты поломок в едином формате: why — причина одной фразой; see — что видишь;
   find — как находим причину; fix — как исправляем; check — как проверяем. */
const RV = id => R.find(r => r.id === id);

/* ------------------------------------------------------------------ узел */
RV("node").variants = { title: "Пять поломок: ошибка, поиск, исправление", items: [
  { id: "v1", label: "kubelet остановлен", st: { kubelet: "bad" }, eg: { s: "bad", h: "bad" },
    why: "Службу остановили и убрали из автозапуска. kubelet не работает — узел перестал присылать статус.",
    see: C`kubectl get nodes
# NAME     STATUS     ROLES           AGE   VERSION
# cp-1     Ready      control-plane   30d   v1.37.0
# node-1   NotReady   <none>          30d   v1.37.0
kubectl describe node node-1 | grep -A5 Conditions
>> #   Ready   Unknown   ...   NodeStatusUnknown   Kubelet stopped posting node status.`,
    find: C`ssh node-1; sudo -i
systemctl status kubelet --no-pager
# ○ kubelet.service - kubelet: The Kubernetes Node Agent
>> #      Loaded: loaded (/usr/lib/systemd/system/kubelet.service; disabled; ...)
>> #      Active: inactive (dead)`,
    fix: C`systemctl enable --now kubelet`,
    check: C`systemctl is-active kubelet; systemctl is-enabled kubelet
# active
# enabled
exit; exit
kubectl get node node-1          # Ready в течение минуты` },
  { id: "v2", label: "ошибка в config.yaml", st: { f1: "bad", kubelet: "bad" }, eg: { a1: "bad", h: "bad" },
    why: "В конфигурации kubelet указан несуществующий файл. Служба стартует, падает и перезапускается по кругу.",
    see: C`systemctl status kubelet --no-pager
>> #      Active: activating (auto-restart) (Result: exit-code)
#     Process: 4121 ExecStart=/usr/bin/kubelet ... (code=exited, status=1/FAILURE)`,
    find: C`journalctl -u kubelet --no-pager | tail -3
>> # ... "command failed" err="failed to construct kubelet dependencies: unable to load client CA file
>> #     /etc/kubernetes/pki/ca-root.crt: open /etc/kubernetes/pki/ca-root.crt: no such file or directory"
grep -n clientCAFile /var/lib/kubelet/config.yaml
# 8:    clientCAFile: /etc/kubernetes/pki/ca-root.crt
ls /etc/kubernetes/pki/
# ca.crt`,
    fix: C`sed -i 's#/etc/kubernetes/pki/ca-root.crt#/etc/kubernetes/pki/ca.crt#' /var/lib/kubelet/config.yaml
systemctl restart kubelet`,
    check: C`systemctl is-active kubelet       # active
journalctl -u kubelet --no-pager --since '1 min ago' | grep -c 'command failed'    # 0
exit; exit
kubectl get node node-1` },
  { id: "v3", label: "неверный флаг запуска", st: { f2: "bad", kubelet: "bad" }, eg: { a2: "bad", h: "bad" },
    why: "Во флагах запуска остался параметр, которого у этой версии kubelet нет. Картина та же — бесконечный перезапуск, но причина в другом файле.",
    see: C`systemctl status kubelet --no-pager
>> #      Active: activating (auto-restart) (Result: exit-code)`,
    find: C`journalctl -u kubelet --no-pager | tail -2
>> # ... "command failed" err="failed to parse kubelet flag: unknown flag: --network-plugin"
cat /var/lib/kubelet/kubeadm-flags.env
# KUBELET_KUBEADM_ARGS="--container-runtime-endpoint=unix:///run/containerd/containerd.sock
#   --network-plugin=cni --pod-infra-container-image=registry.k8s.io/pause:3.10"
systemctl cat kubelet | grep -E 'ExecStart|EnvironmentFile'     # где ещё задаются флаги`,
    fix: C`sed -i 's/ --network-plugin=cni//' /var/lib/kubelet/kubeadm-flags.env
systemctl restart kubelet
# если правил unit или drop-in (например, путь к бинарнику в ExecStart) — сначала:
# systemctl daemon-reload`,
    check: C`systemctl is-active kubelet       # active
exit; exit
kubectl get node node-1` },
  { id: "v4", label: "неверный адрес API", st: { f3: "bad" }, eg: { a3: "bad", h: "bad" },
    why: "kubelet работает, но стучится не туда: в его kubeconfig неверный порт API-сервера. Статус службы при этом выглядит здоровым.",
    see: C`systemctl status kubelet --no-pager
#      Active: active (running)
kubectl get node node-1
>> # node-1   NotReady   <none>   30d   v1.37.0`,
    find: C`journalctl -u kubelet --no-pager | tail -3
>> # ... "Unable to register node with API server" err="Post \"https://172.18.0.2:6433/api/v1/nodes\":
>> #     dial tcp 172.18.0.2:6433: connect: connection refused" node="node-1"
grep server /etc/kubernetes/kubelet.conf
#     server: https://172.18.0.2:6433
# эталон — на control plane: kubectl cluster-info
#   Kubernetes control plane is running at https://172.18.0.2:6443`,
    fix: C`sed -i 's#:6433#:6443#' /etc/kubernetes/kubelet.conf
systemctl restart kubelet`,
    check: C`journalctl -u kubelet --no-pager --since '1 min ago' | grep -c 'connection refused'   # 0
exit; exit
kubectl get node node-1` },
  { id: "v5", label: "containerd не работает", st: { cri: "bad", pods: "off" }, eg: { c: "bad", p: "off" },
    why: "Остановлена среда выполнения. kubelet жив и сам сообщает, что не может работать с контейнерами.",
    see: C`kubectl describe node node-1 | grep -A5 Conditions
>> #   Ready   False   ...   KubeletNotReady   container runtime is down`,
    find: C`ssh node-1; sudo -i
crictl ps
>> # FATA[0000] validate service connection: ... dial unix /run/containerd/containerd.sock:
>> #     connect: no such file or directory
systemctl status containerd --no-pager
#      Loaded: loaded (...; disabled; ...)
#      Active: inactive (dead)`,
    fix: C`systemctl enable --now containerd
systemctl restart kubelet`,
    check: C`crictl ps | head -3              # снова список контейнеров
systemctl is-enabled containerd   # enabled
exit; exit
kubectl get node node-1` },
] };

/* --------------------------------------------------------- control plane */
RV("cplane").variants = { title: "Пять поломок: ошибка, поиск, исправление", items: [
  { id: "c1", label: "kube-apiserver", st: { api: "bad", pki: "warn" }, eg: { k: "bad" },
    why: "В манифесте API-сервера опечатка в пути к сертификату. Контейнер стартует и сразу падает.",
    see: C`kubectl get nodes
>> # The connection to the server cp-1:6443 was refused - did you specify the right host or port?`,
    find: C`ssh cp-1; sudo -i
crictl ps -a | grep kube-apiserver
# 3f1c9a...   Exited   kube-apiserver   14
crictl logs $(crictl ps -a --name kube-apiserver -q | head -1) 2>&1 | tail -2
>> # ... open /etc/kubernetes/pki/ca.cert: no such file or directory
grep -n 'ca.cert' /etc/kubernetes/manifests/kube-apiserver.yaml
# 18:    - --client-ca-file=/etc/kubernetes/pki/ca.cert
ls /etc/kubernetes/pki/ca.*
# /etc/kubernetes/pki/ca.crt  /etc/kubernetes/pki/ca.key`,
    fix: C`sed -i 's#pki/ca.cert#pki/ca.crt#' /etc/kubernetes/manifests/kube-apiserver.yaml
# kubelet пересоздаст под сам; если контейнера нет совсем — ошибка YAML:
# journalctl -u kubelet --no-pager | grep -i 'kube-apiserver.yaml' | tail -2`,
    check: C`watch crictl ps --name kube-apiserver        # Running, счётчик попыток не растёт
exit; exit
kubectl get nodes` },
  { id: "c2", label: "etcd", st: { etcd: "bad", api: "warn", pki: "warn" }, eg: { ae: "bad", k: "bad" },
    why: "Упал etcd, а следом за ним — API-сервер. Чинить нужно нижнее звено: если не работают оба, начинай с etcd.",
    see: C`kubectl get nodes
>> # The connection to the server cp-1:6443 was refused - did you specify the right host or port?`,
    find: C`ssh cp-1; sudo -i
crictl ps -a | grep -E 'etcd|kube-apiserver'
# a1b2c3...   Exited   etcd             9
# d4e5f6...   Exited   kube-apiserver   6
crictl logs $(crictl ps -a --name kube-apiserver -q | head -1) 2>&1 | tail -1
# ... dial tcp 127.0.0.1:2379: connect: connection refused        <- следствие
crictl logs $(crictl ps -a --name etcd -q | head -1) 2>&1 | tail -1
>> # {"level":"fatal", ... "error":"open /etc/kubernetes/pki/etcd/server-cert.crt: no such file or directory"}
ls /etc/kubernetes/pki/etcd/
# ca.crt  ca.key  peer.crt  peer.key  server.crt  server.key ...`,
    fix: C`grep -n 'server-cert.crt' /etc/kubernetes/manifests/etcd.yaml
# 17:    - --cert-file=/etc/kubernetes/pki/etcd/server-cert.crt
sed -i 's#etcd/server-cert.crt#etcd/server.crt#' /etc/kubernetes/manifests/etcd.yaml`,
    check: C`watch crictl ps --name 'etcd|kube-apiserver'  # оба Running
exit; exit
kubectl get nodes` },
  { id: "c3", label: "kube-scheduler", st: { sched: "bad" }, eg: { sa: "bad" },
    why: "API работает, старые поды живут, но новые никто не распределяет по узлам. Главный признак — у пода нет ни одного события.",
    see: C`kubectl get pods
# NAME    READY   STATUS    RESTARTS   AGE
>> # probe   0/1     Pending   0          3m
kubectl describe pod probe | sed -n '/Events/,$p'
>> # Events:  <none>`,
    find: C`kubectl -n kube-system get pods | grep scheduler
>> # kube-scheduler-cp-1   0/1   CrashLoopBackOff   6 (40s ago)   6m
kubectl -n kube-system logs kube-scheduler-cp-1 | tail -1
>> # ... stat /etc/kubernetes/scheduler.config: no such file or directory
ssh cp-1 'ls /etc/kubernetes/*.conf'
# admin.conf  controller-manager.conf  kubelet.conf  scheduler.conf  super-admin.conf`,
    fix: C`ssh cp-1; sudo -i
grep -n 'scheduler.config' /etc/kubernetes/manifests/kube-scheduler.yaml
# 16:    - --kubeconfig=/etc/kubernetes/scheduler.config
sed -i 's#scheduler.config#scheduler.conf#' /etc/kubernetes/manifests/kube-scheduler.yaml
exit; exit`,
    check: C`kubectl -n kube-system get pods | grep scheduler     # 1/1 Running
kubectl get pod probe -o wide                        # Running, узел назначен` },
  { id: "c4", label: "controller-manager", st: { kcm: "bad", pki: "warn" }, eg: { ka: "bad" },
    why: "Не работают контроллеры: объекты верхнего уровня создаются, но никто не порождает из них ReplicaSet и поды.",
    see: C`kubectl create deploy web --image=nginx:1.27-alpine --replicas=2
kubectl get deploy,rs,pods -l app=web
# NAME                  READY   UP-TO-DATE   AVAILABLE   AGE
>> # deployment.apps/web   0/2     0            0           2m
# ни ReplicaSet, ни подов нет`,
    find: C`kubectl -n kube-system get pods | grep controller-manager
>> # kube-controller-manager-cp-1   0/1   CrashLoopBackOff   5 (30s ago)   4m
kubectl -n kube-system logs kube-controller-manager-cp-1 | tail -1
>> # ... open /etc/kubernetes/pki/ca.crt: no such file or directory
ssh cp-1 'ls /etc/kubernetes/pki/ca.crt'             # файл на узле есть!
# значит, контейнер его не видит — смотри тома:
ssh cp-1 "grep -n -A2 'hostPath' /etc/kubernetes/manifests/kube-controller-manager.yaml | grep pki"
>> # 71:      path: /etc/kubernetes/pkii`,
    fix: C`ssh cp-1; sudo -i
sed -i 's#path: /etc/kubernetes/pkii#path: /etc/kubernetes/pki#' /etc/kubernetes/manifests/kube-controller-manager.yaml
rmdir /etc/kubernetes/pkii      # пустой каталог создал hostPath с типом DirectoryOrCreate
exit; exit`,
    check: C`kubectl -n kube-system get pods | grep controller-manager   # 1/1 Running
kubectl get deploy,rs,pods -l app=web                       # 2/2, ReplicaSet появился` },
  { id: "c5", label: "kubelet не видит манифесты", st: { man: "bad", api: "off", etcd: "off", sched: "off", kcm: "off" }, eg: { km: "bad", k: "bad", ae: "off", sa: "off", ka: "off" },
    why: "kubelet ищет статические поды не в том каталоге. Он активен, манифесты на месте, но ни одного контейнера control plane нет.",
    see: C`kubectl get nodes
# The connection to the server cp-1:6443 was refused ...
ssh cp-1; sudo -i
crictl ps | grep -E 'apiserver|etcd|scheduler|controller'
>> # (пусто)
ls /etc/kubernetes/manifests/
# etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml`,
    find: C`systemctl is-active kubelet          # active
journalctl -u kubelet --no-pager | grep -i 'config path' | tail -1
>> # ... "Unable to read config path" err="path does not exist, ignoring" path="/etc/kubernetes/manifest"
grep staticPodPath /var/lib/kubelet/config.yaml
# staticPodPath: /etc/kubernetes/manifest`,
    fix: C`sed -i 's#^staticPodPath: .*#staticPodPath: /etc/kubernetes/manifests#' /var/lib/kubelet/config.yaml
systemctl restart kubelet            # конфигурацию kubelet читает только при старте`,
    check: C`watch 'crictl ps | grep -E "apiserver|etcd|scheduler|controller"'    # четыре контейнера
exit; exit
kubectl get nodes` },
] };

/* ----------------------------------------------------------------- сервис */
RV("service").variants = { title: "Шесть поломок: ошибка, поиск, исправление", items: [
  { id: "s1", label: "селектор", st: { svc: "bad", eps: "bad" }, eg: { se: "bad", p: "bad", ep: "off" }, sub: { eps: "адресов нет" },
    why: "Селектор сервиса не совпадает с метками подов — у сервиса нет ни одного адреса.",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: can't connect to remote host (10.96.120.7): Connection refused`,
    find: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS     ENDPOINTS   AGE
>> # web-x7k2p   IPv4          <unset>   <unset>     12m
kubectl -n shop get svc web -o jsonpath='{.spec.selector}{"\n"}'
>> # {"app":"web-v1"}
kubectl -n shop get pods --show-labels
# web-7c9d5-abcde   1/1   Running   app=web,pod-template-hash=7c9d5`,
    fix: C`kubectl -n shop patch svc web -p '{"spec":{"selector":{"app":"web"}}}'`,
    check: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# web-x7k2p   IPv4   8080   10.244.1.5
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s2", label: "targetPort", st: { svc: "bad" }, eg: { p: "bad" }, sub: { eps: "10.244.1.5:8000" },
    why: "Адреса у сервиса есть, но трафик уходит на порт, который в поде никто не слушает.",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: can't connect to remote host (10.96.120.7): Connection refused`,
    find: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS   ENDPOINTS
>> # web-x7k2p   IPv4          8000    10.244.1.5
kubectl -n shop get pod -l app=web -o jsonpath='{.items[0].spec.containers[0].ports}{"\n"}'
# [{"containerPort":8080,"protocol":"TCP"}]
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.244.1.5:8080
# ответ есть — приложение живо, виноват сервис`,
    fix: C`kubectl -n shop patch svc web --type=json \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'`,
    check: C`kubectl -n shop get svc web -o jsonpath='{.spec.ports[0].port} -> {.spec.ports[0].targetPort}{"\n"}'   # 80 -> 8080
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s3", label: "под не Ready", st: { pod: "warn", eps: "bad" }, eg: { ep: "bad", p: "bad" }, sub: { pod: "метка app=web\n:8080, 0/1", eps: "готовых адресов нет" },
    why: "Под работает, но не проходит readiness-пробу. Неготовый под в сервис не попадает — так задумано.",
    see: C`kubectl -n shop get pods -l app=web
# NAME              READY   STATUS    RESTARTS   AGE
>> # web-7c9d5-abcde   0/1     Running   0          5m`,
    find: C`kubectl -n shop describe pod -l app=web | sed -n '/Events/,$p'
>> #   Warning  Unhealthy  ...  Readiness probe failed: HTTP probe failed with statuscode: 404
kubectl -n shop get deploy web -o jsonpath='{.spec.template.spec.containers[0].readinessProbe.httpGet}{"\n"}'
# {"path":"/ready","port":8080,"scheme":"HTTP"}
kubectl -n shop exec deploy/web -- wget -qO- -T 2 http://127.0.0.1:8080/        # корень отвечает
kubectl -n shop get endpointslices -l kubernetes.io/service-name=web -o jsonpath='{.items[*].endpoints[*].conditions.ready}{"\n"}'
# false`,
    fix: C`kubectl -n shop patch deploy web --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/path","value":"/"}]'
kubectl -n shop rollout status deploy web`,
    check: C`kubectl -n shop get pods -l app=web          # 1/1
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s4", label: "NetworkPolicy", st: { np: "bad" }, eg: { n: "bad", p: "bad" },
    why: "Политика не пропускает клиента: опечатка в метке источника и не тот порт. Пакеты отбрасываются молча, поэтому клиент ждёт до таймаута.",
    see: C`kubectl -n shop exec deploy/frontend -- wget -qO- -T 3 http://web
>> # wget: download timed out
kubectl -n shop exec deploy/frontend -- wget -qO- -T 3 http://10.244.1.5:8080
# wget: download timed out          <- и напрямую в под тоже: дело не в сервисе`,
    find: C`kubectl -n shop get netpol
# NAME             POD-SELECTOR   AGE
# default-deny     <none>         20m
# allow-frontend   app=web        20m
kubectl -n shop describe netpol allow-frontend | sed -n '/Allowing ingress/,/Not affecting/p'
>> #     To Port: 80/TCP
>> #     From:
>> #       PodSelector: app=fronted
kubectl -n shop get pods --show-labels | grep frontend
# frontend-6b8f-xyz12   1/1   Running   app=frontend,...`,
    fix: C`kubectl -n shop patch netpol allow-frontend --type=json -p='[
  {"op":"replace","path":"/spec/ingress/0/from/0/podSelector/matchLabels/app","value":"frontend"},
  {"op":"replace","path":"/spec/ingress/0/ports/0/port","value":8080}]'`,
    check: C`kubectl -n shop describe netpol allow-frontend | grep -E 'To Port|PodSelector: app=frontend'
kubectl -n shop exec deploy/frontend -- wget -qO- -T 3 http://web` },
  { id: "s5", label: "kube-proxy", st: { proxy: "bad" }, eg: { ps: "bad", c: "bad" },
    why: "kube-proxy не работает — правила для новых сервисов не появляются на узлах. Подробный разбор — в «kube-proxy не программирует сервисы».",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: download timed out
# при этом адреса у сервиса есть, а по IP пода приложение отвечает`,
    find: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web    # 10.244.1.5:8080 — в порядке
kubectl -n kube-system get pods -l k8s-app=kube-proxy
>> # kube-proxy-4xk9d   0/1   CrashLoopBackOff   7 (1m ago)   12m
kubectl -n kube-system logs ds/kube-proxy --tail=3
>> # ... KubeProxyConfiguration.Mode.ProxyMode: Invalid value: "ipvz" ...`,
    fix: C`kubectl -n kube-system get cm kube-proxy -o yaml | sed 's/mode: ipvz/mode: iptables/' | kubectl apply -f -
kubectl -n kube-system rollout restart ds kube-proxy`,
    check: C`kubectl -n kube-system rollout status ds kube-proxy
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s6", label: "CoreDNS", st: { dns: "bad" }, eg: { d: "bad" },
    why: "Сервис исправен, не работает только преобразование имени в адрес. Подробный разбор — в «DNS в кластере не работает».",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: bad address 'web'
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.96.120.7
# ответ есть — по ClusterIP всё работает`,
    find: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- nslookup web.shop.svc.cluster.local
>> # ** server can't find web.shop.svc.cluster.local: NXDOMAIN
kubectl -n kube-system get pods -l k8s-app=kube-dns          # оба Running
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' | grep kubernetes
>> #     kubernetes cluster.lokal in-addr.arpa ip6.arpa {`,
    fix: C`kubectl -n kube-system get cm coredns -o yaml | sed 's/cluster.lokal/cluster.local/' | kubectl apply -f -
kubectl -n kube-system rollout restart deploy coredns`,
    check: C`kubectl -n kube-system rollout status deploy coredns
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
] };

/* ---------------------------------------------------------- статусы пода */
RV("podstate").variants = { title: "Шесть статусов: ошибка, поиск, исправление", items: [
  { id: "p1", label: "Pending", on: ["sch", "x1"], st: { x1: "bad" }, eg: { t1: "bad" },
    why: "Планировщик работает, но ни один узел не прошёл фильтры. Событие перечисляет причину по каждому узлу.",
    see: C`kubectl -n apps get pods
>> # render-5f7c8-k2x9p   0/1   Pending   0   2m
kubectl -n apps describe pod -l app=render | sed -n '/Events/,$p'
>> #   Warning  FailedScheduling  ...  0/3 nodes are available: 1 node(s) had untolerated taint
>> #   {node-role.kubernetes.io/control-plane: }, 2 node(s) didn't match Pod's node affinity/selector.`,
    find: C`kubectl -n apps get deploy render -o jsonpath='{.spec.template.spec.nodeSelector}{"\n"}'
# {"disktype":"nvme"}
kubectl get nodes -L disktype
# NAME     STATUS   ROLES           DISKTYPE
# cp-1     Ready    control-plane
# node-1   Ready    <none>
# node-2   Ready    <none>
# если события нет вовсе — смотри kube-scheduler; если "unbound PersistentVolumeClaims" — kubectl get pvc`,
    fix: C`kubectl label node node-1 disktype=nvme
# или, если условие разрешает менять Deployment, убрать селектор:
# kubectl -n apps patch deploy render --type=json -p='[{"op":"remove","path":"/spec/template/spec/nodeSelector"}]'`,
    check: C`kubectl -n apps get pods -l app=render -o wide      # Running, NODE node-1` },
  { id: "p2", label: "ImagePullBackOff", on: ["img", "x2"], st: { x2: "bad" }, eg: { t2: "bad" },
    why: "Под уже на узле, но kubelet не смог скачать образ: такого тега в реестре нет.",
    see: C`kubectl -n apps get pods
>> # api-5d8f7-q4m2z   0/1   ImagePullBackOff   0   90s`,
    find: C`kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Warning  Failed   ...  Failed to pull image "busybox:1.36.99": ... busybox:1.36.99: not found
#   Warning  Failed   ...  Error: ErrImagePull
#   Normal   BackOff  ...  Back-off pulling image "busybox:1.36.99"
kubectl -n apps get deploy api -o wide          # колонки CONTAINERS и IMAGES
# если в сообщении "unauthorized" или "pull access denied" — нужен imagePullSecrets`,
    fix: C`kubectl -n apps set image deploy/api api=busybox:1.36`,
    check: C`kubectl -n apps rollout status deploy api
kubectl -n apps get pods -l app=api` },
  { id: "p3", label: "CreateContainerConfigError", on: ["cfg", "x3"], st: { x3: "bad" }, eg: { t3: "bad" },
    why: "Образ скачан, но контейнер нельзя собрать: он ссылается на Secret, которого нет. Чаще всего это опечатка в имени.",
    see: C`kubectl -n apps get pods
>> # api-7b6c9-h8n3v   0/1   CreateContainerConfigError   0   40s`,
    find: C`kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Warning  Failed  ...  Error: secret "db-credentials" not found
kubectl -n apps get secret
# NAME       TYPE     DATA   AGE
# db-creds   Opaque   1      3d
kubectl -n apps get deploy api -o jsonpath='{.spec.template.spec.containers[0].env}{"\n"}'
# [{"name":"DB_PASSWORD","valueFrom":{"secretKeyRef":{"key":"password","name":"db-credentials"}}}]`,
    fix: C`kubectl -n apps patch deploy api --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/env/0/valueFrom/secretKeyRef/name","value":"db-creds"}]'`,
    check: C`kubectl -n apps rollout status deploy api
kubectl -n apps exec deploy/api -- printenv DB_PASSWORD` },
  { id: "p4", label: "CrashLoopBackOff", on: ["run", "x4"], st: { x4: "bad" }, eg: { t4: "bad" },
    why: "Контейнер запускается и тут же завершается. Причину показывают лог прошлого экземпляра и код выхода: 127 — команда не найдена.",
    see: C`kubectl -n apps get pods
>> # worker-6c4d8-r7t5w   0/1   CrashLoopBackOff   4 (25s ago)   2m`,
    find: C`kubectl -n apps logs -l app=worker --previous --tail=5
>> # sh: sleeep: not found
kubectl -n apps describe pod -l app=worker | grep -A5 'Last State'
#     Last State:  Terminated
#       Reason:    Error
>> #       Exit Code: 127
kubectl -n apps get deploy worker -o jsonpath='{.spec.template.spec.containers[0].command}{"\n"}'
# ["sh","-c","sleeep 3600"]`,
    fix: C`kubectl -n apps patch deploy worker --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/command","value":["sh","-c","sleep 3600"]}]'`,
    check: C`kubectl -n apps rollout status deploy worker
kubectl -n apps get pods -l app=worker        # 1/1 Running, RESTARTS 0` },
  { id: "p5", label: "OOMKilled", on: ["run", "x4"], st: { x4: "bad", run: "warn" }, eg: { t4: "bad" },
    why: "Контейнер превысил лимит памяти, и ядро убило процесс. В логах пусто: приложение ничего не успевает написать.",
    see: C`kubectl -n apps get pods
>> # cruncher-84b6f-m9p2c   0/1   OOMKilled          3 (30s ago)   90s
# через несколько секунд:   0/1   CrashLoopBackOff   3 (45s ago)   2m`,
    find: C`kubectl -n apps describe pod -l app=cruncher | grep -A6 'Last State'
#     Last State:  Terminated
>> #       Reason:    OOMKilled
>> #       Exit Code: 137
kubectl -n apps get deploy cruncher -o jsonpath='{.spec.template.spec.containers[0].resources}{"\n"}'
# {"limits":{"memory":"32Mi"},"requests":{"memory":"16Mi"}}
kubectl -n apps logs -l app=cruncher --previous       # пусто или обрывается`,
    fix: C`kubectl -n apps set resources deploy/cruncher --limits=memory=256Mi --requests=memory=128Mi`,
    check: C`kubectl -n apps rollout status deploy cruncher
kubectl -n apps get pods -l app=cruncher      # 1/1 Running, RESTARTS не растёт
kubectl -n apps top pod -l app=cruncher       # потребление ниже лимита` },
  { id: "p6", label: "Running 0/1", on: ["rdy", "x5"], st: { x5: "warn" }, eg: { t5: "bad" },
    why: "Процесс работает, но readiness-проба стучится не в тот порт. Под не получает трафик, rollout не завершается; перезапусков при этом нет.",
    see: C`kubectl -n apps get pods
>> # orders-59c7d-b3k8x   0/1   Running   0   3m
kubectl -n apps rollout status deploy orders --timeout=5s
# Waiting for deployment "orders" rollout to finish: 0 of 2 updated replicas are available...`,
    find: C`kubectl -n apps describe pod -l app=orders | sed -n '/Events/,$p'
>> #   Warning  Unhealthy  ...  Readiness probe failed: Get "http://10.244.2.7:8000/healthz":
>> #     dial tcp 10.244.2.7:8000: connect: connection refused
kubectl -n apps get deploy orders -o jsonpath='{.spec.template.spec.containers[0].readinessProbe.httpGet}{"\n"}'
# {"path":"/healthz","port":8000,"scheme":"HTTP"}
kubectl -n apps get deploy orders -o jsonpath='{.spec.template.spec.containers[0].ports}{"\n"}'
# [{"containerPort":8080,"protocol":"TCP"}]`,
    fix: C`kubectl -n apps patch deploy orders --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/port","value":8080}]'`,
    check: C`kubectl -n apps rollout status deploy orders
kubectl -n apps get pods -l app=orders        # 1/1` },
] };
