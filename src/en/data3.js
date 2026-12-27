/* ==================================================================== DNS */
const R_DNS = {
  id: "dns", dom: "ts", title: "Cluster DNS does not work",
  lead: "Two different failures look different: a timeout or Connection refused means that the query did not reach CoreDNS, NXDOMAIN means that CoreDNS answered but does not know the name. The search starts from this difference.",
  task: "Applications in every namespace can no longer find services by name: `nslookup kubernetes.default.svc.cluster.local` fails from any pod. Restore cluster DNS.",
  scene: { w: 680, h: 312, alt: "Path of a DNS query: pod, service kube-dns, CoreDNS, Corefile",
    nodes: [
      { id: "pod", x: 8, y: 116, w: 156, h: 64, t: "Client pod", s: "/etc/resolv.conf\nnameserver 10.96.0.10" },
      { id: "svc", x: 208, y: 122, w: 150, h: 52, t: "Service kube-dns", s: "10.96.0.10:53" },
      { id: "eps", x: 208, y: 24, w: 150, h: 50, t: "EndpointSlice", s: "2 addresses, port 53" },
      { id: "core", x: 406, y: 116, w: 150, h: 64, t: "CoreDNS", s: "Deployment coredns\n2 pods, kube-system" },
      { id: "cm", x: 406, y: 238, w: 150, h: 50, t: "ConfigMap coredns", s: "Corefile", k: "file" },
      { id: "api", x: 590, y: 30, w: 82, h: 50, t: "API", s: "services" },
      { id: "up", x: 590, y: 122, w: 82, h: 52, t: "upstream", s: "external" },
      { id: "kubelet", x: 8, y: 238, w: 156, h: 50, t: "kubelet", s: "writes resolv.conf" },
      { id: "np", x: 208, y: 238, w: 150, h: 50, t: "NetworkPolicy", s: "pod egress" },
    ],
    edges: [
      { id: "q", a: "pod", b: "svc", t: ":53" }, { id: "f", a: "svc", b: "core" }, { id: "se", a: "svc", b: "eps", t: "selector", dash: 1 },
      { id: "cc", a: "cm", b: "core", dash: 1 }, { id: "ca", a: "core", b: "api" }, { id: "cu", a: "core", b: "up" },
      { id: "kp", a: "kubelet", b: "pod", dash: 1 }, { id: "n", a: "np", b: "pod", dash: 1 },
    ] },
  steps: [
    { t: "Reproduce it and look at the type of error", on: ["pod", "svc", "core"], eg: { q: "flow", f: "flow" },
      x: L("Check a cluster name and an external name from a temporary pod. Here CoreDNS answers (`Server: 10.96.0.10`) but does not know the cluster name: `NXDOMAIN`. So the network and the pods are fine, and the problem is in the configuration.", "Otherwise follow the chain: `Connection refused` means that service `kube-dns` has no ready addresses (look at the CoreDNS pods and the selector), a plain timeout means that packets are dropped (NetworkPolicy)."),
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local
# Server:    10.96.0.10
# Address:   10.96.0.10:53
>> # ** server can't find kubernetes.default.svc.cluster.local: NXDOMAIN
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io
# Name:      kubernetes.io
# Address:   3.33.186.135            <- external names resolve` },
    { t: "Make sure the pod asks the right server", on: ["pod", "kubelet", "svc"], eg: { kp: "flow" },
      x: "The address in the pod `resolv.conf` must equal the ClusterIP of service `kube-dns`. The kubelet writes it there from its `clusterDNS` setting.",
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- cat /etc/resolv.conf
# search default.svc.cluster.local svc.cluster.local cluster.local
# nameserver 10.96.0.10
# options ndots:5
kubectl -n kube-system get svc kube-dns
# NAME       TYPE        CLUSTER-IP   PORT(S)
# kube-dns   ClusterIP   10.96.0.10   53/UDP,53/TCP,9153/TCP` },
    { t: "Check the CoreDNS pods and the service addresses", on: ["core", "svc", "eps"], eg: { se: "flow" },
      x: "The pods run and the service has addresses, which confirms the first step: the query gets through.",
      code: C`kubectl -n kube-system get pods -l k8s-app=kube-dns -o wide
# coredns-7c65d6cfc9-4hx2p   1/1   Running   0   9m   10.244.0.3
# coredns-7c65d6cfc9-tq8wl   1/1   Running   0   9m   10.244.0.4
kubectl -n kube-system get endpointslices -l k8s-app=kube-dns
# kube-dns-gkz8n   IPv4   9153,53,53   10.244.0.3,10.244.0.4` },
    { t: "Read the Corefile", on: ["cm", "core", "api"], st: { cm: "bad" }, eg: { cc: "bad" },
      x: "Plugin `kubernetes` answers for service names, and its first argument is the cluster zone. There is a typo in it here, so queries for `*.cluster.local` go to `forward` and come back with `NXDOMAIN`.",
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
    { t: "Fix the ConfigMap and restart CoreDNS", on: ["cm", "core"], st: { cm: "ok", core: "new" }, eg: { cc: "flow" },
      x: "Save a copy before editing: a syntax error sends the pods into CrashLoopBackOff. Plugin `reload` would pick up the change on its own, but it takes up to a couple of minutes, so a restart is faster.",
      code: C`kubectl -n kube-system get cm coredns -o yaml > coredns-backup.yaml
kubectl -n kube-system edit cm coredns        # cluster.lokal -> cluster.local
>> kubectl -n kube-system rollout restart deploy coredns
kubectl -n kube-system rollout status deploy coredns` },
    { t: "Check with the same request", on: ["pod", "svc", "core", "api"], st: { core: "ok", cm: "ok" }, eg: { q: "ok", f: "ok", ca: "ok" },
      x: "Check both a cluster name and an external one: it is easy to break one while fixing the other.",
      code: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local
# Name:      kubernetes.default.svc.cluster.local
# Address:   10.96.0.1
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.io` },
  ],
  variants: { title: "Five more failures: error, search, fix", items: [
    { id: "d1", label: "Corefile syntax", st: { cm: "bad", core: "bad" }, eg: { cc: "bad", f: "bad" },
      why: "The Corefile has an unknown directive. CoreDNS cannot read its configuration and crashes on start, so nobody answers.",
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
    { id: "d2", label: "kube-dns selector", st: { svc: "bad", eps: "bad" }, eg: { se: "bad", f: "bad" }, sub: { eps: "no addresses" },
      why: "The CoreDNS pods are healthy, but service `kube-dns` does not point to them: its selector does not match the labels.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
>> # nslookup: write to '10.96.0.10': Connection refused
# ;; connection timed out; no servers could be reached`,
      find: C`kubectl -n kube-system get pods -l k8s-app=kube-dns            # both 1/1 Running
kubectl -n kube-system get endpointslices -l k8s-app=kube-dns
>> # kube-dns-gkz8n   IPv4   <unset>   <unset>
kubectl -n kube-system get svc kube-dns -o jsonpath='{.spec.selector}{"\n"}'
>> # {"k8s-app":"kube-dnss"}
kubectl -n kube-system get pods -l k8s-app=kube-dns --show-labels | head -2
# ... k8s-app=kube-dns,pod-template-hash=7c65d6cfc9`,
      fix: C`kubectl -n kube-system patch svc kube-dns -p '{"spec":{"selector":{"k8s-app":"kube-dns"}}}'`,
      check: C`kubectl -n kube-system get endpointslices -l k8s-app=kube-dns      # two addresses
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default` },
    { id: "d3", label: "no CoreDNS pods", st: { core: "bad", eps: "bad" }, eg: { f: "bad" }, sub: { core: "Deployment coredns\n0 pods", eps: "no addresses" },
      why: "Deployment `coredns` was scaled to zero replicas. The service exists and the selector is right, there is simply nobody to answer.",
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
    { id: "d4", label: "NetworkPolicy in a namespace", st: { np: "bad" }, eg: { n: "bad", q: "bad" },
      why: "DNS is broken in one namespace only: its Egress policy does not allow port 53. Everything works from other namespaces, and that is the main sign.",
      see: C`kubectl -n shop exec deploy/app -- nslookup db
>> # ;; connection timed out; no servers could be reached
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup db.shop
# Address: 10.96.71.15              <- the name resolves from namespace default`,
      find: C`kubectl -n shop get netpol
# app-egress   app=app   15m
kubectl -n shop describe netpol app-egress | sed -n '/Allowing egress/,$p'
>> #   Allowing egress traffic:
>> #     To Port: 5432/TCP
>> #     To:
>> #       PodSelector: app=db
#   Policy Types: Egress             <- there is no rule for port 53`,
      fix: C`kubectl -n shop patch netpol app-egress --type=json -p='[{"op":"add","path":"/spec/egress/-","value":
  {"to":[{"namespaceSelector":{"matchLabels":{"kubernetes.io/metadata.name":"kube-system"}},
          "podSelector":{"matchLabels":{"k8s-app":"kube-dns"}}}],
   "ports":[{"protocol":"UDP","port":53},{"protocol":"TCP","port":53}]}}]'`,
      check: C`kubectl -n shop exec deploy/app -- nslookup db
kubectl -n shop exec deploy/app -- nc -zv -w 3 db 5432
# db (10.96.71.15:5432) open` },
    { id: "d5", label: "external names", st: { up: "bad", cm: "warn" }, eg: { cu: "bad" },
      why: "Cluster names resolve, external ones do not: plugin `forward` points to an unreachable upstream server.",
      see: C`kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default
# Address: 10.96.0.1               <- cluster names are fine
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
    "Did not tell a timeout from `NXDOMAIN` and went to check the network when the error was in the Corefile (or the other way round).",
    "Fixed the ConfigMap and checked at once: CoreDNS still runs with the old configuration. Do a `rollout restart`.",
    "Edited the Corefile without a backup and got CrashLoopBackOff because of a typo.",
    "Tested from a node with `nslookup`: the node uses its own resolver, not the cluster one. Test from a pod.",
    "Tested only the short name. The short name `web` works only in its own namespace; from another one use `web.shop` or the full name.",
  ],
  verify: C`kubectl -n kube-system get deploy coredns                     # 2/2
kubectl run dns-test --rm -it --restart=Never --image=busybox:1.36 -- nslookup kubernetes.default.svc.cluster.local`,
  link: ["Debugging DNS", K8S + "tasks/administer-cluster/dns-debugging-resolution/"],
};

/* ============================================================= kube-proxy */
const R_KP = {
  id: "kproxy", dom: "ts", title: "kube-proxy does not program services",
  lead: "A ClusterIP is not a process or an interface but a set of rules on every node. kube-proxy writes them. If it stops, the old rules stay and no new ones appear.",
  task: "Service `web` (port 80) was created in namespace `shop`. It has addresses and the pod answers on its own IP, but requests to the ClusterIP and to the name hang. Services created earlier work. Find and fix the cause.",
  scene: { w: 680, h: 300, alt: "kube-proxy programs service rules on the node",
    nodes: [
      { id: "client", x: 8, y: 50, w: 140, h: 54, t: "Client pod", s: "→ 10.96.44.10:80" },
      { id: "rules", x: 200, y: 42, w: 180, h: 70, t: "Rules on the node", s: "iptables or nftables\nClusterIP → pod IP" },
      { id: "pod", x: 520, y: 50, w: 152, h: 54, t: "Pod web", s: "10.244.1.5:8080" },
      { id: "kp", x: 200, y: 206, w: 180, h: 54, t: "kube-proxy", s: "DaemonSet: a pod per node" },
      { id: "cm", x: 8, y: 206, w: 140, h: 54, t: "ConfigMap", s: "kube-proxy", k: "file" },
      { id: "api", x: 432, y: 206, w: 170, h: 54, t: "API", s: "Service, EndpointSlice" },
    ],
    edges: [
      { id: "c", a: "client", b: "rules" }, { id: "r", a: "rules", b: "pod", t: "DNAT" }, { id: "p", a: "kp", b: "rules", t: "writes rules" },
      { id: "w", a: "kp", b: "api", t: "watch" }, { id: "m", a: "cm", b: "kp", dash: 1 },
    ] },
  steps: [
    { t: "Separate kube-proxy from other causes", on: ["client", "rules", "pod"], eg: { c: "bad" },
      x: "Three facts together point to kube-proxy: the application answers on the pod IP, the EndpointSlice has addresses, and the ClusterIP times out. The selector and `targetPort` are fine.",
      code: C`kubectl -n shop get svc web; kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# web   ClusterIP   10.96.44.10   80/TCP
# web-9p4kx   IPv4   8080   10.244.1.5
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.244.1.5:8080
# there is an answer
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.96.44.10
>> # wget: download timed out` },
    { t: "Look at the DaemonSet and its pods", on: ["kp"], st: { kp: "bad" },
      x: "A DaemonSet must have one ready pod on every node: DESIRED = READY = the number of nodes.",
      code: C`kubectl -n kube-system get ds kube-proxy
# NAME         DESIRED   CURRENT   READY   UP-TO-DATE   AVAILABLE
>> # kube-proxy   3         3         0       3            0
kubectl -n kube-system get pods -l k8s-app=kube-proxy -o wide
>> # kube-proxy-4xk9d   0/1   CrashLoopBackOff   7 (1m ago)   12m   node-1
# kube-proxy-9wz2h   0/1   CrashLoopBackOff   7 (1m ago)   12m   node-2
# kube-proxy-kq7lm   0/1   CrashLoopBackOff   7 (1m ago)   12m   cp-1` },
    { t: "Read the log", on: ["kp", "cm"], st: { kp: "bad" }, eg: { m: "bad" },
      x: "kube-proxy validates its configuration on start and names the field it did not like.",
      code: C`kubectl -n kube-system logs ds/kube-proxy --tail=3
>> # ... "command failed" err="failed validate: KubeProxyConfiguration.Mode.ProxyMode: Invalid value: \"ipvz\":
>> #     must be iptables, ipvs, nftables or blank ..."` },
    { t: "Find that field in the ConfigMap", on: ["cm"], st: { cm: "bad", kp: "bad" },
      x: "The configuration is in key `config.conf`. Allowed modes: `iptables`, `nftables`, `ipvs` (deprecated since v1.35) or an empty string, which means `iptables` on Linux.",
      code: C`kubectl -n kube-system get cm kube-proxy -o yaml | grep -n 'mode:'
>> # 31:    mode: ipvz` },
    { t: "Fix it and restart the pods", on: ["cm", "kp"], st: { cm: "ok", kp: "new" }, eg: { m: "flow" },
      x: "kube-proxy does not reread its ConfigMap on the fly: without a pod restart the fix has no effect.",
      code: C`kubectl -n kube-system edit cm kube-proxy             # mode: "iptables"
>> kubectl -n kube-system rollout restart ds kube-proxy
kubectl -n kube-system rollout status ds kube-proxy` },
    { t: "Check the rules and the service itself", on: ["client", "rules", "pod", "kp", "api"], st: { kp: "ok", cm: "ok" }, eg: { c: "ok", r: "ok", p: "ok", w: "ok" },
      x: "You can see the rule for the service on any node: this is what a ClusterIP is made of.",
      code: C`kubectl -n kube-system get ds kube-proxy               # READY 3
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
ssh node-1 'sudo iptables-save | grep "shop/web"' | head -3
# -A KUBE-SERVICES -d 10.96.44.10/32 -p tcp -m comment --comment "shop/web cluster IP" ...` },
  ],
  variants: { title: "Three more failures: error, search, fix", items: [
    { id: "k1", label: "DaemonSet without pods", st: { kp: "bad", rules: "warn" }, eg: { p: "bad", c: "bad" }, sub: { kp: "DaemonSet: 0 pods" },
      why: "The `nodeSelector` of the DaemonSet was changed: no node matches it, so there are no pods at all. No errors and no restarts, just nothing.",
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
kubectl -n kube-system get ds kube-proxy           # DESIRED = READY = number of nodes
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
    { id: "k2", label: "wrong image", st: { kp: "bad" }, eg: { p: "bad", c: "bad" },
      why: "The DaemonSet has an image tag that does not exist. The kube-proxy version must match the cluster version.",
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
    { id: "k3", label: "wrong API address", st: { cm: "bad", kp: "warn" }, eg: { w: "bad", m: "bad" },
      why: "The kube-proxy pods are `Running` but cannot read services: their kubeconfig (key `kubeconfig.conf` of the same ConfigMap) has the wrong API address. The pod status is misleading here, so read the log.",
      see: C`kubectl -n kube-system get pods -l k8s-app=kube-proxy
# kube-proxy-4xk9d   1/1   Running   0   6m          <- looks healthy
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
    "Kept fixing the service: changed the selector and `targetPort` although the EndpointSlice addresses were right. First separate the causes with three requests.",
    "Fixed the ConfigMap but did not restart the DaemonSet.",
    "Trusted the `Running` status. kube-proxy can run and still get no data from the API, so read the log.",
    "Tested an old service. Its rules are left from before; test the service that was created after the failure.",
  ],
  verify: C`kubectl -n kube-system get ds kube-proxy
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web.shop.svc.cluster.local`,
  link: ["Debugging services", K8S + "tasks/debug/debug-application/debug-service/"],
};
R.splice(R.findIndex(r => r.id === "podstate") + 1, 0, R_DNS, R_KP);

/* ===================================== typical problems in configuration tasks */
RV("etcd").cases = { title: "If something went wrong", items: [
  { id: "e1", label: "snapshot save hangs",
    why: "The command was run without certificates. etcd requires mutual TLS authentication, and the client keeps retrying the connection without printing an error.",
    see: C`etcdctl snapshot save /opt/backup/etcd.db
# {"level":"info", ... "msg":"created temporary db file","path":"/opt/backup/etcd.db.part"}
>> # nothing more is printed, stop it with Ctrl+C`,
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
    why: "In etcd 3.6 the restore was removed from `etcdctl`. Commands from old guides no longer work.",
    see: C`etcdctl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore
>> # Error: unknown flag: --data-dir`,
    find: C`etcdctl version
# etcdctl version: 3.7.0
etcdctl snapshot --help | sed -n '/^COMMANDS/,/^$/p'
#   save    Stores an etcd node backend snapshot to a given file       <- no restore, no status
which etcdutl`,
    fix: C`etcdutl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore`,
    check: C`ls /var/lib/etcd-restore/member          # snap  wal` },
  { id: "e3", label: "Forbidden after the switch",
    why: "There is a typo in `hostPath`. Type `DirectoryOrCreate` created an empty directory, and etcd started as a new empty cluster. All objects are gone, RBAC bindings included, so even the administrator gets `Forbidden`.",
    see: C`kubectl get deploy -A
>> # Error from server (Forbidden): deployments.apps is forbidden: User "kubernetes-admin"
>> #   cannot list resource "deployments" in API group "apps" at the cluster scope
# the API answers and etcd runs, but there is no data in it`,
    find: C`ssh cp-1; sudo -i
grep -n -A1 'hostPath' /etc/kubernetes/manifests/etcd.yaml | grep 'lib/etcd'
>> # 78:      path: /var/lib/etcd-restor
ls -d /var/lib/etcd*
# /var/lib/etcd  /var/lib/etcd-restor  /var/lib/etcd-restore`,
    fix: C`sed -i 's#path: /var/lib/etcd-restor$#path: /var/lib/etcd-restore#' /etc/kubernetes/manifests/etcd.yaml
rm -rf /var/lib/etcd-restor`,
    check: C`watch crictl ps --name etcd
exit; exit
kubectl get deploy -A | head            # the objects are back` },
] };

RV("upgrade").cases = { title: "If something went wrong", items: [
  { id: "u1", label: "apt does not find the version",
    why: "The repository still points to the branch of the previous minor version. It has no 1.37 packages.",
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
  { id: "u2", label: "node shows the old version",
    why: "The kubelet package is upgraded, but the service still runs the old binary because it was not restarted.",
    see: C`kubectl get nodes
# cp-1     Ready   control-plane   30d   v1.37.0
>> # node-1   Ready   <none>          30d   v1.36.2`,
    find: C`ssh node-1 'kubelet --version; systemctl show kubelet -p ActiveEnterTimestamp'
# Kubernetes v1.37.0                                   <- the binary is new
>> # ActiveEnterTimestamp=Mon 2026-12-21 09:14:02 UTC    <- the service was started before the upgrade`,
    fix: C`ssh node-1 'sudo systemctl daemon-reload && sudo systemctl restart kubelet'`,
    check: C`kubectl get node node-1          # v1.37.0` },
  { id: "u3", label: "pods are not scheduled to the node",
    why: "After `drain` the node stayed closed for scheduling: `uncordon` was forgotten.",
    see: C`kubectl get nodes
>> # node-1   Ready,SchedulingDisabled   <none>   30d   v1.37.0
kubectl describe pod <new pod> | sed -n '/Events/,$p'
# ... 0/2 nodes are available: 1 node(s) had untolerated taint {node-role.kubernetes.io/control-plane: },
#     1 node(s) were unschedulable.`,
    find: C`kubectl get node node-1 -o jsonpath='{.spec.unschedulable}{"\n"}'
# true`,
    fix: C`kubectl uncordon node-1`,
    check: C`kubectl get nodes               # Ready without SchedulingDisabled` },
] };

RV("rbac").cases = { title: "If something went wrong", items: [
  { id: "r1", label: "Forbidden: wrong subject",
    why: "The role and the binding exist, but the binding names a ServiceAccount from another namespace: `--serviceaccount` says `default:deployer` instead of `dev:deployer`.",
    see: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer
>> # no
# this is what the application itself sees:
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
  { id: "r2", label: "Forbidden: wrong API group",
    why: "The subject and the binding are right, but the role rule describes `deployments` in the core group. Deployments live in group `apps`.",
    see: C`kubectl -n dev auth can-i create deployments --as=system:serviceaccount:dev:deployer
>> # no
kubectl -n dev auth can-i list pods --as=system:serviceaccount:dev:deployer
# yes                              <- the binding works, the rule is the problem`,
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

RV("netpol").cases = { title: "If something went wrong", items: [
  { id: "n1", label: "DNS is gone after Egress",
    why: "The egress policy allows only the database. Queries to CoreDNS on port 53 are not in it, so names stopped resolving.",
    see: C`kubectl -n shop exec deploy/app -- nc -zv -w 3 db 5432
>> # nc: bad address 'db'
kubectl -n shop exec deploy/app -- nc -zv -w 3 10.244.2.9 5432
# 10.244.2.9 (10.244.2.9:5432) open      <- the connection by IP is allowed`,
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
  { id: "n2", label: "allowed, but no traffic",
    why: "The rule names the service port (80), while the policy compares the pod port (8080).",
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

RV("gateway").cases = { title: "If something went wrong", items: [
  { id: "g1", label: "Gateway without an address",
    why: "`gatewayClassName` names a class that does not exist. No controller considers this Gateway its own, so the status is not updated.",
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
    check: C`kubectl -n web get gateway site-gw       # PROGRAMMED True, ADDRESS is set` },
  { id: "g2", label: "route answers 500",
    why: "There is a typo in the service name in `backendRefs`. Gateway API requires a 500 answer for a rule whose backend does not exist.",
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
  { id: "g3", label: "route answers 404",
    why: "The HTTPRoute is not attached to the Gateway: `parentRefs` has the wrong name. The route exists, but no Gateway knows about it.",
    see: C`curl -s -o /dev/null -w '%{http_code}\n' -H 'Host: shop.example.com' http://$IP/shop
>> # 404`,
    find: C`kubectl -n web get httproute site-route -o jsonpath='{.status.parents}{"\n"}'
>> # []                                 <- no Gateway accepted the route
kubectl -n web get httproute site-route -o jsonpath='{.spec.parentRefs}{"\n"}'
# [{"group":"gateway.networking.k8s.io","kind":"Gateway","name":"site-gateway"}]
kubectl -n web get gateway
# site-gw   nginx   172.18.0.7   True`,
    fix: C`kubectl -n web patch httproute site-route --type=json \
  -p='[{"op":"replace","path":"/spec/parentRefs/0/name","value":"site-gw"}]'`,
    check: C`kubectl -n web get httproute site-route -o jsonpath='{.status.parents[0].conditions[*].type}{"\n"}'   # Accepted ResolvedRefs
curl -s -H 'Host: shop.example.com' http://$IP/shop` },
] };

RV("rollout").cases = { title: "If something went wrong", items: [
  { id: "o1", label: "update is stuck",
    why: "There is a typo in the new image. The new pod does not become Ready, and with `maxUnavailable: 0` the controller does not remove the old ones, so the rollout stands still. The service keeps working on the old pods.",
    see: C`kubectl -n apps rollout status deploy web --timeout=20s
>> # Waiting for deployment "web" rollout to finish: 1 out of 4 new replicas have been updated...
# error: timed out waiting for the condition`,
    find: C`kubectl -n apps get pods -l app=web
# web-5d9c7-2kq8x   1/1   Running            0   20m      <- four old pods
>> # web-86f4b-x7m2p   0/1   ImagePullBackOff   0   2m       <- one new pod
kubectl -n apps describe pod web-86f4b-x7m2p | grep -m1 'Failed to pull'
# ... Failed to pull image "nginx:1.27-alpne": ... not found
kubectl -n apps get rs -l app=web
# web-5d9c7   4   4   4
# web-86f4b   1   1   0`,
    fix: C`kubectl -n apps set image deploy/web web=nginx:1.27-alpine      # fix the image
# or go back to the working version:
# kubectl -n apps rollout undo deploy web`,
    check: C`kubectl -n apps rollout status deploy web
# deployment "web" successfully rolled out
kubectl -n apps get pods -l app=web` },
] };

RV("storage").cases = { title: "If something went wrong", items: [
  { id: "t1", label: "PVC hangs in Terminating",
    why: "The claim is being deleted while a pod uses it. The `pvc-protection` finalizer holds the object until the pod is gone.",
    see: C`kubectl -n data delete pvc data
# persistentvolumeclaim "data" deleted        <- and the command does not return
kubectl -n data get pvc
>> # data   Terminating   pv-data   1Gi   RWO   manual   15m`,
    find: C`kubectl -n data describe pvc data | grep -E 'Finalizers|Used By'
# Finalizers:    [kubernetes.io/pvc-protection]
>> # Used By:       db`,
    fix: C`kubectl -n data get pod db -o yaml > db.yaml      # if you still need the pod
kubectl -n data delete pod db --now`,
    check: C`kubectl -n data get pvc                  # the claim is gone` },
  { id: "t2", label: "pod refers to the wrong claim",
    why: "There is a typo in `claimName` in the pod spec. The pod waits for a claim that does not exist.",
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
kubectl replace --force -f db.yaml        # volumes of an existing pod cannot be changed, so the pod is recreated`,
    check: C`kubectl -n data get pod db                # Running` },
] };
