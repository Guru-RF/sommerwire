<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/logo-dark.svg">
    <img src="brand/logo-light.svg" alt="Sommerwire, Wire Antenna Modeler" width="300">
  </picture>
</p>

# Sommerwire

A wire antenna modeler that runs in your browser. Sommerwire calculates feed impedance, SWR, gain and radiation
patterns of wire antennas with the method of moments, over free space, perfect ground or real soil, and reads and
writes MMANA-GAL `.maa` files.

Its distinguishing feature is the real-ground model: the impedance over lossy soil is solved with Sommerfeld
integrals, as NEC-2 does, so radials a few centimetres above the ground, low dipoles and feed lines near the soil
agree with NEC-2, ground loss included. That is where the name comes from.

This RF.Guru edition of Sommerwire was made by **ON9PK Koen Van den Heuvel** and
**[ON6URE](https://on6ure.be) Joeri Van Dooren** ([RF.Guru](https://shop.rf.guru)).
Koen created Sommerwire with Claude Opus 5.5 in November 2026 and maintains the
[upstream project](https://github.com/KoenVdH/sommerwire). Joeri co-developed this edition, including its RF.Guru antenna
presets, polarization readouts, calculation improvements and editable model links.

The [contribution history](CONTRIBUTION-HISTORY.md) documents the original app, upstream fixes and RF.Guru additions.
GitHub lists [every pull request merged into RF.Guru main](https://github.com/Guru-RF/sommerwire/pulls?q=is%3Apr+is%3Amerged+base%3Amain).
Original RF.Guru fork contributions are offered under [Apache-2.0](LICENSES/Apache-2.0.txt). Upstream material remains under the [Unlicense](LICENSES/Unlicense.txt). See [Licence](#licence) for scope.

## Features

- **Geometry** as editable tables (with expressions such as `R/4` or `33*F`) or drawn in a **3D editor** with snapping,
  wire splitting, undo/redo and live recalculation while you drag.
- **Sources** with an optional ideal balun or unun (4:1, 49:1…), **loads** (series L–C or parallel L–C traps with coil and
  capacitor loss and coil self-capacitance, or R + jX) and **transmission lines** across feed gaps, like NEC's TL card, with
  velocity factor and cable loss, for example a coax centre line in a hexbeam.
- **Insulated wire** (thin-sheath approximation, as NEC-4) and wire materials from copper to magnetic steel.
- **Tube elements**: build telescoping Yagi elements from their sections; steps in diameter are solved directly (no
  NEC-2-style substitution needed), and the DL6WU/G3SEK boom correction handles elements through a metal boom.
- **Ground**: free space, perfect ground, or real ground with εr and conductivity. Impedance over real ground with
  **Sommerfeld integrals** (default), a complex image (fast approximation) or a perfect mirror (as MININEC/MMANA-GAL);
  far field with Fresnel reflection.
- **Buildings**: a house beside the antenna with a metal roof as a wire grid, rain gutters and downpipes to earth.
- **Far field**: azimuth and elevation plots, horizontal/vertical/total polarization, a rotatable 3D pattern, and an angle summary (low-angle V and H, high-angle total, RDF). The readout shows the H and V peak gains, each over the whole pattern with its own elevation and azimuth and apart from the total-field Max gain, plus the H and V peaks side by side in a stated 5–30° low-angle (DX) window and in a 60–90° high-angle window, with the component of the antenna's own modelled polarization at that frequency highlighted (H for mostly-H, V for mostly-V, neither for *Mixed H+V*) and no propagation or dominance claim; the high-angle window is called NVIS only inside the amateur bands from 160 m to 30 m and is a high-angle antenna figure, not a propagation prediction, ground-wave figure or coverage promise; it also shows RDF beside F/B and names the polarization from the whole pattern (for example *Mixed H+V*), apart from the components toward the maximum; the 3D editor can draw the total, H, V or H + V far field on one scale. SWR always comes from the feedpoint of the coupled solve of all wires, never from the pattern.
- **HF, VHF and UHF**: the same solver from 160 m to 23 cm; long passive wires such as masts are coarsened automatically
  when a VHF/UHF model would otherwise exceed the 2500-unknown limit.
- **Frequency sweep** over a custom range, one HF or VHF/UHF amateur band, both 2 m and 70 cm at once (split axis), or the whole
  HF range (IARU Region 1, 2 or 3), with SWR,
  R/jX, gain and F/B charts, a Smith chart and a per-band summary. Runs on all processor cores.
- **Optimizer** (bounded Nelder–Mead) for lengths, positions and load values against SWR, jX, gain, F/B and
  elevation goals over several frequencies.
- **Examples**: Yagi, a 20 m Yagi of telescoping tubes on a metal boom, dipoles, inverted V, ground plane, quad loop, loaded dipole, 80/40 m trap dipole, fan dipole, OCF dipole, G5RV, ZS6BKW, delta loop, horizontal loop, Moxon,
  two-element quad, spiderbeam-style tri-band wire Yagi, 14–30 MHz LPDA, 160 m inverted-L, 40 m 4-square, 20 m magnetic loop, 40/20 m trap vertical, 160 m Beverage, a G3TXQ 5-band hexbeam tuned per band,
  an EFHW-8010 end-fed half-wave for 80–10 m, RF.Guru EFHW16080 (160/80 m, 68:1) and EFHW8040 (80/40 m, 70:1) end-fed inverted-Ls, an RF.Guru EFOC29 (80–10 m, 4:1) flat top with its coax return section and the same EFOC29 as a sloper (10 m feed, 4 m far end), as an inverted U and as an inverted L with the vertical at the feed end (4 m feed, 12 m top), the DX Commander vertical with 16 radials, and a dual-band 2 m/70 cm Yagi pair
  on a mast. The [RF.Guru EFOC17 flat top](#rfguru-efoc17-flat-top) covers 40, 20, 17, 15 and 10 m. The supplied
  [EFOC17 sloper and inverted L](#rfguru-efoc17-sloper-and-inverted-l) each have seven. The **Antennas** menu lists
  **RF.Guru Monoband**, **RF.Guru Dualband** and **RF.Guru Multiband** in that order. Monoband contains EFOC30 and
  the three [monoband EFHW inverted-Ls](#rfguru-monoband-efhw-inverted-ls) for 160, 80 and 40 m.
  Dualband contains the two EFHW inverted-L presets, the [EFOC8 flat top](#rfguru-efoc8-flat-top), the
  [EFOC8040 centre-stub sloper](#rfguru-80-and-40-m-centre-stub-sloper), the EFOC1712 flat top and the
  [EFOC1712 sloper](#rfguru-efoc1712-sloper).
  [EFOC30 and EFOC1712 model notes](#rfguru-efoc30-and-efoc1712-flat-tops)
  Multiband contains the rest of the RF.Guru catalog. Menu labels omit the leading brand.
  Share links, `.maa` files and MCP use the full model names.
- **Share link**: copies a link with the editable model in its `#` fragment (no server, no upload): opening it in any
  browser loads the same model and calculates it again; results are not stored in it. Anyone with the link can read the
  model. Links are validated and bounded before anything loads; models too large for a link go through **Save .maa**.
- A complete **Help** tab: how to use everything, the physics behind each model, sources, validation, limitations
  and open questions.

- **RF.Guru theme**: the only look of this edition, in the app and the standalone Help page: dark, RF.Guru gold
  actions and links, the Sommerwire mark in RF.Guru colours and a GitHub link in the header. There is no theme switch.
- **Opens on the RF.Guru EFOC29**: an ordinary visit loads and calculates the eight-band RF.Guru EFOC29 flat top at 3.6 MHz (80 m), the
  same model as in the **Antennas** menu. A share link, an opened `.maa` file or another example replaces it.
- **Feed height** tile beside Frequency in the readout: metres above the ground of the first source the solve used (the
  one the impedance and SWR come from), at its position on its wire (begin, end or centre, sloping wires included, from
  the solved mesh via `MM.portPoint`), plus the ground height offset. It works for imported and shared models and after
  edits, names the source when there are several, and shows n/a in free space or with no placeable source, never a
  guessed 0. The EFOC29 flat top shows 8 m, the sloper 10 m. It arrives with the impedance, before the far field.
- **Top height** tile beside Feed height: metres above the ground of the highest point of the modelled wires, the
  largest wire-end z of the solved mesh of the result on show (`topOf` in the worker payload), with the same ground
  height offset as Feed height, and the wire that reaches it named under it. It is not the feed height, a preset's
  nominal height or an elevation angle; free space, no placeable wire point or a non-finite value show n/a, no result
  shows the dash. The EFOC29 inverted U shows a 6 m feed and a 12 m top, the feed-end inverted L a 4 m feed and a 12 m top. On a phone, Feed and Top height share a row.
  The MCP `solve` results carry the same `top` object as `feed`. Checked by
  [tests/top-height.test.js](tests/top-height.test.js) and, in Chromium, [tests/top-height-browser.test.js](tests/top-height-browser.test.js).
- **Geometry box** directly under the readout (full app only; not in `?embed=1`): what the wires of the calculated
  model measure, in metres, from the same numeric model that result solved (`MM.geometrySummary` in
  [engine.js](engine.js), attached to the result in `calculate()`), never from a preset's name or comment. After an edit it
  dims with the readout and keeps the solved figures until the next calculation. It lists every wire's straight 3D length
  with its ID (`w1 8.00`), the **total of the modelled wires** (all of them, so it includes any wire that models a
  feedline exterior or a return; house wires are left out and counted), and the longest and shortest wire when each is
  unique. When the numeric endpoints and source match the EFOC17 or EFOC8 flat top or the feed-end EFOC29 inverted L, the box
  labels the radiator and coax shield return wires and shows the **modeled radiator length** separately.
  Models without that match show lengths by wire ID. **Each side of a feed point, along the wire** is given only for a feed point inside a wire (`wNc`), when both
  sides run through unbranched wires to free ends; it is not given at a wire end where two or more wires meet (`wNb`,
  `wNe`), where either wire may model a feedline exterior, nor for a side that reaches the ground, branches or closes a
  loop, and the box says why. **Feed points** are the sources and
  line ends with x, y and height (z in free space) where the solver puts the gap, ground height offset included.
  **Lines** give each line entry's physical length: its Length, or for an empty Length the straight distance between its
  ports, which is what the solver uses (labelled so); no velocity factor or electrical degrees. **Spacing between feed
  points** (plan, from x and y, and 3D, between gap points) appears only when the feed points lie on two or more
  separate wire groups, for the pairs a line joins and for consecutive sources; disjoint wires without a feed point
  (parasitic elements) are never used. With several sources each shows its phase. The MCP `solve` tool returns the
  same object as `geometry`. Checked by [tests/geometry-summary.test.js](tests/geometry-summary.test.js), in Chromium by
  [tests/geometry-summary-browser.test.js](tests/geometry-summary-browser.test.js), and for MCP parity by
  [mcp/test/geometry.test.js](mcp/test/geometry.test.js).
- **Band strip**: under the readout, the antenna name, then **Bands** and one button per band with SWR, impedance,
  F/B and RDF. A button makes that band the calculation frequency. In the 3D editor and on the Geometry tab, the
  strip stays pinned while you scroll through the model and wire controls. On a phone it pins under the tab bar
  as a single row that scrolls sideways. In the other tabs it scrolls with the page.
- The **SWR tuner display** menu beside **Calculate** colours the readout, band buttons and sweep’s Best SWR column
  using the unrounded SWR. **Internal tuner** is selected by default, with green below 3:1 and red from 3:1 up.
  **No tuner** shows green through 1.5:1, yellow above 1.5:1 through 2.5:1, and red above 2.5:1.
- **Embeddable 3D view**: `?embed=1` shows the solved feedpoint and top heights, band pickers, selected band result and a turning 3D view
  with a **Sommerwire** link to the full app. See [Embedding](#embedding).
- **Phone layout**: up to 640 px wide the same app is laid out in one column: **Antennas**, the file and share buttons
  and **Calculate** at the top, a two-column readout led by frequency and SWR, a tab bar that stays on screen (the
  arrow keys, Home and End also move between tabs), a larger 3D view placed straight after the mode buttons, and
  touch-sized controls. A finger on empty space turns the 3D view in Select mode; two fingers zoom. Wide tables
  scroll inside their own frame, never the page. Nothing is removed, and larger screens and the `?embed=1`
  presentation are laid out as before.
- **Callsign plates**: two Belgian-style callsign plates sit immediately to the left of GitHub in the header. They are
  drawn locally in HTML, CSS and inline SVG. ON9PK Koen Van den Heuvel links to his [QRZ.com page](https://www.qrz.com/db/ON9PK),
  and ON6URE Joeri Van Dooren links to [on6ure.be](https://on6ure.be/).
- **App footer**: the credits come first, left-aligned, and link both contributors' full names and callsigns with
  their roles and the licence terms. Below them, the RF.Guru logo (a link to https://rf.guru) with the Sommerwire
  name sits beside the navigation; all share the OpenX6X00 footer width and gutters. Below 640 px, the links wrap
  in centred rows beneath the logo.
- **Buy me a coffee** appears after GitHub in the header and in the footer navigation. Both links go to the
  [ON6URE support page](https://buymeacoffee.com/on6ure). The header and footer are hidden in `?embed=1` mode.
- **Add MCP to your AI agent**: a link at the top of the app, after Buy me a coffee, opens the
  [MCP setup section of Help](https://sommerwire.app/help.html#h-mcp) (`help.html#h-mcp`) in the Help tab. It starts
  with the hosted server address `https://mcp.sommerwire.app/mcp` to copy, and explains how to add it to Claude Code,
  Claude (web, Desktop, mobile) and OpenAI Codex. It also covers what the hosted server receives, its public limits,
  plan-dependent ChatGPT support, and local stdio as the offline and private option. It is hidden in `?embed=1` mode.
- **What changed**: dated change notes in Help (linked under the name and from the footer). The edition carries no
  version number.

## Source and upstream

- [Try the RF.Guru edition online](https://sommerwire.app/).
- This RF.Guru edition: <https://github.com/Guru-RF/sommerwire>
  ([merged pull requests](https://github.com/Guru-RF/sommerwire/pulls?q=is%3Apr+is%3Amerged+base%3Amain),
  [contribution history](CONTRIBUTION-HISTORY.md)).
- Koen’s upstream project: <https://github.com/KoenVdH/sommerwire>.
  [Try Koen’s upstream app online](https://koenvdh.github.io/sommerwire/).

## Running it

Sommerwire is plain HTML and JavaScript with no build step and no dependencies. It loads its engine into Web
Workers, so it must be served over HTTP rather than opened as a file:

```bash
python3 -m http.server 8000
```

from the repository folder, then open <http://localhost:8000>. Any static web host works too, for example GitHub
Pages serving the repository root.

## Embedding

Add `?embed=1` to the address and Sommerwire shows a read-only presentation for another web page, with a **Bands** header,
one row of compact band pickers (`80m`, `40m` …; the frequency is in each picker's tooltip and accessible name, for
example "80 m, 3.6 MHz") and the existing 3D view of the antenna with its currents and far field, turning slowly.
Choosing a picker calculates that frequency and updates the 3D view and the result row below the pickers. The row
shows the frequency, colour-coded SWR, impedance, F/B and RDF, as in the app's Bands strip. Drag to turn the view.
The mouse wheel and vertical swipes scroll the host page. A pointer over the view pauses the turning for a few seconds.
With *reduce motion* set in the visitor's system the view stands still.

The header shows **Feedpoint height** and **Top height** between **Bands** and the **Sommerwire** link. Both come from
the displayed band's calculation and include the ground height offset. They give the height of the first solved
source and the highest point of the modelled wires in metres above ground. A dash appears while the result is
pending or if the calculation fails. A solved height with no ground reference or no usable point reads **n/a**.
The default EFOC29 flat top shows 8 m for both heights. A shared EFOC29 inverted U shows a 6 m feedpoint and a 12 m top.

The embed always uses the **Internal tuner** SWR colours, including for shared models. SWR below 3:1 is green
and SWR at or above 3:1 is red.

Without a share link it opens the eight-band **RF.Guru EFOC29 flat top** at 3.6 MHz (80 m), the same model as the app's default. This responsive
iframe fits a product page's side column (about 250 px wide and up; all six default pickers fit at 250 px):

```html
<iframe src="https://sommerwire.app/?embed=1"
        title="RF.Guru EFOC29 antenna in 3D, Sommerwire" loading="lazy"
        style="display:block;width:100%;aspect-ratio:1/1;min-height:280px;border:0"></iframe>
```

The frame fills the column, with the 3D view taking the space below the bands. Use an `aspect-ratio` of `4/5` for a
taller view. In narrow frames the heights and result can wrap, and the pickers can scroll sideways within their row.

The **Sommerwire** link in the upper right opens the full app in a new tab on the site serving the widget.
A shared antenna opens with the model and calculation frequency saved in the share link.

**Any model**: make a share link in the app (**Share link**) and put `?embed=1` in front of its `#`:

```text
https://sommerwire.app/#sw=1.d.…          the share link
https://sommerwire.app/?embed=1#sw=1.d.…  the same model, embedded
```

The fragment is the unchanged share format: the same validation and limits apply, and the same link still opens the
full app without `?embed=1`. The pickers are the model's bands; a model without bands, or a link whose calculation
frequency is not one of them, also gets a picker for that frequency. A link that cannot be opened shows the reason
above the view and falls back to the EFOC29.

The presentation is made to work inside a frame from another site. It reads and writes no browser storage (a
cross-site frame is often denied it, and it does not need it), sends nothing to the embedding page and listens to
nothing from it (no `postMessage`), and changes no security setting of either page. It solves only the frequency on
show, in a Web Worker, as the app does. The site sets no `X-Frame-Options` or `frame-ancestors` rule; a host page
with its own Content Security Policy must allow `https://sommerwire.app` in `frame-src`.

## MCP server

`mcp/` holds a read-only [Model Context Protocol](https://modelcontextprotocol.io) server, so an MCP client such as
Claude Code, Claude or OpenAI Codex can use Sommerwire as a tool. It uses the same engine and model code as the page
and offers four tools: `validate_model`, `solve`, `share_link` (a `https://sommerwire.app/#sw=…` link) and
`export_maa` (the `.maa` text, with what the format loses). The tools write no files and fetch no URLs, and `solve`
labels its figures as simulation, not measurement, with the model's assumptions and every solver warning. The app
itself is unchanged and still has no dependencies.

**Hosted:** `https://mcp.sommerwire.app/mcp`, Streamable HTTP, no login. It is an MCP address, not a web page: a
browser GET gets HTTP 405. The hosted server receives every tool argument, including whole models, `.maa` text and
share-link fragments. It processes them in memory and does not store or log them. Google Cloud can record request
metadata. It is one small shared public instance, with no availability guarantee, rate limits (HTTP 429/503 with
`Retry-After`), and one solve at a time with a 15 s limit and about 1,200 segments per frequency. An eight-band
EFOC29 solve in one call exceeds that, so solve one band per call (`include_bands: false`). Keep private models and
large solves on local stdio. [Privacy and limits](mcp/README.md#hosted-server)

```bash
claude mcp add --transport http --scope user sommerwire https://mcp.sommerwire.app/mcp   # Claude Code
codex mcp add sommerwire --url https://mcp.sommerwire.app/mcp                             # OpenAI Codex
```

**Local stdio** runs the same server on your own computer, offline and private, with larger limits:

```bash
cd mcp && npm ci && npm test
claude mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js   # Claude Code
codex mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js    # OpenAI Codex
```

Which agents can use it (the same text, for people rather than developers, is in
[Help: Add MCP to your AI agent](https://sommerwire.app/help.html#h-mcp)):

| agent | hosted | local stdio |
|---|---|---|
| Claude Code | yes: `claude mcp add --transport http`, or `"type": "http"` with `url` in `.mcp.json` | yes: `claude mcp add … -- node …`, or `command`/`args` in `.mcp.json` |
| Claude (claude.ai, Desktop, mobile) | yes: a custom connector with **No sign in**, reached from Anthropic's cloud. Free plans can add one custom connector. On Team and Enterprise an owner adds it first | Claude Desktop only: `mcpServers` in `claude_desktop_config.json` |
| OpenAI Codex CLI and IDE extension | yes: `codex mcp add sommerwire --url …`, or `url` under `[mcp_servers.sommerwire]` in `~/.codex/config.toml` | yes: `codex mcp add`, or `command`/`args` there |
| ChatGPT | depends on plan and workspace settings (OpenAI lists full MCP for Business, Enterprise and Edu, and read/fetch for Pro). Not tested with Sommerwire | no: ChatGPT does not connect to `localhost` |

`sommerwire.app` itself is not an MCP endpoint. Sources, checked
2026-11-29: [Claude Code MCP](https://code.claude.com/docs/en/mcp),
[connect local servers (Claude Desktop)](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
[claude.ai custom connectors](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp),
[Codex MCP](https://developers.openai.com/codex/mcp),
[ChatGPT: connect a plugin](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt),
[ChatGPT Help: MCP](https://help.openai.com/en/articles/12584461). Cloud Run deployment:
[deploy/cloudrun/RUNBOOK.md](deploy/cloudrun/RUNBOOK.md).

## RF.Guru EFHW inverted-L examples: provenance and assumptions

Built by [efhwgen.js](efhwgen.js); checked by `node --test tests/`. Sources (RF.Guru, retrieved 2026-11-26):
[low-band inverted-L and 68:1 / 70:1 ratios](https://shop.rf.guru/pages/why-rf-guru-recommends-only-inverted-l-for-160-80m-and-80m-40m-with-68-70-1-transformers-for-end-fed-antennas),
[EFHW16080 product](https://shop.rf.guru/products/2024-efhw16080-4000),
[EFHW16080 technical overview](https://shop.rf.guru/pages/efhw16080-inverted-l-technical-overview),
[EFHW8040 product](https://shop.rf.guru/products/2024-efhw8040-4000).

| | EFHW16080, 160/80 m | EFHW8040, 80/40 m |
|---|---|---|
| Transformer (sourced) | 68:1 | 70:1 |
| Wire (sourced) | ~82 m, 2 mm | 41 m, 2 mm |
| Layout (sourced) | ~18–20 m vertical, rest horizontal, horizontal ≥ 15 m, feed ≥ 1 m | horizontal 10–15 m, feed ≥ 1 m (best 2–5 m) |
| Return (sourced) | coax shield as counterpoise, choke ~8 m from the feed | choke ~4 m from the feed |
| Modelled (representative) | user-selected 26.00 m mast, with the bend and horizontal wire 26.00 m above ground and the feed at 3.70 m. The 82 m radiator has a 22.30 m vertical (above the published ~18–20 m range) and a 59.70 m horizontal | feed 1 m, bend 13.5 m: 12.5 m vertical + 28.36 m horizontal (horizontal inside the published 10–15 m range) |
| Return wire (representative) | 8 m shield exterior, feed down to 0.5 m, 5 mm radius | 4 m shield exterior, feed down to 1 m, 5 mm radius |

The 68:1 and 70:1 values are impedance ratios, entered as the source's ideal *Balun n:1* (the ideal turns ratios,
about 8.25:1 and 8.37:1, are not what the solver takes). The choke is ideal (open end of the shield wire). Lower-
conductivity soil (εr 5, 1 mS/m), Sommerfeld ground; every wire is above the soil so the perfect-mirror fallback is not
triggered, which is why the optional ground stake is left out. Not modelled: XLPE insulation (thickness not published),
transformer loss and parasitics, choke impedance, sag and surroundings. The EFHW8040 uses 40.86 m total as a modelled
compromise: with the rest of the geometry fixed, the horizontal length alone does not align both SWR dips, so 28.36 m
minimises the larger SWR at the two band frequencies (2.45 at 3.65 MHz and 2.45 at 7.10 MHz; a 1 kHz scan places the
dips at 3.522 and 7.260 MHz, SWR 1.08 and 1.50). With the heights fixed for the user-selected EFHW16080 layout, the
50 Ω side SWR is 3.87 at 1.85 MHz and 1.47 at 3.65 MHz. RF.Guru advises fine-tuning on site.

In the earlier EFHW16080 height study, an engine grid search (feed 1–4 m, bend 10–16 m, 0.5 m then 0.1 m steps)
minimised the larger SWR at 1.85 and 3.65 MHz. The 3.7 m feed and 16 m bend gave SWRs of 4.43 and 1.87, with dips at
1.740 and 3.594 MHz. The bend reached the search cap and the 1.85 MHz SWR spanned only 4.43–4.53 across the grid,
indicating that the fixed length dominated the position of the 160 m dip over the heights studied.

The examples calculate both listed band frequencies by default (the strip under the readout shows SWR and
impedance at each), and open the Pattern tab in *Horizontal + vertical*: the H and V polarization components of
the same azimuth and elevation cuts, against one 0 dB reference (the total-field maximum).

Under the cuts, a table gives an angle summary per band: mean and peak V and H gain at low angles (5–30°, all azimuths),
mean and peak total gain at high angles (60–90°; a figure for how much goes up, not a propagation prediction, and called an
NVIS candidate only for frequencies inside the amateur bands 160, 80, 60, 40 and 30 m of the chosen band plan), and RDF toward the total-field maximum for two stated noise assumptions (whole visible sky with the published
4π convention, and 0–30° elevation only). Means are linear power weighted by solid angle. “Dominant” or “favoured” is
printed only for a difference of 3 dB or more. In the model, on the lower band of each example the high angles are
favoured (by 8.1 dB at 1.85 MHz and 7.4 dB at 3.65 MHz) and low-angle H exceeds V by 4.0 and 3.2 dB; on the upper band
neither holds (high minus low 0.4 and 0.8 dB, V minus H −2.2 and −0.7 dB). The vertical section does not make either
example V-dominant at low angles on this soil. Max gain and F/B keep their meaning (total-field maximum, and that maximum
against the opposite azimuth at the same elevation) and are now labelled as such.
These are model results, not measurements; no SWR, loss or gain figure from RF.Guru is reproduced.

## RF.Guru monoband EFHW inverted-Ls

Three presets in **Antennas → RF.Guru Monoband**, below EFOC30. Each is one of the two EFHW inverted-L presets above
with **only the horizontal wire shortened**, so that one band gets the widest SWR window the length alone can give.
They are model variants, not separate RF.Guru products, and every figure is simulated.

| Preset (menu label) | ID | From | Horizontal | Radiator | Opens at (dip) | SWR at the dip |
|---|---:|---|---:|---:|---:|---:|
| EFHW16080 monoband inverted-L, 160 m, 68:1 | 46 | EFHW16080, 59.70 m horizontal | 52.13 m | 74.43 m | 1.932 MHz | 1.32 |
| EFHW8040 monoband inverted-L, 80 m, 70:1 | 47 | EFHW8040, 28.36 m horizontal | 26.66 m | 39.16 m | 3.681 MHz | 1.08 |
| EFHW8040 monoband inverted-L, 40 m, 70:1 | 48 | EFHW8040, 28.36 m horizontal | 8.13 m | 20.63 m | 7.102 MHz | 1.06 |

Each preset opens at its own modelled SWR dip and lists only that one frequency, so the band strip shows one band.
The ideal 68:1 or 70:1 unun, the feed and bend heights, the inverted-L shape, the coax-shield return to the ideal
choke, the wire radii, copper and the soil (εr 5, 1 mS/m, Sommerfeld) are the parent's. Both dual-band parents keep
their IDs (25 and 26), names, lengths and bands.

**Band edges.** The objective uses the Belgian allocation edges from the
[BIPT Council decision of 24 May 2019](https://www.bipt.be/gebruikers/publicatie/besluit-van-24-mei-2019-betreffende-de-frequenties-vermogens-en-transmissiemodi-die-mogen-worden-gebruikt-door-de-radioamateurs)
(annex 2, class A table, read 2026-11-29): 1.81–2.00, 3.5–3.8 and 7.0–7.2 MHz. They equal the app's IARU Region 1
edges. These are allocation edges. The IARU Region 1 band plan's mode segments are recommendations inside the
allocation and play no part in the objective. Later amendments to the decision were not checked.

**Objective.** Maximise the widest contiguous part of the band with SWR 2 or less at 50 Ω. Among lengths within
1 kHz of that maximum, take the lowest worst in-band SWR, then the smallest change from the parent.

| | 160 m (ID 46) | 80 m (ID 47) | 40 m (ID 48) |
|---|---:|---:|---:|
| SWR ≤ 2 inside the band | 103.9 kHz, 1.8800–1.9839 MHz | 204.7 kHz, 3.5776–3.7823 MHz | 200.0 kHz, the whole band |
| SWR ≤ 2 window, not clipped to the band | the same | the same | 411.0 kHz, 6.8915–7.3025 MHz |
| SWR ≤ 3 inside the band | 158.1 kHz, 1.8419–2.0000 MHz | 289.2 kHz, 3.5108–3.8000 MHz | 200.0 kHz, the whole band |
| SWR ≤ 3 window, not clipped to the band | 179.9 kHz, 1.8419–2.0218 MHz | 336.8 kHz, 3.5108–3.8476 MHz | 673.8 kHz, 6.7521–7.4259 MHz |
| SWR at the lower / upper band edge | 4.11 / 2.38 | 3.19 / 2.24 | 1.42 / 1.41 |
| Worst SWR inside the band | 4.11 at 1.81 MHz | 3.19 at 3.5 MHz | 1.42 at 7.0 MHz |
| Dip | 1.9320 MHz, SWR 1.32 | 3.6806 MHz, SWR 1.08 | 7.1018 MHz, SWR 1.06 |
| Unchanged parent, SWR ≤ 2 inside the band | none (dip at 1.7477 MHz) | 119.5 kHz (dip at 3.5223 MHz) | 49.8 kHz (dip at 7.2597 MHz) |

The 160 and 80 m bands are wider than the SWR 2 window this antenna can give, so part of each band stays above 2.
On 160 m the window covers 1.880–1.984 MHz and leaves 1.81–1.84 MHz above SWR 3. On 80 m it covers
3.578–3.782 MHz and leaves 3.5 MHz at 3.19. The window width changes little with length (about 100–105 kHz on
160 m between 51.5 and 54.5 m, about 200–206 kHz on 80 m between 26.5 and 27.5 m), so a longer wire moves the window
down the band at a small cost in width: about 2.7 kHz per 10 cm on 160 m and 9.8 kHz per 10 cm on 80 m.

**40 m: fundamental half-wave against the harmonic-size wire.** The 40 m preset is a different operating mode from
the 80/40 m parent. The parent works 40 m on the second harmonic of its 41 m wire. The preset cuts the horizontal to
8.13 m, so the 20.63 m radiator is a fundamental half-wave (0.98 half-waves at the dip) and most of it is the 12.5 m
vertical. The harmonic-size wire was kept as a comparator under the same objective, limited to the supplied 41 m:
28.5 m horizontal gives 74.9 kHz of SWR 2 inside the band, 7.1251–7.2 MHz, with the dip above the band at 7.234 MHz
(SWR 1.49) and SWR 3.33 at 7.0 MHz. Only a wire longer than supplied brings the harmonic dip into the band: 29.25 m
horizontal (41.75 m) keeps the whole band at 1.95 or less. That case is a comparator and not a preset.

**Sensitivity of the winners** (same length, one thing changed):

| | 160 m | 80 m | 40 m |
|---|---|---|---|
| Segmentation ×2 / ×4: dip | 1.9313 / 1.9308 MHz | 3.6788 / 3.6775 MHz | 7.0973 / 7.0930 MHz |
| Segmentation ×2 / ×4: SWR ≤ 2 inside the band | 104.0 / 104.0 kHz | 204.6 / 204.3 kHz | whole band / whole band |
| Average soil (εr 13, 5 mS/m): dip, SWR ≤ 2 inside the band, worst | 1.9250 MHz (1.54), 81.7 kHz, 4.48 | 3.6575 MHz (1.24), 185.2 kHz, 3.05 | 7.0817 MHz (1.012), whole band, 1.47 |
| Good soil (εr 20, 30 mS/m): dip, SWR ≤ 2 inside the band, worst | 1.9226 MHz (1.75), 58.5 kHz, 4.96 | 3.6485 MHz (1.44), 154.4 kHz, 3.24 | 7.0648 MHz (1.005), whole band, 1.54 |

The soil moves the dip by 7 to 37 kHz and changes the 160 and 80 m window by up to half, far more than the 1 cm
length step resolves. The lengths are a starting point for trimming on site, not a guarantee. Not modelled: transformer
loss, bandwidth and parasitics, the choke's finite impedance, the coax beyond the choke, insulation, sag and
surroundings. The method, bounds, sampling limits and the full data are in
[validation/efhw-monoband](validation/efhw-monoband/README.md).

Saved share models, one per preset:
[160 m](tests/fixtures/efhw-monoband-160.share), [80 m](tests/fixtures/efhw-monoband-80.share),
[40 m](tests/fixtures/efhw-monoband-40.share).

## RF.Guru EFHW4020 and EFHW20 flat tops, 49:1

Two presets built by `rfGuruEfhw4020()` and `rfGuruEfhw20()` in [efhwgen.js](efhwgen.js), checked by
[tests/efhw4020.test.js](tests/efhw4020.test.js) and [tests/efhw20.test.js](tests/efhw20.test.js). Both are simulated
models, not published RF.Guru builds, and no figure is a measurement.

| Preset (menu label) | ID | Group | Radiator, height | Bands (opens at) | Simulated SWR there |
|---|---:|---|---|---|---|
| EFHW4020 flat top, 40/20 m, 49:1 | 49 | RF.Guru Dualband, last | 20.51 m at 15.9 m | 7.1 and 14.248 MHz (7.1) | 1.40 and 1.004 |
| EFHW20 flat top, 20 m, 49:1 | 50 | RF.Guru Monoband, last | 10.07 m at 15.9 m | 14.169 MHz | 1.216 |

**Confirmed:** 40/20 m (EFHW4020), a flat horizontal radiator fed at its end, an ideal lossless 49:1 unun, and every
point at most 16 m above ground. **Assumed** (labelled, adjustable): 1 mm copper radiator; return over 4 m of the coax
shield exterior, perpendicular and 30° down from the feedpoint to an ideal choke, (0,0,15.9) to (0,−3.4641,13.9),
5 mm radius; soil εr 5, 1 mS/m, Sommerfeld, as the earlier Belgian presets. No buried wire, ground stake,
compensation coil or capacitor.

**EFHW4020.** A coarse-to-fine sweep over length 18.5–22.5 m and height 4–16 m used the Belgian allocations from the
BIPT decision of 24 May 2019, 7.000–7.200 and 14.000–14.350 MHz. It ranked candidates on four rules in turn: the
weaker band's SWR ≤ 2 coverage, then the combined coverage, then the worst SWR over both allocations, then the lower
height. The result is 20.51 m at 15.9 m. It covers **both whole allocations** at SWR ≤ 2, with 1.11 / 1.80 at
7.0 / 7.2 MHz and 1.79 / 1.27 at 14.0 / 14.35 MHz. The unclipped SWR 2 windows are 536.9 kHz (6.7068–7.2437 MHz)
and 596.5 kHz (13.9522–14.5487 MHz).

The 20 m dip (14.2477 MHz) sits at 2.043 times the 40 m dip (6.9746 MHz, below the band), so length balances the
7.2 and 14.0 MHz edges. The preset opens at the 40 m allocation centre, 7.1 MHz, because the 40 m dip lies outside
the allocation, and uses the in-band 20 m dip, 14.248 MHz. The strict worst-SWR minimum sits on the 16 m cap (1.793
against 1.796), inside the tie. Both bands fit from about 12 m up. The return length is the most sensitive
assumption: a 2 m return loses 15 % of 40 m, and longer returns would lower the worst SWR by about 0.05 after
re-trimming. That would be an extra degree of freedom, so it was not added.

**EFHW20.** Derived from the EFHW4020 with **exactly half its radiator, 10.255 m**, as the baseline. Height, feed,
return, 49:1, wire and soil are the parent's and fixed. The baseline already covers the whole 20 m allocation at
SWR ≤ 2, but its dip is at 13.9135 MHz, below the band, and its worst SWR is 1.81. Trimming the radiator to **10.07 m**
(0.185 m shorter than half) keeps the whole band. It does not widen the coverage, which is already 100 %, but it
lowers the worst in-band SWR to 1.35 (1.34 / 1.35 at the edges) and puts the dip at 14.169 MHz, the preset's one
frequency. The unclipped SWR 2 window is 1059.9 kHz, 13.6500–14.7099 MHz.

Method, bounds, ties, dense and exact cross-checks, height, soil, segmentation and return sensitivity:
[validation/efhw4020](validation/efhw4020/README.md) and [validation/efhw20](validation/efhw20/README.md).
Saved share models: [EFHW4020](tests/fixtures/efhw4020.share), [EFHW20](tests/fixtures/efhw20.share).

## RF.Guru EFOC17 flat top

In MCP, use the canonical name `RF.Guru EFOC17 end-fed off-centre, 40/20/17/15/10 m, 4:1, flat top`. The preset
opens at 7.1 MHz in *Horizontal + vertical* and uses the supplied Sommerwire share geometry. The 16.8 m radiator
runs from (0, 0, 8) to (16.8, 0, 8) with a 1 mm radius and an 8 m feed and top. The 3.6 mm radius wire from
(0, 0, 8) to (0, −3.637, 5.9) represents about 4.2 m of coax shield exterior up to an ideal choke. Both wires use
copper over Sommerfeld ground with relative permittivity 5 and conductivity 0.001 S/m.

| Default band | Frequency (MHz) | Simulated SWR on the 50 Ω side of the ideal 4:1 unun |
|---|---:|---:|
| 40 m | 7.1 | 2.113 |
| 20 m | 14.175 | 2.435 |
| 17 m | 18.118 | 11.827 |
| 15 m | 21.225 | 2.232 |
| 10 m | 28.5 | 2.089 |

## RF.Guru EFOC17 sloper and inverted L

In **Antennas → RF.Guru Multiband**, the EFOC17 flat top is immediately followed by:

- **EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, sloper** (ID 40)
- **EFOC17 end-fed off-center, 40/20/15/10 m, 4:1, inverted L** (ID 41)

Both open at 7.1 MHz in Horizontal + vertical and calculate all seven frequencies in the table, including
30, 17 and 12 m. For MCP, prefix the menu label with `RF.Guru `. The former names `RF.Guru EFOC17 sloper`
and `RF.Guru EFOC17 inverted L` remain aliases.

The sloper runs from (0, 0, 4) to (12.042, 0, 16) for about 17 m of radiator. Its coax shield runs from the feed
to (0, −3.464, 2), about 4 m to the ideal choke. The inverted L rises 10 m from the 4 m feed and runs 8 m
horizontally at 14 m. Its coax shield runs from the feed to (0, −2.598, 2.5), about 3 m to the ideal choke.
Both models use copper, a 1 mm radiator radius, a 3.6 mm coax shield radius and an ideal 4:1 unun.
The Sommerfeld ground has relative permittivity 5 and conductivity 0.001 S/m.

| Default band | Frequency (MHz) | Sloper simulated SWR | Inverted L simulated SWR |
|---|---:|---:|---:|
| 40 m | 7.1 | 2.101 | 1.684 |
| 30 m | 10.125 | 30.061 | 75.244 |
| 20 m | 14.175 | 2.181 | 1.563 |
| 17 m | 18.118 | 12.545 | 10.533 |
| 15 m | 21.225 | 2.102 | 1.702 |
| 12 m | 24.94 | 10.928 | 8.140 |
| 10 m | 28.5 | 1.478 | 1.621 |

SWR is simulated on the 50 Ω side of the ideal unun. [Original sloper share](tests/fixtures/efoc17-sloper-original.share)
· [Original inverted L share](tests/fixtures/efoc17-inverted-l-original.share)

## RF.Guru EFOC8 flat top

In **Antennas → RF.Guru Dualband**, choose **EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top** (ID 36). MCP uses the full name
`RF.Guru EFOC8 end-fed off-centre, 20/10 m, 4:1, flat top`. The preset opens at 14.175 MHz in Horizontal + vertical
and calculates 14.175 and 28.5 MHz. The simulated 50 Ω SWRs are 1.65 and 2.74, respectively.

The geometry comes from the [supplied public share](tests/fixtures/efoc8-original.share). The 8.4 m horizontal radiator
runs from (0, 0, 8) to (8.4, 0, 8), with a 1 mm radius. The 3.6 mm radius coax shield runs about 2.1 m from the feedpoint
to (0, −1.819, 6.95), where it ends at an ideal choke. Feed and top height are both 8 m. The model uses copper,
an ideal 4:1 unun and Sommerfeld soil with relative permittivity 5 and conductivity 0.001 S/m.

The original link opens with all six saved frequencies (14.175, 18.118, 21.225, 24.94, 28.5 and 50.15 MHz).
Use the calculation frequency field for manual solves with either model.

## RF.Guru EFOC30 and EFOC1712 flat tops

- **RF.Guru Monoband** has **EFOC30 end-fed off-centre, 30 m, 4:1, flat top** (ID 43). It opens and solves at
  10.125 MHz. The 11.7 m horizontal radiator (`w1`) runs from (0, 0, 8) to (11.7, 0, 8). The coax shield
  return (`w2`) runs about 2.50 m from the feedpoint to the ideal choke at (0, −2.165, 6.75).
  [Original EFOC30 share](tests/fixtures/efoc30-original.share)
- **RF.Guru Dualband** has **EFOC1712 end-fed off-centre, 17/12 m, 4:1, flat top, 2.5 m stub** (ID 44). It opens
  at 18.118 MHz and also solves at 24.94 MHz. Its 6.75 m horizontal radiator (`w1` and `w3`) runs from (0, 0, 8)
  through (3, 0, 8) to (6.75, 0, 8). The 2.5 m vertical stub (`w4`) hangs from the junction 3 m from the
  feedpoint and ends at (3, 0, 5.5). The coax shield return (`w2`) runs about 1.20 m from the feedpoint to the
  ideal choke at (0, −1.039, 7.4). [Original EFOC1712 share](tests/fixtures/efoc1712-original.share)

Both show 8 m feed and top heights and keep the current polarization view. The supplied copper models use
an ideal 4:1 unun at `w1b` and Sommerfeld soil with relative permittivity 5 and conductivity 0.001 S/m.
The simulated SWRs on the 50 Ω side are 1.0352 at 10.125 MHz for EFOC30 and 1.0172 at 18.118 MHz and
1.2435 at 24.94 MHz for EFOC1712. MCP uses the menu labels with the `RF.Guru ` prefix.

## RF.Guru EFOC1712 sloper

In **Antennas → RF.Guru Dualband**, **EFOC1712 end-fed off-centre, 17/12 m, 4:1, sloper, 2.62 m stub**
(ID 45) sits immediately below the EFOC1712 flat top (ID 44). It opens at 18.118 MHz and also solves
24.94 MHz. The simulated SWRs on the 50 Ω side of the ideal 4:1 unun are 1.0871 and 1.1782, respectively.

| Wire | Endpoints (m) | Length (m) | Radius (mm) |
| --- | --- | ---: | ---: |
| Radiator from feed (`w1`) | (0, 0, 8) → (2.417, 0, 6.222) | 3.000529 | 1 |
| Shield return to ideal choke (`w2`) | (0, 0, 8) → (0, −1.039, 7.4) | 1.199800 | 3.6 |
| Radiator beyond stub (`w3`) | (2.417, 0, 6.222) → (5.437, 0, 4) | 3.749358 | 1 |
| Vertical stub (`w4`) | (2.417, 0, 6.222) → (2.417, 0, 3.602) | 2.62 | 1 |

The copper model has an 8 m feed and top, with 6.749887 m of radiator and 10.569687 m of total wire.
The source is at `w1b`. Sommerfeld soil uses relative permittivity 5 and conductivity 0.001 S/m.
The share leaves the polarization view unspecified, so picking the preset keeps the current view.
[Original EFOC1712 sloper share](tests/fixtures/efoc1712-sloper-original.share)

## RF.Guru 80 and 40 m centre-stub sloper

In **Antennas → RF.Guru Dualband**, choose **EFOC8040 sloper, 80/40 m, 4:1, centre stub** (preset ID 42).
MCP uses `RF.Guru EFOC8040 sloper, 80/40 m, 4:1, centre stub`. The preset opens at 3.6 MHz, solves 3.6 and
7.1 MHz, and keeps the current polarization view.

The [original share](tests/fixtures/efoc-centre-stub-sloper-original.share) models a 34.6 m sloping radiator,
a 2.5 m stub and about 5.4 m of coax shield return up to the ideal choke. Feed and top height are both 10 m.
Simulated SWR on the 50 Ω side of the ideal 4:1 unun is 1.46 at 3.6 MHz and 1.64 at 7.1 MHz.

## RF.Guru TermiLoop approximation

The original 8 m TermiLoop (preset ID 37) has been retired from the Antennas menu and MCP built-in lookup.
Its saved share still opens at **7.1 MHz** in **Horizontal + vertical** and calculates all eleven saved
band frequencies in the full app and in MCP when passed as a `share_link`.

The supplied model approximates the TermiLoop with five copper wires, including two 13.4 m runs spaced
0.2 m apart at 8 m height. It uses an ideal 4:1 unun at `w1b`, a 500 Ω load at `w5c`, and Sommerfeld
ground with relative permittivity 5 and conductivity 0.001 S/m. The layout and termination placement are
model assumptions. The SWRs below are simulated at a 50 Ω reference impedance.
[Original public share URL](tests/fixtures/termiloop-original.share)

| Frequency (MHz) | 1.85 | 3.6 | 5.36 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 | 50.15 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SWR | 2.88 | 3.59 | 3.98 | 1.17 | 2.43 | 2.27 | 3.47 | 2.33 | 2.88 | 1.85 | 2.64 |

### TermiLoop approximations at 12 m

Choose **TermiLoop far end terminated, allband, flat top loop** under **Antennas → RF.Guru Multiband** (preset ID 38).
This model has two 13.4 m copper runs level at 12 m and a 500 Ω load at the far-end join (`w5c`).
[Far-end termination share URL](tests/fixtures/termiloop-12m.share)

Choose **TermiLoop cold side terminated, allband, flat top loop** in the same menu (preset ID 39).
This six-wire model has two 8.3 m copper runs level at 12 m, joined at the far end, with a 500 Ω load
on the cold side near the feed (`w4c`). [Feed-end termination share URL](tests/fixtures/termiloop-12m-feed-end.share)

For local MCP, prefix either menu label with `RF.Guru `. The former names `RF.Guru TermiLoop approximation, 12 m high`
and `RF.Guru TermiLoop approximation, 12 m high, feed-end termination` remain aliases.
Both presets are simulations of the supplied approximate geometry and termination placement. They open at **7.1 MHz** in
**Horizontal + vertical** and keep all eleven saved frequencies. Both use 0.2 m spacing between
the runs, an ideal 4:1 unun at `w1b`, and a modeled coax shield ending at (0, −6.928, 8) m.
The models use Sommerfeld ground with relative permittivity 5 and conductivity 0.001 S/m. The feed
and top heights both read **12.00 m** across the bands. The table gives simulated SWRs at 50 Ω.

| Termination / MHz | 1.85 | 3.6 | 5.36 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 | 50.15 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Far end | 2.882 | 3.593 | 3.978 | 1.078 | 2.419 | 2.196 | 3.506 | 2.338 | 2.869 | 1.900 | 2.621 |
| Feed end | 2.702 | 3.324 | 4.272 | 4.507 | 4.180 | 3.204 | 2.163 | 2.672 | 4.268 | 4.363 | 2.168 |

## RF.Guru EFOC29 example: provenance and assumptions

Built by `rfGuruEfoc29()` in [efhwgen.js](efhwgen.js); checked by `node --test tests/` ([tests/efoc29.test.js](tests/efoc29.test.js)).
Sources (RF.Guru, retrieved 2026-11-27): [EFOC29 product page](https://shop.rf.guru/products/efoc29),
[EFOC29 installation guide](https://shop.rf.guru/pages/efoc29-antenna-installation-guide). The separate, non-RF.Guru
*EFOC29 end-fed, flat top at 8 m* example was removed from the **Antennas** menu on 2026-11-28 (share links
and `.maa` files made from it carry their own model and still open).

Modelled geometry (literal endpoints, as the wire editor shows them): wire 1 (0, 0, 8) → (29.7, 0, 8), radius 1 mm,
segments −1; wire 2 (0, 0, 8) → (0, −10.3923, 2), radius 3.6 mm, segments −1; source at the start of wire 1 through the
ideal 4:1. The **29.7 m** radiator is the modelled length; the **29 m** in the table is RF.Guru's nominal product figure.

| | Sourced | Modelled |
|---|---|---|
| Radiator | 29 m starting dimension (nominal), supplied longer for fold-back tuning | 29.7 m straight (modelled length), not trimmed to a measurement, 1 mm radius (assumed; gauge not published) |
| Transformer | integrated 4:1 unun | ideal lossless 4:1 (*Balun n:1* = 4) |
| Layout | flat top, feedpoint about 7–18 m; 7–8 m reference installation | flat top at 8 m (assumed) |
| Return path | coax-counterpoise version: about the first 12 m of coax exterior, ended by the first choke at about 12 m | about 12 m (11.99999 m) shield exterior, straight, ending at (0, −10.3923, 2), perpendicular to the radiator, from 8 m down to 2 m at the choke (route assumed), 3.6 mm radius (assumed) |
| Choke | six turns through the supplied ferrite core | ideal boundary: open end of the shield wire, no coax beyond it |
| Ground | — | Sommerfeld, lower-conductivity soil εr 5, 1 mS/m (assumed, as the EFHW examples) |

All four layouts calculate the same eight frequencies in order, from 80 m to 10 m. The **RF.Guru Multiband** menu
starts with inverted L, flat top, sloper and inverted U. The app and embed open the flat top at 3.6 MHz (80 m, the
guide's tuning target). The SWRs below use the 50 Ω side of the ideal 4:1 unun.

| Band | 80 m | 40 m | 30 m | 20 m | 17 m | 15 m | 12 m | 10 m |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Frequency (MHz) | 3.6 | 7.1 | 10.125 | 14.175 | 18.118 | 21.225 | 24.94 | 28.5 |
| Flat top SWR | 2.87 | 2.39 | 13.62 | 2.89 | 1.61 | 2.78 | 14.05 | 1.21 |
| Sloper SWR | 2.75 | 2.65 | 14.73 | 2.97 | 1.52 | 2.93 | 12.81 | 1.35 |
| Inverted U SWR | 3.44 | 2.12 | 32.83 | 1.85 | 1.11 | 6.38 | 2.88 | 1.48 |
| Inverted L SWR | 3.00 | 1.62 | 25.18 | 1.87 | 1.35 | 5.87 | 2.99 | 1.57 |

On 30 m the flat top presents about 1815 − j1280 Ω at the feedpoint, or 454 − j320 Ω on the 50 Ω side of the 4:1.
Doubling the segment density moves the flat-top SWRs by 3 % or less.
Existing share links keep their saved bands, calculation frequency and geometry.
(Before 2026-11-28 the preset used a 29 m radiator and a computed shield end, with SWRs 2.58, 2.86, 17.50, 3.13, 1.53, 5.88,
8.94 and 2.84; those figures are historical.) These are model figures for the stated assumptions. They are not
measurements and are not compared with RF.Guru's typical installed VSWR (below 2.5:1, below about 3:1 on 80 m), which
RF.Guru gives as a setup target for a tuned installation, not a guarantee. No length was trimmed to approach it. Not modelled: XLPE
insulation, transformer loss and parasitics, the choke's finite impedance, the station-side coax and second choke, other
coax routes (zig-zag, near the ground), the 13 m wire-counterpoise version, the inverted-L and inverted-U layouts (the sloper is a separate example, below),
sag and nearby objects. RF.Guru advises measuring the installed antenna and tuning it by folding back the surplus wire.
Like the EFHW examples, it opens the Pattern tab in *Horizontal + vertical*.

**RF.Guru EFOC29 sloper** (`rfGuruEfoc29.sloper()`, checked by [tests/efoc29-sloper.test.js](tests/efoc29-sloper.test.js))
runs from the 10 m feedpoint to a 4 m far end, (0, 0, 10) → (29.0, 0, 4), with a 1 mm radius. The 29.0 m X-run and
6 m drop give a physical radiator length of 29.61 m. The 12 m coax shield return runs from (0, 0, 10) to the ideal choke
boundary at (0, −8.944272, 2), with a 3.6 mm radius. It uses the flat top's 4:1, soil and *Horizontal + vertical* view.

**RF.Guru EFOC29 inverted U** (`rfGuruEfoc29.invertedU()`) uses the supplied Sommerwire share geometry.
The three 1 mm radius radiator wires run (0, 0, 6) → (0, 0, 12) → (16, 0, 12) → (16, 0, 5), for 6 + 16 + 7 = 29 m.
The 3.6 mm radius coax shield counterpoise runs (0, 0, 6) → (0, −12, 1), giving 13 m to the ideal choke boundary and
42 m across all four wires. The readout shows a 6 m feed at w1b and a 12 m top. The model uses an ideal 4:1 transformer,
copper, 50 Ω, Sommerfeld soil (εr 5, 1 mS/m) and automatic segmentation. It opens at 3.6 MHz in *Horizontal + vertical*.
Existing links open their saved geometry.

**RF.Guru EFOC29 inverted L** (`rfGuruEfoc29.feedEndL()`, checked by
[tests/efoc29-feed-end-l.test.js](tests/efoc29-feed-end-l.test.js)) models an 8 m vertical from the 4 m feedpoint,
(0, 0, 4) → (0, 0, 12), and a 21 m horizontal, (0, 0, 12) → (21, 0, 12), both with 1 mm radius. The modeled coax
shield counterpoise runs (0, 0, 4) → (0, −12.48, 1), with 3.3 mm radius and an ideal choke boundary 1 m up. The
Geometry box measures 12.84 m for the counterpoise, 29.00 m for the radiator and 41.84 m across all three wires.
The source at w1b uses the same ideal 4:1, real Sommerfeld soil (εr 5, 1 mS/m), copper, 50 Ω, *Horizontal + vertical*
view as the flat top. The readout shows a 4 m feed and 12 m top. Existing links for the retired far-end drop still open their saved models.

**10 m mast with a buried coax return: study, no preset.** A separate study,
[validation/efoc29-mast](validation/efoc29-mast/README.md), asks for the feed height that minimises the worst SWR across
eight study frequencies including 10.125 MHz, with a 29 m wire (the earlier nominal length, not the 29.7 m preset) rising from the feedpoint to a 10 m mast top and then running horizontally (an
assumed inverted-L), and the 12 m coax return running down the mast and then buried to the choke. Neither Sommerwire nor
NEC-2 can model a buried wire (both reject it), so the study sweeps explicitly labelled above-soil proxies and a truncated
bound instead. It finds no defensible buried optimum: 30 m decides the worst SWR (12.6–18.7 at the best feed height of
every proxy and soil), that best height sits on an edge of the searched 0.75–9 m range for every above-soil proxy and
flips between the two edges with the proxy height, and the truncated bound gives a different antenna altogether. No mast preset was added
for that reason.

## How it works

- **Wires**: thin-wire method of moments in the MININEC style: pulse currents at the nodes, constant charge per
  segment, reduced kernel, point matching, k − 1 unknowns at a k-wire junction, tapered segmentation as in
  MMANA-GAL.
- **Real ground**: the reflected field is split into a quasi-static image (the perfect mirror scaled by
  (εc − 1)/(εc + 1), integrated with the same reduced kernel as the wires) and a smooth remainder from the Sommerfeld half-space
  integrals, tabulated once per frequency and interpolated during the matrix fill: the same organisation as NEC-2,
  with the formulas derived independently and written without numerical cancellation.
- **Far field**: sum over all segments with Fresnel reflection; gain relative to input power, so wire, load and
  ground losses lower it.

The Help tab describes every model in detail, with references.

## Validation

Compared with nec2c (the C translation of the public-domain NEC-2), same geometry and comparable segmentation (NEC-2
feeds the centre of an odd segment, Sommerwire a node between even ones), average ground (εr 13, 5 mS/m), Sommerfeld
ground in both. The gains are the peaks of one elevation cut:

| Case | nec2c | Sommerwire |
|---|---|---|
| 20 m dipole at 0.3 m | 100.3 + j55.0 Ω, −5.77 dBi | 100.1 + j53.4 Ω, −5.78 dBi |
| 20 m dipole at 1 m | 63.9 + j8.5 Ω, −0.76 dBi | 63.7 + j7.0 Ω, −0.77 dBi |
| 20 m dipole at 10 m | 71.2 − j12.7 Ω, 7.06 dBi | 71.0 − j14.2 Ω, 7.06 dBi |
| Vertical dipole, bottom at 0.5 m | 89.6 − j2.9 Ω, 0.27 dBi | 89.3 − j4.6 Ω, 0.27 dBi |
| λ/4 vertical, 16 × 5 m radials at 5 cm, 7.1 MHz | 44.9 − j35.9 Ω, −1.21 dBi | 44.2 − j38.5 Ω, −1.18 dBi |

Resistance agrees within 1–3 %, gain within 0.1 dB; the reactance offset of 1–4 Ω is the usual difference between
MININEC- and NEC-style current expansions. On the DX Commander's small, crowded hub the codes differ more; a power
balance over perfect ground shows NEC-2 losing about 20 % of the input power there while Sommerwire conserves it,
which points to NEC-2 but does not prove either result. These are comparisons between programs, not measurements.
The decks, outputs and scripts are in [validation/nec2c](validation/nec2c).

## Limitations

Thin wires only; a wire touching the ground switches the impedance to the perfect mirror, and the gain is then
approximate (marked ≈, and limited so the pattern never holds more power than the feed supplies); no buried wires, layered
soil or ground wave; walls and other dielectrics apart from wire insulation are not modelled; baluns are ideal
transformers; at most 2500 unknowns. The
Help tab lists these and the open questions in full.

## Repository layout

```
index.html           the application, with engine.js, structgen.js, hexgen.js, efhwgen.js and help.html beside it
brand/               logo and icon (light, dark and auto-switching SVG)
tools/               make_logo.py, which generates the logo files
models/              example model files (.maa)
tests/               node --test regression tests (embedded presentation and band strip layout, RF.Guru presets and Antennas menu groups, feed and top height tiles, geometry box, and far-field and polarization results)
mcp/                 read-only MCP server (local stdio and hosted Streamable HTTP) over the same engine and model code, with its own node --test tests
deploy/cloudrun/     container checks, native Cloud Run deployment, smoke test and runbook for mcp.sommerwire.app
Dockerfile           the hosted MCP container image (.dockerignore keeps it to the runtime files)
validation/nec2c/    comparison with NEC-2: decks, outputs, scripts
validation/efoc29-mast/  EFOC29 on a 10 m mast with a buried return: feed-height study on above-soil proxies, with a nec2c check
validation/efhw-monoband/  monoband EFHW inverted-Ls for 160, 80 and 40 m: horizontal-length sweep for the widest in-band SWR 2 window
```

## Acknowledgements

Sommerwire was written from published methods; no code from MMANA-GAL, MININEC or NEC was used. It builds on the
work behind MININEC (Julian, Logan and Rockway), NEC-2 (Burke and Poggio), Sommerfeld's half-space solution, and
MMANA-GAL, whose `.maa` format it shares. The hexbeam example follows Steve Hunt G3TXQ's broadband design.

The RF.Guru EFHW inverted-L and EFOC29 examples were modelled and contributed by [ON6URE](https://on6ure.be) Joeri Van Dooren
([RF.Guru](https://shop.rf.guru)) from RF.Guru's
published dimensions; see [provenance and assumptions](#rfguru-efhw-inverted-l-examples-provenance-and-assumptions) and
[the EFOC29 example](#rfguru-efoc29-example-provenance-and-assumptions).

## Licence

Original RF.Guru fork contributions are offered under [Apache-2.0](LICENSES/Apache-2.0.txt). Upstream material remains under the [Unlicense](LICENSES/Unlicense.txt). This includes upstream code merged after the fork. In mixed files each license applies to its respective portions. Earlier Unlicense grants for published fork contributions remain available. Third-party material retains its applicable terms. See [LICENSE](LICENSE).
