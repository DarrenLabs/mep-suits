import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openPage } from "./page.mjs";

const near = (got, want, tol, what = "") => assert.ok(Math.abs(got - want) <= tol, `${what} got ${got}, want ${want} ± ${tol}`);

test("unit converter: every factor against its definition", () => {
  const p = openPage();
  const conv = p.run("JSON.stringify(CONV)");
  const f = Object.fromEntries(JSON.parse(conv).flatMap(([g, us]) => us.map(([u, k]) => [`${g}|${u}`, k])));
  const want = {
    "Airflow|cfm": 0.47194745, "Airflow|m³/h": 1 / 3.6, "Airflow|m³/s": 1000, "Airflow|L/min": 1 / 60,
    "Pressure|in w.g.": 248.84, "Pressure|psi": 6894.757, "Pressure|mm w.g.": 9.80665, "Pressure|mbar": 100,
    "Power / load|BTU/h": 0.00029307107, "Power / load|TR (tons)": 3.5168528, "Power / load|hp": 0.7456999,
    "Flow — water|US gpm": 0.0630902, "Flow — water|Imp gpm": 0.0757682, "Velocity|fpm": 0.00508, "Velocity|mph": 0.44704,
    "Length|inch": 25.4, "Length|ft": 304.8,
  };
  for (const [k, v] of Object.entries(want)) near(f[k] / v, 1, 1e-5, k);
  near(1000 / f["Airflow|cfm"], 2118.88, 0.01, "1000 L/s in cfm");
});

test("rectangular duct: velocity and fitting losses use the real section, friction uses Huebscher De", () => {
  const p = openPage();
  p.pick("ductShape", "rect");
  // 2500 L/s in 800 x 300: V = 2.5/0.24 = 10.417 m/s, pv = 0.5 x 1.2041 x V² = 65.3 Pa
  near(p.num("dVel"), 10.42, 0.005);
  near(p.num("dPv"), 65.3, 0.1);
  near(p.num("dDe"), 520, 1);
  near(p.num("dTot"), p.num("dFric") * 25 + 3.5 * 65.3, 1);
});

test("round duct: Haaland friction stays within 2% of Colebrook", () => {
  const p = openPage();
  for (const [Q, D] of [[0.1, 0.16], [0.5, 0.315], [2.5, 0.63], [10, 1.25]]) {
    const r = p.run(`ductCalc(${Q},${D},0.00009,20,1,0)`);
    let f = 0.02;
    for (let i = 0; i < 50; i++) f = (-2 * Math.log10(0.00009 / D / 3.7 + 2.51 / (r.Re * Math.sqrt(f)))) ** -2;
    near(r.f / f, 1, 0.02, `Ø${D}`);
  }
});

test("reverse duct solve returns the target friction rate", () => {
  const p = openPage();
  p.set({ dTarget: 1 });
  near(p.run(`ductCalc(2.5,${p.num("dReq") / 1000},0.00009,20,1,0)`).rate, 1, 0.01);
});

test("Schedule 40 bores match ASME B36.10M wall thicknesses", () => {
  const wall = [2.77, 2.87, 3.38, 3.56, 3.68, 3.91, 5.16, 5.49, 6.02, 6.55, 7.11, 8.18, 9.27, 10.31, 11.13, 12.70, 14.27, 15.09, 17.48];
  JSON.parse(openPage().run("JSON.stringify(PIPES)")).forEach(([n, od, id], i) => near(id, od - 2 * wall[i], 0.07, n));
});

test("pipe: DN65 at 8 L/s by hand, and Hazen-Williams agrees in magnitude", () => {
  const p = openPage();
  p.set({ wSize: 6 });
  near(p.num("wVel"), 0.008 / (Math.PI * 0.0627 ** 2 / 4), 0.005);
  near(p.num("wRate"), 109.6, 0.5);
  near(p.num("wHW") / (p.num("wRate") * 0.6 / 9.81), 1, 0.15);
});

