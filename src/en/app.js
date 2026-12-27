const KEY = "cka-razbor-v1";
const BY = Object.fromEntries(R.map(r => [r.id, r]));
let S = { done: {}, theme: "auto" }, storageOk = true;
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(S, JSON.parse(raw)); } catch (e) { storageOk = false; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { storageOk = false; const n = $("#saveNote"); if (n) n.textContent = "This browser does not allow saving progress"; } };
// interface state
let U = { id: "home", step: 0, variant: "", kase: "", sim: null, x: null };
let playTimer = null;
const stopPlay = () => { if (playTimer) { clearInterval(playTimer); playTimer = null; } };

function open(id, keepStep) {
  stopPlay();
  const r = BY[id];
  U.id = r ? id : "home";
  if (!keepStep) U.step = 0;
  U.variant = r && r.variants ? r.variants.items[0].id : "";
  U.kase = r && r.cases ? r.cases.items[0].id : "";
  U.sim = r && r.sim ? Object.assign(SIMS[r.sim].init(), r.steps[U.step].preset || {}) : null;
  if (U.sim && SIMS[r.sim].act) SIMS[r.sim].act(U.sim, "reset");
  U.x = r && r.extra ? EXTRA[r.extra].init() : null;
  try { history.replaceState(null, "", "#" + U.id); } catch (e) { /* no history */ }
  render(false);
}
function setStep(i) {
  const r = BY[U.id]; if (!r) return; stopPlay();
  U.step = Math.max(0, Math.min(r.steps.length - 1, i));
  if (r.sim) { U.sim = Object.assign(SIMS[r.sim].init(), r.steps[U.step].preset || {}); if (SIMS[r.sim].act) SIMS[r.sim].act(U.sim, "reset"); }
  render(true);
}

function navHtml() {
  let o = '<button type="button" data-open="home" aria-current="' + (U.id === "home") + '"><i></i><span>All walkthroughs</span></button>' +
    '<button type="button" data-open="map" aria-current="' + (U.id === "map") + '"><i>' + (S.done.map ? "✓" : "") + "</i><span>Cluster map</span></button>";
  DOMS.forEach(d => {
    o += '<h4><span>' + d.n + '</span><span class="num">' + d.w + "%</span></h4>";
    R.filter(r => r.dom === d.id).forEach(r => { o += '<button type="button" class="c-' + d.id + '" data-open="' + r.id + '" aria-current="' + (U.id === r.id) + '"><i>' + (S.done[r.id] ? "✓" : "") + "</i><span>" + esc(r.title) + "</span></button>"; });
  });
  return o;
}

