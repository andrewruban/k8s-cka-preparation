/* Interactive models. Each has: init() → state, html(s) → markup, set(s, key, value), act(s, action). */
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
  if (!s.deny && !s.pol) return true;          // api is not selected by any policy
  if (!s.pol) return false;                    // only default-deny selects it: there are no rules
  const rules = [];
  if (s.r1) rules.push({ port: 8080, peers: [{ pod: "web" }] });
  if (s.r2) rules.push({ port: 9090, peers: s.mode === "and" ? [{ ns: "monitoring", pod: "prometheus" }] : [{ ns: "monitoring" }, { pod: "prometheus" }] });
  return rules.some(r => r.port === port && r.peers.some(p =>
    (p.ns ? NP_NS[src.ns].team === p.ns : src.ns === "shop") && (!p.pod || src.app === p.pod)));
}
function npYaml(s) {
  if (!s.deny && !s.pol) return "# no policies in namespace shop";
  let y = "";
  if (s.deny) y += "kind: NetworkPolicy\nmetadata: {name: default-deny-ingress}\nspec:\n  podSelector: {}\n  policyTypes: [Ingress]\n";
  if (s.pol) {
    y += (y ? "---\n" : "") + "kind: NetworkPolicy\nmetadata: {name: api-ingress}\nspec:\n  podSelector:\n    matchLabels: {app: api}\n  policyTypes: [Ingress]\n";
    if (!s.r1 && !s.r2) y += "  # no ingress rules: nobody can reach api\n";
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
    let o = '<svg viewBox="0 0 680 372" role="img" aria-label="Who can reach pod api">' + MARKERS;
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
      '<text class="s" x="496" y="262">' + (sel ? "selected by a policy" : "not selected") + "</text></g>";
    [8080, 9090].forEach(p => { o += '<g class="n k-tag"><rect x="486" y="' + (port[p] - 15) + '" width="66" height="30" rx="4"/><text class="t" x="496" y="' + (port[p] + 4.5) + '">:' + p + "</text></g>"; });
    o += "</svg>";
    const rows = NP_SRC.map(src => "<tr><td><code>" + src.id + '</code> <span class="muted small">' + src.ns + "</span></td>" + [8080, 9090].map(p => { const ok = npAllowed(s, src, p); return '<td><span class="pill ' + (ok ? "ok" : "bad") + '">' + (ok ? "allowed" : "blocked") + "</span></td>"; }).join("") + "</tr>").join("");
    let v, cls = "";
    const leak = s.pol && s.r2 && s.mode === "or";
    if (!sel) v = "No policies: everyone can reach `api`.";
    else if (!s.pol) v = "Every pod in the namespace is selected by a policy without rules: ingress traffic is fully closed.";
    else if (leak) { v = "OR: the second source is any pod in `monitoring`. Pod `other` can reach port 9090 although it has no `app=prometheus` label."; cls = "warn"; }
    else if (!s.deny) { v = "`api-ingress` selects only `api`. The other pods in the namespace are still open to everyone: without default deny the first requirement is not met."; cls = "warn"; }
    else if (s.r1 && s.r2) { v = "Task complete: `web` → 8080, `prometheus` from `monitoring` → 9090, everything else is closed."; cls = "ok"; }
    else v = "Permissions add up: only traffic described by at least one rule passes.";
    return '<div class="canvas">' + o + "</div>" +
      '<div class="verdict"><span class="pill ' + cls + '">' + (cls === "ok" ? "done" : cls === "warn" ? "warning" : "state") + "</span> " + inline(v) + "</div>" +
      '<div class="ctl"><span class="sub">Policies in namespace shop</span>' +
      chk("deny", s.deny, "<code>default-deny-ingress</code>: all pods, no rules") +
      chk("pol", s.pol, "<code>api-ingress</code>: selects <code>app=api</code>") +
      chk("r1", s.r1, "rule 1: from <code>app=web</code> to port 8080", "ind", !s.pol) +
      chk("r2", s.r2, "rule 2: <code>team=monitoring</code> and <code>app=prometheus</code> to port 9090", "ind", !s.pol) +
      '<label class="ind" style="margin-left:44px"><input type="radio" name="npmode" data-k="mode" value="and"' + (s.mode === "and" ? " checked" : "") + (s.pol && s.r2 ? "" : " disabled") + "><span>selectors in one list item: AND</span></label>" +
      '<label class="ind" style="margin-left:44px"><input type="radio" name="npmode" data-k="mode" value="or"' + (s.mode === "or" ? " checked" : "") + (s.pol && s.r2 ? "" : " disabled") + "><span>selectors in two list items: OR</span></label></div>" +
      '<div class="ctl"><span class="sub">Access to api</span><table class="mx"><thead><tr><th>Source</th><th>:8080</th><th>:9090</th></tr></thead><tbody>' + rows + "</tbody></table></div>" +
      '<div class="ctl"><span class="sub">Manifest currently in effect</span>' + codeBlock(npYaml(s)) + "</div>";
  },
};

