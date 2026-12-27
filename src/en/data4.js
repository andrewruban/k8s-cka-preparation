/* ===================================================== ConfigMap and Secret */
const R_CFG = {
  id: "config", dom: "wl", title: "ConfigMap and Secret: variables and files",
  lead: "The same ConfigMap reaches a pod in two ways, and they behave differently: environment variables are read once when the container starts, while files in a volume are updated by the kubelet on the fly.",
  task: L("In namespace `apps`:", "1. Create ConfigMap `app-config` with key `APP_ENV=production` and file `app.properties`.", "2. Create Secret `db-creds` with key `password=S3cret`.",
    "3. Create pod `app` (image `busybox:1.36`, command `sleep 3600`): `APP_ENV` is a variable from the ConfigMap, `DB_PASSWORD` is a variable from the Secret, and `app.properties` is available as a file in `/etc/app`."),
  scene: { w: 680, h: 300, alt: "A ConfigMap and a Secret reach the container as variables and as files",
    groups: [{ x: 436, y: 10, w: 236, h: 280, label: "pod app" }],
    nodes: [
      { id: "cm", x: 8, y: 46, w: 176, h: 56, t: "ConfigMap app-config", s: "APP_ENV, app.properties", k: "file" },
      { id: "sec", x: 8, y: 200, w: 176, h: 56, t: "Secret db-creds", s: "password (base64)", k: "file" },
      { id: "kubelet", x: 240, y: 122, w: 140, h: 56, t: "kubelet", s: "builds the container" },
      { id: "env", x: 450, y: 46, w: 208, h: 56, t: "Environment variables", s: "read at start" },
      { id: "ctr", x: 450, y: 124, w: 208, h: 52, t: "Container app", s: "busybox:1.36" },
      { id: "vol", x: 450, y: 200, w: 208, h: 56, t: "Volume /etc/app", s: "files, kept up to date" },
    ],
    edges: [
      { id: "c1", a: "cm", b: "kubelet" }, { id: "s1", a: "sec", b: "kubelet" },
      { id: "ke", a: "kubelet", b: "env" }, { id: "kv", a: "kubelet", b: "vol" },
      { id: "ec", a: "env", b: "ctr" }, { id: "vc", a: "vol", b: "ctr" },
    ] },
  steps: [
    { t: "Create the ConfigMap and the Secret with commands", on: ["cm", "sec"], st: { cm: "new", sec: "new" },
      x: L("Imperative commands are faster than YAML and rule out encoding mistakes: `create secret` converts the value to base64 itself.", "`--from-literal` creates a key with a value, `--from-file` creates a key named after the file with its contents."),
      code: C`printf 'db.host=db.apps.svc\ndb.pool=10\n' > app.properties
>> kubectl -n apps create configmap app-config --from-literal=APP_ENV=production --from-file=app.properties
>> kubectl -n apps create secret generic db-creds --from-literal=password=S3cret
kubectl -n apps describe cm app-config | sed -n '/^Data/,$p'
# APP_ENV:
# production
# app.properties:
# db.host=db.apps.svc ...` },
    { t: "Generate a pod template", on: ["ctr"], st: { ctr: "new" },
      x: "Writing a pod from scratch takes long. `--dry-run=client -o yaml` gives you a template; then add three blocks: `env`, `volumeMounts` and `volumes`.",
      code: C`kubectl -n apps run app --image=busybox:1.36 --dry-run=client -o yaml -- sleep 3600 > app.yaml` },
    { t: "Add the variables: one reference per key", on: ["cm", "sec", "kubelet", "env", "ctr"], st: { env: "new" }, eg: { c1: "flow", s1: "flow", ke: "flow", ec: "flow" },
      x: L("Each variable has its own reference: `configMapKeyRef` for a ConfigMap and `secretKeyRef` for a Secret. The variable name and the key name may differ: here `DB_PASSWORD` comes from key `password`.", "If you need all keys at once, use `envFrom` with `configMapRef`."),
      code: C`    # app.yaml, inside containers[0]:
>>     env:
>>     - name: APP_ENV
>>       valueFrom:
>>         configMapKeyRef: { name: app-config, key: APP_ENV }
>>     - name: DB_PASSWORD
>>       valueFrom:
>>         secretKeyRef: { name: db-creds, key: password }` },
    { t: "Add a volume with the file", on: ["cm", "kubelet", "vol", "ctr"], st: { vol: "new" }, eg: { c1: "flow", kv: "flow", vc: "flow" },
      x: L("A volume is described in two places: `volumes` at pod level (from where) and `volumeMounts` in the container (to where). They are linked by the name, which must match.", "`items` keeps only the key you need in the volume; without it the directory also gets a file named `APP_ENV`."),
      code: C`    # inside containers[0]:
>>     volumeMounts:
>>     - name: cfg
>>       mountPath: /etc/app
  # at spec level:
>>   volumes:
>>   - name: cfg
>>     configMap:
>>       name: app-config
>>       items: [{ key: app.properties, path: app.properties }]` },
    { t: "Apply and check from inside the container", on: ["env", "ctr", "vol", "kubelet"], st: { env: "ok", vol: "ok", ctr: "ok" }, eg: { ke: "ok", kv: "ok", ec: "ok", vc: "ok" },
      x: "Check the values where the application sees them: variables with `env`, the file with `cat`.",
      code: C`kubectl apply -f app.yaml
kubectl -n apps get pod app                       # 1/1 Running
kubectl -n apps exec app -- env | grep -E 'APP_ENV|DB_PASSWORD'
# APP_ENV=production
# DB_PASSWORD=S3cret
kubectl -n apps exec app -- cat /etc/app/app.properties
# db.host=db.apps.svc
# db.pool=10` },
    { t: "Change the ConfigMap and see what is updated", on: ["cm", "kubelet", "env", "vol", "ctr"], st: { cm: "new", vol: "ok", env: "warn" }, eg: { c1: "flow", kv: "flow", ke: "off" }, sub: { env: "old value", vol: "new contents" },
      x: L("The kubelet updates the file in the volume itself, usually within a minute. The variable stays the same until the container restarts.", "The exception: a volume mounted with `subPath` is never updated."),
      code: C`kubectl -n apps create configmap app-config --from-literal=APP_ENV=staging \
  --from-file=app.properties --dry-run=client -o yaml | kubectl apply -f -
sleep 60
kubectl -n apps exec app -- cat /etc/app/app.properties    # new contents
kubectl -n apps exec app -- env | grep APP_ENV
>> # APP_ENV=production                   <- the variable did not change
kubectl -n apps delete pod app --now && kubectl apply -f app.yaml     # for a Deployment: rollout restart` },
  ],
  variants: { title: "Four failures: error, search, fix", items: [
    { id: "f1", label: "key is missing in the ConfigMap", st: { cm: "bad", env: "bad", ctr: "bad" }, eg: { c1: "bad", ke: "bad" },
      why: "There is a typo in the key name in `configMapKeyRef`. The kubelet cannot build the variables and does not start the container.",
      see: C`kubectl -n apps get pod app
>> # app   0/1   CreateContainerConfigError   0   40s`,
      find: C`kubectl -n apps describe pod app | sed -n '/Events/,$p' | tail -2
>> # Warning  Failed  ...  Error: couldn't find key APP_ENVV in ConfigMap apps/app-config
kubectl -n apps get cm app-config -o jsonpath='{.data}{"\n"}'
# {"APP_ENV":"production","app.properties":"db.host=db.apps.svc\ndb.pool=10\n"}`,
      fix: C`sed -i 's/key: APP_ENVV/key: APP_ENV/' app.yaml
kubectl replace --force -f app.yaml          # env of an existing pod cannot be changed`,
      check: C`kubectl -n apps get pod app                  # 1/1 Running
kubectl -n apps exec app -- env | grep APP_ENV` },
    { id: "f2", label: "ConfigMap in another namespace", st: { cm: "bad", ctr: "bad", env: "bad" }, eg: { c1: "bad", ke: "bad" }, sub: { cm: "created in default" },
      why: "The ConfigMap was created without `-n apps` and ended up in `default`. A pod sees objects only in its own namespace.",
      see: C`kubectl -n apps get pod app
>> # app   0/1   CreateContainerConfigError   0   40s`,
      find: C`kubectl -n apps describe pod app | sed -n '/Events/,$p' | tail -2
>> # Warning  Failed  ...  Error: configmap "app-config" not found
kubectl get cm -A | grep app-config
>> # default   app-config   2   3m`,
      fix: C`kubectl -n apps create configmap app-config --from-literal=APP_ENV=production --from-file=app.properties
kubectl -n default delete cm app-config      # remove the stray object`,
      check: C`kubectl -n apps get pod app                  # the kubelet retries by itself: 1/1 Running
kubectl -n apps exec app -- env | grep APP_ENV` },
    { id: "f3", label: "Secret: illegal base64", st: { sec: "bad" }, eg: { s1: "bad" },
      why: "The Secret manifest has a plain-text value in the `data` field. `data` accepts only base64; plain text goes into `stringData`.",
      see: C`kubectl apply -f secret.yaml
>> # Error from server (BadRequest): error when creating "secret.yaml": Secret in version "v1" cannot be
>> #   handled as a Secret: illegal base64 data at input byte 4`,
      find: C`grep -n -A2 '^data' secret.yaml
# 6:data:
>> # 7:  password: S3cret`,
      fix: C`sed -i 's/^data:/stringData:/' secret.yaml && kubectl apply -f secret.yaml
# or without YAML:
# kubectl -n apps create secret generic db-creds --from-literal=password=S3cret`,
      check: C`kubectl -n apps get secret db-creds -o jsonpath='{.data.password}' | base64 -d; echo
# S3cret` },
    { id: "f4", label: "value was not updated", st: { env: "warn", cm: "new" }, eg: { ke: "off" }, sub: { env: "old value" },
      why: "The ConfigMap was changed, but the application uses the old value. This is not an error: environment variables are fixed when the container starts.",
      see: C`kubectl -n apps get cm app-config -o jsonpath='{.data.APP_ENV}{"\n"}'
# staging
kubectl -n apps exec deploy/web -- env | grep APP_ENV
>> # APP_ENV=production`,
      find: C`kubectl -n apps get deploy web -o jsonpath='{.spec.template.spec.containers[0].env}{"\n"}'
>> # [{"name":"APP_ENV","valueFrom":{"configMapKeyRef":{"key":"APP_ENV","name":"app-config"}}}]
kubectl -n apps get pods -l app=web
# web-5d9c7-2kq8x   1/1   Running   0   3h      <- the pod is older than the change`,
      fix: C`kubectl -n apps rollout restart deploy web`,
      check: C`kubectl -n apps rollout status deploy web
kubectl -n apps exec deploy/web -- env | grep APP_ENV      # APP_ENV=staging` },
  ] },
  traps: [
    "Forgot `-n apps` in `create configmap`: the object ended up in `default` and the pod does not see it.",
    "The name in `volumeMounts` does not match the name in `volumes`: the API rejects the manifest with `not found`.",
    "Mounted a ConfigMap over a directory that already has files (`/etc/nginx`): the volume hides everything in it. For a single file use `subPath`.",
    "Expected a variable to update itself after a ConfigMap change. The pod must be restarted.",
    "Wrote plain text into `data` of a Secret. Use base64 or the `stringData` field.",
  ],
  verify: C`kubectl -n apps exec app -- env | grep -E 'APP_ENV|DB_PASSWORD'
kubectl -n apps exec app -- cat /etc/app/app.properties`,
  link: ["Configuring a pod with a ConfigMap", K8S + "tasks/configure-pod-container/configure-pod-configmap/"],
};
R.splice(R.findIndex(r => r.id === "sched") + 1, 0, R_CFG);

