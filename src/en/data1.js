const L = (...a) => a.join("\n");
const C = String.raw;

/* ============================================================ cluster map */
R.push({
  id: "map", dom: "", title: "Cluster map: the path of one Deployment",
  lead: "Almost every exam task is one link of this chain. Once you see who hands work to whom, the symptom itself points to the broken component.",
  task: "What happens between `kubectl create deployment web --image=nginx --replicas=2` and a pod answering a request? Go through five steps and remember the symptom each failed link gives.",
  scene: { w: 680, h: 400, alt: "Components of the control plane and a worker node",
    groups: [{ x: 122, y: 10, w: 548, h: 150, label: "control plane" }, { x: 122, y: 185, w: 548, h: 205, label: "worker node" }],
    nodes: [
      { id: "kubectl", x: 8, y: 58, w: 96, h: 46, t: "kubectl", s: "you" },
      { id: "api", x: 140, y: 55, w: 140, h: 50, t: "kube-apiserver", s: ":6443" },
      { id: "etcd", x: 330, y: 28, w: 110, h: 46, t: "etcd", s: ":2379" },
      { id: "kcm", x: 330, y: 98, w: 170, h: 46, t: "controller-manager", s: "Deployment → RS → Pod" },
      { id: "sched", x: 525, y: 60, w: 132, h: 46, t: "kube-scheduler", s: "picks a node" },
      { id: "kubelet", x: 140, y: 225, w: 130, h: 46, t: "kubelet", s: "systemd service" },
      { id: "cri", x: 310, y: 225, w: 120, h: 46, t: "containerd", s: "CRI" },
      { id: "cni", x: 470, y: 225, w: 120, h: 46, t: "CNI", s: "pod network" },
      { id: "pod", x: 310, y: 318, w: 120, h: 50, t: "Pod", s: "10.244.1.5" },
      { id: "proxy", x: 470, y: 320, w: 150, h: 46, t: "kube-proxy", s: "Service rules" },
    ],
    edges: [
      { id: "e1", a: "kubectl", b: "api" }, { id: "e2", a: "api", b: "etcd" }, { id: "e3", a: "kcm", b: "api" }, { id: "e4", a: "sched", b: "api" },
      { id: "e5", a: "kubelet", b: "api" }, { id: "e6", a: "kubelet", b: "cri" }, { id: "e7", a: "cri", b: "pod" }, { id: "e8", a: "cni", b: "pod" }, { id: "e9", a: "proxy", b: "api", dash: 1 },
    ] },
  steps: [
    { t: "The API server accepts the object and writes it to etcd", on: ["kubectl", "api", "etcd"], eg: { e1: "flow", e2: "flow" },
      x: L("The request goes through authentication, authorization (RBAC) and admission controllers (quotas, LimitRange, Pod Security). Only then does the Deployment object reach etcd.",
        "**If broken:** `kubectl` answers `connection refused` or hangs. The API server and etcd are static pods, so inspect them on the node with `crictl`."),
      code: C`kubectl create deployment web --image=nginx:1.27-alpine --replicas=2
kubectl get deploy web          # the object exists, there are no pods yet` },
    { t: "The controller-manager creates a ReplicaSet and pods", on: ["kcm", "api"], eg: { e3: "flow" },
      x: L("The Deployment controller sees the new object and creates a ReplicaSet, and the ReplicaSet controller creates two pods. The pods have no node yet: `spec.nodeName` is empty, the status is `Pending`.",
        "**If broken:** the Deployment exists, but there is no ReplicaSet and no pods at all. Scaling does not work either."),
      code: C`kubectl get deploy,rs,pods -l app=web
kubectl -n kube-system get pods | grep controller-manager` },
    { t: "The scheduler picks a node", on: ["sched", "api"], eg: { e4: "flow" },
      x: L("The scheduler filters nodes (taints, affinity, free resources, volume binding), scores the rest and writes the node name into the pod.",
        "**If broken:** pods hang in `Pending`, and `describe pod` shows no events. If there is a `FailedScheduling` event, the scheduler works and simply found no node."),
      code: C`kubectl get pods -o wide                      # the NODE column is empty
kubectl describe pod <pod> | sed -n '/Events/,$p'` },
    { t: "kubelet starts the containers", on: ["kubelet", "cri", "cni", "pod"], eg: { e5: "flow", e6: "flow", e7: "flow", e8: "flow" },
      x: L("The kubelet on the chosen node sees its pod and asks containerd to pull the image and start the containers; the CNI plugin gives the pod an IP and connects it to the network.",
        "**If broken:** the node is `NotReady` (kubelet or containerd), `ImagePullBackOff` (image), `CreateContainerConfigError` (missing ConfigMap or Secret), a long `ContainerCreating` (CNI, volumes)."),
      code: C`kubectl get nodes
kubectl describe pod <pod> | sed -n '/Events/,$p'
# on the node:
systemctl status kubelet containerd
crictl ps -a` },
    { t: "The pod becomes Ready and joins the Service", on: ["pod", "proxy", "kubelet"], eg: { e9: "flow" }, st: { pod: "ok" },
      x: L("The kubelet runs the probes and reports the status. A ready pod is added to the EndpointSlice of the service, and kube-proxy on every node turns the ClusterIP into the pod address.",
        "**If broken:** the pod is `Running` but `0/1` (readiness); the service has no addresses (selector); a new service is unreachable while old ones work (kube-proxy)."),
      code: C`kubectl expose deploy web --port=80
kubectl get endpointslices -l kubernetes.io/service-name=web
kubectl -n kube-system get pods -l k8s-app=kube-proxy` },
  ],
  traps: [
    "A Deployment without a ReplicaSet points to the controller-manager. A `Pending` pod without events points to the scheduler. Do not confuse this with a lack of resources: that case has a `FailedScheduling` event.",
    "Control plane components are not systemd services but static pods. There is no `systemctl restart kube-apiserver`.",
    "kubelet and containerd are the opposite, they are services: check them with `systemctl` and `journalctl`, not `kubectl logs`.",
  ],
  verify: C`kubectl get nodes
kubectl -n kube-system get pods -o wide
kubectl get --raw='/readyz?verbose' | tail -3`,
  link: ["Kubernetes components", K8S + "concepts/overview/components/"],
});