/* ---------------------------------------------------------- rolling update */
function roReset(s) { s.old = s.R; s.nw = []; s.tick = 0; s.done = false; s.log = "The update has not started: all " + s.R + " pods run the old version."; s.low = s.R; }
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
  if (became) parts.push("new became Ready: " + became);
  if (down) parts.push("old removed: " + down);
  if (up) parts.push("new created: " + up);
  s.done = s.old === 0 && s.nw.length === s.R && s.nw.every(x => x === "ready");
  s.log = "Tick " + s.tick + ": " + parts.join(", ") + (s.done ? ". Update complete." : ".");
}
SIMS.rollout = {
  init: () => { const s = { R: 4, S: 1, U: 0 }; roReset(s); return s; },
  set: (s, k, v) => { s[k] = v; roReset(s); },
  act: (s, a) => { if (a === "tick") roTick(s); if (a === "reset") roReset(s); },
  html(s) {
    const bad = s.S === 0 && s.U === 0, ready = s.nw.filter(x => x === "ready").length, total = s.old + s.nw.length, avail = s.old + ready;
    const sq = (cls, n, t) => Array.from({ length: n }, () => '<span class="podsq ' + cls + '">' + t + "</span>").join("");
    return '<div class="pad">' +
      '<div><span class="sub">Old ReplicaSet · nginx:1.25</span><div class="pods">' + sq("old", s.old, "v1") + sq("gone", s.R - s.old, "") + "</div></div>" +
      '<div><span class="sub">New ReplicaSet · nginx:1.27</span><div class="pods">' + s.nw.map(x => '<span class="podsq ' + (x === "ready" ? "new" : "start") + '">v2</span>').join("") + sq("gone", s.R - s.nw.length, "") + "</div></div>" +
      '<p class="small muted">Grey is an old pod, green is a new Ready pod, dashed is a new pod starting.</p>' +
      '<div class="grid2"><div><span class="small">Pods in total: <b class="num">' + total + "</b> of at most " + (s.R + s.S) + '</span><div class="bar"><i style="width:' + Math.round(total * 100 / (s.R + 2)) + '%"></i></div></div>' +
      '<div><span class="small">Available: <b class="num">' + avail + "</b>, minimum " + (s.R - s.U) + '</span><div class="bar"><i style="width:' + Math.round(avail * 100 / (s.R + 2)) + '%"></i></div></div></div></div>' +
      '<div class="verdict">' + (bad ? '<span class="pill bad">error</span> <code>maxSurge</code> and <code>maxUnavailable</code> cannot both be zero: the API rejects such a Deployment.'
        : '<span class="pill ' + (s.done ? "ok" : "") + '">' + (s.done ? "done" : "step") + "</span> " + esc(s.log) + (s.done ? ' <span class="muted">Lowest number available: ' + s.low + " of " + s.R + ".</span>" : "")) + "</div>" +
      '<div class="ctl"><div class="row"><button class="btn primary" type="button" data-act="tick"' + (s.done || bad ? " disabled" : "") + '>Tick</button><button class="btn" type="button" data-act="play"' + (s.done || bad ? " disabled" : "") + '>Play</button><button class="btn ghost" type="button" data-act="reset">Reset</button></div>' +
      '<div class="row"><label>replicas ' + selOpt("R", s.R, [[2, "2"], [3, "3"], [4, "4"], [5, "5"], [6, "6"]], 1) + "</label><label>maxSurge " + selOpt("S", s.S, [[0, "0"], [1, "1"], [2, "2"]], 1) + "</label><label>maxUnavailable " + selOpt("U", s.U, [[0, "0"], [1, "1"], [2, "2"]], 1) + "</label></div>" +
      '<p class="small muted">Percentages are rounded: <code>maxSurge</code> up, <code>maxUnavailable</code> down. Both default to 25%.</p></div>';
  },
};