test("psychrometrics against ASHRAE chart values", () => {
  const p = openPage();
  const at = (T, rh, P = 101.325) => p.run(`(s=>({h:s.h,W:s.W*1000,dp:s.dp,wb:s.wb}))(psychState(${T},${rh},${P}))`);
  for (const [T, rh, P, h, W, dp, wb] of [
    [26, 0.5, 101.325, 52.9, 10.5, 14.8, 18.7],
    [35, 0.4, 101.325, 71.3, 14.1, 19.4, 23.9],
    [20, 1, 101.325, 57.5, 14.7, 20, 20],
  ]) {
    const s = at(T, rh, P);
    near(s.h, h, 0.3, "h"); near(s.W, W, 0.1, "W"); near(s.dp, dp, 0.15, "dp"); near(s.wb, wb, 0.15, "wb");
  }
  // ASHRAE Fundamentals ch. 1, Example 1: 40 °C dry-bulb, 20 °C wet-bulb read off the chart: W 6.5 g/kg, 14 % RH, h 56.7 kJ/kg, dew point 7 °C
  const ex = at(40, p.run("rhFromWB(40,20,101.325)"));
  near(ex.W, 6.5, 0.15); near(ex.h, 56.7, 0.3); near(ex.dp, 7, 0.6);
  assert.ok(at(26, 0.5, 84.6).wb < at(26, 0.5).wb - 0.2, "wet-bulb must fall with pressure");
});

test("wet-bulb and dew-point entry round-trip at sea level and at altitude", () => {
  const p = openPage();
  for (const P of [101.325, 84.6]) for (const T of [-5, 10, 26, 40]) for (const rh of [0.2, 0.5, 0.9]) {
    const s = p.run(`(s=>({dp:s.dp,wb:s.wb}))(psychState(${T},${rh},${P}))`);
    near(p.run(`rhFromDP(${T},${s.dp},${P})`), rh, 1e-3, "dp");
    near(p.run(`rhFromWB(${T},${s.wb},${P})`), rh, 2e-3, `wb ${T} ${rh} ${P}`);
  }
});

