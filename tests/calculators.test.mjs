import test from "node:test";
import assert from "node:assert/strict";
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
  const wall = [2.77, 2.87, 3.38, 3.56, 3.68, 3.91, 5.16, 5.49, 6.02, 6.55, 7.11, 8.18, 9.27, 10.31];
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
