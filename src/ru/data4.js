/* ===================================================== ConfigMap и Secret */
const R_CFG = {
  id: "config", dom: "wl", title: "ConfigMap и Secret: переменные и файлы",
  lead: "Один и тот же ConfigMap попадает в под двумя путями, и ведут они себя по-разному: переменные окружения читаются один раз при старте контейнера, а файлы в томе kubelet обновляет на лету.",
  task: L("В namespace `apps`:", "1. Создай ConfigMap `app-config` с ключом `APP_ENV=production` и файлом `app.properties`.", "2. Создай Secret `db-creds` с ключом `password=S3cret`.",
    "3. Создай под `app` (образ `busybox:1.36`, команда `sleep 3600`): `APP_ENV` — переменная из ConfigMap, `DB_PASSWORD` — переменная из Secret, а `app.properties` доступен как файл в `/etc/app`."),
  scene: { w: 680, h: 300, alt: "ConfigMap и Secret попадают в контейнер как переменные и как файлы",
    groups: [{ x: 436, y: 10, w: 236, h: 280, label: "под app" }],
    nodes: [
      { id: "cm", x: 8, y: 46, w: 176, h: 56, t: "ConfigMap app-config", s: "APP_ENV, app.properties", k: "file" },
      { id: "sec", x: 8, y: 200, w: 176, h: 56, t: "Secret db-creds", s: "password (base64)", k: "file" },
      { id: "kubelet", x: 240, y: 122, w: 140, h: 56, t: "kubelet", s: "собирает контейнер" },
      { id: "env", x: 450, y: 46, w: 208, h: 56, t: "Переменные окружения", s: "читаются при старте" },
      { id: "ctr", x: 450, y: 124, w: 208, h: 52, t: "Контейнер app", s: "busybox:1.36" },
      { id: "vol", x: 450, y: 200, w: 208, h: 56, t: "Том /etc/app", s: "файлы, обновляются" },
    ],
    edges: [
      { id: "c1", a: "cm", b: "kubelet" }, { id: "s1", a: "sec", b: "kubelet" },
      { id: "ke", a: "kubelet", b: "env" }, { id: "kv", a: "kubelet", b: "vol" },
      { id: "ec", a: "env", b: "ctr" }, { id: "vc", a: "vol", b: "ctr" },
    ] },
  steps: [
    { t: "Создай ConfigMap и Secret командами", on: ["cm", "sec"], st: { cm: "new", sec: "new" },
      x: L("Императивные команды быстрее YAML и не дают ошибиться с кодировкой: `create secret` сам переводит значение в base64.", "`--from-literal` создаёт ключ со значением, `--from-file` — ключ с именем файла и его содержимым."),
      code: C`printf 'db.host=db.apps.svc\ndb.pool=10\n' > app.properties
>> kubectl -n apps create configmap app-config --from-literal=APP_ENV=production --from-file=app.properties
>> kubectl -n apps create secret generic db-creds --from-literal=password=S3cret
kubectl -n apps describe cm app-config | sed -n '/^Data/,$p'
# APP_ENV:
# production
# app.properties:
# db.host=db.apps.svc ...` },
    { t: "Сгенерируй заготовку пода", on: ["ctr"], st: { ctr: "new" },
      x: "Писать под с нуля долго. Заготовку даёт `--dry-run=client -o yaml`, дальше в неё добавляются три блока: `env`, `volumeMounts` и `volumes`.",
      code: C`kubectl -n apps run app --image=busybox:1.36 --dry-run=client -o yaml -- sleep 3600 > app.yaml` },
    { t: "Добавь переменные: по одной ссылке на ключ", on: ["cm", "sec", "kubelet", "env", "ctr"], st: { env: "new" }, eg: { c1: "flow", s1: "flow", ke: "flow", ec: "flow" },
      x: L("У каждой переменной своя ссылка: `configMapKeyRef` для ConfigMap и `secretKeyRef` для Secret. Имя переменной и имя ключа могут различаться — здесь `DB_PASSWORD` берётся из ключа `password`.", "Если нужны сразу все ключи — `envFrom` с `configMapRef`."),
      code: C`    # app.yaml, внутри containers[0]:
>>     env:
>>     - name: APP_ENV
>>       valueFrom:
>>         configMapKeyRef: { name: app-config, key: APP_ENV }
>>     - name: DB_PASSWORD
>>       valueFrom:
>>         secretKeyRef: { name: db-creds, key: password }` },
    { t: "Добавь том с файлом", on: ["cm", "kubelet", "vol", "ctr"], st: { vol: "new" }, eg: { c1: "flow", kv: "flow", vc: "flow" },
      x: L("Том описывается в двух местах: `volumes` на уровне пода (откуда) и `volumeMounts` в контейнере (куда). Связывает их имя — оно должно совпадать.", "`items` оставляет в томе только нужный ключ; без него в каталоге появится и файл `APP_ENV`."),
      code: C`    # внутри containers[0]:
>>     volumeMounts:
>>     - name: cfg
>>       mountPath: /etc/app
  # на уровне spec:
>>   volumes:
>>   - name: cfg
>>     configMap:
>>       name: app-config
>>       items: [{ key: app.properties, path: app.properties }]` },
    { t: "Примени и проверь изнутри контейнера", on: ["env", "ctr", "vol", "kubelet"], st: { env: "ok", vol: "ok", ctr: "ok" }, eg: { ke: "ok", kv: "ok", ec: "ok", vc: "ok" },
      x: "Проверяй значения там, где их увидит приложение: переменные — через `env`, файл — через `cat`.",
      code: C`kubectl apply -f app.yaml
kubectl -n apps get pod app                       # 1/1 Running
kubectl -n apps exec app -- env | grep -E 'APP_ENV|DB_PASSWORD'
# APP_ENV=production
# DB_PASSWORD=S3cret
kubectl -n apps exec app -- cat /etc/app/app.properties
# db.host=db.apps.svc
# db.pool=10` },
    { t: "Измени ConfigMap и посмотри, что обновилось", on: ["cm", "kubelet", "env", "vol", "ctr"], st: { cm: "new", vol: "ok", env: "warn" }, eg: { c1: "flow", kv: "flow", ke: "off" }, sub: { env: "старое значение", vol: "новое содержимое" },
      x: L("Файл в томе kubelet обновит сам, обычно в пределах минуты. Переменная останется прежней до перезапуска контейнера.", "Исключение: том, смонтированный через `subPath`, не обновляется никогда."),
      code: C`kubectl -n apps create configmap app-config --from-literal=APP_ENV=staging \
  --from-file=app.properties --dry-run=client -o yaml | kubectl apply -f -
sleep 60
kubectl -n apps exec app -- cat /etc/app/app.properties    # новое содержимое
kubectl -n apps exec app -- env | grep APP_ENV
>> # APP_ENV=production                   <- переменная не изменилась
kubectl -n apps delete pod app --now && kubectl apply -f app.yaml     # для Deployment: rollout restart` },
  ],
  variants: { title: "Четыре поломки: ошибка, поиск, исправление", items: [
    { id: "f1", label: "ключа нет в ConfigMap", st: { cm: "bad", env: "bad", ctr: "bad" }, eg: { c1: "bad", ke: "bad" },
      why: "В `configMapKeyRef` опечатка в имени ключа. kubelet не может собрать переменные и не запускает контейнер.",
      see: C`kubectl -n apps get pod app
>> # app   0/1   CreateContainerConfigError   0   40s`,
      find: C`kubectl -n apps describe pod app | sed -n '/Events/,$p' | tail -2
>> # Warning  Failed  ...  Error: couldn't find key APP_ENVV in ConfigMap apps/app-config
kubectl -n apps get cm app-config -o jsonpath='{.data}{"\n"}'
# {"APP_ENV":"production","app.properties":"db.host=db.apps.svc\ndb.pool=10\n"}`,
      fix: C`sed -i 's/key: APP_ENVV/key: APP_ENV/' app.yaml
kubectl replace --force -f app.yaml          # env работающего пода изменить нельзя`,
      check: C`kubectl -n apps get pod app                  # 1/1 Running
kubectl -n apps exec app -- env | grep APP_ENV` },
    { id: "f2", label: "ConfigMap в другом namespace", st: { cm: "bad", ctr: "bad", env: "bad" }, eg: { c1: "bad", ke: "bad" }, sub: { cm: "создан в default" },
      why: "ConfigMap создан без `-n apps` и оказался в `default`. Под видит объекты только своего namespace.",
      see: C`kubectl -n apps get pod app
>> # app   0/1   CreateContainerConfigError   0   40s`,
      find: C`kubectl -n apps describe pod app | sed -n '/Events/,$p' | tail -2
>> # Warning  Failed  ...  Error: configmap "app-config" not found
kubectl get cm -A | grep app-config
>> # default   app-config   2   3m`,
      fix: C`kubectl -n apps create configmap app-config --from-literal=APP_ENV=production --from-file=app.properties
kubectl -n default delete cm app-config      # лишний объект — убрать`,
      check: C`kubectl -n apps get pod app                  # kubelet повторяет попытку сам: 1/1 Running
kubectl -n apps exec app -- env | grep APP_ENV` },
    { id: "f3", label: "Secret: illegal base64", st: { sec: "bad" }, eg: { s1: "bad" },
      why: "В манифесте Secret значение записано в поле `data` открытым текстом. Поле `data` принимает только base64; для открытого текста есть `stringData`.",
      see: C`kubectl apply -f secret.yaml
>> # Error from server (BadRequest): error when creating "secret.yaml": Secret in version "v1" cannot be
>> #   handled as a Secret: illegal base64 data at input byte 4`,
      find: C`grep -n -A2 '^data' secret.yaml
# 6:data:
>> # 7:  password: S3cret`,
      fix: C`sed -i 's/^data:/stringData:/' secret.yaml && kubectl apply -f secret.yaml
# или без YAML:
# kubectl -n apps create secret generic db-creds --from-literal=password=S3cret`,
      check: C`kubectl -n apps get secret db-creds -o jsonpath='{.data.password}' | base64 -d; echo
# S3cret` },
    { id: "f4", label: "значение не обновилось", st: { env: "warn", cm: "new" }, eg: { ke: "off" }, sub: { env: "старое значение" },
      why: "ConfigMap изменили, а приложение работает со старым значением. Ошибки нет: переменные окружения фиксируются при старте контейнера.",
      see: C`kubectl -n apps get cm app-config -o jsonpath='{.data.APP_ENV}{"\n"}'
# staging
kubectl -n apps exec deploy/web -- env | grep APP_ENV
>> # APP_ENV=production`,
      find: C`kubectl -n apps get deploy web -o jsonpath='{.spec.template.spec.containers[0].env}{"\n"}'
>> # [{"name":"APP_ENV","valueFrom":{"configMapKeyRef":{"key":"APP_ENV","name":"app-config"}}}]
kubectl -n apps get pods -l app=web
# web-5d9c7-2kq8x   1/1   Running   0   3h      <- под старше, чем изменение`,
      fix: C`kubectl -n apps rollout restart deploy web`,
      check: C`kubectl -n apps rollout status deploy web
kubectl -n apps exec deploy/web -- env | grep APP_ENV      # APP_ENV=staging` },
  ] },
  traps: [
    "Забыл `-n apps` у `create configmap`: объект оказался в `default`, под его не видит.",
    "Имя в `volumeMounts` не совпало с именем в `volumes` — API отклонит манифест с ошибкой `not found`.",
    "Смонтировал ConfigMap в каталог, где уже есть файлы (`/etc/nginx`): том закрывает собой всё содержимое каталога. Для одного файла используй `subPath`.",
    "Ждал, что переменная обновится сама после правки ConfigMap. Нужен перезапуск пода.",
    "Вписал в `data` Secret открытый текст. Нужен base64 или поле `stringData`.",
  ],
  verify: C`kubectl -n apps exec app -- env | grep -E 'APP_ENV|DB_PASSWORD'
kubectl -n apps exec app -- cat /etc/app/app.properties`,
  link: ["Настройка пода через ConfigMap", K8S + "tasks/configure-pod-container/configure-pod-configmap/"],
};
R.splice(R.findIndex(r => r.id === "sched") + 1, 0, R_CFG);

