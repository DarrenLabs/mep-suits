# MEP Suits: HVAC Engineering Calculators

<p align="center">
  <img src="docs/assets/mep-suits-hero.webp" alt="MEP Suits banner">
</p>

**Live: https://mep-suits.pages.dev/**

MEP Suits is a browser-based toolkit for building services mechanical engineering, built by an engineer for the plant room. It pairs 10 HVAC calculators with property and reference data, a calculation record for QA that exports to PDF, and a 3D System Viewer. It runs as a single page with no backend, and no data leaves the browser.

The way in is a live 3D tower, and the tower is the calculator. Drag one slider, or pull the roof, and floors are added or taken away. Open up the glass and the sun's heat comes in. Squeeze a duct and the air in it speeds up. The one large number comes from the same hourly calculation as the building page, run for each picture while the finger moves. The glow is drawn stronger than real, and the screen says so. All the calculators are behind one menu, and the address of a calculator opens it directly. Colour carries meaning throughout: blue is air, green is water, red is heat. It follows the light or dark setting of the device and works on a phone.

## The 10 calculators

- **Duct Sizer:** Darcy-Weisbach with Haaland, Huebscher equivalent diameter, and a reverse solver
- **Void Fit Check:** duct sections that fit a ceiling void once insulation, flanges, hangers and clearances are counted, split into 2 to 4 parallel runs when one is too deep
- **Psychrometrics:** Buck saturation, enthalpy, humidity ratio, dew point and wet bulb (ASHRAE psychrometer equation, at your pressure), density, and a live chart
- **Ventilation:** ASHRAE 62.1, 25 Table 6.1 space types, Ez, Vbz to Voz
- **Pipe Hydraulics:** Darcy with a Hazen-Williams cross-check, Schedule 40 true ID, pump head and power
- **Water and Coil Loads:** Q = m cp dT including glycols, COP to EER to kW/ton conversions, coil duty and condensate
- **Fan Laws and Power:** affinity cube law, annual energy and cost
- **Run Builder:** a whole duct run or pipe circuit, section by section, with a fittings list, equipment losses and a margin, to the fan pressure or pump head
- **Room Cooling Load Estimator:** 11 editable gains, a load breakdown, and implied flows
- **Unit Converter:** plus property and design reference tables

Every tool shows its method, its formula and the working with your own numbers, and checks its result against published design bands.

## The tower

The tower, the city, the office floor and the plant rooms are an original model, built and rendered in Blender for this project, so the pictures and clips in `tower/` need no third-party credit. `out-*` is the opening view and `fly-*` and `back-*` are the flights to and from each stop. `roof`, `plant`, `riser` and `base` are the stills at those stops, and `in-*` shows the Level 30 duct at each diameter. `p` is for an upright screen and `l` for a wide one. The flights outside share their first frames, so a move between two stops turns round in the air. With reduced motion set on the device, the stills are shown and nothing flies.

The building is a picture of how the parts sit together. It is not a design: louvre areas, cooling tower airflow and pipe pressures were only checked with hand estimates.

## Parts you can drag

Building: floors, glass. Air: duct, ceiling, fan, humidity. Water: pipe, pump, chiller, roof. Room: temperature, fresh air. Each one runs the calculator of the same name and "How we got this" shows its results and working. Fan and pump power follow the cube law. The CO₂ figure is an estimate: 420 ppm outdoors and 0.0052 L/s for each person.

## Sharing

"Share this building" makes a link that holds only what differs from the example. The numbers sit after the # in the address, so they never reach a server, and a visitor's own saved project is kept.

## Whole Building

One entry (city, floors, floor area, people, glass) gives a first size for the chillers, cooling towers, pumps, mains, supply air, ducts, fresh air and fans, and the tower shows each one where it sits. The load is worked hour by hour for the whole building, so it is the highest single hour and never a sum of separate peaks. Every other number has a starting value with its source beside it, or the word assumed.

- Sun: ASHRAE clear sky. Design day: ASHRAE 2021, 0.4 %. Fresh air: ASHRAE 62.1. Facade check: SNI 6389:2020 OTTV.
- No credit for heat stored in floors and walls, so the sun reads high.
- "Download the report" writes one PDF: the building, then each calculator worked with the building's numbers.
- `tests/calculators.test.mjs` checks it by hand and against a second calculation written separately.

## 3D System Viewer

The same tower, drawn live in Three.js, to move through by hand: a stick and two buttons on a phone, the mouse and W A S D on a computer. You can fly round it, step up to the garden, go up to the cooling towers, or take the walls off and go through the floors, the plant levels, the riser and the basement. The ducts on every office floor follow the Duct Sizer section and the floor pipes follow the Pipe Hydraulics bore, and both change when an input changes. Main risers and plant are drawn at a fixed size. Tapping a part shows its live numbers and opens its calculator. It has 3D, plan, section and elevation views, a plan of any floor, three detail levels, four visual styles, and switches for each system.

`tower/live.js` is the viewer and loads only when the page is opened. `tower/live.bin` holds the tower and the city with the dusk light already worked out for every corner, and `tower/live-*.webp` are the sky, the ground and the trees. All of it comes from the same original model as the film. The view lowers its sharpness by itself when a device is slow. Without WebGL the page shows a still picture and every calculator keeps working.

[README-V3.md](README-V3.md) and [README-V4.md](README-V4.md) describe the earlier plant room, which the tower replaced. The CC0 models it once used are still in `models/` and credited in [ASSETS.md](ASSETS.md).

## Use

Open the live site above, or open `index.html` in a browser. There is no build step and no backend. Three.js is self-hosted in `vendor/`; the only external load is Google Fonts.

## Standards and compliance basis

- ASHRAE 62.1 (ventilation)
- ASHRAE Fundamentals, Buck (psychrometrics)
- Darcy-Weisbach, Haaland, Huebscher (duct and pipe)
- ASME B36.10M Schedule 40 (pipe sizes)
- CIBSE AM12 bands (design checks)

See Standards & method on the home page for details.

## Projects and the calculation record

Press **Add to record** in any calculator to keep its inputs, formulas, working, results and checks together. Name each one, reopen it in its calculator, update it, and download the whole record as a PDF or as text. The PDF is written by the page itself, with no library and no server.

Projects save by themselves in the browser, on that device. **Save to a file** makes a backup that opens on another computer.

## Important: design aid

MEP Suits is a design aid. It is not a substitute for full engineering judgement or local code compliance. All results must be verified and reviewed by a licensed engineer before construction or procurement. Input limits are enforced in code before calculation; when an entry is blank or outside its limits, the field says which number the result uses instead.

## Tests

`node --test` runs the calculators in `index.html` against hand calculations and published values. It needs Node 20 or later and nothing else.

## Security

- No backend, no accounts, no credentials, no secrets in this repo.
- No data leaves the browser. Projects are kept in its local storage, and project files are checked field by field when opened.
- The page sets a Content Security Policy and no-referrer. The only external origin loaded is Google Fonts; scripts and 3D assets are self-hosted.
- Note: the single-file inline scripts require `script-src 'unsafe-inline'` in the CSP.

## Support

MEP Suits is maintained by Darren Labs. Use [GitHub Issues](https://github.com/DarrenLabs/mep-suits/issues) for bugs and feature requests. For Darren Labs projects and contact routes, see [darrenlabs.pages.dev](https://darrenlabs.pages.dev/).

## License

MIT. See [LICENSE](LICENSE). The 3D models are CC0, see [ASSETS.md](ASSETS.md).
