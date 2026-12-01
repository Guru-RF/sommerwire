# DX Commander catalogue: sources, coverage and study

The **DX Commander** group in **Antennas…** follows RF.Guru Rigid Multiband Verticals and comes before the 160 m group. It lists six
presets rebuilt from the manufacturer's public guides (IDs 51–56). Koen's two original verticals (IDs 31 and 32)
remain available through saved links and by name in MCP. This folder records the sources page by page, the
coverage of the whole range, what was left out and why, and the study behind the figures in the README, Help and MCP
README. Every figure here is simulated by Sommerwire's solver for the stated assumptions. None is measured, and no
built antenna has been compared with the presets.

The manufacturer's site was not read live. The sources are public copies: web.archive.org captures (the timestamp is
part of each link) and manuals.plus mirrors, with DX Engineering's listings as a cross-check of the range. Only facts
are encoded: lengths, foldbacks, routing, hole positions, heights, radial counts and lengths, and the wire size.
`dxCommanderModel()` in [index.html](../../index.html) builds the geometry independently. No chart, drawing,
photograph, prose or PDF from the guides is reproduced.

## Sources

| Key | Document | Public copy | Used for |
|---|---|---|---|
| U130 | Unified Antenna Kit User Guide, April 2024, V1.30, 37 pages | [web.archive.org 20240812082805](https://web.archive.org/web/20240812082805/https://dxcommander.com/wp-content/uploads/2024-Unified-DX-COMMANDER-User-Guide130.pdf), mirror [manuals.plus](https://manuals.plus/m/496e722cb222b68314857d47383425844ec42a45338f5d4ed61d469431446de9) | 6, 4 and 2 m p. 7; cut chart p. 8; radials p. 10; plate hole layout and "they will affect each other" p. 13; tuning p. 15; Expedition pp. 16–17 (speed kit p. 17); Rapide pp. 18–19; Classic p. 20; Signature 9 pp. 21–24; Signature 12 pp. 25–29; Signature 18 pp. 30–32 |
| G131 | Guides page with the V1.31 update note | [web.archive.org 20250121085208](https://web.archive.org/web/20250121085208/https://dxcommander.com/guides/) | Signature 9 20 m foldover "should read 104 cm" (the V1.30 chart says 20 cm) |
| SPD | 2024 Expedition Build for 3 elements, V1.1, August 2023 | [web.archive.org 20240217011433](https://web.archive.org/web/20240217011433/https://dxcommander.com/wp-content/uploads/2024-Expedition-Build-for-3-elements.pdf) | pp. 2–4: the three cuts, 9.36 m up, a 2.29 m strapped return, the 10 m fold at 2.39 m |
| RAP | Rapide user guide V1.2, June 2021 | [web.archive.org 20220731192410](https://web.archive.org/web/20220731192410/https://www.m0mcx.co.uk/wp-content/uploads/DXC-Rapide-User-Guide.pdf) | pole p. 1; cut list p. 2; radials and the 30 m return p. 3; tuning centres p. 4 |
| NEB | DXC 18m eXtreme (Nebula) user guide V1.0, November 2020 | [web.archive.org 20220810094656](https://web.archive.org/web/20220810094656/https://www.m0mcx.co.uk/wp-content/uploads/Nebula-User-guide.pdf), mirror [manuals.plus](https://manuals.plus/m/bbdbe137460b00de52a1e722fae9128952111d68d982aeeb77a0d7020edfe7aa) | pole p. 2; radials p. 4; cut chart and tension allowance p. 5; alternatives p. 6; 80 m routing pp. 7 and 9 |
| CL2 | Classic 10m Antenna Kit User Guide V2.0, January 2022 | [web.archive.org 20230608191422](https://web.archive.org/web/20230608191422/https://www.m0mcx.co.uk/wp-content/uploads/10mABV-User-guide.pdf) | p. 8: 10 m as 2.45 m plus 5 cm (see the sensitivity) |
| S124 | Signature 12.4 Antenna Kit User Guide V1.2, April 2022 | [web.archive.org 20220805182324](https://web.archive.org/web/20220805182324/https://www.m0mcx.co.uk/wp-content/uploads/12.4m_sig_user_guide.pdf), mirror [manuals.plus](https://manuals.plus/m/ca8c4d730f1f70ead64d4dd1290dd097a00e8ad157f2db946e22e07ac7f4b734) | coil chart (why it is not modelled) |
| EX20 | 10m Expedition Kit User Guide V1.3, May 2020 | [web.archive.org 20220516182158](https://web.archive.org/web/20220516182158/https://www.m0mcx.co.uk/wp-content/uploads/10mExpedition-User-Guide.pdf) | earlier Expedition, superseded by U130 |
| U124, U11, U128 | Unified guide April 2023 (V1.24), October 2022 (V1.1), March 2024 (V1.28) | [20240105092956](https://web.archive.org/web/20240105092956/https://dxcommander.com/wp-content/uploads/2023-Unified-DX-COMMANDER-User-Guide124.pdf), [20240309173316](https://web.archive.org/web/20240309173316/https://dxcommander.com/wp-content/uploads/2022/10/2022_Unified_DX_COMMANDER_User_Guide_V01.pdf), mirror [manuals.plus](https://manuals.plus/m/1823428e948a6b861aac6cf34b97c0f1a6486e056dd49ac6bbd6c525886f4011) | superseded; cross-checks only |
| DX10 | DX10 antenna wire listing | [web.archive.org 20250423115146](https://web.archive.org/web/20250423115146/https://dxcommander.com/product/dx10-antenna-wire/) | 0.75 mm² (24 × 0.2 mm) under 0.65 mm of PVC, 2.44 mm nominal overall |
| KITS | Antenna-kits category and the product pages linked in the matrix | [web.archive.org 20250124100005](https://web.archive.org/web/20250124100005/https://dxcommander.com/product-category/products/antenna-kits/) | the range |
| VEN | POTA Venture Antenna Kit manual | [manuals.plus](https://manuals.plus/dx-commander/pota-venture-antenna-kit-manual) | coil (why it is not modelled) |
| DXE | DX Engineering DX Commander listings | [brand search](https://www.dxengineering.com/search/brand/dx-commander) and the part pages linked in the matrix | resale names, MK2 |

The manuals.plus mirrors titled "Expedition 16 …" are copies of the unified guide. "Expedition 16 & 17" is the page
range of the Expedition in its print table (U130 p. 1), not a product.

## Coverage of the range

| Product or configuration | What the sources give | Sources | In Sommerwire |
|---|---|---|---|
| Classic, 40 m kit | 9.2–9.3 m pole; six elements for 40–10 m, with 15 m from the 40 m element | U130 pp. 8, 13, 20; CL2 p. 8; [product](https://web.archive.org/web/20250423122324/https://dxcommander.com/product/classic-kit/) | **ID 51** |
| Classic 80 m kit, and 80 m on the Expedition | the Classic with 100 m more wire; 80 m replaces 30 m as a 19.5 m inverted L to the nearest tree (also suggested for the Expedition) | U130 pp. 17, 20; [product](https://web.archive.org/web/20250423111412/https://dxcommander.com/product/classic-80m-kit/) | Same hardware as ID 51. The inverted L is not modelled: its far end is wherever a tree is |
| DX ULTIMATE Classic | the Classic with two poles and four reels | [product](https://web.archive.org/web/20250423124226/https://dxcommander.com/product/dx-ultimate-classic-kit/) | Same as ID 51 |
| Signature 9 | 9.0–9.2 m free-standing pole; six elements; 40 m over the top and down opposite itself | U130 pp. 8, 13, 21–22; G131; [product](https://web.archive.org/web/20250121074712/https://dxcommander.com/product/signature-9-dx-commander-all-band-vertical/) | **ID 52** |
| Signature 9 calibration coils | if 15 m will not tune with 40 m: 6–8 close turns just above the top spreader, or 5 turns around the pole at the base of the 40 m element | U130 pp. 23–24 | Not modelled: optional adjustments on site, with no coil diameter |
| Signature 9 MK2 | "original Signature9 MK1 plates sets do not fit MK2 poles" | DXE [signature9-2](https://www.dxengineering.com/part/dx-commander/signature9-2/8653702), [signature-9](https://www.dxengineering.com/part/dx-commander/signature-9/7529933) | ID 52. The change is mechanical; no other cut chart or electrical change was found |
| Expedition, 2024 specification | six elements on the triangular plate; 40 m near the top and about 2 m back down | U130 pp. 8, 13, 16; EX20; [product](https://web.archive.org/web/20250215204217/https://dxcommander.com/product/dx-commander-expedition-kit/) | **ID 53** |
| Expedition speed build | three elements: 40/15, 20 and 10 m | SPD pp. 2–4; U130 p. 17 | **ID 54** |
| Rapide, 2021 guide | 6.6 m pole; 30 m over the top and down the other side | RAP pp. 1–3; U130 p. 13 | **ID 55** |
| Rapide, unified chart | 30 m as 6.99 m with a 6 cm fold; 20 m as 4.95 m with 20 cm | U130 p. 8 | Not modelled: no routing is given for 6.99 m on this pole |
| Rapide 40 m conversion | 13 or 14 turns wound on the pole about 24 cm up, then to the top and 60 or 130 cm back | U130 pp. 18–19 | Not modelled: the pole's diameter there is not given, so the inductance is unknown |
| Rapide PLUS | the Rapide with a ground post | U130 p. 19; [product](https://web.archive.org/web/20250215154253/https://dxcommander.com/product/rapide-plus-kit/) | Same as ID 55 |
| Nebula 18 m (Signature 18, eXtreme) | 17.3–18 m pole; six elements for 80–17 m; 80 m over the top and down the other side; 30 radials of 10 m | NEB pp. 2, 4, 5, 7, 9; U130 pp. 13, 30–32; [product](https://web.archive.org/web/20250423105251/https://dxcommander.com/product/nebula-18m-antenna-kit-dx-commander/) | **ID 56** |
| Nebula, unified chart | the same totals, with an 80 m "foldback loop" of 7.2 m and 6 cm folds on 20 and 17 m | U130 p. 8 | Not modelled: 22.23 − 7.2 m leaves 15.03 m to climb, short of the run to the top (17.2 m up, NEB p. 5) |
| Nebula 80 m for 11 and 10 m | 24.70 m, close-folded at the top | NEB p. 6; U130 p. 31 | Not modelled (an alternative 80 m) |
| Nebula 40/15 m alternative | 11.06 m, 9.2 m up and back down | NEB p. 6; U130 p. 32 | Not modelled (an alternative) |
| Signature 12.4 | 80 m loaded by about 100 turns wound on the pole about 8 m up (111 to 73 turns for 3.65 to 3.95 MHz); 30 m from the same element; 12 and 10 m as top-loaded 3/4 waves | S124; U130 pp. 8, 25–29; [product](https://web.archive.org/web/20250215210512/https://dxcommander.com/product/signature-12-4m-dx-commander-all-band-vertical-80m/) | Not modelled: the guides give turns only, not the pole's diameter at the coil, so the inductance is unknown |
| POTA Venture | 40 m element with a 10 or 11 turn coil on a supplied former | VEN; DXE [venture](https://www.dxengineering.com/part/dx-commander/venture/8563822) | Not modelled: the former's diameter is not given |
| 40 m 4-square economy kit | four 10 m poles and plates; no phasing lines or switch box | [product](https://web.archive.org/web/20250215202834/https://dxcommander.com/product/40m-4-square-complete-system-economy-kit/) | Not modelled: no element or phasing data |
| 40 m 3-element vertical array | three 10 m poles in a row or a triangle; elements of about 11.2 m wound loosely up the pole and folded 1.5–2 m back, each tuned alone (driven 7.255 MHz, director 7.395, reflector 7.035); the two parasitic elements shorted at their SO239 | [product](https://web.archive.org/web/20250215201144/https://dxcommander.com/product/40m-3-element-vertical-array/) | Not modelled: no element lengths, only resonances to tune to; no radial layout; the spacing is 8 m in one place and 8.75 m in another, and the tuning steps swap the director and reflector frequencies |
| 3-element triangular array, 7 m | experimenter's kit for a triangle or a row on any band from 30 m up, about 4 m apart on 20 m; no wire supplied | [product](https://web.archive.org/web/20250423122515/https://dxcommander.com/product/3-element-triangular-array-7m/) | Not modelled: no element or phasing data |
| DX Engineering resale names | CLASSIC, CLASSIC 2, CLASSIC 2 Plus 80m, Rapide, Rapide2, Rapide2-PLUS, EXPEDITION, Signature 12 and 18 | DXE [classic](https://www.dxengineering.com/part/dx-commander/classic/7529934), [classic2](https://www.dxengineering.com/part/dx-commander/classic2/7838122), [classic2-80](https://www.dxengineering.com/part/dx-commander/classic2-80/7838123), [rapide](https://www.dxengineering.com/part/dx-commander/rapide/7529936), [rapide2](https://www.dxengineering.com/part/dx-commander/rapide2/7710246), [rapide2-plus](https://www.dxengineering.com/part/dx-commander/rapide2-plus/8181673), [expedition](https://www.dxengineering.com/part/dx-commander/expedition/7529935), [signature-12](https://www.dxengineering.com/part/dx-commander/signature-12/7529937), [signature-18](https://www.dxengineering.com/part/dx-commander/signature-18/7529938) | The kits above. The listed changes are hardware (clamps, shock cord, end cap); no other cut chart was found |
| 6, 4 and 2 m | a "bonus" tune from the same elements, not guaranteed | U130 pp. 7, 20, 21; SPD | Not in the presets' band lists; any frequency can be calculated |
| Earlier guides | unified V1.1, V1.24 and V1.28; Expedition 2020 | U11, U124, U128, EX20 | Superseded by U130 and the V1.31 note |
| Sommerwire's first release | the DX Commander vertical fed against the ground, and with 16 radials of 5 m | Koen's built-ins | IDs 31 and 32 were originally grouped with the six catalogue presets. Saved links and MCP still load both models. |

## The six presets

The guide values: cut length (all the wire, foldback included) and foldback per element, with its plate hole as an
angle counterclockwise from +x (U130 p. 13). How the model routes the long element is under "Over the top". Bands are
in MHz; each preset opens on its first.

| ID | Preset | Elements: hole, cut, foldback | Over the top | Radials | Bands |
|---:|---|---|---|---|---|
| 51 | DX Commander Classic, 40–10 m | 12 m 0° 2.84 m, 6 cm · 40 m 60° 11.15 m · 17 m 120° 3.89 m, 6 cm · 10 m 180° 2.50 m, 6 cm · 30 m 240° 6.80 m, 6 cm · 20 m 300° 5.02 m, 20 cm | 40 m to the top at 9.2 m, then 1.93 m down opposite itself | 24 × 3 m | 7.1, 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 |
| 52 | DX Commander Signature 9, 40–10 m | 12 m 0° 2.83 m, 6 cm · 40 m 60° 11.55 m · 17 m 120° 3.86 m, 6 cm · 10 m 180° 2.50 m, 6 cm · 30 m 240° 7.47 m, 78 cm · 20 m 300° 5.78 m, 104 cm (G131) | 40 m to 9.2 m, then 2.33 m down opposite itself | 24 × 3 m | the same seven |
| 53 | DX Commander Expedition, 40–10 m | 12 m 30° 2.88 m, 6 cm · 40 m 90° 11.2 m · 10 m 150° 2.60 m, 6 cm · 20 m 210° 5.02 m, 20 cm · 30 m 270° 6.80 m, 6 cm · 17 m 330° 3.90 m, 6 cm | 40 m to 9.46 m, then 1.72 m down opposite itself | 24 × 3 m | the same seven |
| 54 | DX Commander Expedition speed build, 40/20/15/10 m | 40/15 m 90° 11.65 m, 2.29 m strapped back down · 20 m 210° 5.02 m, 6 cm · 10 m 330° 2.53 m, 14 cm (folded at 2.39 m) | none: the 40 m runs 9.36 m up and folds back | 24 × 3 m | 7.1, 14.175, 21.225, 28.5 |
| 55 | DX Commander Rapide, 30–10 m | 17 m 0° 3.85 m · 10 m 60° 2.50 m · 20 m 120° 4.95 m · 15 m 180° 3.29 m · 12 m 240° 2.81 m, each 6 cm · 30 m 300° 7.99 m | 30 m to the top at 6.6 m, then 1.37 m down the other side | 24 × 3 m | 10.125, 14.175, 18.118, 21.225, 24.94, 28.5 |
| 56 | DX Commander Nebula 18 m, 80–17 m | 30 m 0° 6.88 m, 6 cm · 60 m 60° 12.92 m, 6 cm · 20 m 120° 4.97 m, 11 cm · 80 m 180° 22.13 m · 17 m 240° 3.86 m, 5 cm · 40 m 300° 9.87 m, 6 cm | 80 m to the top at 17.3 m, 4.68 m down the other side, then a 10 cm end loop folded back up | 30 × 10 m | 3.6, 5.36, 7.1, 10.125, 14.175, 18.118, 21.225 |

The run across the pole top (twice the hole radius) is taken out of the return, so each element keeps the guide's
length. The Nebula guide's 80 m goes up 17.2 m, back 4.83 m and into a 10 cm loop (NEB p. 5).

Each foldback, and each return over the top, is a wire of its own beside the element: folded wire is not height. One
solve holds every element, foldback, return, the driven plate (six spokes and a rim, wires 1–12), the lead to the
radial hub (wire 13, with the source at its plate end) and the radials. The coupling between the elements is part of
that solve; nothing is added for it.

## Assumptions

| Item | In the presets | Basis |
|---|---|---|
| Hole circle | 60 mm radius; 75 mm on the Nebula | Not in any guide or listing. See the hole-circle sensitivity; Koen's original model uses about 120 mm |
| Feed | at the plate centre, on a 5 cm lead down to the radial hub | The SO239 sits off-centre on the plate (U130 p. 13) |
| Heights | driven plate 0.10 m, radial hub and radials 0.05 m above the soil | The solver cannot model wire in or on the soil, so the radials are raised |
| Fold spacing | 6 mm, centre to centre, between a foldback and its element | A taped fold of 2.44 mm wire is about 2.4 mm. The junction report flags pairs closer than 5 mm; at 6 mm the presets raise nothing. See the fold-spacing sensitivity |
| Wire | 0.57 mm conductor radius under 0.65 mm PVC, εr 3.5, tan δ 0.02 | The radius is half of the DX10's 2.44 mm nominal diameter less twice its 0.65 mm PVC. The PVC permittivity and loss are Sommerwire's defaults |
| Radials, 7–10 m kits | 24 of 3 m | The guides give about 3 m in bunches of four for the Expedition, Classic and Signature 9 (U130 p. 10) and six fork points with up to four radials each (RAP p. 3). The count is assumed, and so is the Rapide's length, from the general advice of 3–5 m (U130 p. 10) |
| Pole tops above the soil | 9.2 m (Classic, Signature 9), 9.46 m (Expedition), 6.6 m (Rapide), 17.3 m (Nebula) | The guides' pole lengths. The Expedition's "near the top" is taken as the speed build's 9.36 m above the plate |
| Return side | opposite the element, on the Classic and Expedition | The guides give the side for the Signature 9 (U130 pp. 21–22), Rapide (RAP p. 3) and Nebula (U130 p. 31), not for these two |
| Nebula 80 and 60 m | 22.13 m and 12.92 m | The guide cuts 10 cm more on each for tension loops added in the field (NEB p. 5) |
| Soil | εr 13, 5 mS/m, Sommerfeld | Not site data |
| Left out | coax, choke, SO239, pole, spreaders, guys | No source for any of them |

## Simulated results

From [results.json](results.json) (`study.js`). Feed impedance and 50 Ω SWR at the plate centre. "Radiated" is the
far-field share of the accepted power. The last two columns are for the MCP, below.

| Preset (ID) | MHz | Segments | Feed Z (Ω) | SWR | Radiated | Hosted guard, one frequency | Solve here |
|---|---:|---:|---|---:|---:|---|---:|
| DX Commander Classic, 40–10 m (51) | 7.1 | 361 | 53.0 − j19.0 | 1.45 | 20.4 % | fits | 3.9 s |
|  | 10.125 | 400 | 29.8 − j83.9 | 6.85 | 19.5 % | fits | 4.3 s |
|  | 14.175 | 470 | 22.5 − j88.1 | 9.46 | 18.1 % | fits | 5.1 s |
|  | 18.118 | 575 | 22.4 − j61.6 | 5.89 | 23.1 % | fits | 6.5 s |
|  | 21.225 | 613 | 52.8 + j63.3 | 3.21 | 49.4 % | fits | 7.1 s |
|  | 24.94 | 654 | 25.3 − j43.9 | 3.73 | 18.6 % | fits | 7.5 s |
|  | 28.5 | 718 | 35.3 − j15.8 | 1.66 | 25.4 % | fits | 8.3 s |
| DX Commander Signature 9, 40–10 m (52) | 7.1 | 375 | 58.3 + j0.9 | 1.17 | 20.4 % | fits | 4.0 s |
|  | 10.125 | 416 | 36.8 − j57.4 | 3.61 | 20.5 % | fits | 4.5 s |
|  | 14.175 | 487 | 48.5 − j14.2 | 1.34 | 21.7 % | fits | 5.3 s |
|  | 18.118 | 590 | 15.1 − j79.8 | 11.99 | 25.2 % | fits | 6.6 s |
|  | 21.225 | 631 | 108.4 + j164.5 | 7.48 | 37.1 % | fits | 7.1 s |
|  | 24.94 | 673 | 17.9 − j64.1 | 7.64 | 18.2 % | fits | 7.7 s |
|  | 28.5 | 737 | 33.5 − j17.0 | 1.77 | 31.7 % | fits | 8.5 s |
| DX Commander Expedition, 40–10 m (53) | 7.1 | 358 | 58.2 − j4.1 | 1.19 | 20.5 % | fits | 3.9 s |
|  | 10.125 | 399 | 29.2 − j85.4 | 7.14 | 19.4 % | fits | 4.3 s |
|  | 14.175 | 469 | 22.3 − j88.1 | 9.56 | 18.3 % | fits | 5.1 s |
|  | 18.118 | 576 | 25.0 − j53.3 | 4.55 | 24.2 % | fits | 6.4 s |
|  | 21.225 | 612 | 66.3 + j83.9 | 3.95 | 50.8 % | fits | 6.9 s |
|  | 24.94 | 656 | 61.6 + j35.8 | 1.94 | 26.0 % | fits | 7.5 s |
|  | 28.5 | 718 | 336.7 − j110.6 | 7.48 | 31.8 % | fits | 8.3 s |
| DX Commander Expedition speed build, 40/20/15/10 m (54) | 7.1 | 317 | 45.2 − j54.3 | 2.98 | 20.1 % | fits | 3.4 s |
|  | 14.175 | 410 | 41.4 − j21.9 | 1.67 | 23.2 % | fits | 4.4 s |
|  | 21.225 | 532 | 41.2 − j4.2 | 1.24 | 55.7 % | fits | 6.0 s |
|  | 28.5 | 622 | 22.2 − j21.9 | 2.76 | 33.3 % | fits | 7.0 s |
| DX Commander Rapide, 30–10 m (55) | 10.125 | 386 | 58.7 + j23.7 | 1.59 | 22.0 % | fits | 4.2 s |
|  | 14.175 | 448 | 34.0 − j41.5 | 2.81 | 22.8 % | fits | 4.8 s |
|  | 18.118 | 552 | 20.6 − j74.9 | 8.18 | 20.7 % | fits | 6.1 s |
|  | 21.225 | 589 | 14.4 − j93.5 | 15.85 | 17.0 % | fits | 6.5 s |
|  | 24.94 | 627 | 11.2 − j99.1 | 22.26 | 21.0 % | fits | 7.1 s |
|  | 28.5 | 689 | 20.8 − j3.5 | 2.42 | 39.6 % | fits | 7.9 s |
| DX Commander Nebula 18 m, 80–17 m (56) | 3.6 | 477 | 41.4 − j22.2 | 1.68 | 26.0 % | fits | 5.4 s |
|  | 5.36 | 581 | 30.5 − j59.9 | 4.38 | 24.4 % | fits | 6.7 s |
|  | 7.1 | 661 | 24.3 − j72.5 | 6.72 | 21.5 % | refused | 7.6 s |
|  | 10.125 | 813 | 13.7 − j62.3 | 9.50 | 44.3 % | refused | 9.9 s |
|  | 14.175 | 1018 | 19.4 − j97.9 | 12.77 | 25.5 % | refused | 13.0 s |
|  | 18.118 | 1244 | 47.2 − j182.4 | 16.03 | 28.8 % | refused | 16.7 s |
|  | 21.225 | 1391 | 50.4 − j99.4 | 5.74 | 43.1 % | refused | 19.7 s |

No solve raises a warning, the junction report is silent on every preset, and every energy account is passive with no
flag. The far field takes 17–56 % of the accepted power. Most of the rest is in the "ground+unresolved" remainder
(14–78 %), the soil's loss together with what the account cannot resolve over Sommerfeld ground.

Several bands show a high SWR with the guides' lengths as cut. The guides say to cut to the chart and then tune each
element on site, by its foldback or its length (U130 pp. 8 and 15), after every element is installed "since they will affect each other"
(p. 13). Nothing here is trimmed. Without measurements it is not known how much of each mismatch comes from the cut
chart, the assumptions above or the solver.

## Coupling between the elements (simulation)

The Classic at 14.175 MHz, from the same solve as the table: the feed impedance is 22.5 − j88.1 Ω with all six
elements. With the 20 m element alone, on the same plate, lead and radials, it is 37.4 − j32.2 Ω. The current at the
foot of each element, relative to the source current:

| Element | Wire | Current | Phase |
|---|---|---:|---:|
| 20 m | w34 | 2.258 | 173.1° |
| 30 m | w30 | 0.970 | −7.2° |
| 40 m | w18 | 0.596 | −10.6° |
| 17 m | w22 | 0.166 | −176.6° |
| 12 m | w14 | 0.059 | −169.6° |
| 10 m | w26 | 0.055 | −169.8° |

They sum to 0.97 of the source current in opposite phase: the lead carries the source current down to the hub, and
the plate's wires take the rest. The 20 m element carries 2.3 times the feed current. The 30 m and 40 m elements, off
their bands, carry 1.0 and 0.6 of it the other way. This current circulating between the elements is the coupling in
the one solve. It is a diagnostic of the simulation, not a measurement.

## Sensitivity

**Fold spacing** (centre to centre; the presets use 6 mm). It matters most where a long foldback runs beside its
element. Feed impedance in Ω, with the SWR:

| Preset (ID), MHz | 6 mm | 10 mm | 20 mm |
|---|---|---|---|
| Signature 9 (52), 14.175 (104 cm fold) | 48.5 − j14.2, 1.34 | 73.0 + j32.5, 1.91 | 123.9 + j101.6, 4.32 |
| Signature 9 (52), 21.225 | 108.4 + j164.5, 7.48 | 111.6 + j168.6, 7.64 | 117.0 + j175.1, 7.88 |
| Speed build (54), 7.1 (2.29 m return) | 45.2 − j54.3, 2.98 | 47.0 − j45.4, 2.48 | 49.8 − j31.7, 1.87 |
| Speed build (54), 21.225 | 41.2 − j4.2, 1.24 | 46.5 + j27.2, 1.75 | 57.9 + j75.6, 3.73 |

**Hole circle** (the radius at which the elements run; not in any guide). SWR:

| Preset (ID), MHz | 45 mm | 60 mm | 75 mm | 90 mm | 120 mm |
|---|---:|---:|---:|---:|---:|
| Classic (51), 14.175 | 9.30 | 9.46 | 8.42 | 7.90 | 6.88 |
| Classic (51), 28.5 | 1.45 | 1.66 | 1.63 | 1.51 | 1.25 |
| Signature 9 (52), 14.175 | 1.12 | 1.34 | 1.47 | 1.61 | 1.75 |
| Nebula (56), 3.6 | 2.29 | 1.93 | 1.68 | 1.50 | 1.24 |

The Classic's 20 m mismatch stays at every spacing tried, so this assumption does not explain it.

**Two guides, one Classic.** The Classic's 10 m element is 2.50 m in both guides, with a 5 cm foldback in CL2 and
6 cm in U130. Near 28.5 MHz the feed impedance changes steeply, so the 1 cm matters:

| 10 m foldback | 28.0 MHz | 28.5 MHz | 29.0 MHz | 28.5 MHz, half-length segments |
|---|---|---|---|---|
| 6 cm (U130, the preset) | 12.1 − j127.2, 31.17 | 35.3 − j15.8, 1.66 | 208.6 + j12.9, 4.19 | 37.4 − j12.5, 1.50 |
| 5 cm (CL2) | 11.1 − j112.3, 27.31 | 48.7 + j1.8, 1.05 | 234.7 − j10.7, 4.70 | 52.1 + j5.5, 1.12 |

## Hosted MCP

The hosted guard ([mcp/src/http-budget.js](../../mcp/src/http-budget.js)) is unchanged. All bands of a preset in one
call exceed its solve-work budget for every preset. One frequency per call fits for every band except the Nebula from
7.1 MHz up, which the service refuses before solving: "The model exceeds the hosted solve work budget. Try coarser
segmentation, include_bands: false, or local stdio."

The guard counts work, not time. The hosted instance has one vCPU and a 15 s deadline. Through the MCP worker on the
development machine, one frequency took 3.4–8.5 s for the bands the guard admits (the table above;
`hosted-timing.mjs`). No hosted run of these presets exists. The EFOC29's eight bands take 10.2 s here and more than
15 s hosted, so the hosted instance is at least 1.5 times slower. The 21–28.5 MHz solves of the six-element presets
may therefore reach the deadline, and the service then returns its time-budget error. Use local stdio (120 s by
default) for those bands, for all bands at once and for the Nebula above 5.36 MHz.

## Reproduce

From the repository root:

```
node validation/dx-commander/study.js            # results.json: every preset and band, coupling, sensitivities
node validation/dx-commander/study.js --share    # tests/fixtures/dx-commander-expedition-speed.share
npm --prefix mcp ci && node validation/dx-commander/hosted-timing.mjs   # hosted guard and solve times here
node --test tests/dx-commander.test.js           # catalogue, menu, geometry, the solves against results.json, docs, Chromium
npm --prefix mcp test                            # includes mcp/test/dx-commander.test.js
```

`study.js` solves the presets as the app builds them (index.html is loaded as the tests load it), in parallel
threads. The tests check every band of every preset against `results.json` and the coupling diagnostic. They also
check that the six presets and the links saved before this change, [ID 31](../../tests/fixtures/topology-dx-commander-grounded.share)
and [ID 32](../../tests/fixtures/dx-commander-16-radials.share), still open as before in the app and over MCP.

## Limits

- Simulated, not measured, and not compared with a built antenna. These are starting models with the guides' lengths
  as cut.
- The assumptions above are labelled, and the sensitivities show that the fold spacing and the hole circle move
  several results.
- The solver's thin-wire and Sommerfeld models apply: raised radials stand in for radials on the soil, and on small,
  crowded hubs Sommerwire and NEC-2 differ more than elsewhere (README, Validation).
- No coax is modelled, so common-mode current on the feed line is not included.
