# Offline Touchstone V10 benchmark

Joeri replayed the historical Touchstone export checks for four model/frequency pairs. Node v26.14.0 and v26.12.0 produced identical network files and JSON sidecars. The corrected benchmark (`sw-touchstone-k-policy/2`) met all 18 preregistered requirements. One of those requirements was to reproduce the archived N-SERIES failure. The earlier benchmark (`sw-touchstone-k-policy/1`) retains its **PARTIAL** verdict on V10. [Recorded results and SHA-256 digests](results.json)

## Why the positive control failed

A positive control asks whether the checker accepts a change small enough to allow. The test raised one value on a curve by half its rounding budget. For H-THR5-0.9 at 50 Ω, this raised the maximum from 0.0008999999999994095 to 0.0009000000000000274. The record still claimed the old maximum, so the checker correctly rejected it. The corrected test makes the same change, then derives the maximum and its position from the resulting values.

Only two of 235 control rows changed outcome, the Node and NumPy records for H-THR5-0.9. The checker accepted all 16 corrected controls (eight cases in Node v26.14.0 and NumPy), detected all 207 deliberate corruptions, and accepted all nine altered-input records compared with their own references. Three further rows were report-only.

## Why N-SERIES still misses the historical limit

The diagnostic measures reciprocity by taking half the spectral norm of the difference between the scattering matrix and its transpose, then taking the maximum over the frozen reference resistances. The archived K-POLICY check compares the Node and NumPy maxima with each other. Their relative difference was **1.0375491200401321e-06**, above the **1e-6** limit in all three round trips. Each run exited with this single failure.

The independent reference starts from the exact fractions represented by the binary inputs. At 1,000,000 Ω it gives a maximum of **4.999949990027322e-07** at report precision. The absolute errors in the Node and NumPy maxima were **3.1534792e-13** and **8.3411815e-13**, respectively. Both fit the prespecified absolute rounding bound of **8.16704e-11**. A small absolute difference between two estimates of a value near 5e-7 can still exceed the relative limit. The benchmark records both results and retains the historical failure.

## What ran

The offline run used historical commit `5e98a1811da80b7d3444e7e26098f8d30906dc14` with the verified archived S2 and Touchstone policy patches. A second reconstruction matched the first. The plan and criteria were frozen before the target runs. The rerun was not blind because a predecessor check had already indicated the likely positive-control results. Both Node versions passed all 29 original Node gates. The historical round trip ran once on each version and a second time on v26.14.0.

The reference covered 31 diagnostic cases, six model records and three altered-input cases (23,638 evaluation points). Independent recomputation reproduced the reference and the V10 control outputs byte for byte. Of 54 files compared with the archive per historical run, 50 matched byte for byte. The only permitted differences were start and end times, millisecond timings and their copies, a temporary folder name, and the corresponding checksum entries.

| Model | Ports | Frequencies (MHz) | 50 Ω primary records | 75 Ω companion records |
|---|---:|---|---:|---:|
| M2-A | 2 | 14.175, 15 | 2 | 2 (same frequencies) |
| P5-A | 5 | 10.1, 14.175 | 2 | — |

Each export file contains both frequencies for its model and reference resistance. The six digests cover three Touchstone files and their three sidecars, including the M2-A companions. All six matched across both runtimes, the repeat, the predecessor and the policy archive. Checks covered recalculation from raw data, port order, waves, sign, provenance, warnings and limits. Scikit-rf 2.2.0 read all three network files on outputs from each Node version. The wave check provided independent sign evidence. The load-law check reused the reference program’s sign convention.

## Scope of the evidence

The correction applies to the test harness. The historical solver, exporter, thresholds and four-pair admission list stayed fixed. The benchmark made no decision on the D2 warning-versus-refusal policy or the historical comparison limit. It added no geometry, frequency or port count and used no antenna or field measurements. [S2 multiport validation](../multiport/README.md)

The JSON is a compact extract of the frozen verdict, reference, numerical checks and byte comparisons. It identifies the source records and their provenance. The full runner, raw inputs and outputs, logs and export samples remain in the offline archive. The verdict applies to this benchmark alone.
