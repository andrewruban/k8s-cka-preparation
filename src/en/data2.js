/* =================================================================== etcd */
R.push({
  id: "etcd", dom: "ar", title: "etcd: snapshot and restore",
  lead: "Two utilities and one manifest. `etcdctl` talks to a running etcd over the network, `etcdutl` works with files, and switching to the restored data is one line in `etcd.yaml`.",
  task: L("On node `cp-1`:", "1. Save an etcd snapshot to `/opt/backup/etcd.db`.", "2. Restore the cluster from that snapshot using data directory `/var/lib/etcd-restore`.", "", "The etcd certificates are in `/etc/kubernetes/pki/etcd/`."),
  scene: { w: 680, h: 340, alt: "etcd: manifest, data directory, snapshot and restore",
    groups: [{ x: 8, y: 8, w: 664, h: 324, label: "cp-1" }],
    nodes: [
      { id: "man", x: 24, y: 40, w: 220, h: 50, t: "etcd.yaml", s: "/etc/kubernetes/manifests/", k: "file" },
      { id: "etcd", x: 296, y: 40, w: 160, h: 50, t: "etcd", s: "static pod, :2379" },
      { id: "api", x: 510, y: 40, w: 148, h: 50, t: "kube-apiserver", s: "etcd client" },
      { id: "ctl", x: 24, y: 144, w: 220, h: 50, t: "etcdctl snapshot save", s: "network, needs 3 certificates", k: "cmd" },
      { id: "data", x: 296, y: 144, w: 160, h: 50, t: "/var/lib/etcd", s: "hostPath, data", k: "file" },
      { id: "snap", x: 24, y: 254, w: 220, h: 50, t: "/opt/backup/etcd.db", s: "snapshot", k: "file" },
      { id: "util", x: 296, y: 254, w: 140, h: 50, t: "etcdutl", s: "status, restore", k: "cmd" },
      { id: "newd", x: 474, y: 254, w: 190, h: 50, t: "/var/lib/etcd-restore", s: "new directory", k: "file" },
    ],
    edges: [
      { id: "m", a: "man", b: "etcd", t: "describes" }, { id: "a", a: "api", b: "etcd" }, { id: "d", a: "etcd", b: "data", t: "volume etcd-data", dy: 4 },
      { id: "c", a: "ctl", b: "etcd", t: "TLS" }, { id: "s", a: "ctl", b: "snap" }, { id: "u", a: "snap", b: "util" }, { id: "r", a: "util", b: "newd" },
      { id: "n", a: "etcd", b: "newd", t: "after the switch", off: 1 },
    ] },
  steps: [
    { t: "Take the address and certificates from the manifest", on: ["man", "etcd"], eg: { m: "flow" },
      x: "There is nothing to memorise: all four values are in the etcd flags. The mapping: `--trusted-ca-file` → `--cacert`, `--cert-file` → `--cert`, `--key-file` → `--key`.",
      code: C`ssh cp-1; sudo -i
grep -E 'listen-client-urls|cert-file|key-file|trusted-ca-file' /etc/kubernetes/manifests/etcd.yaml
#   - --cert-file=/etc/kubernetes/pki/etcd/server.crt
#   - --key-file=/etc/kubernetes/pki/etcd/server.key
#   - --listen-client-urls=https://127.0.0.1:2379,https://172.18.0.2:2379
#   - --trusted-ca-file=/etc/kubernetes/pki/etcd/ca.crt` },
    { t: "Take the snapshot", on: ["ctl", "etcd", "snap"], eg: { c: "flow", s: "flow" }, st: { snap: "new" },
      x: "`etcdctl` is a network client: without certificates the command hangs and prints no error.",
      code: C`etcdctl snapshot save /opt/backup/etcd.db \
  --endpoints=https://127.0.0.1:2379 \
  --cacert=/etc/kubernetes/pki/etcd/ca.crt \
  --cert=/etc/kubernetes/pki/etcd/server.crt \
  --key=/etc/kubernetes/pki/etcd/server.key
# Snapshot saved at /opt/backup/etcd.db` },
    { t: "Verify the snapshot", on: ["snap", "util"], eg: { u: "flow" },
      x: "Verification works with a file, so use `etcdutl` and no certificates. The subcommand `etcdctl snapshot status` was removed in etcd 3.6.",
      code: C`etcdutl snapshot status /opt/backup/etcd.db -w table
# +----------+----------+------------+------------+
# |   HASH   | REVISION | TOTAL KEYS | TOTAL SIZE |` },
    { t: "Restore the snapshot into a new directory", on: ["snap", "util", "newd"], eg: { u: "flow", r: "flow" }, st: { newd: "new" },
      x: "The restore does not touch the running etcd: it creates a new data directory. The directory must not exist beforehand.",
      code: C`>> etcdutl snapshot restore /opt/backup/etcd.db --data-dir /var/lib/etcd-restore
ls /var/lib/etcd-restore          # member` },
    { t: "Switch etcd to the new directory", on: ["man", "etcd", "newd"], st: { man: "warn", data: "off", newd: "new" }, eg: { d: "off", n: "flow" },
      x: "Only the `hostPath` of volume `etcd-data` changes. Inside the container the path is still `/var/lib/etcd`, so leave the `--data-dir` flag and `mountPath` alone.",
      code: C`vim /etc/kubernetes/manifests/etcd.yaml
#   volumes:
#   - hostPath:
>> #       path: /var/lib/etcd-restore      # was /var/lib/etcd
#       type: DirectoryOrCreate
#     name: etcd-data` },
    { t: "Wait for the restart and check", on: ["etcd", "api", "newd"], st: { etcd: "ok", api: "ok", newd: "ok", data: "off" }, eg: { d: "off", n: "ok", a: "ok" },
      x: "The kubelet recreates etcd, then the API server reconnects. `kubectl` will be unavailable for a minute or two, which is expected. After that restart the control plane components and the kubelet on every node: the documentation recommends it so that they do not rely on stale data. Restarting the kubelet also clears the CrashLoopBackOff pause: the kubelet counts every stop as a crash and waits longer each time, up to 5 minutes.",
      code: C`watch crictl ps --name 'etcd|kube-apiserver'
>> for c in kube-apiserver kube-controller-manager kube-scheduler; do crictl stop $(crictl ps --name "$c" -q); done
>> systemctl restart kubelet
exit; exit
>> ssh node-1 'sudo systemctl restart kubelet'        # the kubelet on the other nodes
kubectl get nodes; kubectl get pods -A | head` },
  ],
  traps: [
    "Typed `etcdctl snapshot restore`. In etcd 3.6 (Kubernetes 1.34 and newer) `restore` and `status` exist only in `etcdutl`.",
    "Restored over the existing `/var/lib/etcd`. The command refuses to work with a non-empty directory, so use a new one.",
    "Changed `--data-dir` in the flags but not `hostPath`. The container still sees the old directory of the node.",
    "Forgot the certificates for `snapshot save`: the command hangs silently and eats your time.",
    "Restarted the kubelet only on the control plane. After a restore the kubelets on the workers may wait for a newer revision than etcd has and miss changes: deleted pods hang in `Terminating`. Restart the kubelet on every node.",
    "Forgot ConfigMap `kubeadm-config`. If the directory changes for good, also set it in `etcd.local.dataDir`, or the next `kubeadm upgrade` puts the old directory back into the manifest.",
    "Took a minute of API downtime for a failure and kept editing. Look at `crictl ps` first.",
  ],
  verify: C`ssh cp-1 'ls -l /opt/backup/etcd.db; grep -A1 hostPath /etc/kubernetes/manifests/etcd.yaml | grep etcd-restore'
kubectl get --raw=/readyz                                   # ok`,
  link: ["Backing up etcd", K8S + "tasks/administer-cluster/configure-upgrade-etcd/"],
});