/* ================================================================== node */
R.push({
  id: "node", dom: "ts", title: "Node NotReady",
  lead: "The most common task of the domain. A node stops reporting when one link breaks: systemd → kubelet → containerd, or kubelet → API.",
  task: L("Node `node-1` is in state `NotReady`. Find the cause and bring the node back. The fix must survive a reboot.", "", "Connect with: `ssh node-1`."),
  scene: { w: 680, h: 320, alt: "Node: systemd, kubelet, containerd and configuration files",
    groups: [{ x: 8, y: 10, w: 190, h: 110, label: "control plane" }, { x: 222, y: 10, w: 450, h: 300, label: "node-1" }],
    nodes: [
      { id: "api", x: 24, y: 48, w: 158, h: 50, t: "kube-apiserver", s: ":6443" },
      { id: "systemd", x: 240, y: 40, w: 150, h: 36, t: "systemd" },
      { id: "kubelet", x: 240, y: 122, w: 150, h: 50, t: "kubelet", s: "kubelet.service" },
      { id: "cri", x: 240, y: 232, w: 150, h: 50, t: "containerd", s: "containerd.service" },
      { id: "f1", x: 446, y: 40, w: 212, h: 46, t: "config.yaml", s: "/var/lib/kubelet/", k: "file" },
      { id: "f2", x: 446, y: 100, w: 212, h: 46, t: "kubeadm-flags.env", s: "/var/lib/kubelet/", k: "file" },
      { id: "f3", x: 446, y: 160, w: 212, h: 46, t: "kubelet.conf", s: "/etc/kubernetes/", k: "file" },
      { id: "pods", x: 446, y: 235, w: 212, h: 44, t: "pod containers", s: "crictl ps" },
    ],
    edges: [
      { id: "s", a: "systemd", b: "kubelet", t: "starts", dy: 4 }, { id: "h", a: "kubelet", b: "api", t: "node status" }, { id: "c", a: "kubelet", b: "cri", t: "CRI", dy: 4 },
      { id: "p", a: "cri", b: "pods" }, { id: "a1", a: "f1", b: "kubelet", dash: 1 }, { id: "a2", a: "f2", b: "kubelet", dash: 1 }, { id: "a3", a: "f3", b: "kubelet", dash: 1 },
    ] },
  steps: [
    { t: "See what the API says", on: ["api", "kubelet"], eg: { h: "bad" },
      x: L("`NotReady` means that the kubelet stopped sending its status or reported a problem itself. The Conditions section tells you which case this is:",
        "- `Kubelet stopped posting node status`: the kubelet is down or cannot reach the API;", "- `container runtime is down`: the kubelet is alive, containerd does not answer."),
      code: C`kubectl get nodes
kubectl describe node node-1 | sed -n '/Conditions/,/Addresses/p'` },
    { t: "Go to the node and check the kubelet service", on: ["systemd", "kubelet"], eg: { s: "flow" },
      x: L("Three possible answers from `systemctl status` narrow the search at once:", "- `inactive (dead)`: the service was stopped; also look for `disabled`;", "- `activating (auto-restart)`: the kubelet crashes on start, the error is in its files;", "- `active (running)`: the kubelet works, the problem is the connection to the API or containerd."),
      code: C`ssh node-1
sudo -i
systemctl status kubelet --no-pager` },
    { t: "Read the journal: it names the file", on: ["kubelet", "f1", "f2", "f3"],
      x: "The kubelet writes the exact reason to the journal: a file name, a flag or an address. Read the last lines, not the whole journal.",
      code: C`journalctl -u kubelet --no-pager | tail -30
# examples of what you may find there:
#   failed to load kubelet config file ... /var/lib/kubelet/config.yaml
#   unable to load client CA file /etc/kubernetes/pki/ca-root.crt: no such file
#   dial tcp 172.18.0.2:6433: connect: connection refused
#   unknown flag: --container-runtime-endpointt` },
    { t: "Fix what you found", on: ["f1", "f2", "f3", "cri"],
      x: "Change exactly what the journal named. You can compare the file with a healthy node next to it. The failure variants are in the block below.",
      code: C`vim /var/lib/kubelet/config.yaml          # kubelet configuration
vim /var/lib/kubelet/kubeadm-flags.env    # startup flags
vim /etc/kubernetes/kubelet.conf          # API address and certificate
systemctl status containerd               # container runtime` },
    { t: "Start the service so that it survives a reboot", on: ["systemd", "kubelet", "api"], st: { kubelet: "ok" }, eg: { s: "ok", h: "ok" },
      x: "`enable --now` both starts the service and puts it back into autostart. After editing a unit file or a drop-in, run `daemon-reload` first. At the end return to the original host.",
      code: C`systemctl daemon-reload
>> systemctl enable --now kubelet
systemctl is-active kubelet; systemctl is-enabled kubelet
exit; exit
kubectl get nodes -w` },
  ],
  traps: [
    "Fixed the file but did not restart the kubelet. The kubelet reads its configuration only at start.",
    "Ran `systemctl start` without `enable`: the service will not survive a reboot.",
    "Stayed on the node after the task. The next task starts from the original host: leave with `exit`.",
    "Looked for the cause in `kubectl logs`. The kubelet is a systemd service, its log is `journalctl -u kubelet`.",
  ],
  verify: C`kubectl get node node-1 -o jsonpath='{.status.conditions[?(@.type=="Ready")].status}{"\n"}'   # True
ssh node-1 'systemctl is-enabled kubelet; systemctl is-active kubelet'                       # enabled, active`,
  link: ["Troubleshooting clusters", K8S + "tasks/debug/debug-cluster/"],
});

