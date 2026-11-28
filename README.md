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
  an EFHW-8010 end-fed half-wave for 80–10 m, RF.Guru EFHW16080 (160/80 m, 68:1) and EFHW8040 (80/40 m, 70:1) end-fed inverted-Ls, an RF.Guru EFOC29 (80–10 m, 4:1) flat top with its coax return section and the same EFOC29 as a sloper (10 m feed, 4 m far end), as an inverted L with the drop at the far end, as an inverted U and as an inverted L with the vertical at the feed end (4 m feed, 12 m top), the DX Commander vertical with 16 radials, and a dual-band 2 m/70 cm Yagi pair
  on a mast. In the **Antennas** menu, the RF.Guru presets sit in one **RF.Guru** group, shown without the leading brand; their model
  names (used by share links, `.maa` files and the MCP tools) and the menu's option values are unchanged.
- **Share link**: copies a link with the editable model in its `#` fragment (no server, no upload): opening it in any
  browser loads the same model and calculates it again; results are not stored in it. Anyone with the link can read the
  model. Links are validated and bounded before anything loads; models too large for a link go through **Save .maa**.
- A complete **Help** tab: how to use everything, the physics behind each model, sources, validation, limitations
  and open questions.

- **RF.Guru theme**: the only look of this edition, in the app and the standalone Help page: dark, RF.Guru gold
  actions and links, the Sommerwire mark in RF.Guru colours and a GitHub link in the header. There is no theme switch.