/* ================================================================ upgrade */
R.push({
  id: "upgrade", dom: "ar", title: "Upgrading a kubeadm cluster", cum: true,
  lead: "The order matters more than the commands: first the repository, then kubeadm, then the components, then the kubelet. On the control plane use `upgrade apply`, on other nodes `upgrade node`.",
  task: "A cluster of nodes `cp-1` and `node-1` runs v1.36.2. Upgrade it to v1.37.0. Evict the pods from each node before upgrading its kubelet.",
  scene: { w: 680, h: 320, alt: "Component versions on two nodes, step by step",
    groups: [{ x: 8, y: 86, w: 324, h: 226, label: "cp-1, control plane" }, { x: 348, y: 86, w: 324, h: 226, label: "node-1, worker node" }],
    nodes: [
      { id: "repo", x: 8, y: 14, w: 250, h: 50, t: "apt: pkgs.k8s.io", s: "branch v1.36", k: "file" },
      { id: "cpadm", x: 24, y: 122, w: 138, h: 50, t: "kubeadm", s: "v1.36.2" },
      { id: "cppods", x: 178, y: 122, w: 140, h: 50, t: "apiserver, etcd…", s: "v1.36.2" },
      { id: "cplet", x: 24, y: 220, w: 138, h: 50, t: "kubelet, kubectl", s: "v1.36.2" },
      { id: "cpst", x: 178, y: 220, w: 140, h: 50, t: "node", s: "Ready" },
      { id: "wadm", x: 364, y: 122, w: 138, h: 50, t: "kubeadm", s: "v1.36.2" },
      { id: "wcfg", x: 518, y: 122, w: 140, h: 50, t: "kubelet config", s: "from v1.36" },
      { id: "wlet", x: 364, y: 220, w: 138, h: 50, t: "kubelet", s: "v1.36.2" },
      { id: "wst", x: 518, y: 220, w: 140, h: 50, t: "node", s: "Ready" },
    ], edges: [] },
  steps: [
    { t: "Record the starting point", on: ["cpadm", "cppods", "cplet", "wadm", "wlet"],
      x: "Write down the current versions and make sure the target is the next minor version: you cannot skip a minor version.",
      code: C`kubectl get nodes
ssh cp-1; sudo -i
kubeadm version -o short` },
    { t: "Switch the package repository", on: ["repo"], st: { repo: "new" }, sub: { repo: "branch v1.37" },
      x: "Every minor version has its own repository. While `kubernetes.list` says `v1.36`, packages 1.37 do not exist for `apt`. This is the step people skip most often.",
      code: C`>> sed -i 's#/v1.36/#/v1.37/#' /etc/apt/sources.list.d/kubernetes.list
apt-get update
apt-cache madison kubeadm | head -3
#   kubeadm | 1.37.0-1.1 | https://pkgs.k8s.io/core:/stable:/v1.37/deb` },
    { t: "cp-1: upgrade kubeadm", on: ["cpadm"], st: { cpadm: "new" }, sub: { cpadm: "v1.37.0" },
      x: "The packages are pinned with `apt-mark hold`, so remove the hold before installing and put it back afterwards.",
      code: C`apt-mark unhold kubeadm
apt-get install -y kubeadm='1.37.0-*'
apt-mark hold kubeadm
kubeadm version -o short        # v1.37.0` },
    { t: "cp-1: upgrade the control plane components", on: ["cpadm", "cppods"], st: { cppods: "new" }, sub: { cppods: "v1.37.0" },
      x: "`plan` shows which versions you can upgrade to, `apply` rewrites the static pod manifests and upgrades CoreDNS and kube-proxy. Wait for the line `SUCCESS! Your cluster was upgraded` in the output.",
      code: C`kubeadm upgrade plan
>> kubeadm upgrade apply v1.37.0` },
    { t: "cp-1: evict the pods", on: ["cpst"], st: { cpst: "warn" }, sub: { cpst: "SchedulingDisabled" },
      x: "The kubelet is upgraded on a drained node. Run `drain` where `kubectl` works.",
      code: C`kubectl drain cp-1 --ignore-daemonsets` },
    { t: "cp-1: upgrade kubelet and kubectl", on: ["cplet"], st: { cplet: "new", cpst: "warn" }, sub: { cplet: "v1.37.0" },
      x: "After the package is installed the service keeps running the old binary until you restart it.",
      code: C`apt-mark unhold kubelet kubectl
apt-get install -y kubelet='1.37.0-*' kubectl='1.37.0-*'
apt-mark hold kubelet kubectl
>> systemctl daemon-reload && systemctl restart kubelet` },
    { t: "cp-1: put the node back to work", on: ["cpst", "cplet"], st: { cpst: "ok" }, sub: { cpst: "Ready, v1.37.0" },
      x: "The control plane is upgraded. Check the node version before moving on to the next one.",
      code: C`kubectl uncordon cp-1
kubectl get nodes` },
    { t: "node-1: drain, repository, kubeadm, upgrade node", on: ["wadm", "wcfg", "wst"], st: { wadm: "new", wcfg: "new", wst: "warn" }, sub: { wadm: "v1.37.0", wcfg: "from v1.37", wst: "SchedulingDisabled" },
      x: "Run `drain` from `cp-1` and the rest on `node-1` itself. The command on a worker node is different: `kubeadm upgrade node` only updates the local kubelet configuration.",
      code: C`kubectl drain node-1 --ignore-daemonsets --delete-emptydir-data     # on cp-1
ssh node-1; sudo -i
sed -i 's#/v1.36/#/v1.37/#' /etc/apt/sources.list.d/kubernetes.list && apt-get update
apt-mark unhold kubeadm && apt-get install -y kubeadm='1.37.0-*' && apt-mark hold kubeadm
>> kubeadm upgrade node` },
    { t: "node-1: kubelet, restart, uncordon", on: ["wlet", "wst"], st: { wlet: "new", wst: "ok" }, sub: { wlet: "v1.37.0", wst: "Ready, v1.37.0" },
      x: "The last step runs from `cp-1` again. A forgotten `uncordon` means lost points on a fully upgraded cluster.",
      code: C`apt-mark unhold kubelet kubectl && apt-get install -y kubelet='1.37.0-*' kubectl='1.37.0-*' && apt-mark hold kubelet kubectl
systemctl daemon-reload && systemctl restart kubelet
exit; exit
>> kubectl uncordon node-1          # on cp-1
kubectl get nodes` },
  ],
  traps: [
    "Did not switch the repository branch: `apt` says that version `1.37.0-*` does not exist.",
    "Ran `kubeadm upgrade apply` on a worker node. It needs `kubeadm upgrade node`.",
    "Installed the kubelet package but did not restart the service: `kubectl get nodes` shows the old version.",
    "Left the node in `SchedulingDisabled`.",
    "Upgraded the kubelet before kubeadm and the components. The kubelet must not be newer than the API server.",
  ],
  verify: C`kubectl get nodes        # both nodes: Ready, v1.37.0, no SchedulingDisabled
kubectl -n kube-system get pods -l tier=control-plane -o jsonpath='{range .items[*]}{.spec.containers[0].image}{"\n"}{end}'`,
  link: ["Upgrading a kubeadm cluster", K8S + "tasks/administer-cluster/kubeadm/kubeadm-upgrade/"],
});