/* ========================================================= control plane */
R.push({
  id: "cplane", dom: "ts", title: "Broken control plane component",
  lead: "Control plane components are static pods: the kubelet reads their manifests from a directory on the node. You fix them by editing a file, and you look for the cause without kubectl.",
  task: L("After a configuration change the cluster stopped responding: `kubectl get nodes` returns `connection refused`. Restore the control plane on node `cp-1`.", "", "Connect with: `ssh cp-1`."),
  scene: { w: 680, h: 372, alt: "Control plane static pods and the kubelet",
    groups: [{ x: 122, y: 10, w: 550, h: 352, label: "cp-1" }],
    nodes: [
      { id: "kubectl", x: 8, y: 42, w: 100, h: 46, t: "kubectl", s: "from the host" },
      { id: "api", x: 290, y: 40, w: 160, h: 50, t: "kube-apiserver", s: "static pod" },
      { id: "etcd", x: 510, y: 40, w: 148, h: 50, t: "etcd", s: "static pod" },
      { id: "sched", x: 290, y: 140, w: 160, h: 50, t: "kube-scheduler", s: "static pod" },
      { id: "kcm", x: 480, y: 140, w: 178, h: 50, t: "controller-manager", s: "static pod" },
      { id: "kubelet", x: 140, y: 250, w: 116, h: 50, t: "kubelet", s: "systemd" },
      { id: "man", x: 290, y: 240, w: 250, h: 46, t: "/etc/kubernetes/manifests/", s: "staticPodPath: 4 manifests", k: "file" },
      { id: "pki", x: 290, y: 302, w: 250, h: 46, t: "/etc/kubernetes/pki, *.conf", s: "certificates, kubeconfig", k: "file" },
    ],
    edges: [
      { id: "k", a: "kubectl", b: "api" }, { id: "ae", a: "api", b: "etcd", t: ":2379" }, { id: "sa", a: "sched", b: "api" }, { id: "ka", a: "kcm", b: "api" },
      { id: "km", a: "kubelet", b: "man", t: "reads" },
    ] },
  steps: [
    { t: "Symptom: the API is unavailable", on: ["kubectl", "api"], st: { api: "bad" }, eg: { k: "bad" },
      x: "`connection refused` on port 6443 means that no kube-apiserver process listens on the port. `kubectl` is useless from here on, so work on the node.",
      code: C`kubectl get nodes
# The connection to the server cp-1:6443 was refused
ssh cp-1; sudo -i` },
    { t: "Find the container and its state", on: ["api", "kubelet"], st: { api: "bad" },
      x: L("`crictl ps -a` shows both running and exited containers. Two cases:", "- the container exists and keeps restarting: read its log;", "- there is no container at all: the kubelet could not parse the manifest (a YAML error), see `journalctl -u kubelet`."),
      code: C`crictl ps -a | grep kube-apiserver
# 3f1c...  Exited  kube-apiserver  12  ...` },
    { t: "Read the container log", on: ["api", "etcd"], st: { api: "bad" }, eg: { ae: "bad" },
      x: "The log names the cause directly. Here the API server calls etcd on the wrong port.",
      code: C`crictl logs $(crictl ps -a --name kube-apiserver -q | head -1) 2>&1 | tail -5
#   dial tcp 127.0.0.1:2377: connect: connection refused
# if crictl is unavailable, use the log files:
ls /var/log/pods/kube-system_kube-apiserver-*/kube-apiserver/` },
    { t: "Compare the manifest with reality", on: ["man", "api", "etcd"], st: { man: "warn" },
      x: "The right value can almost always be taken from a neighbouring manifest: the etcd address from `etcd.yaml`, certificate paths from the `pki` directory.",
      code: C`grep -n etcd-servers /etc/kubernetes/manifests/kube-apiserver.yaml
>> #   - --etcd-servers=https://127.0.0.1:2377
grep -n listen-client-urls /etc/kubernetes/manifests/etcd.yaml
#   - --listen-client-urls=https://127.0.0.1:2379,https://172.18.0.2:2379` },
    { t: "Fix the file, the kubelet does the rest", on: ["man", "kubelet", "api"], st: { man: "ok", api: "new" }, eg: { km: "flow" },
      x: "The kubelet watches the directory and recreates the pod when the file changes. Nothing needs a restart, but it can take up to a minute. Make a copy of the manifest before editing, but not in the same directory, or the kubelet will read the copy too.",
      code: C`cp /etc/kubernetes/manifests/kube-apiserver.yaml /root/kube-apiserver.yaml.bak
sed -i 's#127.0.0.1:2377#127.0.0.1:2379#' /etc/kubernetes/manifests/kube-apiserver.yaml
watch crictl ps --name kube-apiserver` },
    { t: "Check", on: ["kubectl", "api", "etcd"], st: { api: "ok" }, eg: { k: "ok", ae: "ok" },
      x: "If the pod does not appear in a minute or two: `systemctl restart kubelet`, then `journalctl -u kubelet` again.",
      code: C`exit; exit
kubectl get nodes
kubectl -n kube-system get pods` },
  ],
  traps: [
    "Expected an instant result. The kubelet recreates a static pod in 20–60 seconds.",
    "Fixed the manifest, but the component still does not start: after several crashes the kubelet pauses for up to 5 minutes. `systemctl restart kubelet` clears the pause.",
    "Left a backup of the manifest in `/etc/kubernetes/manifests`. The kubelet runs everything in that directory, `*.bak` included; it skips only files whose name starts with a dot.",
    "Tried to delete the broken pod with `kubectl delete`. A static pod is recreated from its file, so edit the file.",
    "Restarted the kubelet after editing a manifest but forgot to do it after editing `config.yaml`. It is the other way round: manifests are picked up automatically, the kubelet configuration is not.",
  ],
  verify: C`kubectl get --raw=/readyz                       # ok
kubectl -n kube-system get pods -l tier=control-plane
kubectl run check --image=registry.k8s.io/pause:3.10 --restart=Never && kubectl get pod check -o wide`,
  link: ["Static pods", K8S + "tasks/configure-pod-container/static-pod/"],
});