function vHome() {
  const done = R.filter(r => S.done[r.id]).length;
  const bar = DOMS.map(d => '<span class="c-' + d.id + '" style="width:' + d.w + '%"><b class="num">' + d.w + "%</b><i style=\"font-style:normal\">" + d.n + "</i></span>").join("");
  const card = r => '<button type="button" class="cardlink c-' + (r.dom || "ar") + '" data-open="' + r.id + '"' + (r.dom ? "" : ' style="--c:var(--accent)"') + "><b>" + (S.done[r.id] ? "✓ " : "") + esc(r.title) + "</b><span>" + esc(r.lead.split(". ")[0].replace(/`/g, "").replace(/\.$/, "")) + ".</span>" +
    '<span class="small">' + r.steps.length + " steps" + (r.sim ? " · interactive model" : "") + (r.variants ? " · failures with debugging: " + (r.variants.items.length + 1) : r.cases ? " · problems with debugging: " + r.cases.items.length : "") + "</span></button>";
  return '<header style="display:flex;flex-direction:column;gap:6px"><h1>Typical CKA tasks in diagrams</h1><p class="lede">Each walkthrough is an exam-style task, a diagram of what happens in the cluster, and a step-by-step solution. Every failure shows the exact error, the commands that find the cause, the fix and the check.</p></header>' +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>Domain weights on the exam</h2><div class="wbar" role="img" aria-label="Troubleshooting 30%, architecture 25%, networking 20%, workloads 15%, storage 10%">' + bar + '</div><p class="small muted num">Done: ' + done + " of " + R.length + ". The exam is 2 hours of hands-on tasks, the passing score is 66%; the Kubernetes version on the Linux Foundation page is v1.37.</p></section>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>Where to start</h2><div class="cards">' + card(BY.map) + "</div></section>" +
    DOMS.map(d => '<section style="display:flex;flex-direction:column;gap:10px"><h2><span class="dom c-' + d.id + '" style="font-size:inherit;color:inherit">' + d.n + ' <span class="muted num" style="font-weight:400">· ' + d.w + '%</span></span></h2><div class="cards">' + R.filter(r => r.dom === d.id).map(card).join("") + "</div></section>").join("") +
    '<section style="display:flex;flex-direction:column;gap:8px"><h2>How to read the diagrams</h2><ul><li><span class="pill ok">green</span>: works or is fixed; <span class="pill bad">red</span>: broken; <span class="pill warn">yellow</span>: needs attention.</li><li>A dashed filled box is an object created on this step. Muted elements do not take part in the step.</li><li>Code lines with a bar on the left are the key part of the command or manifest. Lines that start with <code>#</code>are output or explanations.</li><li>Debug panels have four parts: <b>what you see</b>, <b>find the cause</b>, <b>fix it</b>, <b>check it</b>. Command output is shortened and differs in details between versions, so look for the key phrase: a path, a port, a flag name.</li><li>The ← and → keys switch steps.</li></ul></section>';
}

function vRazbor(r) {
  const n = r.steps.length, i = U.step, st = r.steps[i];
  const d = DOMS.find(x => x.id === r.dom);
  const canvas = r.sim ? SIMS[r.sim].html(U.sim) : '<div class="canvas">' + sceneSvg(r.scene, stepView(r, i)) + "</div>";
  const steps = r.steps.map((s, k) => '<div class="step' + (k === i ? " on" : "") + '"><button type="button" data-step="' + k + '" aria-expanded="' + (k === i) + '"><i>' + (k + 1) + "</i><span>" + esc(s.t) + "</span></button>" +
    (k === i ? '<div class="body">' + md(s.x) + (s.code ? codeBlock(s.code) : "") + "</div>" : "") + "</div>").join("");
  let o = '<header style="display:flex;flex-direction:column;gap:6px">' + (d ? '<span class="dom c-' + d.id + '">' + d.n + " · " + d.w + "% of the exam</span>" : '<span class="dom" style="--c:var(--accent)">Overview</span>') + "<h1>" + esc(r.title) + '</h1><p class="lede">' + inline(r.lead) + "</p></header>" +
    '<div class="task c-' + (r.dom || "ar") + '"' + (r.dom ? "" : ' style="--c:var(--accent)"') + '><span class="sub">' + (r.dom ? "Task" : "Question") + "</span>" + md(r.task) + "</div>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + (r.sim ? "Model and solution" : "Diagram and solution") + '</h2><div class="work"><div class="panel stage"><div class="cap"><b class="num">Step ' + (i + 1) + " of " + n + ": " + esc(st.t) + '</b><span class="row" style="flex-wrap:nowrap;gap:4px"><button class="btn sm" type="button" data-step="' + (i - 1) + '"' + (i ? "" : " disabled") + ' aria-label="Previous step">←</button><button class="btn sm" type="button" data-step="' + (i + 1) + '"' + (i < n - 1 ? "" : " disabled") + ' aria-label="Next step">→</button></span></div>' + canvas + '</div><div class="steps">' + steps + "</div></div></section>";
  if (r.variants) {
    const v = r.variants.items.find(x => x.id === U.variant) || r.variants.items[0];
    o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(r.variants.title) + '</h2><div class="row" role="group" aria-label="Variant">' + r.variants.items.map(x => '<button type="button" class="chip" data-variant="' + x.id + '" aria-pressed="' + (x.id === v.id) + '">' + esc(x.label) + "</button>").join("") + "</div>" +
      '<div class="work"><div class="panel"><div class="canvas">' + sceneSvg(r.scene, v) + '</div></div><div class="note why"><span class="sub">What is broken</span><p>' + inline(v.why) + '</p><p class="small muted">On the diagram: red is broken, yellow is affected, a dashed line is a lost connection.</p></div></div>' +
      '<div class="panel pad">' + dbgBlocks(v) + "</div></section>";
  }
  if (r.extra) o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(EXTRA[r.extra].title) + '</h2><div data-extra="1">' + EXTRA[r.extra].html(U.x) + "</div></section>";
  if (r.cases) {
    const c = r.cases.items.find(x => x.id === U.kase) || r.cases.items[0];
    o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(r.cases.title) + '</h2><div class="row" role="group" aria-label="Problem">' + r.cases.items.map(x => '<button type="button" class="chip" data-kase="' + x.id + '" aria-pressed="' + (x.id === c.id) + '">' + esc(x.label) + "</button>").join("") + "</div>" +
      '<div class="panel pad"><p>' + inline(c.why) + "</p>" + dbgBlocks(c) + "</div></section>";
  }
  const idx = R.indexOf(r), next = R[idx + 1];
  o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>Where points are lost</h2><ul>' + r.traps.map(t => "<li>" + inline(t) + "</li>").join("") + "</ul></section>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>Final check</h2>' + codeBlock(r.verify) + "</section>" +
    '<div class="row"><button type="button" class="btn' + (S.done[r.id] ? "" : " primary") + '" data-done="' + r.id + '" aria-pressed="' + !!S.done[r.id] + '">' + (S.done[r.id] ? "✓ Done" : "Mark as done") + "</button>" +
    (next ? '<button type="button" class="btn" data-open="' + next.id + '">Next: ' + esc(next.title) + " →</button>" : '<button type="button" class="btn" data-open="home">Back to all walkthroughs</button>') +
    '<a href="' + esc(r.link[1]) + '" target="_blank" rel="noopener" class="small">Documentation: ' + esc(r.link[0]) + "</a></div>";
  return o;
}

function render(keep) {
  const y = window.scrollY, r = BY[U.id];
  $("#view").innerHTML = r ? vRazbor(r) : vHome();
  $("#nav").innerHTML = navHtml();
  const cur = $('#nav [aria-current="true"]'); if (cur && window.matchMedia("(max-width: 860px)").matches) cur.scrollIntoView({ block: "nearest", inline: "center" });
  window.scrollTo(0, keep ? y : 0);
  try { if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ U: U })); } catch (e) { /* no hot reload */ }
}
function copyText(text, btn) {
  const done = ok => { const old = btn.textContent; btn.textContent = ok ? "copied" : "failed"; btn.classList.toggle("ok", ok); setTimeout(() => { btn.textContent = old; btn.classList.remove("ok"); }, 1400); };
  const fb = () => { try { const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); done(ok); } catch (e) { done(false); } };
  try { navigator.clipboard.writeText(text).then(() => done(true), fb); } catch (e) { fb(); }
}
function applyTheme() {
  const root = document.documentElement;
  if (S.theme === "auto") { if (hostTheme) root.setAttribute("data-theme", hostTheme); else root.removeAttribute("data-theme"); } else root.setAttribute("data-theme", S.theme);
  $$("[data-theme-toggle]").forEach(b => { b.textContent = b.classList.contains("theme-m") ? { auto: "Theme: auto", light: "Light", dark: "Dark" }[S.theme] : "Theme: " + { auto: "system", light: "light", dark: "dark" }[S.theme]; });
}
const hostTheme = document.documentElement.getAttribute("data-theme");

document.addEventListener("click", e => {
  const lang = e.target.closest("[data-lang]");
  if (lang) { lang.href = lang.getAttribute("href").split("#")[0] + "#" + U.id; return; }
  const m = e.target.closest("[data-xkey]"); if (m && U.x) { U.x.key = m.dataset.xkey; return render(true); }
  const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
  if (d.copy != null) return copyText(d.copy, t);
  if (d.open) return open(d.open);
  if (d.step != null) return setStep(+d.step);
  if (d.variant) { U.variant = d.variant; return render(true); }
  if (d.kase) { U.kase = d.kase; return render(true); }
  if (d.done) { if (S.done[d.done]) delete S.done[d.done]; else S.done[d.done] = 1; save(); return render(true); }
  if (d.act && U.sim) {
    const sim = SIMS[BY[U.id].sim];
    if (d.act === "play") { stopPlay(); playTimer = setInterval(() => { sim.act(U.sim, "tick"); if (U.sim.done) stopPlay(); render(true); }, 900); sim.act(U.sim, "tick"); return render(true); }
    stopPlay(); sim.act(U.sim, d.act); return render(true);
  }
  if ("themeToggle" in d) { S.theme = { auto: "light", light: "dark", dark: "auto" }[S.theme] || "auto"; save(); return applyTheme(); }
});
document.addEventListener("change", e => {
  const el = e.target, k = el.dataset && el.dataset.k; if (!k) return;
  const v = el.type === "checkbox" ? el.checked : el.dataset.num ? +el.value : el.value;
  if (el.closest("[data-extra]")) { U.x[k] = v; return render(true); }
  if (U.sim) { stopPlay(); SIMS[BY[U.id].sim].set(U.sim, k, v); render(true); }
});
document.addEventListener("keydown", e => {
  if (e.target.matches("input, select, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-xkey]")) { e.preventDefault(); U.x.key = e.target.dataset.xkey; return render(true); }
  if (!BY[U.id]) return;
  if (e.key === "ArrowRight") setStep(U.step + 1); else if (e.key === "ArrowLeft") setStep(U.step - 1);
});
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if (h !== U.id && (BY[h] || h === "home")) open(h); });

function start(data) {
  const h = location.hash.slice(1);
  applyTheme();
  if (data && data.U && BY[data.U.id]) { U = data.U; return render(false); }
  open(BY[h] ? h : "home");
}
const hot = window.claude && window.claude.hot;
if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