/* ============================================ additional failure cards */
RV("node").variants.title = "Six failures: error, search, fix";
RV("node").variants.items.push(
  { id: "v6", label: "CNI is not installed", st: { cri: "warn", pods: "bad", kubelet: "warn" }, eg: { p: "bad", h: "bad" }, sub: { cri: "network is not ready" },
    why: "kubelet and containerd work, but the network plugin is not installed. While `/etc/cni/net.d` has no configuration, the kubelet itself declares the node not ready. This usually shows on all nodes of a new cluster at once.",
    see: C`kubectl get nodes
# cp-1     NotReady   control-plane   6m   v1.37.0
# node-1   NotReady   <none>          4m   v1.37.0
kubectl describe node node-1 | grep -A6 Conditions | grep Ready
>> #   Ready   False   ...   KubeletNotReady   container runtime network not ready: NetworkReady=false
>> #     reason:NetworkPluginNotReady message:Network plugin returns error: cni plugin not initialized`,
    find: C`ssh node-1 'systemctl is-active kubelet containerd; ls /etc/cni/net.d'
# active
# active
>> #                                   <- the directory is empty
kubectl get pods -A | grep -Ei 'flannel|calico|cilium|weave'
#                                     <- no network plugin pods
kubectl -n kube-system get pods -l k8s-app=kube-dns
# coredns-7c65d6cfc9-4hx2p   0/1   Pending   0   6m
kubectl -n kube-system get cm kubeadm-config -o jsonpath='{.data.ClusterConfiguration}' | grep podSubnet
#   podSubnet: 10.244.0.0/16`,
    fix: C`# take the plugin manifest from the task; its network must match podSubnet
kubectl apply -f https://github.com/flannel-io/flannel/releases/latest/download/kube-flannel.yml
# if the task needs NetworkPolicy, install Calico: flannel does not enforce policies`,
    check: C`kubectl -n kube-flannel get pods -o wide      # a pod per node, all Running
kubectl get nodes                              # Ready
kubectl -n kube-system get pods -l k8s-app=kube-dns     # CoreDNS is out of Pending` });

