const R = [];      // разборы
const SIMS = {};   // интерактивные модели
const DOMS = [
  { id: "ts", n: "Траблшутинг", w: 30 }, { id: "ar", n: "Архитектура", w: 25 }, { id: "nw", n: "Сети", w: 20 },
  { id: "wl", n: "Нагрузки", w: 15 }, { id: "st", n: "Хранилище", w: 10 },
];
const K8S = "https://kubernetes.io/docs/";
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const inline = s => esc(s).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");

// Блок кода. Строка с префиксом ">> " подсвечивается; строки-комментарии приглушаются.
function codeBlock(text) {
  const lines = text.replace(/^\n+|\n+$/g, "").split("\n");
  const clean = lines.map(l => l.replace(/^>> /, ""));
  return '<div class="code"><pre>' + lines.map((l, i) => '<span class="' + (l.startsWith(">> ") ? "hl" : "") + (clean[i].trim().startsWith("#") ? " cm" : "") + '">' + (esc(clean[i]) || " ") + "</span>").join("") +
    '</pre><button class="copy" type="button" data-copy="' + esc(clean.join("\n")) + '">копировать</button></div>';
}
function md(src) {
  const out = [], lines = String(src).split("\n"); let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith("```")) { const b = []; i++; while (i < lines.length && !lines[i].startsWith("```")) b.push(lines[i++]); i++; out.push(codeBlock(b.join("\n"))); continue; }
    if (/^- /.test(l)) { const b = []; while (i < lines.length && /^- /.test(lines[i])) b.push("<li>" + inline(lines[i++].slice(2)) + "</li>"); out.push("<ul>" + b.join("") + "</ul>"); continue; }
    if (/^\d+\. /.test(l)) { const b = []; while (i < lines.length && /^\d+\. /.test(lines[i])) b.push("<li>" + inline(lines[i++].replace(/^\d+\. /, "")) + "</li>"); out.push("<ol>" + b.join("") + "</ol>"); continue; }
    if (!l.trim()) { i++; continue; }
    const b = []; while (i < lines.length && lines[i].trim() && !lines[i].startsWith("```") && !/^- /.test(lines[i]) && !/^\d+\. /.test(lines[i])) b.push(lines[i++]);
    out.push("<p>" + inline(b.join(" ")) + "</p>");
  }
  return '<div class="md">' + out.join("") + "</div>";
}

/* ------------------------------------------------------------------ схемы
   scene: { w, h, groups: [{x,y,w,h,label}], nodes: [{id,x,y,w,h,t,s,k}], edges: [{id,a,b,t,dash,off}] }
   вид v: { on: [id…] — выделить, остальное приглушить; st: {id: ok|bad|warn|new|off}; eg: {edgeId: ok|bad|flow|off}; sub: {id: новая подпись} } */
function edgePoint(a, b, pad) {
  const ax = a.x + a.w / 2, ay = a.y + a.h / 2, dx = b.x + b.w / 2 - ax, dy = b.y + b.h / 2 - ay;
  const tx = dx ? (a.w / 2 + pad) / Math.abs(dx) : Infinity, ty = dy ? (a.h / 2 + pad) / Math.abs(dy) : Infinity, t = Math.min(tx, ty, 1);
  return [ax + dx * t, ay + dy * t];
}
const MARKERS = "<defs>" + ["n", "ok", "bad", "acc"].map(k => '<marker id="mk-' + k + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path class="mk-' + k + '" d="M0 0L10 5L0 10z"/></marker>').join("") + "</defs>";
function sceneSvg(sc, v) {
  v = v || {}; const on = v.on, st = v.st || {}, eg = v.eg || {}, sub = v.sub || {};
  const N = Object.fromEntries(sc.nodes.map(n => [n.id, n]));
  let o = '<svg viewBox="0 0 ' + sc.w + " " + sc.h + '" role="img" aria-label="' + esc(sc.alt || "Схема") + '">' + MARKERS;
  (sc.groups || []).forEach(g => { o += '<rect class="g-box" x="' + g.x + '" y="' + g.y + '" width="' + g.w + '" height="' + g.h + '" rx="8"/><text class="g-lab" x="' + (g.x + 10) + '" y="' + (g.y + 16) + '">' + esc(g.label) + "</text>"; });
  (sc.edges || []).forEach(e => {
    const a = N[e.a], b = N[e.b], s = eg[e.id] || (e.off ? "off" : "");
    const p = edgePoint(a, b, 0), q = edgePoint(b, a, 3);
    const dim = on && !s && !(on.includes(e.a) && on.includes(e.b));
    const mk = s === "ok" ? "ok" : s === "bad" ? "bad" : s === "flow" ? "acc" : "n";
    o += '<g class="e' + (e.dash ? " dash" : "") + (s ? " s-" + s : "") + (dim ? " dim" : "") + '"><line x1="' + p[0].toFixed(1) + '" y1="' + p[1].toFixed(1) + '" x2="' + q[0].toFixed(1) + '" y2="' + q[1].toFixed(1) + '" marker-end="url(#mk-' + mk + ')"/>' +
      (e.t ? '<text x="' + ((p[0] + q[0]) / 2).toFixed(1) + '" y="' + ((p[1] + q[1]) / 2 + (e.dy || -5)).toFixed(1) + '" text-anchor="middle">' + esc(e.t) + "</text>" : "") + "</g>";
  });
  sc.nodes.forEach(n => {
    const s = st[n.id] || "", lines = String(sub[n.id] != null ? sub[n.id] : (n.s || "")).split("\n").filter(Boolean);
    const cls = "n k-" + (n.k || "comp") + (s ? " s-" + s : "") + (on && on.includes(n.id) && !s ? " hl" : "") + (on && !on.includes(n.id) && !s ? " dim" : "");
    const ty = lines.length ? n.y + 19 : n.y + n.h / 2 + 4.5;
    o += '<g class="' + cls + '"><rect x="' + n.x + '" y="' + n.y + '" width="' + n.w + '" height="' + n.h + '" rx="6"/><text class="t" x="' + (n.x + 10) + '" y="' + ty + '">' + esc(n.t) + "</text>" +
      lines.map((l, i) => '<text class="s" x="' + (n.x + 10) + '" y="' + (n.y + 34 + i * 14) + '">' + esc(l) + "</text>").join("") + "</g>";
  });
  return o + "</svg>";
}
// Накопить подписи: в сценах с cum:true подпись, заданная на шаге, сохраняется на следующих.
function stepView(r, i) {
  const s = r.steps[i]; if (!r.cum) return s;
  const sub = {}; for (let k = 0; k <= i; k++) Object.assign(sub, r.steps[k].sub || {});
  return Object.assign({}, s, { sub: sub });
}

// Панель отладки: что видишь → как находим → как исправляем → как проверяем.
function dbgBlocks(v) {
  const blk = (n, cls, title, code) => '<div class="dbg ' + cls + '"><span class="sub"><b>' + n + "</b>" + title + "</span>" + codeBlock(code) + "</div>";
  return '<div class="grid2 dbgrid">' + blk(1, "see", "Что видишь", v.see) + blk(2, "find", "Как находим причину", v.find) + blk(3, "fix", "Как исправляем", v.fix) + blk(4, "vfy", "Как проверяем", v.check) + "</div>";
}
