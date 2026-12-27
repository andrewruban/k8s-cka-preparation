const KEY = "cka-razbor-v1";
const BY = Object.fromEntries(R.map(r => [r.id, r]));
let S = { done: {}, theme: "auto" }, storageOk = true;
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(S, JSON.parse(raw)); } catch (e) { storageOk = false; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { storageOk = false; const n = $("#saveNote"); if (n) n.textContent = "Браузер не даёт сохранять отметки"; } };
// состояние интерфейса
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
  try { history.replaceState(null, "", "#" + U.id); } catch (e) { /* без истории */ }
  render(false);
}
function setStep(i) {
  const r = BY[U.id]; if (!r) return; stopPlay();
  U.step = Math.max(0, Math.min(r.steps.length - 1, i));
  if (r.sim) { U.sim = Object.assign(SIMS[r.sim].init(), r.steps[U.step].preset || {}); if (SIMS[r.sim].act) SIMS[r.sim].act(U.sim, "reset"); }
  render(true);
}

function navHtml() {
  let o = '<button type="button" data-open="home" aria-current="' + (U.id === "home") + '"><i></i><span>Все разборы</span></button>' +
    '<button type="button" data-open="map" aria-current="' + (U.id === "map") + '"><i>' + (S.done.map ? "✓" : "") + "</i><span>Карта кластера</span></button>";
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
    '<span class="small">' + r.steps.length + " шагов" + (r.sim ? " · интерактивная модель" : "") + (r.variants ? " · поломок с отладкой: " + (r.variants.items.length + 1) : r.cases ? " · сбоев с отладкой: " + r.cases.items.length : "") + "</span></button>";
  return '<header style="display:flex;flex-direction:column;gap:6px"><h1>Типовые задания CKA в схемах</h1><p class="lede">Каждый разбор — это условие в стиле экзамена, схема того, что происходит в кластере, и решение по шагам. Для каждой поломки показаны конкретная ошибка, команды поиска причины, исправление и проверка.</p></header>' +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>Веса доменов на экзамене</h2><div class="wbar" role="img" aria-label="Траблшутинг 30%, архитектура 25%, сети 20%, нагрузки 15%, хранилище 10%">' + bar + '</div><p class="small muted num">Разобрано ' + done + " из " + R.length + ". Экзамен — 2 часа практики, проходной балл 66%; версия Kubernetes на странице Linux Foundation — v1.37.</p></section>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>С чего начать</h2><div class="cards">' + card(BY.map) + "</div></section>" +
    DOMS.map(d => '<section style="display:flex;flex-direction:column;gap:10px"><h2><span class="dom c-' + d.id + '" style="font-size:inherit;color:inherit">' + d.n + ' <span class="muted num" style="font-weight:400">· ' + d.w + '%</span></span></h2><div class="cards">' + R.filter(r => r.dom === d.id).map(card).join("") + "</div></section>").join("") +
    '<section style="display:flex;flex-direction:column;gap:8px"><h2>Как читать схемы</h2><ul><li><span class="pill ok">зелёный</span> — работает или исправлено; <span class="pill bad">красный</span> — сломано; <span class="pill warn">жёлтый</span> — требует внимания.</li><li>Пунктирная рамка с заливкой — объект, который создаётся на этом шаге. Приглушённые элементы в шаге не участвуют.</li><li>Строки кода с полосой слева — главное в команде или манифесте. Строки, начинающиеся с <code>#</code>, — вывод или пояснение.</li><li>В блоках отладки четыре части: <b>что видишь</b>, <b>как находим причину</b>, <b>как исправляем</b>, <b>как проверяем</b>. Вывод команд сокращён и в деталях зависит от версии — ищи в нём ключевую фразу: путь, порт, имя флага.</li><li>Клавиши ← и → переключают шаги.</li></ul></section>';
}