/* ============================================ дополнительные карточки поломок */
RV("node").variants.title = "Шесть поломок: ошибка, поиск, исправление";
RV("node").variants.items.push(
  { id: "v6", label: "не установлен CNI", st: { cri: "warn", pods: "bad", kubelet: "warn" }, eg: { p: "bad", h: "bad" }, sub: { cri: "сеть не готова" },
    why: "kubelet и containerd работают, но сетевой плагин не установлен. Пока в `/etc/cni/net.d` нет конфигурации, kubelet сам объявляет узел неготовым. Обычно так выглядят сразу все узлы нового кластера.",
    see: C`kubectl get nodes
# cp-1     NotReady   control-plane   6m   v1.37.0
# node-1   NotReady   <none>          4m   v1.37.0
kubectl describe node node-1 | grep -A6 Conditions | grep Ready
>> #   Ready   False   ...   KubeletNotReady   container runtime network not ready: NetworkReady=false
>> #     reason:NetworkPluginNotReady message:Network plugin returns error: cni plugin not initialized`,
    find: C`ssh node-1 'systemctl is-active kubelet containerd; ls /etc/cni/net.d'
# active
# active
>> #                                   <- каталог пуст
kubectl get pods -A | grep -Ei 'flannel|calico|cilium|weave'
#                                     <- подов сетевого плагина нет
kubectl -n kube-system get pods -l k8s-app=kube-dns
# coredns-7c65d6cfc9-4hx2p   0/1   Pending   0   6m
kubectl -n kube-system get cm kubeadm-config -o jsonpath='{.data.ClusterConfiguration}' | grep podSubnet
#   podSubnet: 10.244.0.0/16`,
    fix: C`# манифест плагина берётся из условия; сеть в нём должна совпадать с podSubnet
kubectl apply -f https://github.com/flannel-io/flannel/releases/latest/download/kube-flannel.yml
# если по условию нужны NetworkPolicy — ставь Calico: flannel политики не применяет`,
    check: C`kubectl -n kube-flannel get pods -o wide      # по поду на узел, все Running
kubectl get nodes                              # Ready
kubectl -n kube-system get pods -l k8s-app=kube-dns     # CoreDNS вышел из Pending` });