/* -------------------------------------------------------------- scheduler */
const SC_NODES = [
  { n: "cp-1", role: "control plane", taint: "node-role.kubernetes.io/control-plane:NoSchedule", tk: "cp", tshort: "control-plane:NoSchedule", why: "{node-role.kubernetes.io/control-plane: }", disk: "hdd", free: 1500 },
  { n: "worker-1", role: "worker node", taint: "", disk: "hdd", free: 800 },
  { n: "worker-2", role: "worker node", taint: "dedicated=batch:NoSchedule", tk: "batch", why: "{dedicated: batch}", disk: "ssd", free: 3000 },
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
    const cards = ev.map(e => '<div class="nodecard' + (e.ok ? " pick" : " out") + '"><div class="row" style="justify-content:space-between"><b>' + e.n.n + '</b><span class="pill ' + (e.ok ? "ok" : "bad") + '">' + (e.ok ? "fits" : "filtered out") + "</span></div>" +
      '<span class="kvl">disk=' + e.n.disk + '</span><span class="kvl">taint: ' + (e.n.tshort || e.n.taint || "none") + '</span><span class="kvl">free CPU: ' + e.n.free + "m</span>" +
      [["t", "Taint: " + (e.n.taint ? (e.t ? "tolerated" : "no toleration") : "no taint")], ["a", "Affinity: " + (s.aff ? (e.a ? "disk=ssd" : "needs disk=ssd") : "no rules")], ["c", "Resources: request " + s.cpu + "m " + (e.c ? "fits" : "does not fit")]]
        .map(x => '<div class="chk ' + (e[x[0]] ? "y" : "n") + '"><b>' + (e[x[0]] ? "✓" : "✕") + "</b><span>" + x[1] + "</span></div>").join("") + "</div>").join("");
    let v;
    if (fit.length === 1) v = '<span class="pill ok">Scheduled</span> The pod will run on <code>' + fit[0].n.n + "</code>" + (fit[0].n.n === "worker-2" && s.aff ? " and only there: the task is solved." : ".");
    else if (fit.length > 1) v = '<span class="pill warn">not pinned</span> Suitable nodes: ' + fit.map(e => "<code>" + e.n.n + "</code>").join(" and ") + ": the scheduler picks one by score, there is no guarantee.";
    else { const cnt = {}; ev.forEach(e => { cnt[e.why] = (cnt[e.why] || 0) + 1; });
      v = '<span class="pill bad">Pending</span> Event <code>FailedScheduling</code>:' + codeBlock("0/3 nodes are available: " + Object.keys(cnt).map(k => cnt[k] + " " + k).join(", ") + "."); }
    const spec = "spec:\n" + (s.aff ? ">>   affinity:\n>>     nodeAffinity:\n>>       requiredDuringSchedulingIgnoredDuringExecution:\n>>         nodeSelectorTerms:\n>>         - matchExpressions:\n>>           - {key: disk, operator: In, values: [ssd]}\n" : "") +
      (s.tol ? ">>   tolerations:\n>>   - {key: dedicated, operator: Equal, value: batch, effect: NoSchedule}\n" : "") +
      "  containers:\n  - name: crunch\n    image: busybox:1.36\n    resources:\n      requests: {cpu: " + (s.cpu >= 1000 ? '"' + s.cpu / 1000 + '"' : s.cpu + "m") + "}";
    return '<div class="pad"><div class="grid3">' + cards + '</div><p class="small muted">Filters run in order: taints, then affinity, then resources. The event lists the first filter that failed for each node.</p></div>' +
      '<div class="verdict">' + v + "</div>" +
      '<div class="ctl"><span class="sub">Pod spec</span>' + chk("tol", s.tol, "toleration for <code>dedicated=batch:NoSchedule</code>") + chk("aff", s.aff, "required nodeAffinity <code>disk=ssd</code>") +
      "<label>CPU request " + selOpt("cpu", s.cpu, [[100, "100m"], [1000, "1"], [4000, "4"]], 1) + "</label>" + codeBlock(spec) + "</div>";
  },
};