/* =================================================================== RBAC */
R.push({
  id: "rbac", dom: "ar", title: "RBAC: who can do what, and where",
  lead: "Three objects answer three questions: the subject is who, the role is what, the binding is where. The binding sets the scope of the permissions, not the role.",
  task: L("In namespace `dev` create ServiceAccount `deployer` that can create and change Deployments and read pods, in this namespace only.", "", "Names: Role `deploy-manager`, RoleBinding `deployer-binding`."),
  scene: { w: 680, h: 240, alt: "Subject, binding, role and rules",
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
    { t: "Who: ServiceAccount", on: ["sa"], st: { sa: "new" },
      x: "A subject is a `ServiceAccount`, a `User` or a `Group`. The API has no user objects: a user is the CN of a client certificate, a group is its O field.",
      code: C`kubectl -n dev create serviceaccount deployer` },
    { t: "What: a Role with two rules", on: ["role", "r1", "r2"], st: { role: "new" }, eg: { a: "flow", b: "flow" },
      x: "Resources outside the core group are written with their group: `deployments.apps`. One command sets one rule; add the second with a patch or in the YAML from `--dry-run`.",
      code: C`kubectl -n dev create role deploy-manager \
  --verb=get,list,watch,create,update,patch --resource=deployments.apps
kubectl -n dev patch role deploy-manager --type=json \
  -p='[{"op":"add","path":"/rules/-","value":{"apiGroups":[""],"resources":["pods"],"verbs":["get","list"]}}]'
kubectl -n dev describe role deploy-manager` },
    { t: "Where: a RoleBinding ties the subject to the role", on: ["sa", "rb", "role"], st: { rb: "new" }, eg: { s: "flow", r: "flow" },
      x: "The binding lives in a namespace and limits the permissions to it. The format for a ServiceAccount is `<namespace>:<name>`.",
      code: C`kubectl -n dev create rolebinding deployer-binding \
>>   --role=deploy-manager --serviceaccount=dev:deployer` },
    { t: "Check on behalf of the subject", on: ["sa", "rb", "role", "r1", "r2"], st: { sa: "ok", rb: "ok", role: "ok" }, eg: { s: "ok", r: "ok", a: "ok", b: "ok" },
      x: "`auth can-i` with `--as` answers for another subject. Check both what must be allowed and what must be denied.",
      code: C`SA=system:serviceaccount:dev:deployer
kubectl -n dev     auth can-i create deployments --as=$SA    # yes
kubectl -n dev     auth can-i list pods          --as=$SA    # yes
kubectl -n dev     auth can-i delete deployments --as=$SA    # no
kubectl -n default auth can-i list pods          --as=$SA    # no` },
  ],
  extra: "rbacScope",
  traps: [
    "Wrote `--serviceaccount=deployer` without a namespace. The format is `dev:deployer`.",
    "Created a ClusterRoleBinding instead of a RoleBinding: the permissions apply in every namespace. A task that says this namespace only will not be accepted.",
    "Gave the resource without its group (`deployments` instead of `deployments.apps`). In YAML `apiGroups` must be `apps`, and an empty string for pods.",
    "Ran `can-i` without `-n dev` and got `no`: the check used the default namespace.",
    "Tried to change the role in an existing binding. `roleRef` is immutable: delete the binding and create it again.",
  ],
  verify: C`kubectl -n dev get role,rolebinding,sa
kubectl -n dev auth can-i --list --as=system:serviceaccount:dev:deployer | grep -E 'deployments|pods'`,
  link: ["RBAC", K8S + "reference/access-authn-authz/rbac/"],
});

