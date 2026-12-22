# HippocampalGridTheta: NeuroAI Hackathon Submission Pack

## Summary

HippocampalGridTheta is an offline-first computational neuroscience studio that runs entirely in the browser. It simulates medial entorhinal cortex grid cells using oscillatory interference between dendritic vector-controlled oscillators (VCOs), reproduces theta phase precession, and demonstrates path integration drift and border-cell landmark reset. The project has zero runtime dependencies, zero network requests, no build step, and works offline as an installable PWA via a service worker.

## Links

- Live app: https://aariv.xyz/hippocampalgridtheta/
- Source repository: https://github.com/draarivpatel-ui/hippocampalgridtheta

## Verified test results

All counts below were produced by running the listed commands on this exact repository.

| Check | Command | Result |
| --- | --- | --- |
| Unit and integration tests | npm test | 15 tests, 15 passed, 0 failed |
| Assertions | npm test | 168 assertions (suite prints EXACT_ASSERTION_COUNT 168) |
| Hygiene checks | npm run check | HYGIENE_CHECKS_PASSED 69, 0 failed |
| Syntax validation | node --check on all 6 JS and MJS files | all valid |

The suite covers dendrite geometry (60 degree axes with zero-sum propagation vectors), exact hexagonal lattice spacing, VCO phase integration checked against analytical displacement, Sargolini gridness scoring, drift degradation and landmark reset recovery, theta phase precession slope, deterministic seeded simulation, multi-module phase decoding, strict input validation, workspace serialization round trips, CSV spreadsheet-injection escaping, and offline artifact hygiene (no network URL literals and no Unicode dash characters in application files).

## Verified simulation metrics

All metrics on this page were measured with Node.js v26.8.1, the same runtime that executes npm test. JavaScript engines can differ by 1 ulp in some Math functions, and this simulation integrates 24,000 nonlinear timesteps that amplify those differences, so the live browser app can display different values for the same preset and seed.

Canonical preset (canonical-mec-module-1): 120 s session, 2.4 m x 2.4 m arena, 0.8 m grid spacing, 8 Hz theta.

| Metric | Value |
| --- | --- |
| Sargolini gridness score | 0.9412 |
| 60 degree autocorrelation (r60) | 0.8829 |
| Theoretical gridness | 1.0076 |
| Theta phase precession slope | -5.2888 rad/m |
| Circular-linear correlation | 0.7438 |
| Field traversals analyzed | 28 |
| Spikes simulated | 452 |
| Multi-module decoding error | below 1e-15 m |
| Engine runtime per session | about 99 ms in local testing |

## Drift and landmark reset experiment

Comparing the noisy-dead-reckoning-drift preset against the border-cell-landmark-reset preset (identical velocity noise of 0.16 m per root-second):

| Metric | Noisy drift | Landmark reset |
| --- | --- | --- |
| Gridness score | -0.5859 | 0.8040 |
| Path integration final error | 4.546 m | 0.072 m |
| Border resets applied | 0 | 25 |

Landmark reset recovers 1.39 gridness points and reduces final path integration error by about 98 percent.

## Presets

Six curated presets ship with the studio: Canonical MEC Module 1, Ventral Large-Scale Grid Module, Theta Phase Precession Linear Track, Noisy Dead-Reckoning Drift, Border-Cell Landmark Reset, and Multi-Module Spatial Decoding.

## How to run

- Tests: npm test
- Hygiene checks: npm run check
- App: open index.html directly, or serve the folder with any static file server. No install or build step is required.

## Gallery images

All gallery images are 1500x1000 PNG screenshots captured from the running app.

- hippocampal_1_overview.png: studio overview with simulation controls, metric strip, and open-field arena rate map
- hippocampal_2_gridness.png: spatial autocorrelogram showing hexagonal lattice structure with the gridness readout
- hippocampal_3_theta.png: VCO theta membrane potential with spike ticks and the phase precession scatter on the linear track preset

## AI-assisted development disclosure

This project was developed with AI assistance. AI coding agents helped draft and refine the simulation engine, test suite, and browser interface under the author's direction, and the author reviewed all code before submission. Every test count and metric in this document was verified by running the commands listed above on this exact repository; no values are estimated, projected, or copied from other projects.