RV("cplane").variants.title = "Six failures: error, search, fix";
RV("cplane").variants.items.push(
  { id: "c6", label: "certificate expired", st: { pki: "bad", api: "bad" }, eg: { k: "bad" },
    why: "kubeadm issues certificates for a year. After that the API rejects every connection although all control plane pods are running. The kubelet certificate is different: it renews itself, and `kubeadm certs renew` does not touch it.",
    see: C`kubectl get nodes
>> # Unable to connect to the server: tls: failed to verify certificate: x509: certificate has expired
>> #   or is not yet valid: current time 2026-12-23T10:02:11Z is after 2026-12-20T08:15:42Z`,
    find: C`ssh cp-1; sudo -i
crictl ps --name kube-apiserver          # the container runs, so the manifest is not the problem
kubeadm certs check-expiration
# CERTIFICATE                EXPIRES                  RESIDUAL TIME   CERTIFICATE AUTHORITY
>> # admin.conf                 Dec 20, 2026 08:15 UTC   <invalid>       ca
>> # apiserver                  Dec 20, 2026 08:15 UTC   <invalid>       ca
# ...
# CERTIFICATE AUTHORITY      EXPIRES                  RESIDUAL TIME
# ca                         Dec 18, 2035 08:15 UTC   8y
openssl x509 -in /etc/kubernetes/pki/apiserver.crt -noout -enddate
# notAfter=Dec 20 08:15:42 2026 GMT`,
    fix: C`kubeadm certs renew all
# Done renewing certificates. You must restart the kube-apiserver, kube-controller-manager,
#   kube-scheduler and etcd, so that they can use the new certificates.
mkdir /tmp/m && mv /etc/kubernetes/manifests/*.yaml /tmp/m/     # the kubelet stops the static pods
sleep 20
mv /tmp/m/*.yaml /etc/kubernetes/manifests/                     # and starts them with the new certificates
cp /etc/kubernetes/admin.conf ~/.kube/config                    # admin.conf has a new client certificate`,
    check: C`kubeadm certs check-expiration | head -4       # RESIDUAL TIME: 364d
kubectl get nodes
kubectl -n kube-system get pods | grep -E 'apiserver|controller|scheduler|etcd'` });