/* ========================================================== NetworkPolicy */
R.push({
  id: "netpol", dom: "nw", title: "NetworkPolicy: who can reach whom", sim: "netpol",
  lead: "A policy is an allowlist. While no policy selects a pod, everyone can reach it; once a policy selects it, only explicitly allowed traffic passes. Change the rules on the diagram and watch which arrows go out.",
  task: L("Namespace `shop` runs `api` (label `app=api`, ports 8080 and 9090). Configure ingress traffic:", "1. Deny all ingress to every pod in the namespace.", "2. Allow `api` port 8080 only from pods `app=web` in the same namespace.", "3. Allow `api` port 9090 only from pods `app=prometheus` in a namespace labelled `team=monitoring`."),
  steps: [
    { t: "Starting point: no policies", preset: {},
      x: "Without policies the network is flat: any pod from any namespace reaches `api` on both ports. All arrows are green.",
      code: C`kubectl -n shop get netpol
# No resources found in shop namespace.
kubectl -n shop get pods --show-labels; kubectl get ns --show-labels` },
    { t: "Deny everything: default deny", preset: { deny: true },
      x: "An empty `podSelector` selects every pod in the namespace, and no `ingress` rules means that there are no allowed sources. Egress is not affected: `policyTypes` lists only `Ingress`.",
      code: C`cat <<EOF | kubectl -n shop apply -f -
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
spec:
>>   podSelector: {}
>>   policyTypes: [Ingress]
EOF` },
    { t: "Allow web → api:8080", preset: { deny: true, pol: true, r1: true },
      x: "Policies add up: a permission is added to the denial. A `podSelector` in `from` without a `namespaceSelector` works only inside the namespace of the policy, so pod `web` from `default` does not pass although it has the same label.",
      code: C`  ingress:
  - from:
>>     - podSelector:
>>         matchLabels: {app: web}
    ports:
    - {protocol: TCP, port: 8080}` },
    { t: "Allow prometheus from monitoring → api:9090", preset: { deny: true, pol: true, r1: true, r2: true, mode: "and" },
      x: "Both selectors are in **one** item of the `from` list, which means AND: a pod labelled `app=prometheus` in a namespace labelled `team=monitoring`. Pod `other` from the same namespace does not pass.",
      code: C`  - from:
>>     - namespaceSelector:
>>         matchLabels: {team: monitoring}
>>       podSelector:
>>         matchLabels: {app: prometheus}
    ports:
    - {protocol: TCP, port: 9090}` },
    { t: "A one-dash mistake", preset: { deny: true, pol: true, r1: true, r2: true, mode: "or" },
      x: "Put a dash before `podSelector` and there are two items, which means OR: any pod from `monitoring` **or** a pod `app=prometheus` from `shop`. On the diagram `other` can now reach port 9090. The YAML is valid, and `kubectl apply` says nothing.",
      code: C`  - from:
    - namespaceSelector:
        matchLabels: {team: monitoring}
>>     - podSelector:                  # extra dash: now this is a separate source
        matchLabels: {app: prometheus}
    ports:
    - {protocol: TCP, port: 9090}` },
    { t: "Check from the source pods", preset: { deny: true, pol: true, r1: true, r2: true, mode: "and" },
      x: "Check both sides: allowed traffic passes, denied traffic times out. `describe netpol` prints the rules in a readable form, which makes an AND/OR mistake easy to spot.",
      code: C`kubectl -n shop describe netpol api-ingress
kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api:8080                              # answer
kubectl -n shop exec deploy/web -- wget -qO- -T 3 http://api:9090                              # timeout
kubectl -n monitoring exec deploy/prometheus -- wget -qO- -T 3 http://api.shop:9090            # answer
kubectl -n monitoring exec deploy/other -- wget -qO- -T 3 http://api.shop:9090                 # timeout` },
  ],
  traps: [
    "An extra dash before `podSelector` turns AND into OR. Check with `kubectl describe netpol`.",
    "Used the service port instead of the pod port. A policy applies to pod traffic, so use `targetPort`.",
    "Restricted egress traffic (`Egress`) and forgot DNS: names stop resolving. Add a rule for port 53 over UDP and TCP to the CoreDNS pods.",
    "Expected `podSelector` in `from` to find pods in another namespace. Without `namespaceSelector` it looks only in its own.",
    "Selected the namespace by name although the task talks about a label. The name works too: every namespace has the label `kubernetes.io/metadata.name`.",
  ],
  verify: C`kubectl -n shop get netpol
kubectl -n shop describe netpol api-ingress | sed -n '/Allowing ingress/,$p'`,
  link: ["Network Policies", K8S + "concepts/services-networking/network-policies/"],
});