test("impossible air states are called out", () => {
  const p = openPage();
  p.pick("pMode", "wb");
  p.set({ pT: 26, pSecond: 30 });
  assert.match(p.text("pWarn"), /can't be above dry-bulb/);
  p.set({ pSecond: 5 });
  assert.match(p.text("pWarn"), /this low/);
  p.set({ pSecond: 19 });
  assert.equal(p.text("pWarn"), "");
});

test("ventilation: Table 6.1 densities are per 100 m²", () => {
  const p = openPage();
  const i = (name) => p.run(`SPACES.findIndex(s=>s[0].startsWith(${JSON.stringify(name)}))`);
  p.set({ vType: i("Classroom"), vA: 120 });
  assert.match(p.text("vDensity"), /about 42 people/);
  p.set({ vA: 200 });
  assert.match(p.text("vDensity"), /about 70 people/);
  p.set({ vA: 120, vP: 42 });
  near(p.num("vVoz"), 5 * 42 + 0.6 * 120, 0.5);
  // combined rate at default density, as the standard prints it: classroom 6.7, office 8.5, conference 3.1 L/s·person
  const combined = (n) => p.run(`(s=>s[1]+s[2]*100/s[3])(SPACES[${i(n)}])`);
  near(combined("Classroom"), 6.7, 0.05); near(combined("Office"), 8.5, 0.05); near(combined("Conference"), 3.1, 0.05);
});

test("water side: flow, chiller ratios and cases with no answer", () => {
  const p = openPage();
  near(p.num("cFlow"), 120 / (4.2 * 6), 0.03);
  near(p.num("cEER"), (350 / 62) * 3.412, 0.05);
  p.set({ cTR: 6 });
  assert.equal(p.text("cFlow"), "—");
  p.set({ cPin: 0 });
  assert.equal(p.text("cCOP"), "—");
});

test("fan laws: 80% speed is 51.2% power", () => {
  const p = openPage();
  near(p.num("fPow1"), 5 * 0.65 / 0.68, 0.01);
  near(p.num("fPow2"), (5 * 0.65 / 0.68) * 0.512, 0.01);
});

test("room load: supply air carries room gains only, and the glazing U-value is an input", () => {
  const p = openPage();
  const supply = () => parseFloat(p.text("lImply").match(/supply ΔT: ≈ ([\d,]+)/)[1].replace(/,/g, ""));
  const before = supply(), total = p.num("lTot");
  p.set({ lFA: 400 });
  assert.equal(supply(), before);
  assert.ok(p.num("lTot") > total);
  p.set({ lUG: 1.4 }); // 30 m² x 1.4 x 12 K x 1.1 = 0.55 kW less
  near(supply(), before - (0.5544 / (1.2 * 1.006 * 10)) * 1000, 2);
});

test("a result never rests on a number that was not typed without saying so", () => {
  const p = openPage();
  p.set({ dD: 3500 });
  assert.match(p.note("dD"), /Limits are 50 to 3,000, so the result uses 3,000/);
  p.set({ dD: "" });
  assert.match(p.note("dD"), /Blank, so the result uses 630/);
  p.set({ dD: 500 });
  assert.equal(p.note("dD"), "");
  p.set({ wQ: 9 });
  assert.equal(p.note("wD"), "", "the custom bore is allowed to be blank");
});

const voidCase = (o) => ({ Q: 2.5, depth: 0.4, width: 2.4, ins: 0.025, flange: 0.03, hanger: 0.04, top: 0.025, gap: 0.1, target: 1, vmax: 7.5, aspect: 4, L: 25, K: 3.5, T: 20, eps: 0.00009, ...o });

test("void fit: depth and width add up by hand", () => {
  const p = openPage();
  // 2500 L/s in a 400 mm void: 250 + 2 x 30 + 40 + 25 = 375 deep, 2 x (850 + 60) + 100 = 1920 wide
  assert.equal(p.text("zBest"), "2 × (850 × 250) mm");
  assert.equal(p.num("zNeed"), 375);
  assert.equal(p.num("zWide"), 1920);
  assert.match(p.text("zVerdict"), /Ø 630 in your Duct Sizer needs 755 mm\. That is 355 mm too deep/);
});

test("void fit: every section offered meets every limit, and no lighter rectangle does", () => {
  const p = openPage();
  for (const c of [{}, { Q: 1, depth: 0.35 }, { Q: 4, depth: 0.7, width: 5 }, { Q: 2, depth: 0.5, width: 1.8, target: 0.8 }, { Q: 0.3, depth: 0.3, width: 1 }]) {
    const o = voidCase(c);
    const { list } = JSON.parse(p.run(`JSON.stringify(voidOptions(${JSON.stringify(o)}))`));
    assert.ok(list.length, JSON.stringify(c));
    const extra = 2 * 0.03 + 0.04 + 0.025;
    for (const x of list) {
      const rect = x.shape === "rect", De = rect ? (1.3 * (x.w * x.h) ** 0.625) / (x.w + x.h) ** 0.25 : x.w;
      const r = JSON.parse(p.run(`JSON.stringify(ductCalc(${o.Q / x.n},${De},${o.eps},20,25,3.5,${rect ? x.w * x.h : 0}))`));
      assert.ok(r.rate <= o.target + 1e-6 && r.V <= o.vmax + 1e-6);
      assert.ok(x.h + extra <= o.depth + 1e-6 && x.n * (x.w + 0.06) + (x.n - 1) * 0.1 <= o.width + 1e-6);
      near(r.V, o.Q / x.n / (rect ? x.w * x.h : (Math.PI * x.w ** 2) / 4), 1e-6);
    }
    for (const best of list.filter((x) => x.shape === "rect")) {
      for (let h = 100; h / 1000 + extra <= o.depth + 1e-9; h += 50) for (let w = 100; w <= 4 * h; w += 50) {
        if (best.n * (w / 1000 + 0.06) + (best.n - 1) * 0.1 > o.width + 1e-9 || (2 * (w + h) * best.n) / 1000 >= best.metal - 1e-6) continue;
        const a = (w * h) / 1e6, De = (1.3 * a ** 0.625) / ((w + h) / 1000) ** 0.25;
        const r = JSON.parse(p.run(`JSON.stringify(ductCalc(${o.Q / best.n},${De},${o.eps},20,1,0,${a}))`));
        assert.ok(r.rate > o.target || r.V > o.vmax, `${best.n} x ${w}x${h} is lighter than ${best.w}x${best.h}`);
      }
    }
  }
});

test("void fit: when nothing fits it says what would, and that is true", () => {
  const p = openPage();
  p.set({ zQ: 2000, zTarget: 0.8, zWidth: 1800 });
  assert.equal(p.text("zBest"), "—");
  const [, depth, width] = p.text("zVerdict").match(/It would with ([\d,]+) mm of depth, or ([\d,]+) mm of width/).map((x) => x.replace(/,/g, ""));
  p.set({ zDepth: depth });
  assert.notEqual(p.text("zBest"), "—");
  p.set({ zDepth: 400, zWidth: width });
  assert.notEqual(p.text("zBest"), "—");
  p.set({ zWidth: width - 20 });
  assert.equal(p.text("zBest"), "—");
});

test("void fit: one run carries over to the Duct Sizer with the same numbers", () => {
  const p = openPage();
  const v = p.text("zVel"), tot = p.text("zTot");
  p.click("zSend");
  assert.equal(p.text("dVel"), v);
  assert.equal(p.text("dTot"), tot);
});

test("run builder: a one-section run gives the same answer as the single calculators", () => {
  const p = openPage();
  const one = (mode, s, T) => JSON.parse(p.run(`JSON.stringify(runSections("${mode}",[${JSON.stringify(s)}],${T}))`))[0];
  p.set({ dQ: 1800, dD: 500, dL: 14, dK: 1.7, dT: 20 });
  const a = one("air", { q: 1800, shape: "round", d: 500, l: 14, x: 0, mat: 0, fit: [[0, 0.25, 2], [1, 1.2, 1]] }, 20);
  near(a.tot, p.num("dTot"), 0.5); near(a.V, p.num("dVel"), 0.005);
  p.pick("ductShape", "rect");
  p.set({ dW: 700, dH: 300 });
  const b = one("air", { q: 1800, shape: "rect", w: 700, h: 300, l: 14, x: 0, mat: 0, fit: [[0, 1.7, 1]] }, 20);
  near(b.tot, p.num("dTot"), 0.5); near(b.V, p.num("dVel"), 0.005);
  p.set({ wQ: 8, wSize: 6, wL: 30, wK: 4, wT: 10 });
  const w = one("water", { q: 8, size: 6, l: 30, x: 20, mat: 0, fit: [[0, 1, 4]] }, 10);
  near((w.tot - 20000) / (999.7 * 9.81), p.num("wHead"), 0.06);
});

test("run builder: duty is the sum of the sections plus the margin, and power follows from it", () => {
  const p = openPage();
  const r = JSON.parse(p.run("JSON.stringify(LAST.run)"));
  const sum = r.res.reduce((t, x) => t + x.fric + x.fit + x.extra, 0);
  near(r.duty, sum * 1.1, 1e-6);
  near(p.num("rTot"), sum * 1.1, 0.5);
  near(p.num("rPow"), (2.5 * sum * 1.1) / 0.65 / 1000, 0.006);
  p.set({ rMargin: 0 });
  near(p.num("rTot"), sum, 0.5);
});

test("run builder: a blank or impossible number gives no total, never a wrong one", () => {
  const p = openPage();
  for (const bad of ["q=null", "d=0", "l=-1", "fit[0][1]=null"]) {
    p.run(`run=cleanRun(null); run.air[0].${bad}; calcRun()`);
    assert.equal(p.text("rTot"), "—", bad);
    assert.match(p.text("rVerdict"), /Section 1 has a blank or out-of-range number/, bad);
  }
  p.run("run=cleanRun(null); calcRun()");
  assert.notEqual(p.text("rTot"), "—");
});

test("the working shown ends on the same number as the result", () => {
  const p = openPage();
  const last = (t, i = -1) => JSON.parse(p.run(`JSON.stringify(WORK.${t}())`)).at(i);
  p.set({ dQ: 1234, dL: 31, wQ: 5.5, vP: 31, fN2: 1000, lA: 210, cLoad: 88 });
  const ends = (s, id) => { // equal to the last digit the headline result shows
    const shown = p.text(id).split(" ")[0], step = 10 ** -(shown.split(".")[1]?.length ?? 0);
    near(parseFloat(s.split(" = ").at(-1).replace(/,/g, "")), p.num(id), step * 0.51, s);
  };
  ends(last("duct"), "dTot"); ends(last("vent", 3), "vVoz"); ends(last("fan", 4), "fPow2"); ends(last("load"), "lTot"); ends(last("water", 0), "cFlow"); ends(last("psych", 2), "pH");
});

const record = (p) => p.run(`(()=>{ const e=(tool,tag)=>({id:"abcdef12",tool,tag,at:Date.UTC(2027,0,1,12),inputs:[["Airflow","2,500","L/s","Limits are 1 to 200,000"]],results:[["Total pressure drop","159 Pa","over 25 m"]],checks:[["warn","Getting loud"]],formulas:["Δp/L = f·(ρV²/2)/D"],work:WORK[tool](),state:{}});
  return cleanProject({app:"mep-suits",name:"Menara Sudirman (Phase 2)",ref:"MEP-001",notes:"Two lines\\nof notes",record:[e("duct","Level 2 \\\\ main"),e("pipe",""),e("load","Lobby")]}); })()`);

test("text record: inputs, limits, formulas, working, results and checks for each calculation", () => {
  const p = openPage();
  record(p);
  const t = p.run("recordText(" + JSON.stringify(record(p)) + ",Date.UTC(2027,0,1,12))");
  for (const want of ["Menara Sudirman (Phase 2)", "1. DUCT SIZER: Level 2 \\ main", "2. PIPE HYDRAULICS", "Airflow: 2,500 L/s  [Limits are 1 to 200,000]", "[CHECK] Getting loud", "Δp/L = f·(ρV²/2)/D", "1 January 2027", "STANDARDS BASIS", "Not for construction"]) assert.ok(t.includes(want), want);
});

test("PDF: a well-formed file whose offsets, lengths and page count are right", () => {
  const p = openPage();
  const pdf = p.run("recordPdf(" + JSON.stringify(record(p)) + ",Date.UTC(2027,0,1,12))");
  assert.ok(pdf.startsWith("%PDF-1.4") && pdf.endsWith("%%EOF\n"));
  assert.ok([...pdf].every((c) => c.charCodeAt(0) < 256), "one byte per character");
  const xref = +pdf.match(/startxref\n(\d+)/)[1];
  assert.equal(pdf.slice(xref, xref + 4), "xref");
  const offsets = [...pdf.slice(xref).matchAll(/(\d{10}) 00000 n/g)].map((m) => +m[1]);
  offsets.forEach((o, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, o), `object ${i + 1}`));
  for (const m of pdf.matchAll(/<<\/Length (\d+)>>\nstream\n/g)) assert.equal(pdf.slice(m.index + m[0].length + +m[1], m.index + m[0].length + +m[1] + 10), "\nendstream");
  const pages = (pdf.match(/\/Type\/Page\//g) || []).length;
  assert.equal(+pdf.match(/\/Count (\d+)/)[1], pages);
  assert.ok(pdf.includes(`(Page ${pages} of ${pages})`));
  assert.ok(pdf.includes("Menara Sudirman \\(Phase 2\\)"), "brackets are escaped");
});

test("PDF: no line of text runs past the margin", () => {
  const p = openPage();
  const long = "W".repeat(300) + " " + "Supply air to the east wing and the lobby ".repeat(20);
  const lines = JSON.parse(p.run(`JSON.stringify(pdfWrap(${JSON.stringify(long)},"F1",9.5,499).map(l=>pdfWidth(l,"F1",9.5)))`));
  assert.ok(lines.length > 5 && Math.max(...lines) <= 499);
});

test("project files: anything unexpected is dropped, never used", () => {
  const p = openPage();
  const clean = (o) => JSON.parse(p.run(`JSON.stringify(cleanProject(${JSON.stringify(o)}))`));
  assert.equal(clean({ name: "not ours" }), null);
  assert.equal(clean("text"), null);
  const c = clean({ app: "mep-suits", id: "../../x", name: "n".repeat(500), record: [{ tool: "constructor" }, 7, null, { tool: "duct", results: "x", inputs: [[1, "2"]] }], state: { v: { dQ: "1200", nope: "1", dMat: 99999 }, seg: { ductShape: "hexagon" }, run: { mode: "steam", air: [{ q: "9", shape: "star", mat: 42, fit: [[7, "a", 1]] }] } } });
  assert.equal(c.id, ""); assert.equal(c.name.length, 120); assert.equal(c.record.length, 1);
  assert.deepEqual(c.record[0].inputs, [["", "2"]]); assert.deepEqual(c.state.v, { dQ: "1200" }); assert.deepEqual(c.state.seg, {});
  assert.equal(c.state.run.mode, "air"); assert.deepEqual(c.state.run.air[0], { name: "", q: null, l: null, x: null, mat: 0, fit: [[0, null, 1]], shape: "round", d: null, w: null, h: null });
});

// Whole Building. The expected figures come from a second calculation written separately, with pvlib for the
// sun's position and angles and the Hyland-Wexler saturation equation in place of Buck's.
test("whole building: the peak hour, the load and the supply air match the separate calculation", () => {
  const p = openPage(), r = JSON.parse(p.run("JSON.stringify(LAST.bld)"));
  assert.deepEqual([r.pk.m, r.pk.t, r.floor.m, r.floor.t], [11, 15, 11, 15]);
  near(r.pk.coil, 4252.97, 2); near(r.pk.S, 3364.27, 2); near(r.pk.L, 686.18, 2); near(r.floor.q, 83.3935, 0.05); near(r.airFloor, 6.594, 0.005);
});

test("whole building: clear sky sun against the ASHRAE table and by symmetry", () => {
  const p = openPage(), sun = (...a) => p.run(`sunOn(${a})`);
  near(1093 / Math.exp(0.186 / Math.sin((70.6 * Math.PI) / 180)), sun(40, 6, 12, 0, true) / (Math.sin((70.45 * Math.PI) / 180) + 0.138), 4, "direct beam at 40 N, July noon");
  near(sun(-6.13, 2, 9, 90), sun(-6.13, 2, 15, 270), 0.001, "east in the morning mirrors west in the afternoon");
  assert.ok(sun(-6.13, 5, 12, 0) > sun(-6.13, 11, 12, 0), "north glass sees the June sun south of the equator");
  assert.equal(sun(-6.13, 5, 5, 90), 0, "no sun before sunrise");
});

test("whole building: the plant is one hour's load, never the sum of the peaks, and margins are applied once", () => {
  const p = openPage(), L = () => JSON.parse(p.run("JSON.stringify(LAST.bld)")), r = L();
  const c = r.pk.c; near(Object.values(c).reduce((a, b) => a + b), r.pk.S + r.pk.L, 0.01);
  assert.ok(r.side.reduce((a, s) => a + s.q, 0) > r.floor.s.z.reduce((a, z) => a + z.sun + z.skin, 0), "the sides peak at different hours");
  near(r.plant, r.pk.coil + r.chw.kW, 0.01); near(r.rej, r.plant * (1 + 1 / 6.05), 0.01); near(r.each * 3, r.plant, 0.01);
  p.set({ bMs: 0, bMl: 0 }); const bare = L(); near(bare.pk.coil, r.pk.S + r.pk.L - (r.fans - bare.fans), 0.5, "no margin left anywhere");
  p.set({ bFl: 72 }); const roof = 2 * c.skin - L().pk.c.skin; assert.ok(roof > 0); near(L().pk.coil, 2 * bare.pk.coil - roof, 0.5, "twice the floors, one roof");
});

test("whole building: one floor agrees with the Room Load Estimator", () => {
  const p = openPage(), r = JSON.parse(p.run("JSON.stringify(LAST.bld)")), o = r.o, z = r.floor.s.z, dT = r.floor.s.a.T - o.IT;
  const sum = (k) => r.walls.reduce((a, w) => a + w[k], 0), sunG = r.walls.reduce((a, w, i) => a + w.Ag * z[i].I, 0), sunW = r.walls.reduce((a, w, i) => a + w.Aw * o.Uw * o.ab * z[i].I / 17, 0);
  p.set({ lA: r.net, lHgt: o.cl, lOT: r.floor.s.a.T, lORH: 50, lIT: o.IT, lIRH: 55, lWall: sum("Aw"), lUW: o.Uw, lUA: sunW / dT, lGl: sum("Ag"), lUG: o.Ug, lSHGC: o.sh * o.sd, lSol: sunG / sum("Ag"), lPpl: r.people, lPs: 75, lPl: 55, lLight: 8, lEq: 15, lInf: 0.1, lFA: 0, lSF: 1 });
  near(p.num("lSens"), r.floor.q, 0.3);
});

test("whole building: sizes sit inside their limits and the next size down does not", () => {
  const p = openPage();
  for (const [q, t] of [[0.004, 9], [0.05, 9], [0.1713, 9], [0.24, 34.5]]) {
    const s = JSON.parse(p.run(`JSON.stringify(pickPipe(${q},${t},2.4,250))`)), down = JSON.parse(p.run(`JSON.stringify(pipeCalc(${q / s.n},PIPES[${s.i - 1}][2]/1000,0.045e-3,${t},1,0,130))`));
    assert.ok(s.V <= 2.4 && s.rate <= 250); assert.ok(down.V > 2.4 || down.rate > 250);
  }
  const d = JSON.parse(p.run("JSON.stringify(pickDuct(1.65,14,7.5,0.8))")); assert.equal(d.d, 560); assert.equal(p.run("pickPipe(50,9,2.4,250)"), null);
});

test("whole building: an impossible entry gives no size, and says why", () => {
  const p = openPage();
  p.set({ bTs: 22, bIT: 20 }); assert.equal(p.text("bTot"), "—"); assert.match(p.text("bVerdict"), /colder than the room/);
  p.set({ bTs: 14, bIT: 25, bCs: 12, bCr: 12 }); assert.match(p.text("bVerdict"), /come back at least 1 K warmer/);
  p.set({ bCs: 6, bWB: 35 }); assert.match(p.text("bVerdict"), /does not exist/); p.set({ bWB: 25.4 }); near(p.num("bTot"), 4309, 2);
});

test("whole building: no value without a source or the word assumed beside it", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8"), block = html.slice(html.indexOf('id="tool-bld"'), html.indexOf('data-acts="bld"')), fields = block.split('<div class="field">').slice(1);
  assert.ok(fields.length > 50);
  fields.forEach((f) => assert.match(f, /class="hint">[^<]*(Assumed|Example|ASHRAE|SNI|CIBSE|Abu Dhabi|Same as|City|Sets the|high side)/, f.slice(0, 80)));
});