RV("service").variants.title = "Eight failures: error, search, fix";
RV("service").variants.items.push(
  { id: "s7", label: "NodePort out of range", st: { svc: "bad" }, eg: { c: "bad" }, sub: { svc: "not created" },
    why: "`nodePort` is outside the allowed range. The default is 30000–32767; the API rejects the whole manifest and the service is not created.",
    see: C`kubectl apply -f svc.yaml
>> # The Service "web-svc" is invalid: spec.ports[0].nodePort: Invalid value: 8080:
>> #   provided port is not in the valid range. The range of valid ports is 30000-32767`,
    find: C`grep -n -B3 -A1 nodePort svc.yaml
# 9:  ports:
# 10:  - port: 80
# 11:    targetPort: 8080
>> # 12:    nodePort: 8080              <- this is the application port, not a node port
# 13:  type: NodePort`,
    fix: C`sed -i 's/nodePort: 8080/nodePort: 30080/' svc.yaml && kubectl apply -f svc.yaml
# from scratch: generate a template, then add nodePort
# kubectl -n shop expose deploy web --name=web-svc --port=80 --target-port=8080 --type=NodePort \
#   --dry-run=client -o yaml > svc.yaml`,
    check: C`kubectl -n shop get svc web-svc
# web-svc   NodePort   10.96.52.7   <none>   80:30080/TCP
kubectl get nodes -o wide                    # take the INTERNAL-IP of any node
curl -s -o /dev/null -w '%{http_code}\n' http://172.18.0.3:30080        # 200` },
  { id: "s8", label: "NodePort is taken", st: { svc: "bad" }, eg: { c: "bad" }, sub: { svc: "not created" },
    why: "The node port already belongs to another service. One `nodePort` can belong to only one service in the whole cluster, whatever its namespace.",
    see: C`kubectl apply -f svc.yaml
>> # The Service "web-svc" is invalid: spec.ports[0].nodePort: Invalid value: 30080:
>> #   provided port is already allocated`,
    find: C`kubectl get svc -A | grep 30080
>> # legacy   old-web   NodePort   10.96.9.14   <none>   80:30080/TCP   41d
kubectl -n legacy get endpointslices -l kubernetes.io/service-name=old-web
# old-web-x2x7d   IPv4   <unset>   <unset>          <- the old service has no pods`,
    fix: C`# if the task requires exactly 30080, free the port on the old service
kubectl -n legacy patch svc old-web --type=json -p='[{"op":"replace","path":"/spec/ports/0/nodePort","value":30081}]'
kubectl apply -f svc.yaml
# if the task does not set the port, remove the nodePort line and the cluster picks a free one`,
    check: C`kubectl get svc -A | grep -E '3008[01]'
curl -s -o /dev/null -w '%{http_code}\n' http://172.18.0.3:30080        # 200` });