- **Opens on the RF.Guru EFOC29**: an ordinary visit loads and calculates the eight-band RF.Guru EFOC29 example, the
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
  unique. **Each side of a feed point, along the wire** is given only for a feed point inside a wire (`wNc`), when both
  sides run through unbranched wires to free ends; it is not given at a wire end where two or more wires meet (`wNb`,
  `wNe`), where either wire may model a feedline exterior, nor for a side that reaches the ground, branches or closes a
  loop, and the box says why. No wire is called a radiator, arm, return or element. **Feed points** are the sources and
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
- **Embeddable 3D view**: `?embed=1` shows the band pickers, the selected band's results and a turning 3D view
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
  [MCP setup section of Help](https://sommerwire.app/help.html#h-mcp) (`help.html#h-mcp`) in the Help tab. It explains
  how to add the local MCP server to Claude Code, Claude Desktop and OpenAI Codex, why claude.ai and ChatGPT on the web
  cannot use it, and what to do instead. It is hidden in `?embed=1` mode.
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

Add `?embed=1` to the address and Sommerwire shows a read-only presentation for another web page: a **Bands** label,
one row of compact band pickers (`80m`, `40m` …; the frequency is in each picker's tooltip and accessible name, for
example "80 m, 3.6 MHz") and the existing 3D view of the antenna with its currents and far field, turning slowly.
Choosing a picker calculates that frequency and updates the 3D view and the result row below the pickers. The row
shows the frequency, colour-coded SWR, impedance, F/B and RDF, as in the app's Bands strip. Drag to turn the view.
The mouse wheel and vertical swipes scroll the host page. A pointer over the view pauses the turning for a few seconds.
With *reduce motion* set in the visitor's system the view stands still.

The embed uses the **Internal tuner** SWR colours for all antennas, including shared models. SWR below 3:1 is green
and SWR at or above 3:1 is red. The full app starts with the same colour profile and lets you switch profiles.

Without a share link it opens the eight-band **RF.Guru EFOC29**, the same model as the app's default. This responsive
iframe fits a product page's side column (about 250 px wide and up; all eight pickers fit at 250 px):

```html
<iframe src="https://sommerwire.app/?embed=1"
        title="RF.Guru EFOC29 antenna in 3D, Sommerwire" loading="lazy"
        style="display:block;width:100%;aspect-ratio:1/1;min-height:280px;border:0"></iframe>
```

The frame fills the column, with the 3D view taking the space below the bands. Use an `aspect-ratio` of `4/5` for a
taller view. In narrow frames the result can wrap and the pickers can scroll sideways within their row.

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

`mcp/` holds a local, read-only [Model Context Protocol](https://modelcontextprotocol.io) server, so an MCP client
such as Claude Code or Claude Desktop can use Sommerwire as a tool. It runs over stdio on your own computer with the
same engine and model code as the page, and offers four tools: `validate_model`, `solve`, `share_link` (a
`https://sommerwire.app/#sw=…` link, made locally) and `export_maa` (the `.maa` text, with what the format loses). It
writes no files, opens no network connections and needs no account; `solve` labels its figures as simulation, not
measurement, with the model's assumptions and every solver warning. The app itself is unchanged and still has no
dependencies. Install, client configuration, limits and a worked example: [mcp/README.md](mcp/README.md).

```bash
cd mcp && npm ci && npm test
claude mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js   # Claude Code
codex mcp add sommerwire -- node /path/to/sommerwire/mcp/src/server.js    # OpenAI Codex
```

Which agents can use it (the same text, for people rather than developers, is in
[Help: Add MCP to your AI agent](https://sommerwire.app/help.html#h-mcp)):

| agent | |
|---|---|
| Claude Code, Claude Desktop | yes: they start local stdio servers (`claude mcp add`, or `mcpServers` in `.mcp.json` / `claude_desktop_config.json`) |
| OpenAI Codex CLI and IDE extension | yes: `codex mcp add`, or `[mcp_servers.sommerwire]` with `command`/`args` in `~/.codex/config.toml` |
| claude.ai (web, mobile) | no: custom connectors need a remote MCP server reachable from Anthropic's cloud over public HTTPS, and Claude Desktop's local servers are not available there |
| ChatGPT (web) | no: custom MCP connections need a public HTTPS endpoint (streamable HTTP) or OpenAI's Secure MCP Tunnel, and ChatGPT does not connect to `localhost`. Use Codex locally, or bring the figures and generated links into a chat |

There is no hosted Sommerwire MCP service, and `sommerwire.app` itself is not an MCP endpoint. Sources, checked
2026-11-28: [Claude Code MCP](https://code.claude.com/docs/en/mcp),
[connect local servers (Claude Desktop)](https://modelcontextprotocol.io/docs/develop/connect-local-servers),
[claude.ai custom connectors](https://support.claude.com/en/articles/11175166-getting-started-with-custom-connectors-using-remote-mcp),
[Codex MCP](https://developers.openai.com/codex/mcp),
[ChatGPT: connect a plugin](https://developers.openai.com/apps-sdk/deploy/connect-chatgpt),
[ChatGPT Help: MCP](https://help.openai.com/en/articles/12584461).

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
| Modelled (representative) | feed 3.7 m, bend 16 m (mast cap): 12.3 m vertical + 69.7 m horizontal (custom vertical length below the published ~18–20 m range) | feed 1 m, bend 13.5 m: 12.5 m vertical + 28.36 m horizontal (horizontal inside the published 10–15 m range) |
| Return wire (representative) | 8 m shield exterior, feed down to 0.5 m, 5 mm radius | 4 m shield exterior, feed down to 1 m, 5 mm radius |

The 68:1 and 70:1 values are impedance ratios, entered as the source's ideal *Balun n:1* (the ideal turns ratios,
about 8.25:1 and 8.37:1, are not what the solver takes). The choke is ideal (open end of the shield wire). Lower-
conductivity soil (εr 5, 1 mS/m), Sommerfeld ground; every wire is above the soil so the perfect-mirror fallback is not
triggered, which is why the optional ground stake is left out. Not modelled: XLPE insulation (thickness not published),
transformer loss and parasitics, choke impedance, sag and surroundings. The EFHW8040 uses 40.86 m total as a modelled
compromise: with the rest of the geometry fixed, the horizontal length alone does not align both SWR dips, so 28.36 m
minimises the larger SWR at the two band frequencies (2.45 at 3.65 MHz and 2.45 at 7.10 MHz; a 1 kHz scan places the
dips at 3.522 and 7.260 MHz, SWR 1.08 and 1.50). The EFHW16080 keeps the full 82 m; its feed and bend heights come from an
engine grid search (feed 1–4 m, bend 10–16 m, 0.5 m then 0.1 m steps) for the lowest larger SWR at 1.85 and 3.65 MHz:
4.43 and 1.87 (dips at 1.740 and 3.594 MHz). The bend lands on the 16 m cap, and the 1.85 MHz SWR only spans 4.43–4.53
over the whole searched range: the fixed length, not the heights, keeps the 160 m dip below the band. RF.Guru advises
fine-tuning on site. The examples calculate both listed band frequencies by default (the strip under the readout shows SWR and
impedance at each), and open the Pattern tab in *Horizontal + vertical*: the H and V polarization components of
the same azimuth and elevation cuts, against one 0 dB reference (the total-field maximum).

Under the cuts, a table gives an angle summary per band: mean and peak V and H gain at low angles (5–30°, all azimuths),
mean and peak total gain at high angles (60–90°; a figure for how much goes up, not a propagation prediction, and called an
NVIS candidate only for frequencies inside the amateur bands 160, 80, 60, 40 and 30 m of the chosen band plan), and RDF toward the total-field maximum for two stated noise assumptions (whole visible sky with the published
4π convention, and 0–30° elevation only). Means are linear power weighted by solid angle. “Dominant” or “favoured” is
printed only for a difference of 3 dB or more. In the model, on the lower band of each example the high angles are
favoured (by 9.0 dB at 1.85 MHz and 7.4 dB at 3.65 MHz) and low-angle H exceeds V by 3.7 and 3.2 dB; on the upper band
neither holds (high minus low 2.1 and 0.8 dB, V minus H −2.5 and −0.7 dB). The vertical section does not make either
example V-dominant at low angles on this soil. Max gain and F/B keep their meaning (total-field maximum, and that maximum
against the opposite azimuth at the same elevation) and are now labelled as such.
These are model results, not measurements; no SWR, loss or gain figure from RF.Guru is reproduced.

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

Default calculation frequencies, one per band 80–10 m: 3.6 MHz (80 m, the guide's tuning target), 7.1, 10.125, 14.175,
18.118, 21.225 and 24.94 MHz (Region 1 band centres) and 28.5 MHz (10 m, the lower part where the guide places the
resonance). 60 m is left out (RF.Guru says it needs a tuner); 30 and 15 m are included although they may need one. The
modelled SWR on the 50 Ω side is 2.87 (3.6 MHz), 2.39 (7.1), 13.62 (10.125), 2.89 (14.175), 1.61 (18.118), 2.78 (21.225),
14.05 (24.94) and 1.21 (28.5); on 30 m the 29.7 m wire is about one wavelength long and presents about 1815 − j1280 Ω at the
feedpoint, 454 − j320 Ω on the 50 Ω side of the 4:1, so 30 m (and 12 m, at 14.05) needs a tuner in this model. Doubling the segment density moves these by 3 % or less.
(Before 2026-11-28 the preset used a 29 m radiator and a computed shield end, with SWRs 2.58, 2.86, 17.50, 3.13, 1.53, 5.88,
8.94 and 2.84; those figures are historical.) These are model figures for the stated assumptions. They are not
measurements and are not compared with RF.Guru's typical installed VSWR (below 2.5:1, below about 3:1 on 80 m), which
RF.Guru gives as a setup target for a tuned installation, not a guarantee. No length was trimmed to approach it. Not modelled: XLPE
insulation, transformer loss and parasitics, the choke's finite impedance, the station-side coax and second choke, other
coax routes (zig-zag, near the ground), the 13 m wire-counterpoise version, the inverted-L and inverted-U layouts (the sloper is a separate example, below),
sag and nearby objects. RF.Guru advises measuring the installed antenna and tuning it by folding back the surplus wire.
Like the EFHW examples, it opens the Pattern tab in *Horizontal + vertical*.

**RF.Guru EFOC29 sloper** (`rfGuruEfoc29.sloper()`, checked by [tests/efoc29-sloper.test.js](tests/efoc29-sloper.test.js)): a
separate example after the flat top, which stays the default and the default embed. The same 29.7 m modelled radiator,
1 mm, slopes from the feedpoint at 10 m to 4 m at its far end: (0, 0, 10) → (29.087626, 0, 4), the horizontal
projection being √(29.7² − 6²). The return keeps the flat top's convention, as a **modelling assumption, not an
installation prescription**: 12 m of shield exterior perpendicular to the radiator (−Y) from the 10 m feedpoint down to
the ideal choke boundary at 2 m, (0, 0, 10) → (0, −8.944272, 2), 3.6 mm. Same 4:1, soil, *Horizontal + vertical* view
and eight bands. Modelled SWR: 2.80 (3.6 MHz), 2.60 (7.1), 14.20 (10.125), 3.01 (14.175), 1.60 (18.118), 2.67 (21.225),
13.67 (24.94) and 1.23 (28.5), all on Sommerfeld ground without fallback, within 3 % at doubled segment density; model
figures, not measurements.

**RF.Guru EFOC29 inverted L, far-end drop** (`rfGuruEfoc29.farEndL()`, checked by
[tests/efoc29-far-end-l.test.js](tests/efoc29-far-end-l.test.js)): a separate example after the sloper. RF.Guru's
[installation guide](https://shop.rf.guru/pages/efoc29-antenna-installation-guide) gives the inverted L as a 26–28 m
radiator, about 7–12 m vertical and 15–20 m horizontal, with the bottom roughly 3–5 m up. The model takes one explicit
point in that range, as a **model assumption, not optimized and not measured installation guidance**: feedpoint and
horizontal wire at 10 m, 20 m horizontal (0, 0, 10) → (20, 0, 10), then the 7 m vertical **at the far end**, not the
feed end, down to (20, 0, 3): 27 m of 1 mm wire. The return is the sloper's 12 m shield, (0, 0, 10) → (0, −8.944272, 2),
3.6 mm. The source (w1b) sits at the feedpoint where the radiator meets the return, not at the bend. Same 4:1, soil,
*Horizontal + vertical* view and eight bands. Modelled SWR: 3.66 (3.6 MHz), 9.47 (7.1), 22.94 (10.125), 7.37 (14.175),
5.81 (18.118), 7.47 (21.225), 8.06 (24.94) and 8.08 (28.5). All are on Sommerfeld ground without fallback or warnings,
within 1 % at doubled segment density. These are model figures, not measurements, and the poor match on most bands is
what this untrimmed geometry gives. No length was tuned.

**RF.Guru EFOC29 inverted U** (`rfGuruEfoc29.invertedU()`, checked by
[tests/efoc29-inverted-u.test.js](tests/efoc29-inverted-u.test.js)): a separate example after the far-end L. The guide
gives the inverted U as a 25–28 m radiator, about 6–10 m on each vertical side, 10–16 m across the top, with the
feedpoint about 5–7 m up. Explicit starting model, **not optimized and not measured installation guidance**: (0, 0, 6) →
(0, 0, 12) → (14, 0, 12) → (14, 0, 6), 6 + 14 + 6 = 26 m of 1 mm wire, fed at the bottom of the first leg (w1b). The
12 m shield return runs perpendicular to the span (−Y) from the 6 m feedpoint down to the ideal choke boundary at 2 m,
(0, 0, 6) → (0, −11.313708, 2), where 11.313708 = √(12² − 4²) to six decimals, 3.6 mm. Same 4:1, soil, view and eight
bands. Modelled SWR: 6.60 (3.6 MHz), 9.87 (7.1), 17.71 (10.125), 12.29 (14.175), 8.55 (18.118), 4.59 (21.225), 10.14
(24.94) and 3.41 (28.5). All are on Sommerfeld ground without fallback or warnings, within 1.1 % at doubled segment
density. These are model figures, not measurements.

**RF.Guru EFOC29 inverted L, feed-end vertical** (`rfGuruEfoc29.feedEndL()`, checked by
[tests/efoc29-feed-end-l.test.js](tests/efoc29-feed-end-l.test.js)): a separate example beside the far-end L and the
inverted U, replacing neither. Its geometry is a user-confirmed linked model, kept with its literal endpoints as **model
assumptions, not measurements**: the 8 m vertical rises **from the feedpoint**, (0, 0, 4) → (0, 0, 12), then the 21 m
horizontal runs (0, 0, 12) → (21, 0, 12), 29 m of 1 mm wire. The shield return is the linked one, (0, 0, 4) →
(0, −12.65, 1), 3.6 mm: about 13.0 m to an ideal choke boundary 1 m up, not the 12 m of the other presets. Fed at w1b, the
4 m feedpoint at the bottom of the vertical. Same 4:1, real Sommerfeld soil (εr 5, 1 mS/m), copper, 50 Ω,
*Horizontal + vertical* view and eight bands as the flat top; no loads, lines, objects, insulation or boom. Feed height
reads 4 m and Top height 12 m. Modelled SWR: 3.15 (3.6 MHz), 1.54 (7.1), 25.70 (10.125), 1.65 (14.175), 1.44 (18.118),
6.30 (21.225), 2.50 (24.94) and 1.37 (28.5). All are on Sommerfeld ground without fallback or warnings, within 2.5 % at
doubled segment density. These are model figures, not measurements. It is appended to the end of the examples list, so
every existing menu value stays the same; the menu still lists it last in the RF.Guru group.

**10 m mast with a buried coax return: study, no preset.** A separate study,
[validation/efoc29-mast](validation/efoc29-mast/README.md), asks for the feed height that minimises the worst SWR at these
eight frequencies with a 29 m wire (the earlier nominal length, not the 29.7 m preset) rising from the feedpoint to a 10 m mast top and then running horizontally (an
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
tests/               node --test regression tests (embedded presentation and band strip layout, RF.Guru EFHW and EFOC29 presets, the RF.Guru group in the Antennas menu, feed and top height tiles, geometry box, and far-field and polarization results)
mcp/                 local read-only MCP server (stdio) over the same engine and model code, with its own node --test tests
validation/nec2c/    comparison with NEC-2: decks, outputs, scripts
validation/efoc29-mast/  EFOC29 on a 10 m mast with a buried return: feed-height study on above-soil proxies, with a nec2c check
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