/* ================================================================= service */
R.push({
  id: "service", dom: "ts", title: "Service does not respond",
  lead: "A request to a service passes five links. Three test requests from a client pod show where it gets lost.",
  task: "In namespace `shop` application `web` is running, but requests to `http://web.shop.svc.cluster.local` fail. Find and fix the cause. The Deployment must not be changed.",
  scene: { w: 680, h: 320, alt: "Request path: client, CoreDNS, Service, EndpointSlice, Pod",
    nodes: [
      { id: "client", x: 8, y: 126, w: 104, h: 50, t: "client", s: "client pod" },
      { id: "dns", x: 150, y: 20, w: 140, h: 50, t: "CoreDNS", s: "name → ClusterIP" },
      { id: "svc", x: 170, y: 120, w: 180, h: 64, t: "Service web", s: "selector: app=web\nport 80 → targetPort 8080" },
      { id: "eps", x: 400, y: 20, w: 160, h: 50, t: "EndpointSlice", s: "10.244.1.5:8080" },
      { id: "pod", x: 520, y: 120, w: 152, h: 64, t: "Pod web-7c9", s: "label app=web\n:8080, Ready" },
      { id: "proxy", x: 170, y: 250, w: 180, h: 50, t: "kube-proxy", s: "ClusterIP → pod IP" },
      { id: "np", x: 520, y: 250, w: 152, h: 50, t: "NetworkPolicy", s: "filter at the pod" },
    ],
    edges: [
      { id: "d", a: "client", b: "dns", t: "1. name" }, { id: "c", a: "client", b: "svc", t: "2." }, { id: "p", a: "svc", b: "pod", t: "3. :8080" },
      { id: "se", a: "svc", b: "eps", t: "selector", dash: 1 }, { id: "ep", a: "eps", b: "pod", dash: 1 }, { id: "ps", a: "proxy", b: "svc", t: "rules", dash: 1 }, { id: "n", a: "np", b: "pod", dash: 1 },
    ] },
  steps: [
    { t: "Three requests that locate the problem", on: ["client", "dns", "svc", "pod"],
      x: L("Start a temporary pod and call the application in three ways. Compare the results:", "- the name does not resolve but the ClusterIP works → **DNS**;", "- the ClusterIP fails but the pod IP works → **selector, targetPort or kube-proxy**;", "- the pod IP fails → **the application itself or a NetworkPolicy**.", "Note the type of error: `Connection refused` comes at once, a timeout is a sign of dropped packets."),
      code: C`kubectl -n shop get svc web -o wide; kubectl -n shop get pods -o wide
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- sh
  wget -qO- -T 3 http://web                 # by name
  wget -qO- -T 3 http://10.96.120.7         # by ClusterIP
  wget -qO- -T 3 http://10.244.1.5:8080     # by pod IP` },
    { t: "Does the service have addresses", on: ["svc", "eps", "pod"], eg: { se: "flow", ep: "flow" },
      x: "An EndpointSlice is the list of ready pods that match the selector. If it is empty, the selector does not match the labels or the pods are not Ready.",
      code: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
# NAME        ADDRESSTYPE   PORTS     ENDPOINTS
>> # web-x7k2p   IPv4          <unset>   <unset>` },
    { t: "Compare the selector with the pod labels", on: ["svc", "pod"], st: { svc: "warn" }, eg: { se: "bad" },
      x: "The selector must match the labels of the **pod** (from `spec.template.metadata.labels` in the Deployment), not the labels of the Deployment itself.",
      code: C`kubectl -n shop get svc web -o jsonpath='{.spec.selector}{"\n"}'
>> # {"app":"web-v1"}
kubectl -n shop get pods --show-labels
# web-7c9...  1/1  Running  app=web,pod-template-hash=7c9
kubectl -n shop patch svc web -p '{"spec":{"selector":{"app":"web"}}}'` },
    { t: "Compare targetPort with the container port", on: ["svc", "pod", "eps"], st: { svc: "warn" }, eg: { p: "bad" }, sub: { eps: "10.244.1.5:8000" },
      x: "There are addresses now but no answer, so the service sends traffic to the wrong port. `targetPort` must equal the port that the process in the container listens on.",
      code: C`kubectl -n shop get svc web -o jsonpath='{.spec.ports}{"\n"}'
>> # [{"port":80,"targetPort":8000}]
kubectl -n shop get pod -l app=web -o jsonpath='{.items[0].spec.containers[0].ports}{"\n"}'
# [{"containerPort":8080}]
kubectl -n shop patch svc web --type=json -p='[{"op":"replace","path":"/spec/ports/0/targetPort","value":8080}]'` },
    { t: "Check with the same request", on: ["client", "svc", "pod", "eps"], st: { svc: "ok", pod: "ok" }, eg: { c: "ok", p: "ok" },
      x: "Repeat the request by service name. If it still fails, the block below covers the other links: NetworkPolicy, kube-proxy, CoreDNS.",
      code: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web` },
  ],
  traps: [
    "Looked at the Deployment labels instead of the pod labels. A service selector is compared with `spec.template.metadata.labels`.",
    "Changed the service port instead of `targetPort`. `port` is what the client calls, `targetPort` is what the container listens on.",
    "Tested from a node or from your own machine. The name `web` resolves only inside the cluster and only in the same namespace; from another one use `web.shop`.",
    "Used `kubectl get endpoints`. The command works, but the Endpoints API is deprecated since v1.33, so get used to `endpointslices`.",
  ],
  verify: C`kubectl -n shop get endpointslices -l kubernetes.io/service-name=web     # addresses with port 8080
kubectl -n shop run tmp --rm -it --restart=Never --image=busybox:1.36 -- wget -qO- -T 3 http://web.shop.svc.cluster.local`,
  link: ["Debugging services", K8S + "tasks/debug/debug-application/debug-service/"],
});

/* ========================================================== pod states */
R.push({
  id: "podstate", dom: "ts", title: "Pod does not start: what the status means",
  lead: "The pod status names the stage where the pod is stuck. There are six stages, and each has its own first command.",
  task: L("In namespace `apps` Deployment `api` cannot start a single replica. Get two ready replicas:", "- the image is `busybox:1.36`;", "- variable `APP_MODE` comes from ConfigMap `app-config`;", "- the ConfigMap itself must not be changed."),
  scene: { w: 680, h: 236, alt: "Pod startup stages and statuses",
    nodes: [
      { id: "api", x: 8, y: 92, w: 86, h: 54, t: "API", s: "pod created" },
      { id: "sch", x: 106, y: 92, w: 120, h: 54, t: "Scheduler", s: "picks a node" },
      { id: "img", x: 238, y: 92, w: 92, h: 54, t: "Image", s: "pull" },
      { id: "cfg", x: 342, y: 92, w: 124, h: 54, t: "Configuration", s: "env, volumes" },
      { id: "run", x: 478, y: 92, w: 86, h: 54, t: "Start", s: "process" },
      { id: "rdy", x: 576, y: 92, w: 96, h: 54, t: "Probes", s: "Ready" },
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
    { t: "Look at the status: it names the stage", on: ["img", "x2"], st: { x2: "bad" }, eg: { a: "ok", b: "ok", t2: "bad" },
      x: "`ImagePullBackOff`: the pod is already on a node, but the kubelet could not pull the image. The exact reason is in the events of `describe pod`.",
      code: C`kubectl -n apps get pods
# api-5d8f...   0/1   ImagePullBackOff   0   40s
kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Failed to pull image "busybox:1.36.99": ... not found` },
    { t: "Fix the image", on: ["img"], st: { img: "ok" }, eg: { a: "ok", b: "ok" },
      x: "Take the container name for `set image` from `kubectl get deploy -o wide` (the CONTAINERS column).",
      code: C`kubectl -n apps get deploy api -o wide
kubectl -n apps set image deploy/api api=busybox:1.36` },
    { t: "The status changed, so the stage is passed", on: ["cfg", "x3"], st: { img: "ok", x3: "bad" }, eg: { a: "ok", b: "ok", c: "ok", t3: "bad" },
      x: "Now it is `CreateContainerConfigError`: the image is pulled, but the kubelet cannot build the container configuration. This is always a missing ConfigMap, Secret or a key in them.",
      code: C`kubectl -n apps get pods
# api-7b6c...   0/1   CreateContainerConfigError   0   15s
kubectl -n apps describe pod -l app=api | sed -n '/Events/,$p'
>> #   Error: couldn't find key APP_MODE in ConfigMap apps/app-config` },
    { t: "Compare the reference with the ConfigMap", on: ["cfg"], st: { img: "ok", cfg: "warn" }, eg: { a: "ok", b: "ok", c: "ok" },
      x: "The ConfigMap must not change, so fix the reference in the Deployment. The key in the ConfigMap is called `mode`.",
      code: C`kubectl -n apps get cm app-config -o jsonpath='{.data}{"\n"}'
# {"mode":"production"}
kubectl -n apps edit deploy api
#        env:
#        - name: APP_MODE
#          valueFrom:
#            configMapKeyRef:
#              name: app-config
>> #              key: mode            # was: APP_MODE` },
    { t: "Wait for readiness and check the value", on: ["run", "rdy"], st: { img: "ok", cfg: "ok", run: "ok", rdy: "ok" }, eg: { a: "ok", b: "ok", c: "ok", d: "ok", e: "ok" },
      x: "`rollout status` finishes when both replicas have passed every stage.",
      code: C`kubectl -n apps rollout status deploy api
kubectl -n apps exec deploy/api -- printenv APP_MODE      # production` },
  ],
  traps: [
    "Fixed the first error and left. Such tasks usually have two errors, and the second shows up only after the first is fixed.",
    "Looked for the cause of `OOMKilled` in the logs. The kernel kills the process before it can write anything; the cause is in `describe pod`, section Last State.",
    "Read `kubectl logs` without `--previous` for a restarting container and saw the empty log of the new instance.",
    "Changed the ConfigMap although the task forbade it. Read the constraints: change only the object you are allowed to.",
  ],
  verify: C`kubectl -n apps get deploy api                    # READY 2/2
kubectl -n apps get pods -l app=api -o jsonpath='{.items[*].status.containerStatuses[*].restartCount}{"\n"}'`,
  link: ["Debugging pods", K8S + "tasks/debug/debug-application/debug-pods/"],
});