/* ----------------------------------------------------------------- PV and PVC */
const PV = { cls: "manual", mode: "RWO", size: 1 };
const PV_CLS = { manual: "manual", fast: "fast", none: "not set", empty: '""' };
function pvEval(s) {
  const eff = s.cls === "none" ? "standard" : s.cls === "empty" ? "" : s.cls;
  const rc = eff === PV.cls, rm = s.mode === PV.mode, rs = s.size <= PV.size;
  let st = "Pending", why;
  if (s.released) why = "The volume is `Released`: `spec.claimRef` still holds the previous claim. While that reference is there, nobody else gets the volume.";
  else if (s.cls === "fast") why = "The cluster has no class `fast`: `storageclass.storage.k8s.io \"fast\" not found`. The claim will wait forever.";
  else if (s.cls === "none") why = "No class is set, so the default class `standard` was filled in. Volume `pv-data` with class `manual` is not even considered; the claim waits for its first pod and gets a **new** dynamic volume.";
  else if (s.cls === "empty") why = "An empty string means a volume without a class. `pv-data` has class `manual`, so there is no match.";
  else if (!rm) why = "Mode `ReadWriteMany` is not in the list of volume modes (`ReadWriteOnce`).";
  else if (!rs) why = "Requested " + s.size + "Gi, but the volume has 1Gi. A claim cannot be larger than the volume.";
  else { st = "Bound"; why = "All three fields match. The claim got the whole volume: `status.capacity` will show `1Gi`" + (s.size < 1 ? ", although 500Mi was requested." : "."); }
  return { rc: rc, rm: rm, rs: rs, st: st, why: why, eff: eff };
}
SIMS.pv = {
  init: () => ({ cls: "manual", mode: "RWO", size: 1, released: false }),
  set: (s, k, v) => { s[k] = v; },
  act: (s, a) => { if (a === "unclaim") s.released = false; },
  html(s) {
    const e = pvEval(s), bound = e.st === "Bound", pvst = s.released ? "Released" : bound ? "Bound" : "Available";
    const row = (name, a, b, ok) => '<div class="pvrow' + (ok ? "" : " bad") + '"><span class="muted small">' + name + "</span><span><code>" + esc(a) + "</code></span><span><code>" + esc(b) + "</code> " + (ok ? '<span class="pill ok">match</span>' : '<span class="pill bad">none</span>') + "</span></div>";
    return '<div class="pad"><div class="pvrow" style="border-bottom:2px solid var(--line)"><span></span><span><b>PVC data</b> <span class="pill ' + (bound ? "ok" : "warn") + '">' + e.st + "</span></span><span><b>PV pv-data</b> <span class=\"pill " + (pvst === "Bound" ? "ok" : pvst === "Released" ? "bad" : "") + '">' + pvst + "</span></span></div>" +
      row("storageClassName", s.cls === "none" ? "not set → standard" : PV_CLS[s.cls], PV.cls, e.rc) +
      row("accessModes", s.mode === "RWO" ? "ReadWriteOnce" : "ReadWriteMany", "ReadWriteOnce", e.rm) +
      row("storage", s.size < 1 ? "500Mi" : s.size + "Gi", "1Gi", e.rs) +
      '<div class="pvrow" style="border-bottom:0"><span class="muted small">reclaimPolicy</span><span class="muted small">—</span><span><code>Retain</code></span></div></div>' +
      '<div class="verdict"><span class="pill ' + (bound ? "ok" : "bad") + '">' + e.st + "</span> " + inline(e.why) + (s.released ? ' <button class="btn sm" type="button" data-act="unclaim">Remove claimRef</button>' : "") + "</div>" +
      '<div class="ctl"><span class="sub">Claim parameters</span><div class="row"><label>class ' + selOpt("cls", s.cls, [["manual", "manual"], ["fast", "fast"], ["none", "not set"], ["empty", '"" (empty string)']]) + "</label><label>mode " + selOpt("mode", s.mode, [["RWO", "ReadWriteOnce"], ["RWX", "ReadWriteMany"]]) + "</label><label>size " + selOpt("size", s.size, [[0.5, "500Mi"], [1, "1Gi"], [5, "5Gi"]], 1) + "</label></div>" +
      chk("released", s.released, "the volume was already used: its previous PVC is deleted") + "</div>";
  },
};