RV("cplane").variants.title = "Шесть поломок: ошибка, поиск, исправление";
RV("cplane").variants.items.push(
  { id: "c6", label: "истёк сертификат", st: { pki: "bad", api: "bad" }, eg: { k: "bad" },
    why: "Сертификаты kubeadm выпускаются на год. Когда срок вышел, API отклоняет любые подключения, хотя все поды control plane работают. Сертификат kubelet сюда не относится: он обновляется сам, и `kubeadm certs renew` его не трогает.",
    see: C`kubectl get nodes
>> # Unable to connect to the server: tls: failed to verify certificate: x509: certificate has expired
>> #   or is not yet valid: current time 2026-12-23T10:02:11Z is after 2026-12-20T08:15:42Z`,
    find: C`ssh cp-1; sudo -i
crictl ps --name kube-apiserver          # контейнер работает — дело не в манифесте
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
mkdir /tmp/m && mv /etc/kubernetes/manifests/*.yaml /tmp/m/     # kubelet остановит статические поды
sleep 20
mv /tmp/m/*.yaml /etc/kubernetes/manifests/                     # и запустит их с новыми сертификатами
cp /etc/kubernetes/admin.conf ~/.kube/config                    # в admin.conf новый клиентский сертификат`,
    check: C`kubeadm certs check-expiration | head -4       # RESIDUAL TIME: 364d
kubectl get nodes
kubectl -n kube-system get pods | grep -E 'apiserver|controller|scheduler|etcd'` });

