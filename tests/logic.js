// Control cases for the model logic and data integrity: loads the page code without a DOM.
// Usage: node tests/logic.js [en|ru]   (both languages by default)
const fs = require("fs"), path = require("path");
const langs = process.argv[2] ? [process.argv[2]] : ["en", "ru"];
let failed = false;
for (const lang of langs) {
const src = fs.readFileSync(path.join(__dirname, "..", "build", lang + ".js"), "utf8").split("const KEY =")[0];
const ctx = new Function(src + "; return { R, SIMS, EXTRA, npAllowed, NP_SRC, roTick, roReset, scEval, pvEval, sceneSvg, stepView, md };")();
let fail = 0; const eq = (name, a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) { fail++; console.log("FAIL", name, JSON.stringify(a), "!=", JSON.stringify(b)); } };
const np = s => ctx.NP_SRC.map(x => (ctx.npAllowed(s, x, 8080) ? "1" : "0") + (ctx.npAllowed(s, x, 9090) ? "1" : "0")).join(" ");
// source order: web/shop, batch/shop, prometheus/monitoring, other/monitoring, web/default
eq("np none", np({}), "11 11 11 11 11");
eq("np deny", np({ deny: true }), "00 00 00 00 00");
eq("np pol only, no rules", np({ pol: true }), "00 00 00 00 00");
eq("np r1", np({ deny: true, pol: true, r1: true }), "10 00 00 00 00");
eq("np and", np({ deny: true, pol: true, r1: true, r2: true, mode: "and" }), "10 00 01 00 00");
eq("np or", np({ deny: true, pol: true, r1: true, r2: true, mode: "or" }), "10 00 01 01 00");
const run = (R, S, U) => { const s = { R, S, U }; ctx.roReset(s); let g = 0, maxT = 0; while (!s.done && g++ < 50) { ctx.roTick(s); maxT = Math.max(maxT, s.old + s.nw.length); } return [s.done, s.tick, s.low, maxT]; };
eq("ro 4/1/0", run(4, 1, 0), [true, 5, 4, 5]);
eq("ro 4/0/2", run(4, 0, 2), [true, 3, 2, 4]);
eq("ro 4/0/0 invalid", run(4, 0, 0)[0], false);
for (let R = 2; R <= 6; R++) for (let S = 0; S <= 2; S++) for (let U = 0; U <= 2; U++) { if (!S && !U) continue; const r = run(R, S, U); if (!r[0] || r[2] < R - U || r[3] > R + S) { fail++; console.log("FAIL ro invariants", R, S, U, r); } }
const sc = s => ctx.scEval(Object.assign({ tol: false, aff: false, cpu: 100 }, s)).filter(e => e.ok).map(e => e.n.n).join(",");
eq("sc none", sc({}), "worker-1"); eq("sc tol", sc({ tol: true }), "worker-1,worker-2"); eq("sc aff", sc({ aff: true }), "");
eq("sc both", sc({ tol: true, aff: true }), "worker-2"); eq("sc both cpu4", sc({ tol: true, aff: true, cpu: 4000 }), ""); eq("sc cpu1", sc({ cpu: 1000 }), "");
const pv = s => ctx.pvEval(Object.assign({ cls: "manual", mode: "RWO", size: 1, released: false }, s)).st;
eq("pv ok", pv({}), "Bound"); eq("pv 500Mi", pv({ size: 0.5 }), "Bound"); eq("pv 5Gi", pv({ size: 5 }), "Pending"); eq("pv rwx", pv({ mode: "RWX" }), "Pending");
eq("pv fast", pv({ cls: "fast" }), "Pending"); eq("pv none", pv({ cls: "none" }), "Pending"); eq("pv empty", pv({ cls: "empty" }), "Pending"); eq("pv released", pv({ released: true }), "Pending");
// data integrity: every id used in steps and variants exists in the scene
ctx.R.forEach(r => { if (!r.scene) { if (!r.sim) { fail++; console.log("no scene/sim", r.id); } return; }
  const ids = new Set(r.scene.nodes.map(n => n.id)), eids = new Set(r.scene.edges.map(e => e.id));
  r.scene.edges.forEach(e => { if (!ids.has(e.a) || !ids.has(e.b)) { fail++; console.log("bad edge", r.id, e.id); } });
  const views = r.steps.concat(r.variants ? r.variants.items : []);
  views.forEach((v, i) => { (v.on || []).forEach(x => ids.has(x) || (fail++, console.log("bad on", r.id, i, x)));
    Object.keys(v.st || {}).concat(Object.keys(v.sub || {})).forEach(x => ids.has(x) || (fail++, console.log("bad st/sub", r.id, i, x)));
    Object.keys(v.eg || {}).forEach(x => eids.has(x) || (fail++, console.log("bad eg", r.id, i, x))); });
  r.steps.forEach((s, i) => ctx.sceneSvg(r.scene, ctx.stepView(r, i))); });
ctx.R.forEach(r => { ["title", "lead", "task", "traps", "verify", "link"].forEach(k => r[k] || (fail++, console.log("missing", r.id, k))); r.steps.forEach(s => (s.t && s.x) || (fail++, console.log("step", r.id))); });
let cards = 0;
ctx.R.forEach(r => (r.variants ? r.variants.items : []).concat(r.cases ? r.cases.items : []).forEach(v => { cards++; ["why", "see", "find", "fix", "check", "label", "id"].forEach(k => (typeof v[k] === "string" && v[k].trim()) || (fail++, console.log("card field", r.id, v.id, k))); if (v.info) { fail++; console.log("old info", r.id, v.id); } }));
if (ctx.R.length !== 16) { fail++; console.log("razbor count", ctx.R.length); }
console.log("debug cards:", cards);
console.log(fail ? fail + " FAILURES" : "ALL LOGIC CHECKS PASSED", "| " + lang + " | walkthroughs:", ctx.R.length, "| steps:", ctx.R.reduce((a, r) => a + r.steps.length, 0));
if (fail) failed = true;
}
process.exit(failed ? 1 : 0);