/* ------------------------------------------------- extra blocks */
const EXTRA = {};
EXTRA.rbacScope = {
  title: "Where permissions apply: role × binding",
  init: () => ({ role: "Role", bind: "RoleBinding" }),
  html(x) {
    const invalid = x.role === "Role" && x.bind === "ClusterRoleBinding", all = x.bind === "ClusterRoleBinding" && !invalid;
    const cell = (name, on, note) => '<div class="nodecard' + (on ? " pick" : " out") + '"><b>' + name + '</b><span class="pill ' + (on ? "ok" : "") + '">' + (on ? "allowed" : "not allowed") + '</span><span class="small muted">' + note + "</span></div>";
    const text = invalid ? "Not possible: a ClusterRoleBinding can only refer to a ClusterRole. A Role lives inside a namespace and is not visible at cluster level."
      : all ? "Permissions apply in every namespace and to cluster-level resources (nodes, volumes). Choose this only when the task says so for the whole cluster."
      : x.role === "ClusterRole" ? "The role is defined once for the whole cluster, but the binding limits it to namespace `dev`. This is how the built-in roles `view`, `edit` and `admin` are reused."
      : "The classic option: both the role and the binding live in namespace `dev`.";
    const cmd = invalid ? "# kubectl create clusterrolebinding x --role=...   (there is no such flag)"
      : all ? "kubectl create clusterrole deploy-manager --verb=get,list --resource=deployments.apps\nkubectl create clusterrolebinding deployer --clusterrole=deploy-manager --serviceaccount=dev:deployer"
      : x.role === "ClusterRole" ? "kubectl -n dev create rolebinding deployer-edit --clusterrole=edit --serviceaccount=dev:deployer"
      : "kubectl -n dev create role deploy-manager --verb=get,list --resource=deployments.apps\nkubectl -n dev create rolebinding deployer-binding --role=deploy-manager --serviceaccount=dev:deployer";
    return '<div class="panel"><div class="ctl" style="border-top:0"><div class="row"><label>role ' + selOpt("role", x.role, [["Role", "Role"], ["ClusterRole", "ClusterRole"]]) + "</label><label>binding " + selOpt("bind", x.bind, [["RoleBinding", "RoleBinding in dev"], ["ClusterRoleBinding", "ClusterRoleBinding"]]) + "</label></div></div>" +
      '<div class="pad"><div class="grid3">' + cell("namespace dev", !invalid, "deployments, pods…") + cell("namespace prod", all, "deployments, pods…") + cell("cluster resources", all && true, "nodes, persistentvolumes…") + "</div></div>" +
      '<div class="verdict"><span class="pill ' + (invalid ? "bad" : all ? "warn" : "ok") + '">' + (invalid ? "invalid" : all ? "whole cluster" : "dev only") + "</span> " + inline(text) + "</div>" +
      '<div class="ctl">' + codeBlock(cmd) + "</div></div>";
  },
};
const GW_ING = [["apiVersion: networking.k8s.io/v1"], ["kind: Ingress"], ["metadata:"], ["  name: legacy-site"], ["spec:"], ["  ingressClassName: nginx", "class"], ["  rules:"], ["  - host: shop.example.com", "host"], ["    http:"], ["      paths:"],
  ["      - path: /shop", "path"], ["        pathType: Prefix", "path"], ["        backend:", "backend"], ["          service:", "backend"], ["            name: shop", "backend"], ["            port: {number: 80}", "backend"]];
