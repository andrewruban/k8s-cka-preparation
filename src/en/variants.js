/* Failure variants in one format: why is the cause in one sentence; see is what you see;
   find is how to find the cause; fix is how to fix it; check is how to check it. */
const RV = id => R.find(r => r.id === id);

/* ------------------------------------------------------------------ node */
RV("node").variants = { title: "Five failures: error, search, fix", items: [
  { id: "v1", label: "kubelet is stopped", st: { kubelet: "bad" }, eg: { s: "bad", h: "bad" },
    why: "The service was stopped and removed from autostart. The kubelet is down, so the node stopped sending its status.",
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
kubectl get node node-1          # Ready within a minute` },
  { id: "v2", label: "error in config.yaml", st: { f1: "bad", kubelet: "bad" }, eg: { a1: "bad", h: "bad" },
    why: "The kubelet configuration names a file that does not exist. The service starts, crashes and restarts in a loop.",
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
  { id: "v3", label: "bad startup flag", st: { f2: "bad", kubelet: "bad" }, eg: { a2: "bad", h: "bad" },
    why: "The startup flags contain an option that this kubelet version does not have. The picture is the same, an endless restart, but the cause is in another file.",
    see: C`systemctl status kubelet --no-pager
>> #      Active: activating (auto-restart) (Result: exit-code)`,
    find: C`journalctl -u kubelet --no-pager | tail -2
>> # ... "command failed" err="failed to parse kubelet flag: unknown flag: --network-plugin"
cat /var/lib/kubelet/kubeadm-flags.env
# KUBELET_KUBEADM_ARGS="--container-runtime-endpoint=unix:///run/containerd/containerd.sock
#   --network-plugin=cni --pod-infra-container-image=registry.k8s.io/pause:3.10"
systemctl cat kubelet | grep -E 'ExecStart|EnvironmentFile'     # where else flags are set`,
    fix: C`sed -i 's/ --network-plugin=cni//' /var/lib/kubelet/kubeadm-flags.env
systemctl restart kubelet
# if you edited the unit or a drop-in (for example the binary path in ExecStart), first run:
# systemctl daemon-reload`,
    check: C`systemctl is-active kubelet       # active
exit; exit
kubectl get node node-1` },
  { id: "v4", label: "wrong API address", st: { f3: "bad" }, eg: { a3: "bad", h: "bad" },
    why: "The kubelet runs but calls the wrong place: its kubeconfig has the wrong API server port. The service status looks healthy.",
    see: C`systemctl status kubelet --no-pager
#      Active: active (running)
kubectl get node node-1
>> # node-1   NotReady   <none>   30d   v1.37.0`,
    find: C`journalctl -u kubelet --no-pager | tail -3
>> # ... "Unable to register node with API server" err="Post \"https://172.18.0.2:6433/api/v1/nodes\":
>> #     dial tcp 172.18.0.2:6433: connect: connection refused" node="node-1"
grep server /etc/kubernetes/kubelet.conf
#     server: https://172.18.0.2:6433
# the reference is on the control plane: kubectl cluster-info
#   Kubernetes control plane is running at https://172.18.0.2:6443`,
    fix: C`sed -i 's#:6433#:6443#' /etc/kubernetes/kubelet.conf
systemctl restart kubelet`,
    check: C`journalctl -u kubelet --no-pager --since '1 min ago' | grep -c 'connection refused'   # 0
exit; exit
kubectl get node node-1` },
  { id: "v5", label: "containerd is down", st: { cri: "bad", pods: "off" }, eg: { c: "bad", p: "off" },
    why: "The container runtime is stopped. The kubelet is alive and reports itself that it cannot work with containers.",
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
    check: C`crictl ps | head -3              # the container list again
systemctl is-enabled containerd   # enabled
exit; exit
kubectl get node node-1` },
] };

/* --------------------------------------------------------- control plane */
RV("cplane").variants = { title: "Five failures: error, search, fix", items: [
  { id: "c1", label: "kube-apiserver", st: { api: "bad", pki: "warn" }, eg: { k: "bad" },
    why: "The API server manifest has a typo in a certificate path. The container starts and crashes at once.",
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
# the kubelet recreates the pod; if there is no container at all, it is a YAML error:
# journalctl -u kubelet --no-pager | grep -i 'kube-apiserver.yaml' | tail -2`,
    check: C`watch crictl ps --name kube-apiserver        # Running, the attempt counter does not grow
exit; exit
kubectl get nodes` },
  { id: "c2", label: "etcd", st: { etcd: "bad", api: "warn", pki: "warn" }, eg: { ae: "bad", k: "bad" },
    why: "etcd went down, and the API server followed. Fix the lower link: if both are down, start with etcd.",
    see: C`kubectl get nodes
>> # The connection to the server cp-1:6443 was refused - did you specify the right host or port?`,
    find: C`ssh cp-1; sudo -i
crictl ps -a | grep -E 'etcd|kube-apiserver'
# a1b2c3...   Exited   etcd             9
# d4e5f6...   Exited   kube-apiserver   6
crictl logs $(crictl ps -a --name kube-apiserver -q | head -1) 2>&1 | tail -1
# ... dial tcp 127.0.0.1:2379: connect: connection refused        <- a consequence
crictl logs $(crictl ps -a --name etcd -q | head -1) 2>&1 | tail -1
>> # {"level":"fatal", ... "error":"open /etc/kubernetes/pki/etcd/server-cert.crt: no such file or directory"}
ls /etc/kubernetes/pki/etcd/
# ca.crt  ca.key  peer.crt  peer.key  server.crt  server.key ...`,
    fix: C`grep -n 'server-cert.crt' /etc/kubernetes/manifests/etcd.yaml
# 17:    - --cert-file=/etc/kubernetes/pki/etcd/server-cert.crt
sed -i 's#etcd/server-cert.crt#etcd/server.crt#' /etc/kubernetes/manifests/etcd.yaml`,
    check: C`watch crictl ps --name 'etcd|kube-apiserver'  # both Running
exit; exit
kubectl get nodes` },
  { id: "c3", label: "kube-scheduler", st: { sched: "bad" }, eg: { sa: "bad" },
    why: "The API works and old pods live on, but nobody assigns new ones to nodes. The main sign: the pod has no events at all.",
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
kubectl get pod probe -o wide                        # Running, a node is assigned` },
  { id: "c4", label: "controller-manager", st: { kcm: "bad", pki: "warn" }, eg: { ka: "bad" },
    why: "The controllers are down: top-level objects are created, but nobody turns them into ReplicaSets and pods.",
    see: C`kubectl create deploy web --image=nginx:1.27-alpine --replicas=2
kubectl get deploy,rs,pods -l app=web
# NAME                  READY   UP-TO-DATE   AVAILABLE   AGE
>> # deployment.apps/web   0/2     0            0           2m
# no ReplicaSet and no pods`,
    find: C`kubectl -n kube-system get pods | grep controller-manager
>> # kube-controller-manager-cp-1   0/1   CrashLoopBackOff   5 (30s ago)   4m
kubectl -n kube-system logs kube-controller-manager-cp-1 | tail -1
>> # ... open /etc/kubernetes/pki/ca.crt: no such file or directory
ssh cp-1 'ls /etc/kubernetes/pki/ca.crt'             # the file is on the node!
# so the container does not see it; look at the volumes:
ssh cp-1 "grep -n -A2 'hostPath' /etc/kubernetes/manifests/kube-controller-manager.yaml | grep pki"
>> # 71:      path: /etc/kubernetes/pkii`,
    fix: C`ssh cp-1; sudo -i
sed -i 's#path: /etc/kubernetes/pkii#path: /etc/kubernetes/pki#' /etc/kubernetes/manifests/kube-controller-manager.yaml
rmdir /etc/kubernetes/pkii      # the empty directory was created by a hostPath of type DirectoryOrCreate
exit; exit`,
    check: C`kubectl -n kube-system get pods | grep controller-manager   # 1/1 Running
kubectl get deploy,rs,pods -l app=web                       # 2/2, the ReplicaSet appeared` },
  { id: "c5", label: "kubelet does not see manifests", st: { man: "bad", api: "off", etcd: "off", sched: "off", kcm: "off" }, eg: { km: "bad", k: "bad", ae: "off", sa: "off", ka: "off" },
    why: "The kubelet looks for static pods in the wrong directory. It is active and the manifests are in place, but there is not a single control plane container.",
    see: C`kubectl get nodes
# The connection to the server cp-1:6443 was refused ...
ssh cp-1; sudo -i
crictl ps | grep -E 'apiserver|etcd|scheduler|controller'
>> # (empty)
ls /etc/kubernetes/manifests/
# etcd.yaml  kube-apiserver.yaml  kube-controller-manager.yaml  kube-scheduler.yaml`,
    find: C`systemctl is-active kubelet          # active
journalctl -u kubelet --no-pager | grep -i 'config path' | tail -1
>> # ... "Unable to read config path" err="path does not exist, ignoring" path="/etc/kubernetes/manifest"
grep staticPodPath /var/lib/kubelet/config.yaml
# staticPodPath: /etc/kubernetes/manifest`,
    fix: C`sed -i 's#^staticPodPath: .*#staticPodPath: /etc/kubernetes/manifests#' /var/lib/kubelet/config.yaml
systemctl restart kubelet            # the kubelet reads its configuration only at start`,
    check: C`watch 'crictl ps | grep -E "apiserver|etcd|scheduler|controller"'    # four containers
exit; exit
kubectl get nodes` },
] };

/* ----------------------------------------------------------------- service */
RV("service").variants = { title: "Six failures: error, search, fix", items: [
  { id: "s1", label: "selector", st: { svc: "bad", eps: "bad" }, eg: { se: "bad", p: "bad", ep: "off" }, sub: { eps: "no addresses" },
    why: "The service selector does not match the pod labels, so the service has no addresses.",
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
    why: "The service has addresses, but traffic goes to a port that nothing in the pod listens on.",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: can't connect to remote host (10.96.120.7): Connection refused`,
    find: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS   ENDPOINTS
>> # web-x7k2p   IPv4          8000    10.244.1.5
kubectl -n shop get pod -l app=web -o jsonpath='{.items[0].spec.containers[0].ports}{"\n"}'
# [{"containerPort":8080,"protocol":"TCP"}]
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.244.1.5:8080
# there is an answer: the application is alive, the service is to blame`,
    fix: C`kubectl -n shop patch svc web --type=json \
  -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'`,
    check: C`kubectl -n shop get svc web -o jsonpath='{.spec.ports[0].port} -> {.spec.ports[0].targetPort}{"\n"}'   # 80 -> 8080
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s3", label: "pod is not Ready", st: { pod: "warn", eps: "bad" }, eg: { ep: "bad", p: "bad" }, sub: { pod: "label app=web\n:8080, 0/1", eps: "no ready addresses" },
    why: "The pod runs but fails its readiness probe. A pod that is not ready is not added to the service, and that is by design.",
    see: C`kubectl -n shop get pods -l app=web
# NAME              READY   STATUS    RESTARTS   AGE
>> # web-7c9d5-abcde   0/1     Running   0          5m`,
    find: C`kubectl -n shop describe pod -l app=web | sed -n '/Events/,$p'
>> #   Warning  Unhealthy  ...  Readiness probe failed: HTTP probe failed with statuscode: 404
kubectl -n shop get deploy web -o jsonpath='{.spec.template.spec.containers[0].readinessProbe.httpGet}{"\n"}'
# {"path":"/ready","port":8080,"scheme":"HTTP"}
kubectl -n shop exec deploy/web -- wget -qO- -T 2 http://127.0.0.1:8080/        # the root path answers
kubectl -n shop get endpointslices -l kubernetes.io/service-name=web -o jsonpath='{.items[*].endpoints[*].conditions.ready}{"\n"}'
# false`,
    fix: C`kubectl -n shop patch deploy web --type=json \
  -p='[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/path","value":"/"}]'
kubectl -n shop rollout status deploy web`,
    check: C`kubectl -n shop get pods -l app=web          # 1/1
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s4", label: "NetworkPolicy", st: { np: "bad" }, eg: { n: "bad", p: "bad" },
    why: "The policy blocks the client: a typo in the source label and the wrong port. Packets are dropped silently, so the client waits until the timeout.",
    see: C`kubectl -n shop exec deploy/frontend -- wget -qO- -T 3 http://web
>> # wget: download timed out
kubectl -n shop exec deploy/frontend -- wget -qO- -T 3 http://10.244.1.5:8080
# wget: download timed out          <- and directly to the pod too: it is not the service`,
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
    why: "kube-proxy is down, so rules for new services do not appear on the nodes. See the full walkthrough: kube-proxy does not program services.",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: download timed out
# yet the service has addresses, and the application answers on the pod IP`,
    find: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web    # 10.244.1.5:8080 is correct
kubectl -n kube-system get pods -l k8s-app=kube-proxy
>> # kube-proxy-4xk9d   0/1   CrashLoopBackOff   7 (1m ago)   12m
kubectl -n kube-system logs ds/kube-proxy --tail=3
>> # ... KubeProxyConfiguration.Mode.ProxyMode: Invalid value: "ipvz" ...`,
    fix: C`kubectl -n kube-system get cm kube-proxy -o yaml | sed 's/mode: ipvz/mode: iptables/' | kubectl apply -f -
kubectl -n kube-system rollout restart ds kube-proxy`,
    check: C`kubectl -n kube-system rollout status ds kube-proxy
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  { id: "s6", label: "CoreDNS", st: { dns: "bad" }, eg: { d: "bad" },
    why: "The service is fine; only the translation of the name into an address is broken. See the full walkthrough: Cluster DNS does not work.",
    see: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web
>> # wget: bad address 'web'
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://10.96.120.7
# there is an answer: the ClusterIP works`,
    find: C`kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- nslookup web.shop.svc.cluster.local
>> # ** server can't find web.shop.svc.cluster.local: NXDOMAIN
kubectl -n kube-system get pods -l k8s-app=kube-dns          # both Running
kubectl -n kube-system get cm coredns -o jsonpath='{.data.Corefile}' | grep kubernetes
>> #     kubernetes cluster.lokal in-addr.arpa ip6.arpa {`,
    fix: C`kubectl -n kube-system get cm coredns -o yaml | sed 's/cluster.lokal/cluster.local/' | kubectl apply -f -
kubectl -n kube-system rollout restart deploy coredns`,
    check: C`kubectl -n kube-system rollout status deploy coredns
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
] };

/* ---------------------------------------------------------- pod statuses */
RV("podstate").variants = { title: "Six statuses: error, search, fix", items: [
  { id: "p1", label: "Pending", on: ["sch", "x1"], st: { x1: "bad" }, eg: { t1: "bad" },
    why: "The scheduler works, but no node passed the filters. The event lists the reason for each node.",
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
# if there is no event at all, look at kube-scheduler; if "unbound PersistentVolumeClaims" — kubectl get pvc`,
    fix: C`kubectl label node node-1 disktype=nvme
# or, if the task allows changing the Deployment, remove the selector:
# kubectl -n apps patch deploy render --type=json -p='[{"op":"remove","path":"/spec/template/spec/nodeSelector"}]'`,
    check: C`kubectl -n apps get pods -l app=render -o wide      # Running, NODE node-1` },
  { id: "p2", label: "ImagePullBackOff", on: ["img", "x2"], st: { x2: "bad" }, eg: { t2: "bad" },
    why: "The pod is already on a node, but the kubelet could not pull the image: the registry has no such tag.",
    see: C`kubectl -n apps get pods
>> # api-5d8f7-q4m2z   0/1   ImagePullBackOff   0   90s`,
    find: C`kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Warning  Failed   ...  Failed to pull image "busybox:1.36.99": ... busybox:1.36.99: not found
#   Warning  Failed   ...  Error: ErrImagePull
#   Normal   BackOff  ...  Back-off pulling image "busybox:1.36.99"
kubectl -n apps get deploy api -o wide          # the CONTAINERS and IMAGES columns
# if the message says "unauthorized" or "pull access denied" , you need imagePullSecrets`,
    fix: C`kubectl -n apps set image deploy/api api=busybox:1.36`,
    check: C`kubectl -n apps rollout status deploy api
kubectl -n apps get pods -l app=api` },
  { id: "p3", label: "CreateContainerConfigError", on: ["cfg", "x3"], st: { x3: "bad" }, eg: { t3: "bad" },
    why: "The image is pulled, but the container cannot be built: it refers to a Secret that does not exist. Most often it is a typo in the name.",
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
    why: "The container starts and exits at once. The log of the previous instance and the exit code show the cause: 127 means command not found.",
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
    why: "The container exceeded its memory limit and the kernel killed the process. The logs are empty: the application has no time to write anything.",
    see: C`kubectl -n apps get pods
>> # cruncher-84b6f-m9p2c   0/1   OOMKilled          3 (30s ago)   90s
# a few seconds later:   0/1   CrashLoopBackOff   3 (45s ago)   2m`,
    find: C`kubectl -n apps describe pod -l app=cruncher | grep -A6 'Last State'
#     Last State:  Terminated
>> #       Reason:    OOMKilled
>> #       Exit Code: 137
kubectl -n apps get deploy cruncher -o jsonpath='{.spec.template.spec.containers[0].resources}{"\n"}'
# {"limits":{"memory":"32Mi"},"requests":{"memory":"16Mi"}}
kubectl -n apps logs -l app=cruncher --previous       # empty or cut off`,
    fix: C`kubectl -n apps set resources deploy/cruncher --limits=memory=256Mi --requests=memory=128Mi`,
    check: C`kubectl -n apps rollout status deploy cruncher
kubectl -n apps get pods -l app=cruncher      # 1/1 Running, RESTARTS does not grow
kubectl -n apps top pod -l app=cruncher       # usage is below the limit` },
  { id: "p6", label: "Running 0/1", on: ["rdy", "x5"], st: { x5: "warn" }, eg: { t5: "bad" },
    why: "The process runs, but the readiness probe calls the wrong port. The pod gets no traffic and the rollout does not finish; there are no restarts.",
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
