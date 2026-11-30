# Proposal: measured transformer and choke networks (deferred)

> **Status: a proposal. Nothing in this file is implemented, and nothing in it has been validated.** What exists
> today is load type 3, a measured one-port series impedance ([README.md](README.md)), the legacy ideal source
> ratio, and two-port circuit algebra outside the solver (`SWFeed.net` in [feednet.js](../../feednet.js)).

## What is deferred, and why

A feed transformer (balun, unun) or a common-mode choke is a multiport. Seen from the wires it has a differential
port on the feeder side, a differential port on the antenna side, and a common-mode path across it, and a real
device converts between the modes. Three things in the program must not be mistaken for it:

| What exists | What it is | What it is not |
|---|---|---|
| The source ratio (Balun n:1) | An ideal, lossless, frequency-independent impedance ratio at the source. | A transformer with loss, leakage, self-resonance or a common-mode path. |
| A load of type 1 or type 3 in the feed gap | A series impedance in that one gap. | A transformer: it transforms nothing. |
| A load of type 3 on a drawn feed-line shield wire | The series common-mode impedance of that one conductor at that point. | A mixed-mode choke: no differential-mode loss or delay, no conversion between modes, no capacitance to another conductor, no length. |

A solver element for the multiport is deferred because its physics could not be validated in this work:

1. **No measured multiport data exist in this repository**, and none was supplied. A model element with nothing to
   compare against would be an untested claim.
2. **The common-mode port has no settled reference.** A common-mode impedance is defined against the fixture it was
   measured in. Where that port attaches to a thin-wire model (a gap in the drawn shield wire, at which point of a
   device that has length) and how the fixture is removed are open.
3. **Mode conversion needs one phase reference for all ports**, so a four-port single-ended measurement and a stated
   conversion to mixed-mode parameters. That convention is not fixed here.
4. **A port wire is not free.** In an exploration during this work (not pinned by a test, so not a result), the
   solver's existing line element connected through short port wires differed from pure two-port algebra by a few
   hundredths of a percent to a few percent, because each port wire adds its own admittance. A measured network
   attached the same way would carry that error into what is called measured.

## Three cases, from smallest to largest

**A. A measured two-port between the generator and a feed gap** (replaces the ideal ratio). Port 1 is the feeder,
not a wire; port 2 is the feed gap. Differential mode only. The solver already reduces line elements to a small
network on its gap ports, `(Y_antenna + Y_lines)·V = J`; a two-port stamp with one port that is not on a wire fits
there. For the feed impedance this is the same as moving the model through the two-port afterwards, which the field
tool already does (`SWFeed.net.embed`). In the solver it would also account for the network's loss in the power
budget. It is the smallest next step, and it is **not** a transformer model in the sense of the table above: the
common-mode path stays whatever the model draws.

**B. A common-mode impedance on a drawn conductor.** Available now as load type 3 on that wire, with the limits in
the table above.

**C. A mixed-mode three-port**: differential in (feeder), differential out (feed gap), common mode (a gap in the
drawn feed-line conductor at the device). This is what a real choke or current balun is. It needs items 2 to 4
above settled.

## Proposed model field

An optional top-level `networks` list. A model without it is unchanged, byte for byte, in links and files.

```json
{ "networks": [ {
    "ports": [ { "at": "feeder", "z0": 50 },
               { "at": "w1b",    "z0": 50, "plane": "antenna terminals of the device" },
               { "at": "w2b",    "z0": 50, "mode": "common", "plane": "…" } ],
    "s": [ [7.0, [re, im, re, im, …]], … ],
    "note": "part, fixture, calibration, date"
} ] }
```

| | Proposed rule |
|---|---|
| Units | Frequency in MHz. S parameters, complex, against a real reference resistance stated per port. e^{jωt}. |
| Data order | Row-major: S11, S12, …, S1n, S21, … (the Touchstone two-port file order S11 S21 S12 S22 is converted on import, as `SWFeed.net.fromTouchstone` does). |
| Ports | `"feeder"` (the generator side, one per network) or a wire position. A wire port is the gap at that position. |
| Port orientation | For a wire port: the voltage is the potential of the end-2 side of the gap minus the end-1 side, and the current is positive into the network at the end-2 side. A network that is turned round is another network; unlike load type 3 a multiport has an orientation, and the import must ask for it. |
| Reference plane | Per port, in words, kept with the data and shown as given. Everything between the calibration plane and the port must be removed before import. |
| Common mode | A port with `"mode": "common"` sits in a drawn conductor. Its current is the conductor current at that gap; its voltage is across that gap. No capacitance to ground or to other conductors is implied: what is not drawn is not modelled. |
| Interpolation | Straight lines on each complex S parameter between rows. The set of passive matrices is convex, so two passive rows stay passive in between. |
| Out of range | Refused, with the network, its range and the frequency named. Nothing is extrapolated. |
| Passivity | Every row: largest singular value of S at most 1. Otherwise refused; measured data are never repaired. Reciprocity is reported, not enforced. |
| Legacy | The ideal ratio stays. A source may have a ratio or a network at its gap, not both. |

Size is a real constraint. In this work a 1001-row one-port table took 13,600 characters of a share link (limit
32,000), and the hosted MCP accepts 48,000 JSON values per request. A three-port row is 19 numbers, so a few hundred
rows fit a link and about 2,000 fit a request. Larger data would have to travel as a separate file with the link stating
that it is incomplete, which must be explicit in the app and in the MCP result.

## What must be shown before any of it ships

1. **Identity** against linear algebra on the solver's own port admittances, as control 1 in [README.md](README.md):
   10⁻⁹.
2. **The ideal ratio reproduced** by the S matrix of an ideal transformer, to rounding.
3. **Power balance**: a lossless network adds no loss; a resistive pad dissipates exactly its analytic loss; accepted
   power equals radiated plus dissipated within the 0.2 % of control 3.
4. **Refusals**: non-passive rows, wrong port count, missing orientation, out-of-range frequency.
5. **A measured device in a measured antenna**, through the field workflow ([validation/field](../field/README.md)):
   the feed-line current on both sides of the choke on held-out data, within the declared measurement uncertainty.

Until item 5 exists, any result from such an element is a simulation that uses measured network data. It is not a
validated model of the hardware.