const GW_NEW = [["kind: Gateway"], ["metadata: {name: site-gw}"], ["spec:"], ["  gatewayClassName: nginx", "class"], ["  listeners:", "listener"], ["  - name: http", "listener"], ["    protocol: HTTP", "listener"], ["    port: 80", "listener"], ["    hostname: shop.example.com", "host"], ["---"],
  ["kind: HTTPRoute"], ["metadata: {name: site-route}"], ["spec:"], ["  parentRefs:", "parent"], ["  - name: site-gw", "parent"], ["  hostnames: [shop.example.com]", "host"], ["  rules:"], ["  - matches:"],
  ["    - path:", "path"], ["        type: PathPrefix", "path"], ["        value: /shop", "path"], ["    backendRefs:", "backend"], ["    - name: shop", "backend"], ["      port: 80", "backend"]];
const GW_TEXT = {
  class: "Class. `ingressClassName` → `gatewayClassName`. Take the name from `kubectl get gatewayclass`: it may differ from the IngressClass name.",
  host: "Host. `rules[].host` appears twice: in the listener (which names the Gateway accepts) and in the route `hostnames` (which names the rule applies to).",
  path: "Path. `path` + `pathType: Prefix` → `matches[].path` with `type: PathPrefix` and `value`. For `Exact` the type is `Exact`.",
  backend: "Backend. `backend.service.name` and `port.number` → a `backendRefs` item with `name` and `port`. Several items with `weight` give a canary split.",
  listener: "Listener. In Ingress the port and protocol were implicit (80 and 443 on the controller). In Gateway they are explicit; the TLS secret from `spec.tls` moves to `listeners[].tls.certificateRefs`.",
  parent: "Attachment. Ingress has none: the rules and the entry point are one object. An HTTPRoute attaches to a Gateway through `parentRefs`; without it the route does nothing.",
};
EXTRA.gwMap = {
  title: "Field mapping: click a row",
  init: () => ({ key: "path" }),
  html(x) {
    const col = lines => '<div class="code"><pre>' + lines.map(l => "<span>" + (l[1] ? l[0].match(/^ */)[0] + '<span class="map' + (x.key === l[1] ? " on" : "") + '" data-xkey="' + l[1] + '" role="button" tabindex="0" style="display:inline;padding:0">' + esc(l[0].trim()) + "</span>" : esc(l[0])) + "</span>").join("") + "</pre></div>";
    return '<div class="grid2"><div><span class="sub">Ingress: before</span>' + col(GW_ING) + '</div><div><span class="sub">Gateway and HTTPRoute: after</span>' + col(GW_NEW) + "</div></div>" +
      '<div class="note">' + inline(GW_TEXT[x.key]) + "</div>";
  },
};
