/* Интерактивные модели. У каждой: init() → состояние, html(s) → разметка, set(s, ключ, значение), act(s, действие). */
const chk = (k, on, label, cls, dis) => '<label class="' + (cls || "") + '"><input type="checkbox" data-k="' + k + '"' + (on ? " checked" : "") + (dis ? " disabled" : "") + "><span>" + label + "</span></label>";
const selOpt = (k, val, opts, num) => '<select data-k="' + k + '"' + (num ? ' data-num="1"' : "") + ">" + opts.map(o => '<option value="' + o[0] + '"' + (String(o[0]) === String(val) ? " selected" : "") + ">" + esc(o[1]) + "</option>").join("") + "</select>";

/* ---------------------------------------------------------- NetworkPolicy */
const NP_SRC = [
  { id: "web", ns: "shop", app: "web", y: 34 }, { id: "batch", ns: "shop", app: "batch", y: 86 },
  { id: "prometheus", ns: "monitoring", app: "prometheus", y: 176 }, { id: "other", ns: "monitoring", app: "other", y: 228 },
  { id: "web", ns: "default", app: "web", y: 316 },
];
const NP_NS = { shop: {}, monitoring: { team: "monitoring" }, default: {} };
function npAllowed(s, src, port) {
  if (!s.deny && !s.pol) return true;          // api не выбран ни одной политикой
  if (!s.pol) return false;                    // выбран только default-deny: правил нет
  const rules = [];
  if (s.r1) rules.push({ port: 8080, peers: [{ pod: "web" }] });
  if (s.r2) rules.push({ port: 9090, peers: s.mode === "and" ? [{ ns: "monitoring", pod: "prometheus" }] : [{ ns: "monitoring" }, { pod: "prometheus" }] });
  return rules.some(r => r.port === port && r.peers.some(p =>
    (p.ns ? NP_NS[src.ns].team === p.ns : src.ns === "shop") && (!p.pod || src.app === p.pod)));
}
function npYaml(s) {
  if (!s.deny && !s.pol) return "# политик в namespace shop нет";
  let y = "";
  if (s.deny) y += "kind: NetworkPolicy\nmetadata: {name: default-deny-ingress}\nspec:\n  podSelector: {}\n  policyTypes: [Ingress]\n";
  if (s.pol) {
    y += (y ? "---\n" : "") + "kind: NetworkPolicy\nmetadata: {name: api-ingress}\nspec:\n  podSelector:\n    matchLabels: {app: api}\n  policyTypes: [Ingress]\n";
    if (!s.r1 && !s.r2) y += "  # правил ingress нет: к api не пускают никого\n";
    else y += "  ingress:\n";
    if (s.r1) y += "  - from:\n    - podSelector:\n        matchLabels: {app: web}\n    ports:\n    - {protocol: TCP, port: 8080}\n";
    if (s.r2) y += "  - from:\n>>     - namespaceSelector:\n>>         matchLabels: {team: monitoring}\n" + (s.mode === "and" ? ">>       podSelector:\n" : ">>     - podSelector:\n") + ">>         matchLabels: {app: prometheus}\n    ports:\n    - {protocol: TCP, port: 9090}\n";
  }
  return y;
}
SIMS.netpol = {
  init: () => ({ deny: false, pol: false, r1: false, r2: false, mode: "and" }),
  set: (s, k, v) => { s[k] = v; },
  html(s) {
    const port = { 8080: 154, 9090: 220 };
    let o = '<svg viewBox="0 0 680 372" role="img" aria-label="Кто может обратиться к поду api">' + MARKERS;
    [[8, 8, 200, 130, "namespace shop"], [8, 150, 200, 130, "monitoring · team=monitoring"], [8, 292, 200, 72, "namespace default"], [470, 60, 202, 240, "namespace shop"]]
      .forEach(g => { o += '<rect class="g-box" x="' + g[0] + '" y="' + g[1] + '" width="' + g[2] + '" height="' + g[3] + '" rx="8"/><text class="g-lab" x="' + (g[0] + 10) + '" y="' + (g[1] + 16) + '">' + g[4] + "</text>"; });
    NP_SRC.forEach(src => [8080, 9090].forEach(p => {
      const ok = npAllowed(s, src, p), y1 = src.y + 20 + (p === 8080 ? -6 : 6), y2 = port[p];
      o += '<g class="e s-' + (ok ? "ok" : "bad") + '"' + (ok ? "" : ' style="opacity:.45"') + '><path d="M194 ' + y1 + " C 340 " + y1 + ", 340 " + y2 + ", 483 " + y2 + '" marker-end="url(#mk-' + (ok ? "ok" : "bad") + ')"/></g>';
    }));
    NP_SRC.forEach(src => {
      const any = npAllowed(s, src, 8080) || npAllowed(s, src, 9090);
      o += '<g class="n' + (any ? " s-ok" : "") + '"><rect x="22" y="' + src.y + '" width="172" height="40" rx="6"/><text class="t" x="32" y="' + (src.y + 17) + '">' + src.id + '</text><text class="s" x="32" y="' + (src.y + 32) + '">app=' + src.app + "</text></g>";
    });
    const sel = s.deny || s.pol;
    o += '<g class="n' + (sel ? " hl" : "") + '"><rect x="486" y="96" width="170" height="180" rx="6"/><text class="t" x="566" y="118">api</text><text class="s" x="566" y="134">app=api</text>' +
      '<text class="s" x="496" y="262">' + (sel ? "выбран политикой" : "политикой не выбран") + "</text></g>";
    [8080, 9090].forEach(p => { o += '<g class="n k-tag"><rect x="486" y="' + (port[p] - 15) + '" width="66" height="30" rx="4"/><text class="t" x="496" y="' + (port[p] + 4.5) + '">:' + p + "</text></g>"; });
    o += "</svg>";
    const rows = NP_SRC.map(src => "<tr><td><code>" + src.id + '</code> <span class="muted small">' + src.ns + "</span></td>" + [8080, 9090].map(p => { const ok = npAllowed(s, src, p); return '<td><span class="pill ' + (ok ? "ok" : "bad") + '">' + (ok ? "проходит" : "блок") + "</span></td>"; }).join("") + "</tr>").join("");
    let v, cls = "";
    const leak = s.pol && s.r2 && s.mode === "or";
    if (!sel) v = "Политик нет — к `api` пускают всех.";
    else if (!s.pol) v = "Все поды namespace выбраны политикой без правил: входящий трафик закрыт полностью.";
    else if (leak) { v = "«ИЛИ»: второй источник — любой под из `monitoring`. Под `other` получил доступ к порту 9090, хотя метки `app=prometheus` у него нет."; cls = "warn"; }
    else if (!s.deny) { v = "`api-ingress` выбирает только `api`. Остальные поды namespace по-прежнему открыты всем: без default deny первое требование задания не выполнено."; cls = "warn"; }
    else if (s.r1 && s.r2) { v = "Задание выполнено: `web` → 8080, `prometheus` из `monitoring` → 9090, остальное закрыто."; cls = "ok"; }
    else v = "Разрешения складываются: проходит только то, что описано хотя бы одним правилом.";
    return '<div class="canvas">' + o + "</div>" +
      '<div class="verdict"><span class="pill ' + cls + '">' + (cls === "ok" ? "готово" : cls === "warn" ? "внимание" : "состояние") + "</span> " + inline(v) + "</div>" +
      '<div class="ctl"><span class="sub">Политики в namespace shop</span>' +
      chk("deny", s.deny, "<code>default-deny-ingress</code> — все поды, правил нет") +
      chk("pol", s.pol, "<code>api-ingress</code> — выбирает <code>app=api</code>") +
      chk("r1", s.r1, "правило 1: от <code>app=web</code> на порт 8080", "ind", !s.pol) +
      chk("r2", s.r2, "правило 2: <code>team=monitoring</code> и <code>app=prometheus</code> на порт 9090", "ind", !s.pol) +
      '<label class="ind" style="margin-left:44px"><input type="radio" name="npmode" data-k="mode" value="and"' + (s.mode === "and" ? " checked" : "") + (s.pol && s.r2 ? "" : " disabled") + "><span>селекторы в одном элементе — «И»</span></label>" +
      '<label class="ind" style="margin-left:44px"><input type="radio" name="npmode" data-k="mode" value="or"' + (s.mode === "or" ? " checked" : "") + (s.pol && s.r2 ? "" : " disabled") + "><span>селекторы в двух элементах — «ИЛИ»</span></label></div>" +
      '<div class="ctl"><span class="sub">Доступ к api</span><table class="mx"><thead><tr><th>Источник</th><th>:8080</th><th>:9090</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<div class="ctl"><span class="sub">Манифест, который сейчас действует</span>' + codeBlock(npYaml(s)) + "</div>";
  },
};