/* ============================================================ Gateway API */
R.push({
  id: "gateway", dom: "nw", title: "Moving an Ingress to Gateway API",
  lead: "One Ingress object splits into two: the Gateway says where to listen, the HTTPRoute says where to send traffic. Every Ingress field has an exact counterpart.",
  task: L("In namespace `web` Ingress `legacy-site` serves host `shop.example.com`: `/shop` → service `shop:80`, `/blog` → service `blog:80`.", "", "Move the configuration to Gateway API: create Gateway `site-gw` and HTTPRoute `site-route` with the same rules, check the routes and delete the Ingress. The cluster already has a GatewayClass."),
  scene: { w: 680, h: 300, alt: "Gateway, HTTPRoute and services",
    nodes: [
      { id: "client", x: 8, y: 116, w: 100, h: 54, t: "client", s: "Host: shop…" },
      { id: "gc", x: 146, y: 14, w: 160, h: 50, t: "GatewayClass", s: "who implements it" },
      { id: "gw", x: 146, y: 110, w: 160, h: 66, t: "Gateway site-gw", s: "listener HTTP :80\nshop.example.com" },
      { id: "rt", x: 346, y: 110, w: 160, h: 66, t: "HTTPRoute", s: "/shop → shop\n/blog → blog" },
      { id: "s1", x: 548, y: 60, w: 124, h: 50, t: "Service shop", s: ":80" },
      { id: "s2", x: 548, y: 180, w: 124, h: 50, t: "Service blog", s: ":80" },
      { id: "ing", x: 146, y: 232, w: 160, h: 50, t: "Ingress legacy-site", s: "old rules" },
    ],
    edges: [
      { id: "c", a: "client", b: "gw" }, { id: "g", a: "gw", b: "gc", t: "gatewayClassName", dash: 1 }, { id: "p", a: "rt", b: "gw", t: "parentRefs" },
      { id: "b1", a: "rt", b: "s1", t: "backendRefs" }, { id: "b2", a: "rt", b: "s2" },
    ] },
  steps: [
    { t: "Read the existing Ingress", on: ["ing", "s1", "s2"], st: { gw: "off", rt: "off" }, eg: { c: "off", g: "off", p: "off", b1: "off", b2: "off" },
      x: "Write down four things: the host, the paths with their types, the services with their ports, the TLS secret (if any). That is all you need to move.",
      code: C`kubectl -n web get ingress legacy-site -o yaml
kubectl -n web describe ingress legacy-site` },
    { t: "Find the GatewayClass", on: ["gc"], st: { gw: "off", rt: "off" }, eg: { c: "off", g: "off", p: "off", b1: "off", b2: "off" },
      x: "The controller has already created the class. You need its name for `gatewayClassName`, so do not invent one.",
      code: C`kubectl get gatewayclass
# NAME    CONTROLLER                      ACCEPTED
# nginx   gateway.nginx.org/nginx-gateway-controller   True` },
    { t: "Create the Gateway: where to listen", on: ["gw", "gc"], st: { gw: "new", rt: "off" }, eg: { g: "flow", p: "off", b1: "off", b2: "off" },
      x: "A listener is a protocol, a port and (optionally) a host name. TLS moves here too: `protocol: HTTPS`, `port: 443` and `tls.certificateRefs` with the secret from the Ingress.",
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
    { t: "Create the HTTPRoute: where to send traffic", on: ["rt", "gw", "s1", "s2"], st: { rt: "new" }, eg: { p: "flow", b1: "flow", b2: "flow" },
      x: "`parentRefs` attaches the route to the Gateway. `pathType: Prefix` from the Ingress becomes `type: PathPrefix`.",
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
    { t: "Check the statuses and the routes", on: ["client", "gw", "rt", "s1", "s2"], st: { gw: "ok", rt: "ok" }, eg: { c: "ok", p: "ok", b1: "ok", b2: "ok" },
      x: "The Gateway must show `PROGRAMMED True` and an address, the HTTPRoute must have conditions `Accepted` and `ResolvedRefs`. While the Ingress exists, the old route keeps working, so you can compare the answers.",
      code: C`kubectl -n web get gateway site-gw
kubectl -n web get httproute site-route -o jsonpath='{.status.parents[0].conditions[*].type}{"\n"}'
IP=$(kubectl -n web get gateway site-gw -o jsonpath='{.status.addresses[0].value}')
curl -s -H 'Host: shop.example.com' http://$IP/shop` },
    { t: "Delete the Ingress", on: ["gw", "rt", "s1", "s2", "client"], st: { ing: "off", gw: "ok", rt: "ok" }, eg: { c: "ok", p: "ok", b1: "ok", b2: "ok" },
      x: "Only after the new routes are verified.",
      code: C`kubectl -n web delete ingress legacy-site` },
  ],
  extra: "gwMap",
  traps: [
    "Invented a class name instead of taking it from `kubectl get gatewayclass`. The Gateway is created but gets no address.",
    "Left `pathType: Prefix` from the Ingress in the HTTPRoute. In Gateway API the field is `type` and the value is `PathPrefix`.",
    "Forgot `parentRefs`: the route is attached to nothing and silently does not work.",
    "Deleted the Ingress before checking the new route.",
    "Created the HTTPRoute in another namespace. By default a listener accepts routes only from the namespace of the Gateway (`allowedRoutes.namespaces.from: Same`).",
  ],
  verify: C`kubectl -n web get gateway,httproute,ingress
kubectl -n web describe httproute site-route | sed -n '/Conditions/,$p'`,
  link: ["Gateway API", K8S + "concepts/services-networking/gateway/"],
});

/* ================================================================ rollout */
R.push({
  id: "rollout", dom: "wl", title: "Rolling update and rollback", sim: "rollout",
  lead: "Two numbers control the whole update: `maxSurge` is how many pods may be created above the desired count, `maxUnavailable` is how many may be missing. Change them and step through the update.",
  task: L("Namespace `apps` runs Deployment `web` (4 replicas, image `nginx:1.25-alpine`).", "1. Set up updates without losing availability: `maxSurge: 1`, `maxUnavailable: 0`.", "2. Update the image to `nginx:1.27-alpine` and record the change cause `release 1.27`.", "3. Roll the Deployment back to revision 1."),
  steps: [
    { t: "Set the strategy", preset: { R: 4, S: 1, U: 0 },
      x: "With `maxUnavailable: 0` the controller does not remove an old pod until a new one is ready: at least four are always available. A strategy change does not create a revision, because the pod template is untouched.",
      code: C`kubectl -n apps patch deploy web \
  -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":1,"maxUnavailable":0}}}}'` },
    { t: "Update the image and record the cause", preset: { R: 4, S: 1, U: 0 },
      x: "Press Tick on the diagram: one new pod, a wait for readiness, one old pod removed, four times in a row. The `--record` flag is deprecated; an annotation records the cause.",
      code: C`kubectl -n apps set image deploy/web web=nginx:1.27-alpine
>> kubectl -n apps annotate deploy web kubernetes.io/change-cause="release 1.27"
kubectl -n apps rollout status deploy web` },
    { t: "Look at the history", preset: { R: 4, S: 1, U: 0 },
      x: "Every revision is a ReplicaSet. The old ReplicaSet is not deleted but stays with zero replicas: a rollback simply scales it up again.",
      code: C`kubectl -n apps rollout history deploy web
# REVISION  CHANGE-CAUSE
# 1         <none>
# 2         release 1.27
kubectl -n apps get rs -l app=web
kubectl -n apps rollout history deploy web --revision=1     # revision template` },
    { t: "Roll back to revision 1", preset: { R: 4, S: 1, U: 0 },
      x: "A rollback is the same update in the other direction, with the same limits. Revision 1 gets the new number 3: the history keeps 2 and 3.",
      code: C`>> kubectl -n apps rollout undo deploy web --to-revision=1
kubectl -n apps rollout status deploy web
kubectl -n apps rollout history deploy web
# REVISION  CHANGE-CAUSE
# 2         release 1.27
# 3         <none>` },
    { t: "For comparison: a fast update with a dip", preset: { R: 4, S: 0, U: 2 },
      x: "`maxSurge: 0`, `maxUnavailable: 2`: no extra pods are created, but only two stay available. This is how you update when the nodes have no spare resources. The API does not accept both zeros at once.",
      code: C`kubectl -n apps patch deploy web \
  -p '{"spec":{"strategy":{"rollingUpdate":{"maxSurge":0,"maxUnavailable":2}}}}'` },
  ],
  traps: [
    "Relied on `--record`. The flag is deprecated and will be removed; `kubectl annotate ... kubernetes.io/change-cause` records the cause.",
    "Expected a new revision after `kubectl scale` or a strategy change. Only a change to `spec.template` creates a revision.",
    "Ran `rollout undo` without `--to-revision` when a specific revision was asked for: without the flag it goes back to the previous one.",
    "Did not wait for `rollout status` and checked while the old pods were still running.",
    "The update is stuck: a new pod does not become Ready (image, probe), and with `maxUnavailable: 0` the controller goes no further. Look at `kubectl get pods` and `describe` of the new pod.",
  ],
  verify: C`kubectl -n apps get deploy web -o jsonpath='{.spec.template.spec.containers[0].image} {.metadata.annotations.deployment\.kubernetes\.io/revision}{"\n"}'
# nginx:1.25-alpine 3
kubectl -n apps get deploy web -o jsonpath='{.spec.strategy.rollingUpdate}{"\n"}'`,
  link: ["Deployment", K8S + "concepts/workloads/controllers/deployment/"],
});

/* ================================================================== sched */
R.push({
  id: "sched", dom: "wl", title: "Scheduling: taints, tolerations, affinity", sim: "sched",
  lead: "The scheduler first filters nodes out, then picks the best of the rest. A taint repels, a toleration lifts the ban, affinity attracts: these are three different mechanisms.",
  task: L("Node `worker-2` is dedicated to batch jobs: it has label `disk=ssd` and taint `dedicated=batch:NoSchedule`.", "", "In namespace `batch` create Deployment `crunch` (image `busybox:1.36`, CPU request `100m`) whose pods run **only** on nodes with `disk=ssd`."),
  steps: [
    { t: "A pod without constraints", preset: {},
      x: "`worker-2` and the control plane have `NoSchedule` taints: an ordinary pod does not tolerate them and lands on `worker-1`. That is logical, but the task asks for the opposite.",
      code: C`kubectl describe node worker-2 | grep -E 'Taints|disk='
kubectl get nodes -L disk
kubectl get nodes -o custom-columns=NAME:.metadata.name,TAINTS:.spec.taints[*].key` },
    { t: "A toleration alone is not enough", preset: { tol: true },
      x: "A toleration lifts the ban but does not attract: the pod **can** now land on `worker-2`, but `worker-1` fits too. The ssd-only condition is not met.",
      code: C`      tolerations:
      - key: dedicated
        operator: Equal
        value: batch
        effect: NoSchedule` },
    { t: "Affinity alone leaves the pod hanging", preset: { aff: true },
      x: "The required rule leaves one suitable node, and the pod does not tolerate its taint. The result is `Pending` with a `FailedScheduling` event that lists the reasons by node.",
      code: C`      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms:
            - matchExpressions:
              - {key: disk, operator: In, values: [ssd]}` },
    { t: "Both mechanisms together", preset: { tol: true, aff: true },
      x: "Affinity removes nodes without `disk=ssd`, the toleration lets the pod through the taint. Exactly `worker-2` is left.",
      code: C`kubectl -n batch create deploy crunch --image=busybox:1.36 --dry-run=client -o yaml -- sleep 3600000 > crunch.yaml
# add to spec.template.spec:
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
    { t: "A request larger than the free CPU", preset: { tol: true, aff: true, cpu: 4000 },
      x: "The resource filter compares `requests` with what is not yet requested on the node, not with the current load. The node fits by taint and affinity, but has no room.",
      code: C`kubectl describe node worker-2 | sed -n '/Allocated resources/,/Events/p'
kubectl -n batch describe pod -l app=crunch | sed -n '/Events/,$p'
#   0/3 nodes are available: ... 1 Insufficient cpu ...` },
  ],
  traps: [
    "Added a toleration and assumed that the pod is pinned to the node. A toleration only permits.",
    "Used `nodeSelector` when the task requires affinity (or the other way round). Read the wording: a specific field is checked.",
    "Mixed up `required…` and `preferred…`: a preferred rule does not guarantee the node.",
    "Set `nodeName`. The field bypasses the scheduler completely, `NoSchedule` taints included. If the node lacks resources, the pod does not wait but fails with `OutOfcpu` or `OutOfmemory`.",
    "Taint effects: `NoSchedule` does not schedule new pods, `PreferNoSchedule` avoids them, `NoExecute` also evicts running pods without a toleration.",
  ],
  verify: C`kubectl -n batch get pods -l app=crunch -o wide                   # NODE: worker-2
kubectl -n batch get deploy crunch -o jsonpath='{.spec.template.spec.tolerations}{"\n"}'`,
  link: ["Taints and tolerations", K8S + "concepts/scheduling-eviction/taint-and-toleration/"],
});

/* ================================================================ storage */
R.push({
  id: "storage", dom: "st", title: "PV and PVC: why a claim does not bind", sim: "pv",
  lead: "Binding is a comparison of three fields. Change the claim parameters and see when it finds the volume and when it stays Pending.",
  task: L("In namespace `data` pod `db` does not start: PVC `data` is `Pending`. Volume `pv-data` was prepared for it.", "", "Get the PVC bound to `pv-data` and the pod `Running`. The volume must not be changed."),
  steps: [
    { t: "Compare the claim with the volume", preset: { cls: "fast", mode: "RWX", size: 5 },
      x: "The pod waits for the claim, the claim waits for a volume. Print both objects side by side and compare three fields: class, access mode, size. The diagram marks mismatched fields in red.",
      code: C`kubectl -n data describe pod db | sed -n '/Events/,$p'
#   pod has unbound immediate PersistentVolumeClaims
kubectl get pv pv-data
# NAME      CAPACITY   ACCESS MODES   RECLAIM POLICY   STATUS      STORAGECLASS
# pv-data   1Gi        RWO            Retain           Available   manual
kubectl -n data get pvc data
# NAME   STATUS    VOLUME   CAPACITY   ACCESS MODES   STORAGECLASS
# data   Pending                                      fast` },
    { t: "Save the pod and delete the claim", preset: { cls: "fast", mode: "RWX", size: 5 },
      x: "A PVC spec is immutable: you cannot change the class or access mode with `edit`. The claim has to be created again, and while a pod uses it, it cannot be deleted. So save the pod manifest first.",
      code: C`kubectl -n data get pod db -o yaml > db.yaml
kubectl -n data delete pod db --now
kubectl -n data delete pvc data` },
    { t: "Create a claim that matches the volume", preset: { cls: "manual", mode: "RWO", size: 1 },
      x: "The class and access mode must match exactly, the size must not exceed the volume. A 500Mi claim also binds and gets the whole volume.",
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
    { t: "Bring the pod back", preset: { cls: "manual", mode: "RWO", size: 1 },
      x: "The pod refers to the claim by name, so the manifest needs no changes.",
      code: C`kubectl apply -f db.yaml
kubectl -n data get pod db -w` },
    { t: "A trap: no class set", preset: { cls: "none", mode: "RWO", size: 1 },
      x: "If the claim omits `storageClassName`, the default class is filled in, and instead of binding to `pv-data` a new volume is provisioned. To bind to a volume without a class, write `storageClassName: \"\"`.",
      code: C`kubectl get sc
# NAME                 PROVISIONER             VOLUMEBINDINGMODE
# standard (default)   rancher.io/local-path   WaitForFirstConsumer` },
    { t: "After the claim is deleted: Released", preset: { cls: "manual", mode: "RWO", size: 1, released: true },
      x: "The volume has policy `Retain`: after the PVC is deleted it is not freed but becomes `Released` and remembers the old claim in `spec.claimRef`. A new claim does not bind to it until you remove the reference.",
      code: C`kubectl get pv pv-data                 # STATUS Released
>> kubectl patch pv pv-data --type json -p '[{"op":"remove","path":"/spec/claimRef"}]'
kubectl get pv pv-data                 # STATUS Available` },
  ],
  traps: [
    "Tried to change a PVC with `kubectl edit`. Only the size can change (and only if the class allows expansion); everything else requires a new object.",
    "Deleted the PVC without deleting the pod: the claim hangs in `Terminating` because of `pvc-protection`.",
    "Omitted `storageClassName` and got a dynamic volume instead of the prepared one.",
    "Requested `ReadWriteMany` from a `ReadWriteOnce` volume. The mode must be in the list of volume modes.",
    "Took `Pending` on a claim with class `WaitForFirstConsumer` for an error. Such a claim binds only when a pod appears.",
  ],
  verify: C`kubectl -n data get pvc data -o jsonpath='{.status.phase} {.spec.volumeName} {.status.capacity.storage}{"\n"}'   # Bound pv-data 1Gi
kubectl -n data get pod db -o jsonpath='{.status.phase}{"\n"}'                                                   # Running`,
  link: ["Persistent Volumes", K8S + "concepts/storage/persistent-volumes/"],
});