RV("service").variants.title = "Восемь поломок: ошибка, поиск, исправление";
RV("service").variants.items.push(
  { id: "s7", label: "NodePort вне диапазона", st: { svc: "bad" }, eg: { c: "bad" }, sub: { svc: "не создан" },
    why: "Для `nodePort` указано значение вне разрешённого диапазона. По умолчанию это 30000–32767; API отклоняет манифест целиком, сервис не создаётся.",
    see: C`kubectl apply -f svc.yaml
>> # The Service "web-svc" is invalid: spec.ports[0].nodePort: Invalid value: 8080:
>> #   provided port is not in the valid range. The range of valid ports is 30000-32767`,
    find: C`grep -n -B3 -A1 nodePort svc.yaml
# 9:  ports:
# 10:  - port: 80
# 11:    targetPort: 8080
>> # 12:    nodePort: 8080              <- это порт приложения, а не порт узла
# 13:  type: NodePort`,
    fix: C`sed -i 's/nodePort: 8080/nodePort: 30080/' svc.yaml && kubectl apply -f svc.yaml
# с нуля: заготовка командой, затем дописать nodePort
# kubectl -n shop expose deploy web --name=web-svc --port=80 --target-port=8080 --type=NodePort \
#   --dry-run=client -o yaml > svc.yaml`,
    check: C`kubectl -n shop get svc web-svc
# web-svc   NodePort   10.96.52.7   <none>   80:30080/TCP
kubectl get nodes -o wide                    # взять INTERNAL-IP любого узла
curl -s -o /dev/null -w '%{http_code}\n' http://172.18.0.3:30080        # 200` },
  { id: "s8", label: "NodePort уже занят", st: { svc: "bad" }, eg: { c: "bad" }, sub: { svc: "не создан" },
    why: "Порт узла уже выдан другому сервису. Один `nodePort` на весь кластер может принадлежать только одному сервису, в каком бы namespace тот ни был.",
    see: C`kubectl apply -f svc.yaml
>> # The Service "web-svc" is invalid: spec.ports[0].nodePort: Invalid value: 30080:
>> #   provided port is already allocated`,
    find: C`kubectl get svc -A | grep 30080
>> # legacy   old-web   NodePort   10.96.9.14   <none>   80:30080/TCP   41d
kubectl -n legacy get endpointslices -l kubernetes.io/service-name=old-web
# old-web-x2x7d   IPv4   <unset>   <unset>          <- у старого сервиса нет подов`,
    fix: C`# если условие требует именно 30080 — освободи порт у старого сервиса
kubectl -n legacy patch svc old-web --type=json -p='[{"op":"replace","path":"/spec/ports/0/nodePort","value":30081}]'
kubectl apply -f svc.yaml
# если порт в условии не задан — убери строку nodePort, кластер выберет свободный`,
    check: C`kubectl get svc -A | grep -E '3008[01]'
curl -s -o /dev/null -w '%{http_code}\n' http://172.18.0.3:30080        # 200` });
