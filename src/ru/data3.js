/* ==================================================================== DNS */
const R_DNS = {
  id: "dns", dom: "ts", title: "DNS в кластере не работает",
  lead: "Два разных отказа выглядят по-разному: таймаут или Connection refused значит, что запрос не дошёл до CoreDNS, а NXDOMAIN — что CoreDNS ответил, но имени не знает. С этого различия и начинается поиск.",
  task: "Приложения во всех namespace перестали находить сервисы по именам: `nslookup kubernetes.default.svc.cluster.local` из любого пода завершается ошибкой. Восстанови работу DNS в кластере.",
  scene: { w: 680, h: 312, alt: "Путь DNS-запроса: под, сервис kube-dns, CoreDNS, Corefile",
    nodes: [
      { id: "pod", x: 8, y: 116, w: 156, h: 64, t: "Под-клиент", s: "/etc/resolv.conf\nnameserver 10.96.0.10" },
      { id: "svc", x: 208, y: 122, w: 150, h: 52, t: "Service kube-dns", s: "10.96.0.10:53" },
      { id: "eps", x: 208, y: 24, w: 150, h: 50, t: "EndpointSlice", s: "2 адреса, порт 53" },
      { id: "core", x: 406, y: 116, w: 150, h: 64, t: "CoreDNS", s: "Deployment coredns\n2 пода, kube-system" },
      { id: "cm", x: 406, y: 238, w: 150, h: 50, t: "ConfigMap coredns", s: "Corefile", k: "file" },
      { id: "api", x: 590, y: 30, w: 82, h: 50, t: "API", s: "сервисы" },
      { id: "up", x: 590, y: 122, w: 82, h: 52, t: "upstream", s: "внешние" },
      { id: "kubelet", x: 8, y: 238, w: 156, h: 50, t: "kubelet", s: "пишет resolv.conf" },
      { id: "np", x: 208, y: 238, w: 150, h: 50, t: "NetworkPolicy", s: "egress пода" },
    ],
    edges: [
      { id: "q", a: "pod", b: "svc", t: ":53" }, { id: "f", a: "svc", b: "core" }, { id: "se", a: "svc", b: "eps", t: "selector", dash: 1 },
      { id: "cc", a: "cm", b: "core", dash: 1 }, { id: "ca", a: "core", b: "api" }, { id: "cu", a: "core", b: "up" },
      { id: "kp", a: "kubelet", b: "pod", dash: 1 }, { id: "n", a: "np", b: "pod", dash: 1 },
    ] },
  steps: [
    { t: "Воспроизведи и посмотри на тип ошибки", on: ["pod", "svc", "core"], eg: { q: "flow", f: "flow" },
      x: L("Проверь кластерное имя и внешнее из временного пода. Здесь CoreDNS отвечает (`Server: 10.96.0.10`), но не знает кластерного имени — `NXDOMAIN`. Значит, сеть и поды в порядке, а искать нужно в конфигурации.", "Иначе иди по цепочке: `Connection refused` значит, что у сервиса `kube-dns` нет готовых адресов (смотри поды CoreDNS и селектор), просто таймаут — что пакеты отбрасываются (NetworkPolicy)."),
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local
# Server:    10.96.0.10
# Address:   10.96.0.10:53
>> # ** server can't find kubernetes.default.svc.cluster.local: NXDOMAIN
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io
# Name:      kubernetes.io
# Address:   3.33.186.135            <- внешние имена резолвятся` },
    { t: "Убедись, что под спрашивает правильный сервер", on: ["pod", "kubelet", "svc"], eg: { kp: "flow" },
      x: "Адрес в `resolv.conf` пода должен совпадать с ClusterIP сервиса `kube-dns`. Его туда записывает kubelet из своего параметра `clusterDNS`.",
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- cat /etc/resolv.conf
# search default.svc.cluster.local svc.cluster.local cluster.local
# nameserver 10.96.0.10
# options ndots:5
kubectl -n kube-system get svc kube-dns
# NAME       TYPE        CLUSTER-IP   PORT(S)
# kube-dns   ClusterIP   10.96.0.10   53/UDP,53/TCP,9153/TCP` },
    { t: "Проверь поды CoreDNS и адреса сервиса", on: ["core", "svc", "eps"], eg: { se: "flow" },
      x: "Поды работают, адреса у сервиса есть — это подтверждает вывод первого шага: запрос доходит.",
      code: C`kubectl -n kube-system get pods -l k8s-app=kube-dns -o wide
# coredns-7c65d6cfc9-4hx2p   1/1   Running   0   9m   10.244.0.3
# coredns-7c65d6cfc9-tq8wl   1/1   Running   0   9m   10.244.0.4
kubectl -n kube-system get endpointslices -l k8s-app=kube-dns
# kube-dns-gkz8n   IPv4   9153,53,53   10.244.0.3,10.244.0.4` },
    { t: "Прочитай Corefile", on: ["cm", "core", "api"], st: { cm: "bad" }, eg: { cc: "bad" },
      x: "За имена сервисов отвечает плагин `kubernetes`, и первым аргументом у него идёт зона кластера. Здесь в ней опечатка, поэтому запросы к `*.cluster.local` уходят в `forward` и возвращаются с `NXDOMAIN`.",
      code: C`kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}'
# .:53 {
#     errors
#     health
#     ready
>> #     kubernetes cluster.lokal in-addr.arpa ip6.arpa {
#        pods insecure
#        fallthrough in-addr.arpa ip6.arpa
#     }
#     forward . /etc/resolv.conf
#     cache 30
#     loop
#     reload
# }` },
    { t: "Исправь ConfigMap и перезапусти CoreDNS", on: ["cm", "core"], st: { cm: "ok", core: "new" }, eg: { cc: "flow" },
      x: "Перед правкой сохрани копию: ошибка синтаксиса уводит поды в CrashLoopBackOff. Плагин `reload` подхватил бы изменение и сам, но это до пары минут — перезапуск быстрее.",
      code: C`kubectl -n kube-system get cm coredns -o yaml > coredns-backup.yaml
kubectl -n kube-system edit cm coredns        # cluster.lokal -> cluster.local
>> kubectl -n kube-system rollout restart deploy coredns
kubectl -n kube-system rollout status deploy coredns` },
    { t: "Проверь тем же запросом", on: ["pod", "svc", "core", "api"], st: { core: "ok", cm: "ok" }, eg: { q: "ok", f: "ok", ca: "ok" },
      x: "Проверяй и кластерное имя, и внешнее: исправляя одно, легко сломать другое.",
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local
# Name:      kubernetes.default.svc.cluster.local
# Address:   10.96.0.1
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io` },
  ],
  variants: { title: "Ещё пять поломок: ошибка, поиск, исправление", items: [
    { id: "d1", label: "синтаксис Corefile", st: { cm: "bad", core: "bad" }, eg: { cc: "bad", f: "bad" },
      why: "В Corefile неизвестная директива. CoreDNS не может прочитать конфигурацию и падает при старте — отвечать некому.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
>> # nslookup: write to '10.96.0.10': Connection refused
# ;; connection timed out; no servers could be reached`,
      find: C`kubectl -n kube-system get pods -l k8s-app=kube-dns
>> # coredns-7c65d6cfc9-4hx2p   0/1   CrashLoopBackOff   5 (40s ago)   4m
kubectl -n kube-system logs -l k8s-app=kube-dns --tail=2
>> # /etc/coredns/Corefile:11 - Error during parsing: Unknown directive 'forwardd'
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' | grep -n forward
# 11:    forwardd . /etc/resolv.conf`,
      fix: C`kubectl -n kube-system get cm coredns -o yaml | sed 's/forwardd /forward /' | kubectl apply -f -
kubectl -n kube-system rollout restart deploy coredns`,
      check: C`kubectl -n kube-system rollout status deploy coredns
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default` },
    { id: "d2", label: "селектор kube-dns", st: { svc: "bad", eps: "bad" }, eg: { se: "bad", f: "bad" }, sub: { eps: "адресов нет" },
      why: "Поды CoreDNS здоровы, но сервис `kube-dns` на них не указывает: его селектор не совпадает с метками.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
>> # nslookup: write to '10.96.0.10': Connection refused
# ;; connection timed out; no servers could be reached`,
      find: C`kubectl -n kube-system get pods -l k8s-app=kube-dns            # оба 1/1 Running
kubectl -n kube-system get endpointslices -l k8s-app=kube-dns
>> # kube-dns-gkz8n   IPv4   <unset>   <unset>
kubectl -n kube-system get svc kube-dns -o jsonpath='{.spec.selector}{"\n"}'
>> # {"k8s-app":"kube-dnss"}
kubectl -n kube-system get pods -l k8s-app=kube-dns --show-labels | head -2
# ... k8s-app=kube-dns,pod-template-hash=7c65d6cfc9`,
      fix: C`kubectl -n kube-system patch svc kube-dns -p '{"spec":{"selector":{"k8s-app":"kube-dns"}}}'`,
      check: C`kubectl -n kube-system get endpointslices -l k8s-app=kube-dns      # два адреса
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default` },
    { id: "d3", label: "нет подов CoreDNS", st: { core: "bad", eps: "bad" }, eg: { f: "bad" }, sub: { core: "Deployment coredns\n0 подов", eps: "адресов нет" },
      why: "Deployment `coredns` уменьшили до нуля реплик. Сервис на месте, селектор верный — просто отвечать некому.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
>> # nslookup: write to '10.96.0.10': Connection refused
# ;; connection timed out; no servers could be reached`,
      find: C`kubectl -n kube-system get pods -l k8s-app=kube-dns
>> # No resources found in kube-system namespace.
kubectl -n kube-system get deploy coredns
# NAME      READY   UP-TO-DATE   AVAILABLE
>> # coredns   0/0     0            0`,
      fix: C`kubectl -n kube-system scale deploy coredns --replicas=2`,
      check: C`kubectl -n kube-system rollout status deploy coredns
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default` },
    { id: "d4", label: "NetworkPolicy в namespace", st: { np: "bad" }, eg: { n: "bad", q: "bad" },
      why: "DNS сломан только в одном namespace: его политика Egress не разрешает порт 53. Из других namespace всё работает — это и есть главный признак.",
      see: C`kubectl -n shop exec deploy/app -- nslookup db
>> # ;; connection timed out; no servers could be reached
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup db.shop
# Address: 10.96.71.15              <- из namespace default имя резолвится`,
      find: C`kubectl -n shop get netpol
# app-egress   app=app   15m
kubectl -n shop describe netpol app-egress | sed -n '/Allowing egress/,$p'
>> #   Allowing egress traffic:
>> #     To Port: 5432/TCP
>> #     To:
>> #       PodSelector: app=db
#   Policy Types: Egress             <- правила для порта 53 нет`,
      fix: C`kubectl -n shop patch netpol app-egress --type=json -p='[{"op":"add","path":"/spec/egress/-","value":
  {"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"kube-system"}},
          "podSelector":{"matchLabels":{"k8s-app":"kube-dns"}}}],
   "ports":[{"protocol":"UDP","port":53},{"protocol":"TCP","port":53}]}}]'`,
      check: C`kubectl -n shop exec deploy/app -- nslookup db
kubectl -n shop exec deploy/app -- nc -zv -w 3 db 5432
# db (10.96.71.15:5432) open` },
    { id: "d5", label: "внешние имена", st: { up: "bad", cm: "warn" }, eg: { cu: "bad" },
      why: "Кластерные имена резолвятся, внешние — нет: в плагине `forward` указан недоступный вышестоящий сервер.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
# Address: 10.96.0.1               <- кластерные имена в порядке
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io
>> # ** server can't find kubernetes.io: SERVFAIL`,
      find: C`kubectl -n kube-system logs -l k8s-app=kube-dns --tail=3
>> # [ERROR] plugin/errors: 2 kubernetes.io. A: read udp 10.244.0.3:41234->10.0.0.1:53: i/o timeout
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' | grep forward
#     forward . 10.0.0.1`,
      fix: C`kubectl -n kube-system get cm coredns -o yaml | sed 's#forward . 10.0.0.1#forward . /etc/resolv.conf#' | kubectl apply -f -
kubectl -n kube-system rollout restart deploy coredns`,
      check: C`kubectl -n kube-system rollout status deploy coredns
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io` },
  ] },
  traps: [
    "Не различил таймаут и `NXDOMAIN` и пошёл проверять сеть при ошибке в Corefile (или наоборот).",
    "Исправил ConfigMap и сразу проверил: CoreDNS ещё работает со старой конфигурацией. Сделай `rollout restart`.",
    "Правил Corefile без резервной копии и получил CrashLoopBackOff из-за опечатки.",
    "Проверял с узла командой `nslookup`: узел использует свой резолвер, а не кластерный. Проверять нужно из пода.",
    "Проверил только короткое имя. Короткое `web` работает лишь в своём namespace; из чужого нужно `web.shop` или полное имя.",
  ],
  verify: C`kubectl -n kube-system get deploy coredns                     # 2/2
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local`,
  link: ["Отладка DNS", K8S + "tasks/administer-cluster/dns-debugging-resolution/"],
};

/* ============================================================= kube-proxy */
const R_KP = {
  id: "kproxy", dom: "ts", title: "kube-proxy не программирует сервисы",
  lead: "ClusterIP — не процесс и не интерфейс, а набор правил на каждом узле. Пишет их kube-proxy. Если он остановился, старые правила остаются, а новых не появляется.",
  task: "В namespace `shop` создан сервис `web` (порт 80). У него есть адреса, под отвечает по своему IP, но по ClusterIP и по имени запросы зависают. Сервисы, созданные раньше, работают. Найди и устрани причину.",
  scene: { w: 680, h: 300, alt: "kube-proxy программирует правила сервисов на узле",
    nodes: [
      { id: "client", x: 8, y: 50, w: 140, h: 54, t: "Под-клиент", s: "→ 10.96.44.10:80" },
      { id: "rules", x: 200, y: 42, w: 180, h: 70, t: "Правила на узле", s: "iptables или nftables\nClusterIP → IP пода" },
      { id: "pod", x: 520, y: 50, w: 152, h: 54, t: "Pod web", s: "10.244.1.5:8080" },
      { id: "kp", x: 200, y: 206, w: 180, h: 54, t: "kube-proxy", s: "DaemonSet: под на узел" },
      { id: "cm", x: 8, y: 206, w: 140, h: 54, t: "ConfigMap", s: "kube-proxy", k: "file" },
      { id: "api", x: 432, y: 206, w: 170, h: 54, t: "API", s: "Service, EndpointSlice" },
    ],
    edges: [
      { id: "c", a: "client", b: "rules" }, { id: "r", a: "rules", b: "pod", t: "DNAT" }, { id: "p", a: "kp", b: "rules", t: "пишет правила" },
      { id: "w", a: "kp", b: "api", t: "watch" }, { id: "m", a: "cm", b: "kp", dash: 1 },
    ] },
  steps: [
    { t: "Отдели kube-proxy от остальных причин", on: ["client", "rules", "pod"], eg: { c: "bad" },
      x: "Три факта вместе указывают на kube-proxy: по IP пода приложение отвечает, адреса в EndpointSlice есть, а по ClusterIP — таймаут. Селектор и `targetPort` при этом в порядке.",
      code: C`kubectl -n shop get svc web; kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# web   ClusterIP   10.96.44.10   80/TCP
# web-9p4kx   IPv4   8080   10.244.1.5
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.244.1.5:8080
# ответ есть
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.96.44.10
>> # wget: download timed out` },
    { t: "Посмотри на DaemonSet и его поды", on: ["kp"], st: { kp: "bad" },
      x: "У DaemonSet должно быть по одному готовому поду на каждом узле: DESIRED = READY = число узлов.",
      code: C`kubectl -n kube-system get ds kube-proxy
# NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE
>> # kube-proxy   3         3         0       3            0
kubectl -n kube-system get pods -l k8s-app=kube-proxy -o wide
>> # kube-proxy-4xk9d   0/1   CrashLoopBackOff   7 (1m ago)   12m   node-1
# kube-proxy-9wz2h   0/1   CrashLoopBackOff   7 (1m ago)   12m   node-2
# kube-proxy-kq7lm   0/1   CrashLoopBackOff   7 (1m ago)   12m   cp-1` },
    { t: "Прочитай лог", on: ["kp", "cm"], st: { kp: "bad" }, eg: { m: "bad" },
      x: "kube-proxy проверяет конфигурацию при старте и называет поле, которое ему не понравилось.",
      code: C`kubectl -n kube-system logs ds/kube-proxy --tail=3
>> # ... "command failed" err="failed validate: KubeProxyConfiguration.Mode.ProxyMode: Invalid value: \"ipvz\":
>> #     must be iptables, ipvs, nftables or blank ..."` },
    { t: "Найди это поле в ConfigMap", on: ["cm"], st: { cm: "bad", kp: "bad" },
      x: "Конфигурация лежит в ключе `config.conf`. Допустимые режимы: `iptables`, `nftables`, `ipvs` (устарел с v1.35) или пустая строка — тогда на Linux работает `iptables`.",
      code: C`kubectl -n kube-system get cm kube-proxy -o yaml | grep -n 'mode:'
>> # 31:    mode: ipvz` },
    { t: "Исправь и перезапусти поды", on: ["cm", "kp"], st: { cm: "ok", kp: "new" }, eg: { m: "flow" },
      x: "ConfigMap kube-proxy на лету не перечитывается: без перезапуска подов исправление не подействует.",
      code: C`kubectl -n kube-system edit cm kube-proxy             # mode: "iptables"
>> kubectl -n kube-system rollout restart ds kube-proxy
kubectl -n kube-system rollout status ds kube-proxy` },
    { t: "Проверь правила и сам сервис", on: ["client", "rules", "pod", "kp", "api"], st: { kp: "ok", cm: "ok" }, eg: { c: "ok", r: "ok", p: "ok", w: "ok" },
      x: "Правило для сервиса можно увидеть на любом узле — это и есть «материальный» ClusterIP.",
      code: C`kubectl -n kube-system get ds kube-proxy               # READY 3
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
ssh node-1 'sudo iptables-save | grep "shop/web"' | head -3
# -A KUBE-SERVICES -d 10.96.44.10/32 -p tcp -m comment --comment "shop/web cluster IP" ...` },
  ],
  variants: { title: "Ещё три поломки: ошибка, поиск, исправление", items: [
    { id: "k1", label: "DaemonSet без подов", st: { kp: "bad", rules: "warn" }, eg: { p: "bad", c: "bad" }, sub: { kp: "DaemonSet: 0 подов" },
      why: "У DaemonSet изменён `nodeSelector`: ни один узел под него не подходит, поэтому подов нет вовсе. Ни ошибок, ни перезапусков — просто пусто.",
      see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: download timed out`,
      find: C`kubectl -n kube-system get pods -l k8s-app=kube-proxy
>> # No resources found in kube-system namespace.
kubectl -n kube-system get ds kube-proxy
# NAME         DESIRED   CURRENT   READY   NODE SELECTOR
>> # kube-proxy   0         0         0       kubernetes.io/os=linuxx
kubectl get nodes -L kubernetes.io/os | head -2
# cp-1   Ready   control-plane   linux`,
      fix: C`kubectl -n kube-system patch ds kube-proxy --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/nodeSelector","value":{"kubernetes.io/os":"linux"}}]'`,
      check: C`kubectl -n kube-system rollout status ds kube-proxy
kubectl -n kube-system get ds kube-proxy           # DESIRED = READY = числу узлов
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
    { id: "k2", label: "неверный образ", st: { kp: "bad" }, eg: { p: "bad", c: "bad" },
      why: "В DaemonSet указан несуществующий тег образа. Версия kube-proxy должна совпадать с версией кластера.",
      see: C`kubectl -n kube-system get pods -l k8s-app=kube-proxy
>> # kube-proxy-4xk9d   0/1   ImagePullBackOff   0   3m`,
      find: C`kubectl -n kube-system describe pod -l k8s-app=kube-proxy | grep -m1 'Failed to pull'
>> # ... Failed to pull image "registry.k8s.io/kube-proxy:v1.37.99": ... not found
kubectl version | grep Server
# Server Version: v1.37.0
kubectl -n kube-system get pod -l component=kube-apiserver -o jsonpath='{.items[0].spec.containers[0].image}{"\n"}'
# registry.k8s.io/kube-apiserver:v1.37.0`,
      fix: C`kubectl -n kube-system set image ds/kube-proxy kube-proxy=registry.k8s.io/kube-proxy:v1.37.0`,
      check: C`kubectl -n kube-system rollout status ds kube-proxy
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
    { id: "k3", label: "неверный адрес API", st: { cm: "bad", kp: "warn" }, eg: { w: "bad", m: "bad" },
      why: "Поды kube-proxy в `Running`, но не могут читать сервисы: в их kubeconfig (ключ `kubeconfig.conf` того же ConfigMap) неверный адрес API. Статус подов здесь обманчив — смотреть нужно лог.",
      see: C`kubectl -n kube-system get pods -l k8s-app=kube-proxy
# kube-proxy-4xk9d   1/1   Running   0   6m          <- выглядит здоровым
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: download timed out`,
      find: C`kubectl -n kube-system logs ds/kube-proxy --tail=3
>> # ... "Failed to watch" err="failed to list *v1.EndpointSlice: Get \"https://172.18.0.2:6433/apis/...\":
>> #     dial tcp 172.18.0.2:6433: connect: connection refused"
kubectl -n kube-system get cm kube-proxy -o yaml | grep -n 'server:'
# 52:        server: https://172.18.0.2:6433
kubectl cluster-info | head -1
# Kubernetes control plane is running at https://172.18.0.2:6443`,
      fix: C`kubectl -n kube-system get cm kube-proxy -o yaml | sed 's#:6433#:6443#' | kubectl apply -f -
kubectl -n kube-system rollout restart ds kube-proxy`,
      check: C`kubectl -n kube-system logs ds/kube-proxy --tail=5 | grep -c 'connection refused'    # 0
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  ] },
  traps: [
    "Чинил сервис: менял селектор и `targetPort`, хотя адреса в EndpointSlice были верными. Сначала раздели причины тремя запросами.",
    "Исправил ConfigMap и не перезапустил DaemonSet.",
    "Поверил статусу `Running`. kube-proxy может работать и при этом не получать данные от API — читай лог.",
    "Проверял на старом сервисе. Его правила остались с прошлого раза; проверять нужно тот сервис, что создан после поломки.",
  ],
  verify: C`kubectl -n kube-system get ds kube-proxy
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web.shop.svc.cluster.local`,
  link: ["Отладка сервисов", K8S + "tasks/debug/debug-application/debug-service/"],
};
R.splice(R.findIndex(r => r.id === "podstate") + 1, 0, R_DNS, R_KP);

/* ===================================== типичные сбои в заданиях на настройку */
RV("etcd").cases = { title: "Если что-то пошло не так", items: [
  { id: "e1", label: "snapshot save зависает",
    why: "Команда запущена без сертификатов. etcd требует взаимной TLS-аутентификации, и клиент молча повторяет попытки подключиться, не сообщая об ошибке.",
    see: C`etcdctl snapshot save /opt/backup/etcd.db
# {"level":"info", ... "msg":"created temporary db file","path":"/opt/backup/etcd.db.part"}
>> # больше ничего не выводится, прерывай через Ctrl+C`,
    find: C`grep -E 'client-cert-auth|cert-file|key-file|trusted-ca-file|listen-client' /etc/kubernetes/manifests/etcd.yaml
#   - --client-cert-auth=true
#   - --cert-file=/etc/kubernetes/pki/etcd/server.crt
#   - --key-file=/etc/kubernetes/pki/etcd/server.key
#   - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt`,
    fix: C`etcdctl snapshot save /opt/backup/etcd.db --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt --key=/etc/kubernetes/pki/etcd/server.key`,
    check: C`etcdutl snapshot status /opt/backup/etcd.db -w table` },
  { id: "e2", label: "unknown flag: --data-dir",
    why: "В etcd 3.6 восстановление убрано из `etcdctl`. Команды из старых руководств больше не работают.",
    see: C`etcdctl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore
>> # Error: unknown flag: --data-dir`,
    find: C`etcdctl version
# etcdctl version: 3.7.0
etcdctl snapshot --help | sed -n '/^COMMANDS/,/^$/p'
#   save    Stores an etcd node backend snapshot to a given file       <- ни restore, ни status
which etcdutl`,
    fix: C`etcdutl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore`,
    check: C`ls /var/lib/etcd-restore/member          # snap  wal` },
  { id: "e3", label: "Forbidden после переключения",
    why: "В `hostPath` опечатка. Тип `DirectoryOrCreate` создал пустой каталог, и etcd запустился как новый пустой кластер. Пропали все объекты, включая привязки RBAC, поэтому даже администратор получает `Forbidden`.",
    see: C`kubectl get deploy -A
>> # Error from server (Forbidden): deployments.apps is forbidden: User "kubernetes-admin"
>> #   cannot list resource "deployments" in API group "apps" at the cluster scope
# API отвечает, etcd работает — но данных в нём нет`,
    find: C`ssh cp-1; sudo -i
grep -n -A1 'hostPath' /etc/kubernetes/manifests/etcd.yaml | grep 'lib/etcd'
>> # 78:      path: /var/lib/etcd-restor
ls -d /var/lib/etcd*
# /var/lib/etcd  /var/lib/etcd-restor  /var/lib/etcd-restore`,
    fix: C`sed -i 's#path: /var/lib/etcd-restor$#path: /var/lib/etcd-restore#' /etc/kubernetes/manifests/etcd.yaml
rm -rf /var/lib/etcd-restor`,
    check: C`watch crictl ps --name etcd
exit; exit
kubectl get deploy -A | head            # объекты вернулись` },
] };

RV("upgrade").cases = { title: "Если что-то пошло не так", items: [
  { id: "u1", label: "apt не находит версию",
    why: "Репозиторий всё ещё указывает на ветку прошлой минорной версии. Пакетов 1.37 в ней нет.",
    see: C`apt-get install -y kubeadm='1.37.0-*'
>> # E: Version '1.37.0-*' for 'kubeadm' was not found`,
    find: C`apt-cache madison kubeadm | head -2
#   kubeadm | 1.36.4-1.1 | https://pkgs.k8s.io/core:/stable:/v1.36/deb  Packages
#   kubeadm | 1.36.3-1.1 | https://pkgs.k8s.io/core:/stable:/v1.36/deb  Packages
cat /etc/apt/sources.list.d/kubernetes.list
>> # deb [signed-by=...] https://pkgs.k8s.io/core:/stable:/v1.36/deb/ /`,
    fix: C`sed -i 's#/v1.36/#/v1.37/#' /etc/apt/sources.list.d/kubernetes.list
apt-get update`,
    check: C`apt-cache madison kubeadm | head -1
#   kubeadm | 1.37.0-1.1 | https://pkgs.k8s.io/core:/stable:/v1.37/deb  Packages` },
  { id: "u2", label: "узел показывает старую версию",
    why: "Пакет kubelet обновлён, но служба продолжает работать на старом бинарнике: её не перезапустили.",
    see: C`kubectl get nodes
# cp-1     Ready   control-plane   30d   v1.37.0
>> # node-1   Ready   <none>          30d   v1.36.2`,
    find: C`ssh node-1 'kubelet --version; systemctl show kubelet -p ActiveEnterTimestamp'
# Kubernetes v1.37.0                                   <- бинарник новый
>> # ActiveEnterTimestamp=Mon 2026-12-21 09:14:02 UTC    <- служба запущена до обновления`,
    fix: C`ssh node-1 'sudo systemctl daemon-reload && sudo systemctl restart kubelet'`,
    check: C`kubectl get node node-1          # v1.37.0` },
  { id: "u3", label: "поды не планируются на узел",
    why: "После `drain` узел остался закрытым для планирования: забыт `uncordon`.",
    see: C`kubectl get nodes
>> # node-1   Ready,SchedulingDisabled   <none>   30d   v1.37.0
kubectl describe pod <новый под> | sed -n '/Events/,$p'
# ... 0/2 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: },
#     1 node(s) were unschedulable.`,
    find: C`kubectl get node node-1 -o jsonpath='{.spec.unschedulable}{"\n"}'
# true`,
    fix: C`kubectl uncordon node-1`,
    check: C`kubectl get nodes               # Ready без SchedulingDisabled` },
] };

RV("rbac").cases = { title: "Если что-то пошло не так", items: [
  { id: "r1", label: "Forbidden: не тот субъект",
    why: "Роль и привязка созданы, но в привязке указан ServiceAccount из другого namespace: в `--serviceaccount` написано `default:deployer` вместо `dev:deployer`.",
    see: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer
>> # no
# так это выглядит для самого приложения:
# Error from server (Forbidden): deployments.apps is forbidden: User "system:serviceaccount:dev:deployer"
#   cannot create resource "deployments" in API group "apps" in the namespace "dev"`,
    find: C`kubectl -n dev describe rolebinding deployer-binding
# Role:
#   Kind:  Role
#   Name:  deploy-manager
# Subjects:
#   Kind            Name      Namespace
>> #   ServiceAccount  deployer  default`,
    fix: C`kubectl -n dev delete rolebinding deployer-binding
kubectl -n dev create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer`,
    check: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer     # yes` },
  { id: "r2", label: "Forbidden: не та группа API",
    why: "Субъект и привязка верные, но правило роли описывает `deployments` в базовой группе. Deployment-ы живут в группе `apps`.",
    see: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer
>> # no
kubectl -n dev auth can-i list pods --as=system:serviceaccount:dev:deployer
# yes                              <- привязка работает, дело в правиле`,
    find: C`kubectl -n dev get role deploy-manager -o yaml | sed -n '/rules/,$p'
# rules:
>> # - apiGroups: [""]
#   resources: ["deployments"]
#   verbs: ["get","list","watch","create","update","patch"]
kubectl api-resources | grep -w deployments
# deployments   deploy   apps/v1   true   Deployment`,
    fix: C`kubectl -n dev patch role deploy-manager --type=json \
  -p='[{"op":"replace","path":"/rules/0/apiGroups","value":["apps"]}]'`,
    check: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer     # yes` },
] };

RV("netpol").cases = { title: "Если что-то пошло не так", items: [
  { id: "n1", label: "после Egress пропал DNS",
    why: "Политика исходящего трафика разрешает только базу данных. Запросы к CoreDNS на порт 53 в неё не попали — имена перестали резолвиться.",
    see: C`kubectl -n shop exec deploy/app -- nc -zv -w 3 db 5432
>> # nc: bad address 'db'
kubectl -n shop exec deploy/app -- nc -zv -w 3 10.244.2.9 5432
# 10.244.2.9 (10.244.2.9:5432) open      <- по IP соединение разрешено`,
    find: C`kubectl -n shop describe netpol app-egress | sed -n '/Allowing egress/,$p'
>> #   Allowing egress traffic:
>> #     To Port: 5432/TCP
#     To:
#       PodSelector: app=db
#   Policy Types: Egress`,
    fix: C`kubectl -n shop patch netpol app-egress --type=json -p='[{"op":"add","path":"/spec/egress/-","value":
  {"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"kube-system"}},
          "podSelector":{"matchLabels":{"k8s-app":"kube-dns"}}}],
   "ports":[{"protocol":"UDP","port":53},{"protocol":"TCP","port":53}]}}]'`,
    check: C`kubectl -n shop exec deploy/app -- nslookup db
kubectl -n shop exec deploy/app -- nc -zv -w 3 db 5432
# db (10.96.71.15:5432) open` },
  { id: "n2", label: "разрешил, а трафик не идёт",
    why: "В правиле указан порт сервиса (80), а политика сравнивает порт пода (8080).",
    see: C`kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api
>> # wget: download timed out`,
    find: C`kubectl -n shop get svc api -o jsonpath='{.spec.ports[0].port} -> {.spec.ports[0].targetPort}{"\n"}'
# 80 -> 8080
kubectl -n shop describe netpol api-ingress | sed -n '/Allowing ingress/,/Not affecting/p'
>> #     To Port: 80/TCP
#     From:
#       PodSelector: app=web`,
    fix: C`kubectl -n shop patch netpol api-ingress --type=json \
  -p='[{"op":"replace","path":"/spec/ingress/0/ports/0/port","value":8080}]'`,
    check: C`kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api` },
] };

RV("gateway").cases = { title: "Если что-то пошло не так", items: [
  { id: "g1", label: "Gateway без адреса",
    why: "В `gatewayClassName` указан класс, которого нет. Ни один контроллер не считает этот Gateway своим, поэтому статус не обновляется.",
    see: C`kubectl -n web get gateway site-gw
# NAME      CLASS    ADDRESS   PROGRAMMED   AGE
>> # site-gw   nginxx             Unknown      3m`,
    find: C`kubectl -n web describe gateway site-gw | sed -n '/Conditions/,$p'
>> #     Message:  Waiting for controller
#     Reason:   Pending
kubectl get gatewayclass
# NAME    CONTROLLER                                   ACCEPTED
# nginx   gateway.nginx.org/nginx-gateway-controller   True`,
    fix: C`kubectl -n web get gateway site-gw -o yaml | sed 's/gatewayClassName: nginxx/gatewayClassName: nginx/' > gw.yaml
kubectl -n web delete gateway site-gw && kubectl apply -f gw.yaml`,
    check: C`kubectl -n web get gateway site-gw       # PROGRAMMED True, ADDRESS заполнен` },
  { id: "g2", label: "маршрут отвечает 500",
    why: "В `backendRefs` опечатка в имени сервиса. Gateway API предписывает отвечать 500 на запросы к правилу с несуществующим бэкендом.",
    see: C`curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: shop.example.com' http://$IP/shop
>> # 500`,
    find: C`kubectl -n web describe httproute site-route | sed -n '/Conditions/,$p'
>> #     Message:  ... Service "shopp" not found
>> #     Reason:   BackendNotFound
#     Status:   False
#     Type:     ResolvedRefs
kubectl -n web get svc
# shop   ClusterIP   10.96.18.4   80/TCP`,
    fix: C`kubectl -n web patch httproute site-route --type=json \
  -p='[{"op":"replace","path":"/spec/rules/0/backendRefs/0/name","value":"shop"}]'`,
    check: C`kubectl -n web get httproute site-route -o jsonpath='{.status.parents[0].conditions[?(@.type=="ResolvedRefs")].status}{"\n"}'   # True
curl -s -H 'Host: shop.example.com' http://$IP/shop` },
  { id: "g3", label: "маршрут отвечает 404",
    why: "HTTPRoute не привязан к Gateway: в `parentRefs` неверное имя. Маршрут существует, но ни один Gateway о нём не знает.",
    see: C`curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: shop.example.com' http://$IP/shop
>> # 404`,
    find: C`kubectl -n web get httproute site-route -o jsonpath='{.status.parents}{"\n"}'
>> # []                                 <- ни один Gateway не принял маршрут
kubectl -n web get httproute site-route -o jsonpath='{.spec.parentRefs}{"\n"}'
# [{"group":"gateway.networking.k8s.io","kind":"Gateway","name":"site-gateway"}]
kubectl -n web get gateway
# site-gw   nginx   172.18.0.7   True`,
    fix: C`kubectl -n web patch httproute site-route --type=json \
  -p='[{"op":"replace","path":"/spec/parentRefs/0/name","value":"site-gw"}]'`,
    check: C`kubectl -n web get httproute site-route -o jsonpath='{.status.parents[0].conditions[*].type}{"\n"}'   # Accepted ResolvedRefs
curl -s -H 'Host: shop.example.com' http://$IP/shop` },
] };

RV("rollout").cases = { title: "Если что-то пошло не так", items: [
  { id: "o1", label: "обновление зависло",
    why: "В новом образе опечатка. Новый под не становится Ready, а при `maxUnavailable: 0` контроллер не удаляет старые — rollout стоит на месте. Сервис при этом работает на старых подах.",
    see: C`kubectl -n apps rollout status deploy web --timeout=20s
>> # Waiting for deployment "web" rollout to finish: 1 out of 4 new replicas have been updated...
# error: timed out waiting for the condition`,
    find: C`kubectl -n apps get pods -l app=web
# web-5d9c7-2kq8x   1/1   Running            0   20m      <- четыре старых
>> # web-86f4b-x7m2p   0/1   ImagePullBackOff   0   2m       <- один новый
kubectl -n apps describe pod web-86f4b-x7m2p | grep -m1 'Failed to pull'
# ... Failed to pull image "nginx:1.27-alpne": ... not found
kubectl -n apps get rs -l app=web
# web-5d9c7   4   4   4
# web-86f4b   1   1   0`,
    fix: C`kubectl -n apps set image deploy/web web=nginx:1.27-alpine      # исправить образ
# или вернуться к рабочей версии:
# kubectl -n apps rollout undo deploy web`,
    check: C`kubectl -n apps rollout status deploy web
# deployment "web" successfully rolled out
kubectl -n apps get pods -l app=web` },
] };

RV("storage").cases = { title: "Если что-то пошло не так", items: [
  { id: "t1", label: "PVC завис в Terminating",
    why: "Заявку удаляют, пока её использует под. Защита `pvc-protection` держит объект до тех пор, пока под не исчезнет.",
    see: C`kubectl -n data delete pvc data
# persistentvolumeclaim "data" deleted        <- и команда не возвращает управление
kubectl -n data get pvc
>> # data   Terminating   pv-data   1Gi   RWO   manual   15m`,
    find: C`kubectl -n data describe pvc data | grep -E 'Finalizers|Used By'
# Finalizers:    [kubernetes.io/pvc-protection]
>> # Used By:       db`,
    fix: C`kubectl -n data get pod db -o yaml > db.yaml      # если под ещё понадобится
kubectl -n data delete pod db --now`,
    check: C`kubectl -n data get pvc                  # заявки больше нет` },
  { id: "t2", label: "под ссылается не на ту заявку",
    why: "В спецификации пода опечатка в `claimName`. Под ждёт заявку, которой не существует.",
    see: C`kubectl -n data get pod db
>> # db   0/1   Pending   0   2m
kubectl -n data describe pod db | sed -n '/Events/,$p'
>> # ... FailedScheduling ... persistentvolumeclaim "dat" not found`,
    find: C`kubectl -n data get pvc
# data   Bound   pv-data   1Gi   RWO   manual
kubectl -n data get pod db -o jsonpath='{.spec.volumes[*].persistentVolumeClaim.claimName}{"\n"}'
# dat`,
    fix: C`kubectl -n data get pod db -o yaml > db.yaml
sed -i 's/claimName: dat$/claimName: data/' db.yaml
kubectl replace --force -f db.yaml        # тома работающего пода изменить нельзя — под пересоздаётся`,
    check: C`kubectl -n data get pod db                # Running` },
] };