/* ---------------------------------------------------------- rolling update */
function roReset(s) { s.old = s.R; s.nw = []; s.tick = 0; s.done = false; s.log = "Обновление ещё не началось: все " + s.R + " подов — старой версии."; s.low = s.R; }
function roTick(s) {
  if (s.done || (s.S === 0 && s.U === 0)) return;
  s.tick++;
  const became = s.nw.filter(x => x === "start").length;
  s.nw = s.nw.map(() => "ready");
  const avail = s.old + s.nw.length, down = Math.max(0, Math.min(s.old, avail - (s.R - s.U)));
  s.old -= down;
  const up = Math.max(0, Math.min(s.R - s.nw.length, s.R + s.S - (s.old + s.nw.length)));
  for (let i = 0; i < up; i++) s.nw.push("start");
  s.low = Math.min(s.low, s.old + s.nw.filter(x => x === "ready").length);
  const parts = [];
  if (became) parts.push("новых стало Ready: " + became);
  if (down) parts.push("удалено старых: " + down);
  if (up) parts.push("создано новых: " + up);
  s.done = s.old === 0 && s.nw.length === s.R && s.nw.every(x => x === "ready");
  s.log = "Такт " + s.tick + ": " + parts.join(", ") + (s.done ? ". Обновление завершено." : ".");
}
SIMS.rollout = {
  init: () => { const s = { R: 4, S: 1, U: 0 }; roReset(s); return s; },
  set: (s, k, v) => { s[k] = v; roReset(s); },
  act: (s, a) => { if (a === "tick") roTick(s); if (a === "reset") roReset(s); },
  html(s) {
    const bad = s.S === 0 && s.U === 0, ready = s.nw.filter(x => x === "ready").length, total = s.old + s.nw.length, avail = s.old + ready;
    const sq = (cls, n, t) => Array.from({ length: n }, () => '<span class="podsq ' + cls + '">' + t + "</span>").join("");
    return '<div class="pad">' +
      '<div><span class="sub">Старый ReplicaSet · nginx:1.25</span><div class="pods">' + sq("old", s.old, "v1") + sq("gone", s.R - s.old, "") + "</div></div>" +
      '<div><span class="sub">Новый ReplicaSet · nginx:1.27</span><div class="pods">' + s.nw.map(x => '<span class="podsq ' + (x === "ready" ? "new" : "start") + '">v2</span>').join("") + sq("gone", s.R - s.nw.length, "") + "</div></div>" +
      '<p class="small muted">Серый — старый под, зелёный — новый Ready, пунктир — новый запускается.</p>' +
      '<div class="grid2"><div><span class="small">Всего подов: <b class="num">' + total + "</b> из максимум " + (s.R + s.S) + '</span><div class="bar"><i style="width:' + Math.round(total * 100 / (s.R + 2)) + '%"></i></div></div>' +
      '<div><span class="small">Доступно: <b class="num">' + avail + "</b>, минимум " + (s.R - s.U) + '</span><div class="bar"><i style="width:' + Math.round(avail * 100 / (s.R + 2)) + '%"></i></div></div></div></div>' +
      '<div class="verdict">' + (bad ? '<span class="pill bad">ошибка</span> <code>maxSurge</code> и <code>maxUnavailable</code> не могут быть равны нулю одновременно: API отклонит такой Deployment.'
        : '<span class="pill ' + (s.done ? "ok" : "") + '">' + (s.done ? "готово" : "ход") + "</span> " + esc(s.log) + (s.done ? ' <span class="muted">Меньше всего было доступно: ' + s.low + " из " + s.R + ".</span>" : "")) + "</div>" +
      '<div class="ctl"><div class="row"><button class="btn primary" type="button" data-act="tick"' + (s.done || bad ? " disabled" : "") + '>Такт</button><button class="btn" type="button" data-act="play"' + (s.done || bad ? " disabled" : "") + '>Проиграть</button><button class="btn ghost" type="button" data-act="reset">Сначала</button></div>' +
      '<div class="row"><label>replicas ' + selOpt("R", s.R, [[2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"]], 1) + "</label><label>maxSurge " + selOpt("S", s.S, [[0, "0"], [1, "1"], [2, "2"]], 1) + "</label><label>maxUnavailable " + selOpt("U", s.U, [[0, "0"], [1, "1"], [2, "2"]], 1) + "</label></div>" +
      '<p class="small muted">В процентах значения округляются: <code>maxSurge</code> — вверх, <code>maxUnavailable</code> — вниз. По умолчанию оба равны 25%.</p></div>';
  },
};

/* -------------------------------------------------------------- планировщик */
const SC_NODES = [
  { n: "cp-1", role: "control plane", taint: "node-role.kubernetes.io/control-plane:NoSchedule", tk: "cp", tshort: "control-plane:NoSchedule", why: "{node-role.kubernetes.io/control-plane: }", disk: "hdd", free: 1500 },
  { n: "worker-1", role: "рабочий узел", taint: "", disk: "hdd", free: 800 },
  { n: "worker-2", role: "рабочий узел", taint: "dedicated=batch:NoSchedule", tk: "batch", why: "{dedicated: batch}", disk: "ssd", free: 3000 },
];
function scEval(s) {
  return SC_NODES.map(n => {
    const t = !n.taint || (n.tk === "batch" && s.tol), a = !s.aff || n.disk === "ssd", c = s.cpu <= n.free;
    const why = !t ? "node(s) had untolerated taint " + n.why : !a ? "node(s) didn't match Pod's node affinity/selector" : !c ? "Insufficient cpu" : "";
    return { n: n, t: t, a: a, c: c, ok: t && a && c, why: why };
  });
}
SIMS.sched = {
  init: () => ({ tol: false, aff: false, cpu: 100 }),
  set: (s, k, v) => { s[k] = v; },
  html(s) {
    const ev = scEval(s), fit = ev.filter(e => e.ok);
    const cards = ev.map(e => '<div class="nodecard' + (e.ok ? " pick" : " out") + '"><div class="row" style="justify-content:space-between"><b>' + e.n.n + '</b><span class="pill ' + (e.ok ? "ok" : "bad") + '">' + (e.ok ? "подходит" : "отсеян") + "</span></div>" +
      '<span class="kvl">disk=' + e.n.disk + '</span><span class="kvl">taint: ' + (e.n.tshort || e.n.taint || "нет") + '</span><span class="kvl">свободно CPU: ' + e.n.free + "m</span>" +
      [["t", "Taint: " + (e.n.taint ? (e.t ? "есть toleration" : "нет toleration") : "taint нет")], ["a", "Affinity: " + (s.aff ? (e.a ? "disk=ssd" : "нужен disk=ssd") : "правил нет")], ["c", "Ресурсы: запрос " + s.cpu + "m " + (e.c ? "помещается" : "не помещается")]]
        .map(x => '<div class="chk ' + (e[x[0]] ? "y" : "n") + '"><b>' + (e[x[0]] ? "✓" : "✕") + "</b><span>" + x[1] + "</span></div>").join("") + "</div>").join("");
    let v;
    if (fit.length === 1) v = '<span class="pill ok">Scheduled</span> Под запустится на <code>' + fit[0].n.n + "</code>" + (fit[0].n.n === "worker-2" && s.aff ? " — и только на нём: условие задания выполнено." : ".");
    else if (fit.length > 1) v = '<span class="pill warn">не закреплён</span> Подходят ' + fit.map(e => "<code>" + e.n.n + "</code>").join(" и ") + ": планировщик выберет узел по оценке, гарантии нет.";
    else { const cnt = {}; ev.forEach(e => { cnt[e.why] = (cnt[e.why] || 0) + 1; });
      v = '<span class="pill bad">Pending</span> Событие <code>FailedScheduling</code>:' + codeBlock("0/3 nodes are available: " + Object.keys(cnt).map(k => cnt[k] + " " + k).join(", ") + "."); }
    const spec = "spec:\n" + (s.aff ? ">>   affinity:\n>>     nodeAffinity:\n>>       requiredDuringSchedulingIgnoredDuringExecution:\n>>         nodeSelectorTerms:\n>>         - matchExpressions:\n>>           - {key: disk, operator: In, values: [ssd]}\n" : "") +
      (s.tol ? ">>   tolerations:\n>>   - {key: dedicated, operator: Equal, value: batch, effect: NoSchedule}\n" : "") +
      "  containers:\n  - name: crunch\n    image: busybox:1.36\n    resources:\n      requests: {cpu: " + (s.cpu >= 1000 ? '"' + s.cpu / 1000 + '"' : s.cpu + "m") + "}";
    return '<div class="pad"><div class="grid3">' + cards + '</div><p class="small muted">Фильтры идут по порядку: taints, затем affinity, затем ресурсы. В событии по каждому узлу указан первый несработавший.</p></div>' +
      '<div class="verdict">' + v + "</div>" +
      '<div class="ctl"><span class="sub">Спецификация пода</span>' + chk("tol", s.tol, "toleration для <code>dedicated=batch:NoSchedule</code>") + chk("aff", s.aff, "обязательный nodeAffinity <code>disk=ssd</code>") +
      "<label>запрос CPU " + selOpt("cpu", s.cpu, [[100, "100m"], [1000, "1"], [4000, "4"]], 1) + "</label>" + codeBlock(spec) + "</div>";
  },
};

/* ----------------------------------------------------------------- PV и PVC */
const PV = { cls: "manual", mode: "RWO", size: 1 };
const PV_CLS = { manual: "manual", fast: "fast", none: "не указан", empty: '""' };
function pvEval(s) {
  const eff = s.cls === "none" ? "standard" : s.cls === "empty" ? "" : s.cls;
  const rc = eff === PV.cls, rm = s.mode === PV.mode, rs = s.size <= PV.size;
  let st = "Pending", why;
  if (s.released) why = "Том в состоянии `Released`: в `spec.claimRef` записана прежняя заявка. Пока ссылка на месте, том не достанется никому.";
  else if (s.cls === "fast") why = "Класса `fast` в кластере нет: `storageclass.storage.k8s.io \"fast\" not found`. Заявка будет ждать бесконечно.";
  else if (s.cls === "none") why = "Класс не указан — подставился класс по умолчанию `standard`. Том `pv-data` с классом `manual` даже не рассматривается; заявка ждёт первого пода и получит **новый** динамический том.";
  else if (s.cls === "empty") why = "Пустая строка означает «том без класса». У `pv-data` класс `manual` — совпадения нет.";
  else if (!rm) why = "Режим `ReadWriteMany` не входит в список режимов тома (`ReadWriteOnce`).";
  else if (!rs) why = "Запрошено " + s.size + "Gi, а том — на 1Gi. Заявка не может быть больше тома.";
  else { st = "Bound"; why = "Все три поля сошлись. Заявка получила том целиком: в `status.capacity` будет `1Gi`" + (s.size < 1 ? ", хотя запрошено 500Mi." : "."); }
  return { rc: rc, rm: rm, rs: rs, st: st, why: why, eff: eff };
}
SIMS.pv = {
  init: () => ({ cls: "manual", mode: "RWO", size: 1, released: false }),
  set: (s, k, v) => { s[k] = v; },
  act: (s, a) => { if (a === "unclaim") s.released = false; },
  html(s) {
    const e = pvEval(s), bound = e.st === "Bound", pvst = s.released ? "Released" : bound ? "Bound" : "Available";
    const row = (name, a, b, ok) => '<div class="pvrow' + (ok ? "" : " bad") + '"><span class="muted small">' + name + "</span><span><code>" + esc(a) + "</code></span><span><code>" + esc(b) + "</code> " + (ok ? '<span class="pill ok">совпало</span>' : '<span class="pill bad">нет</span>') + "</span></div>";
    return '<div class="pad"><div class="pvrow" style="border-bottom:2px solid var(--line)"><span></span><span><b>PVC data</b> <span class="pill ' + (bound ? "ok" : "warn") + '">' + e.st + "</span></span><span><b>PV pv-data</b> <span class=\"pill " + (pvst === "Bound" ? "ok" : pvst === "Released" ? "bad" : "") + '">' + pvst + "</span></span></div>" +
      row("storageClassName", s.cls === "none" ? "не указан → standard" : PV_CLS[s.cls], PV.cls, e.rc) +
      row("accessModes", s.mode === "RWO" ? "ReadWriteOnce" : "ReadWriteMany", "ReadWriteOnce", e.rm) +
      row("storage", s.size < 1 ? "500Mi" : s.size + "Gi", "1Gi", e.rs) +
      '<div class="pvrow" style="border-bottom:0"><span class="muted small">reclaimPolicy</span><span class="muted small">—</span><span><code>Retain</code></span></div></div>' +
      '<div class="verdict"><span class="pill ' + (bound ? "ok" : "bad") + '">' + e.st + "</span> " + inline(e.why) + (s.released ? ' <button class="btn sm" type="button" data-act="unclaim">Убрать claimRef</button>' : "") + "</div>" +
      '<div class="ctl"><span class="sub">Параметры заявки</span><div class="row"><label>класс ' + selOpt("cls", s.cls, [["manual", "manual"], ["fast", "fast"], ["none", "не указан"], ["empty", '"" (пустая строка)']]) + "</label><label>режим " + selOpt("mode", s.mode, [["RWO", "ReadWriteOnce"], ["RWX", "ReadWriteMany"]]) + "</label><label>размер " + selOpt("size", s.size, [[0.5, "500Mi"], [1, "1Gi"], [5, "5Gi"]], 1) + "</label></div>" +
      chk("released", s.released, "том уже использовался: прежний PVC удалён") + "</div>";
  },
};

/* ------------------------------------------------- дополнительные блоки */
const EXTRA = {};
EXTRA.rbacScope = {
  title: "Где действуют права: роль × привязка",
  init: () => ({ role: "Role", bind: "RoleBinding" }),
  html(x) {
    const invalid = x.role === "Role" && x.bind === "ClusterRoleBinding", all = x.bind === "ClusterRoleBinding" && !invalid;
    const cell = (name, on, note) => '<div class="nodecard' + (on ? " pick" : " out") + '"><b>' + name + '</b><span class="pill ' + (on ? "ok" : "") + '">' + (on ? "права есть" : "прав нет") + '</span><span class="small muted">' + note + "</span></div>";
    const text = invalid ? "Так нельзя: ClusterRoleBinding ссылается только на ClusterRole. Role существует внутри namespace и на уровне кластера не видна."
      : all ? "Права действуют во всех namespace и распространяются на ресурсы уровня кластера (узлы, тома). Выбирай этот вариант, только когда в условии сказано «во всём кластере»."
      : x.role === "ClusterRole" ? "Роль описана один раз на весь кластер, но привязка ограничивает её namespace `dev`. Так переиспользуют готовые роли `view`, `edit`, `admin`."
      : "Классический вариант: и роль, и привязка живут в namespace `dev`.";
    const cmd = invalid ? "# kubectl create clusterrolebinding x --role=...   — такого флага нет"
      : all ? "kubectl create clusterrole deploy-manager --verb=get,list --resource=deployments.apps\nkubectl create clusterrolebinding deployer --clusterrole=deploy-manager --serviceaccount=dev:deployer"
      : x.role === "ClusterRole" ? "kubectl -n dev create rolebinding deployer-edit --clusterrole=edit --serviceaccount=dev:deployer"
      : "kubectl -n dev create role deploy-manager --verb=get,list --resource=deployments.apps\nkubectl -n dev create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer";
    return '<div class="panel"><div class="ctl" style="border-top:0"><div class="row"><label>роль ' + selOpt("role", x.role, [["Role", "Role"], ["ClusterRole", "ClusterRole"]]) + "</label><label>привязка " + selOpt("bind", x.bind, [["RoleBinding", "RoleBinding в dev"], ["ClusterRoleBinding", "ClusterRoleBinding"]]) + "</label></div></div>" +
      '<div class="pad"><div class="grid3">' + cell("namespace dev", !invalid, "deployments, pods…") + cell("namespace prod", all, "deployments, pods…") + cell("ресурсы кластера", all && true, "nodes, persistentvolumes…") + "</div></div>" +
      '<div class="verdict"><span class="pill ' + (invalid ? "bad" : all ? "warn" : "ok") + '">' + (invalid ? "недопустимо" : all ? "весь кластер" : "только dev") + "</span> " + inline(text) + "</div>" +
      '<div class="ctl">' + codeBlock(cmd) + "</div></div>";
  },
};
const GW_ING = [["apiVersion: networking.k8s.io/v1"], ["kind: Ingress"], ["metadata:"], ["  name: legacy-site"], ["spec:"], ["  ingressClassName: nginx", "class"], ["  rules:"], ["  - host: shop.example.com", "host"], ["    http:"], ["      paths:"],
  ["      - path: /shop", "path"], ["        pathType: Prefix", "path"], ["        backend:", "backend"], ["          service:", "backend"], ["            name: shop", "backend"], ["            port: {number: 80}", "backend"]];
const GW_NEW = [["kind: Gateway"], ["metadata: {name: site-gw}"], ["spec:"], ["  gatewayClassName: nginx", "class"], ["  listeners:", "listener"], ["  - name: http", "listener"], ["    protocol: HTTP", "listener"], ["    port: 80", "listener"], ["    hostname: shop.example.com", "host"], ["---"],
  ["kind: HTTPRoute"], ["metadata: {name: site-route}"], ["spec:"], ["  parentRefs:", "parent"], ["  - name: site-gw", "parent"], ["  hostnames: [shop.example.com]", "host"], ["  rules:"], ["  - matches:"],
  ["    - path:", "path"], ["        type: PathPrefix", "path"], ["        value: /shop", "path"], ["    backendRefs:", "backend"], ["    - name: shop", "backend"], ["      port: 80", "backend"]];
const GW_TEXT = {
  class: "Класс. `ingressClassName` → `gatewayClassName`. Имя берётся из `kubectl get gatewayclass`: оно может не совпадать с именем IngressClass.",
  host: "Хост. `rules[].host` появляется дважды: в listener (какие имена принимает Gateway) и в `hostnames` маршрута (к каким именам относится правило).",
  path: "Путь. `path` + `pathType: Prefix` → `matches[].path` с `type: PathPrefix` и `value`. Для `Exact` значение типа — `Exact`.",
  backend: "Бэкенд. `backend.service.name` и `port.number` → элемент `backendRefs` с `name` и `port`. Несколько элементов с `weight` дают канареечное разделение.",
  listener: "Listener. В Ingress порт и протокол были неявными (80 и 443 у контроллера). В Gateway их задают явно; TLS-секрет из `spec.tls` переезжает в `listeners[].tls.certificateRefs`.",
  parent: "Привязка. У Ingress её нет: правила и точка входа — один объект. HTTPRoute привязывается к Gateway через `parentRefs`; без него маршрут не работает.",
};
EXTRA.gwMap = {
  title: "Соответствие полей: нажми на строку",
  init: () => ({ key: "path" }),
  html(x) {
    const col = lines => '<div class="code"><pre>' + lines.map(l => "<span>" + (l[1] ? l[0].match(/^ */)[0] + '<span class="map' + (x.key === l[1] ? " on" : "") + '" data-xkey="' + l[1] + '" role="button" tabindex="0" style="display:inline;padding:0">' + esc(l[0].trim()) + "</span>" : esc(l[0])) + "</span>").join("") + "</pre></div>";
    return '<div class="grid2"><div><span class="sub">Ingress — было</span>' + col(GW_ING) + '</div><div><span class="sub">Gateway и HTTPRoute — стало</span>' + col(GW_NEW) + "</div></div>" +
      '<div class="note">' + inline(GW_TEXT[x.key]) + "</div>";
  },
};