function vRazbor(r) {
  const n = r.steps.length, i = U.step, st = r.steps[i];
  const d = DOMS.find(x => x.id === r.dom);
  const canvas = r.sim ? SIMS[r.sim].html(U.sim) : '<div class="canvas">' + sceneSvg(r.scene, stepView(r, i)) + "</div>";
  const steps = r.steps.map((s, k) => '<div class="step' + (k === i ? " on" : "") + '"><button type="button" data-step="' + k + '" aria-expanded="' + (k === i) + '"><i>' + (k + 1) + "</i><span>" + esc(s.t) + "</span></button>" +
    (k === i ? '<div class="body">' + md(s.x) + (s.code ? codeBlock(s.code) : "") + "</div>" : "") + "</div>").join("");
  let o = '<header style="display:flex;flex-direction:column;gap:6px">' + (d ? '<span class="dom c-' + d.id + '">' + d.n + " · " + d.w + "% экзамена</span>" : '<span class="dom" style="--c:var(--accent)">Обзор</span>') + "<h1>" + esc(r.title) + '</h1><p class="lede">' + inline(r.lead) + "</p></header>" +
    '<div class="task c-' + (r.dom || "ar") + '"' + (r.dom ? "" : ' style="--c:var(--accent)"') + '><span class="sub">' + (r.dom ? "Задание" : "Вопрос") + "</span>" + md(r.task) + "</div>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + (r.sim ? "Модель и ход решения" : "Схема и ход решения") + '</h2><div class="work"><div class="panel stage"><div class="cap"><b class="num">Шаг ' + (i + 1) + " из " + n + ": " + esc(st.t) + '</b><span class="row" style="flex-wrap:nowrap;gap:4px"><button class="btn sm" type="button" data-step="' + (i - 1) + '"' + (i ? "" : " disabled") + ' aria-label="Предыдущий шаг">←</button><button class="btn sm" type="button" data-step="' + (i + 1) + '"' + (i < n - 1 ? "" : " disabled") + ' aria-label="Следующий шаг">→</button></span></div>' + canvas + '</div><div class="steps">' + steps + "</div></div></section>";
  if (r.variants) {
    const v = r.variants.items.find(x => x.id === U.variant) || r.variants.items[0];
    o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(r.variants.title) + '</h2><div class="row" role="group" aria-label="Вариант">' + r.variants.items.map(x => '<button type="button" class="chip" data-variant="' + x.id + '" aria-pressed="' + (x.id === v.id) + '">' + esc(x.label) + "</button>").join("") + "</div>" +
      '<div class="work"><div class="panel"><div class="canvas">' + sceneSvg(r.scene, v) + '</div></div><div class="note why"><span class="sub">Что сломано</span><p>' + inline(v.why) + '</p><p class="small muted">На схеме: красное — сломано, жёлтое — затронуто, пунктир — оборванная связь.</p></div></div>' +
      '<div class="panel pad">' + dbgBlocks(v) + "</div></section>";
  }
  if (r.extra) o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(EXTRA[r.extra].title) + '</h2><div data-extra="1">' + EXTRA[r.extra].html(U.x) + "</div></section>";
  if (r.cases) {
    const c = r.cases.items.find(x => x.id === U.kase) || r.cases.items[0];
    o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>' + esc(r.cases.title) + '</h2><div class="row" role="group" aria-label="Сбой">' + r.cases.items.map(x => '<button type="button" class="chip" data-kase="' + x.id + '" aria-pressed="' + (x.id === c.id) + '">' + esc(x.label) + "</button>").join("") + "</div>" +
      '<div class="panel pad"><p>' + inline(c.why) + "</p>" + dbgBlocks(c) + "</div></section>";
  }
  const idx = R.indexOf(r), next = R[idx + 1];
  o += '<section style="display:flex;flex-direction:column;gap:10px"><h2>Где теряют баллы</h2><ul>' + r.traps.map(t => "<li>" + inline(t) + "</li>").join("") + "</ul></section>" +
    '<section style="display:flex;flex-direction:column;gap:10px"><h2>Проверка результата</h2>' + codeBlock(r.verify) + "</section>" +
    '<div class="row"><button type="button" class="btn' + (S.done[r.id] ? "" : " primary") + '" data-done="' + r.id + '" aria-pressed="' + !!S.done[r.id] + '">' + (S.done[r.id] ? "✓ Разобрано" : "Отметить разобранным") + "</button>" +
    (next ? '<button type="button" class="btn" data-open="' + next.id + '">Дальше: ' + esc(next.title) + " →</button>" : '<button type="button" class="btn" data-open="home">К списку разборов</button>') +
    '<a href="' + esc(r.link[1]) + '" target="_blank" rel="noopener" class="small">Документация: ' + esc(r.link[0]) + "</a></div>";
  return o;
}

function render(keep) {
  const y = window.scrollY, r = BY[U.id];
  $("#view").innerHTML = r ? vRazbor(r) : vHome();
  $("#nav").innerHTML = navHtml();
  const cur = $('#nav [aria-current="true"]'); if (cur && window.matchMedia("(max-width: 860px)").matches) cur.scrollIntoView({ block: "nearest", inline: "center" });
  window.scrollTo(0, keep ? y : 0);
  try { if (window.claude && window.claude.hot && window.claude.hot.snapshot) window.claude.hot.snapshot(() => ({ U: U })); } catch (e) { /* нет горячей замены */ }
}
function copyText(text, btn) {
  const done = ok => { const old = btn.textContent; btn.textContent = ok ? "скопировано" : "не удалось"; btn.classList.toggle("ok", ok); setTimeout(() => { btn.textContent = old; btn.classList.remove("ok"); }, 1400); };
  const fb = () => { try { const ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); const ok = document.execCommand("copy"); ta.remove(); done(ok); } catch (e) { done(false); } };
  try { navigator.clipboard.writeText(text).then(() => done(true), fb); } catch (e) { fb(); }
}
function applyTheme() {
  const root = document.documentElement;
  if (S.theme === "auto") { if (hostTheme) root.setAttribute("data-theme", hostTheme); else root.removeAttribute("data-theme"); } else root.setAttribute("data-theme", S.theme);
  $$("[data-theme-toggle]").forEach(b => { b.textContent = b.classList.contains("theme-m") ? { auto: "Тема: авто", light: "Светлая", dark: "Тёмная" }[S.theme] : "Тема: " + { auto: "как в системе", light: "светлая", dark: "тёмная" }[S.theme]; });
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
