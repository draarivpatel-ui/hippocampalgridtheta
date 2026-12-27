# HippocampalGridTheta

This browser simulation explores grid-cell oscillatory interference, theta phase precession, and path-integration drift. It is for someone learning computational neuroscience who wants to generate a trajectory and spike train, inspect rate maps and autocorrelograms, and export JSON, CSV, or a Markdown lab sheet.

Try it at <https://aariv.xyz/hippocampalgridtheta/>

## Open locally

Open `index.html` in a browser. To try the service worker, run `python3 -m http.server 8000` from this folder and open the local address it prints. No package install is needed.

## Tests

Run `npm test` with Node.js for the 15 tests and `npm run check` for the file checks.

## What it does not do

It is a simplified mathematical model, not a recording of neurons or a validation of a scientific claim. The decoding routine uses ideal phase relationships, and the reset option applies continuous correction as well as border resets.

## How the maths works

`src/hippocampalgridtheta_engine.js` uses three directed wave vectors whose signed directions sum to zero. It multiplies `0.5 * (1 + cos(phase))` across the three relative phases for interference, integrates theta and displacement into VCO phases, and computes gridness as `min(r60, r120) - max(r30, r90, r150)`.

AI coding tools helped build this project.
