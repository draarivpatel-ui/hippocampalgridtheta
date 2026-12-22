import test from 'node:test';
import strict from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const Engine = require('../src/hippocampalgridtheta_engine.js');
const projectRoot = dirname(dirname(fileURLToPath(import.meta.url)));

let assertionCount = 0;
const assert = new Proxy(strict, {
  apply(target, thisArg, args) {
    assertionCount += 1;
    return Reflect.apply(target, thisArg, args);
  },
  get(target, property) {
    const value = Reflect.get(target, property);
    if (typeof value !== 'function') return value;
    return function wrappedAssertion(...args) {
      assertionCount += 1;
      return Reflect.apply(value, target, args);
    };
  }
});

process.on('exit', () => {
  process.stdout.write('EXACT_ASSERTION_COUNT ' + assertionCount + '\n');
});

const canonicalParams = Engine.createParams('canonical-mec-module-1');
const canonicalSession = Engine.simulateSession(canonicalParams);
const driftSession = Engine.simulateSession('noisy-dead-reckoning-drift');
const resetSession = Engine.simulateSession('border-cell-landmark-reset');
const linearSession = Engine.simulateSession('theta-phase-precession-linear-track');

test('dendrite geometry uses 60 degree axes with zero-sum propagation vectors', () => {
  const geometry = Engine.getDendriteGeometry(canonicalParams);
  assert.equal(geometry.axisAngles.length, 3);
  assert.equal(geometry.directions.length, 3);
  const firstSeparation = (geometry.axisAngles[1] - geometry.axisAngles[0]) * 180 / Math.PI;
  const secondSeparation = (geometry.axisAngles[2] - geometry.axisAngles[1]) * 180 / Math.PI;
  assert.ok(Math.abs(firstSeparation - 60) < 1e-12);
  assert.ok(Math.abs(secondSeparation - 60) < 1e-12);
  const sumX = geometry.directions.reduce((sum, direction) => sum + direction[0], 0);
  const sumY = geometry.directions.reduce((sum, direction) => sum + direction[1], 0);
  assert.ok(Math.hypot(sumX, sumY) < 1e-12);
  assert.ok(Engine.waveVectorMagnitude(canonicalParams) > 8);
});

test('lattice centers reproduce exact hexagonal spacing and peak interference', () => {
  const origin = Engine.solveLatticePoint(0, 0, canonicalParams);
  const first = Engine.solveLatticePoint(1, 0, canonicalParams);
  const second = Engine.solveLatticePoint(0, 1, canonicalParams);
  const spacingA = Math.hypot(first.x - origin.x, first.y - origin.y);
  const spacingB = Math.hypot(second.x - origin.x, second.y - origin.y);
  assert.ok(Math.abs(spacingA - canonicalParams.gridSpacingMeters) < 1e-10);
  assert.ok(Math.abs(spacingB - canonicalParams.gridSpacingMeters) < 1e-10);
  const center = Engine.nearestLatticeCenter(1.1, 1.3, canonicalParams);
  assert.ok(Engine.spatialRateAt(center.x, center.y, canonicalParams) > canonicalParams.peakRateHz + canonicalParams.baselineRateHz - 1e-8);
  assert.equal(Engine.interferenceFromRelativePhases([0, 0, 0]), 1);
  assert.ok(Engine.interferenceFromRelativePhases([Math.PI, 0, 0]) < 1e-12);
});

test('VCO phase integration matches analytical displacement exactly within floating point accumulation', () => {
  const params = Engine.createParams('canonical-mec-module-1', { durationSeconds: 20 });
  const trajectory = Engine.generateTrajectory(params);
  const integration = Engine.integrateVco(trajectory, params);
  const geometry = Engine.getDendriteGeometry(params);
  const k = geometry.waveVectorMagnitude;
  let maximumError = 0;
  for (let i = 0; i < integration.samples.length; i += 1) {
    const sample = integration.samples[i];
    for (let d = 0; d < 3; d += 1) {
      const direction = geometry.directions[d];
      const expected = integration.samples[0].relativePhases[d] + k * (
        direction[0] * (sample.x - trajectory.xs[0]) + direction[1] * (sample.y - trajectory.ys[0])
      );
      maximumError = Math.max(maximumError, Math.abs(Engine.circularDifference(sample.relativePhases[d], expected)));
    }
  }
  assert.ok(maximumError < 2e-8);
  assert.equal(integration.finalErrorMeters, 0);
  assert.equal(integration.resetCount, 0);
  assert.equal(integration.samples.length, trajectory.times.length);
  assert.ok(integration.samples.every((sample) => Number.isFinite(sample.membraneMv)));
});

test('canonical preset produces high hexagonal Sargolini gridness', () => {
  assert.ok(canonicalSession.gridness.score > 0.8);
  assert.ok(canonicalSession.theoreticalGridness.score > 0.8);
  assert.ok(canonicalSession.gridness.correlations.deg60 > canonicalSession.gridness.correlations.deg30);
  assert.ok(canonicalSession.gridness.correlations.deg120 > canonicalSession.gridness.correlations.deg90);
  assert.ok(canonicalSession.gridness.correlations.deg60 > canonicalSession.gridness.correlations.deg150);
  const centerValue = canonicalSession.autocorrelogram.values[canonicalSession.autocorrelogram.centerRow][canonicalSession.autocorrelogram.centerCol];
  assert.ok(Math.abs(centerValue - 1) < 1e-12);
  assert.equal(canonicalSession.autocorrelogram.rows, canonicalSession.observed.binsY * 2 - 1);
  assert.equal(canonicalSession.autocorrelogram.cols, canonicalSession.observed.binsX * 2 - 1);
});

test('high drift degrades lattice structure and landmark reset recovers it', () => {
  assert.ok(driftSession.gridness.score < 0.1);
  assert.ok(resetSession.gridness.score > 0.55);
  assert.ok(resetSession.gridness.score - driftSession.gridness.score > 0.6);
  assert.ok(resetSession.integration.finalErrorMeters < driftSession.integration.finalErrorMeters * 0.2);
  assert.ok(resetSession.integration.resetCount > 10);
  const exactResetSamples = resetSession.integration.samples.filter((sample) => sample.resetApplied);
  assert.ok(exactResetSamples.length > 0);
  assert.ok(exactResetSamples.every((sample) => sample.estimationErrorMeters < 1e-9));
  assert.ok(exactResetSamples.every((sample) => Math.abs(sample.rateHz - Engine.spatialRateAt(sample.x, sample.y, resetSession.params)) < 1e-8));
  assert.ok(driftSession.integration.integratedNoiseMeters > 0);
  assert.equal(driftSession.params.landmarkReset, false);
  assert.equal(resetSession.params.landmarkReset, true);
});

test('theta phase precession has negative slope and strong circular-linear structure', () => {
  assert.ok(canonicalSession.precession.slopeRadPerMeter < 0);
  assert.ok(linearSession.precession.slopeRadPerMeter < 0);
  assert.ok(linearSession.precession.circularLinearCorrelation > 0.5);
  assert.ok(linearSession.precession.traversalCount >= 8);
  const expectedMagnitude = linearSession.params.precessionGain * Engine.waveVectorMagnitude(linearSession.params);
  assert.ok(Math.abs(Math.abs(linearSession.precession.slopeRadPerMeter) - expectedMagnitude) / expectedMagnitude < 0.25);
  const empty = Engine.analyzePhasePrecession([]);
  assert.equal(empty.traversalCount, 0);
  assert.equal(empty.slopeRadPerMeter, 0);
});

test('all six curated presets simulate deterministically with finite rate maps', () => {
  const presets = Engine.listPresets();
  assert.equal(presets.length, 6);
  const expectedIds = [
    'canonical-mec-module-1',
    'ventral-large-scale-grid-module',
    'theta-phase-precession-linear-track',
    'noisy-dead-reckoning-drift',
    'border-cell-landmark-reset',
    'multi-module-spatial-decoding'
  ];
  assert.deepEqual(presets.map((preset) => preset.id), expectedIds);
  for (const preset of presets) {
    const session = preset.id === 'canonical-mec-module-1'
      ? canonicalSession
      : preset.id === 'noisy-dead-reckoning-drift'
        ? driftSession
        : preset.id === 'border-cell-landmark-reset'
          ? resetSession
          : preset.id === 'theta-phase-precession-linear-track'
            ? linearSession
            : Engine.simulateSession(preset.id);
    assert.ok(Number.isFinite(session.gridness.score), preset.id);
    assert.ok(session.spikes.length > 100, preset.id);
    assert.ok(session.observed.rateMap.flat().every(Number.isFinite), preset.id);
    assert.ok(session.precession.slopeRadPerMeter < 0, preset.id);
    assert.ok(session.decoding.errorMeters < 1e-9, preset.id);
  }
});

test('simulation output is deterministic for identical seeds and parameters', () => {
  const params = Engine.createParams('canonical-mec-module-1', { durationSeconds: 20 });
  const firstTrajectory = Engine.generateTrajectory(params);
  const secondTrajectory = Engine.generateTrajectory(params);
  assert.deepEqual(firstTrajectory.xs.slice(0, 100), secondTrajectory.xs.slice(0, 100));
  assert.deepEqual(firstTrajectory.ys.slice(0, 100), secondTrajectory.ys.slice(0, 100));
  const firstIntegration = Engine.integrateVco(firstTrajectory, params);
  const secondIntegration = Engine.integrateVco(secondTrajectory, params);
  assert.deepEqual(firstIntegration.samples[500].relativePhases, secondIntegration.samples[500].relativePhases);
  const firstSpikes = Engine.generateSpikes(firstTrajectory, firstIntegration, params);
  const secondSpikes = Engine.generateSpikes(secondTrajectory, secondIntegration, params);
  assert.deepEqual(firstSpikes.slice(0, 10), secondSpikes.slice(0, 10));
  assert.equal(firstSpikes.length, secondSpikes.length);
});

test('multi-module phase decoding exactly resolves position within the arena', () => {
  const x = canonicalParams.arenaWidthMeters * 0.37;
  const y = canonicalParams.arenaHeightMeters * 0.61;
  const decoded = Engine.decodePositionWithModules(x, y, canonicalParams);
  assert.ok(decoded.errorMeters < 1e-9);
  assert.ok(decoded.squaredPhaseError < 1e-12);
  assert.equal(decoded.moduleRatios.length, 3);
  assert.ok(Math.abs(decoded.x - x) < 1e-9);
  assert.ok(Math.abs(decoded.y - y) < 1e-9);
});

test('strict validation rejects hostile malformed and out of range inputs', () => {
  assert.equal(Engine.validateParams(Object.assign({}, canonicalParams, { unexpected: 1 })).valid, false);
  assert.equal(Engine.validateParams(Object.assign({}, canonicalParams, { thetaHz: Number.NaN })).valid, false);
  assert.equal(Engine.validateParams(Object.assign({}, canonicalParams, { durationSeconds: 1000 })).valid, false);
  assert.throws(() => Engine.createParams('canonical-mec-module-1', { injected: true }), /unknown parameter key/);
  assert.throws(() => Engine.createParams('missing-preset'), /unknown preset id/);
  const workspace = Engine.createWorkspace('canonical-mec-module-1', canonicalParams, { theme: 'dark', playbackSeconds: 0 });
  assert.throws(() => Engine.validateWorkspace(Object.assign({}, workspace, { extra: 'x' })), /keys must be exactly/);
  assert.throws(() => Engine.validateWorkspace(Object.assign({}, workspace, { presetId: 'x' })), /presetId/);
  assert.throws(() => Engine.deserializeWorkspace('{bad json'), /parse failure/);
  const pollutedParams = JSON.parse(JSON.stringify(workspace.params));
  Object.defineProperty(pollutedParams, '__proto__', {
    value: { polluted: true },
    enumerable: true,
    configurable: true,
    writable: true
  });
  const polluted = Object.assign({}, workspace, { params: pollutedParams });
  assert.throws(() => Engine.validateWorkspace(polluted), /unknown parameter key/);
  assert.throws(() => Engine.exportCsv([{ value: Number.NaN }], [{ key: 'value', label: 'value' }]), /non-finite/);
});

test('workspace JSON serialization is strict deterministic and round-trip stable', () => {
  const workspace = Engine.createWorkspace('canonical-mec-module-1', canonicalParams, { theme: 'dark', playbackSeconds: 3.25 });
  const first = Engine.serializeWorkspace(workspace);
  const decoded = Engine.deserializeWorkspace(first);
  const second = Engine.serializeWorkspace(decoded);
  assert.equal(second, first);
  assert.deepEqual(decoded, Engine.validateWorkspace(workspace));
  assert.equal(decoded.schema, Engine.WORKSPACE_SCHEMA);
  assert.equal(decoded.version, 1);
  assert.equal(decoded.ui.theme, 'dark');
  assert.equal(decoded.ui.playbackSeconds, 3.25);
  assert.ok(first.indexOf('\n') !== -1);
});

test('CSV export escapes spreadsheet injection quotes controls and line endings safely', () => {
  assert.equal(Engine.csvEscape('=2+5'), '"\'=2+5"');
  assert.equal(Engine.csvEscape('  @cmd'), '"\'  @cmd"');
  assert.equal(Engine.csvEscape('\n=cmd'), '"\'\n=cmd"');
  assert.equal(Engine.csvEscape('+1'), '"\'+1"');
  assert.equal(Engine.csvEscape('-1'), '"\'-1"');
  assert.equal(Engine.csvEscape(-1.25), '"-1.25"');
  assert.equal(Engine.csvEscape('a"b'), '"a""b"');
  assert.equal(Engine.csvEscape('line\nbreak'), '"line\nbreak"');
  const csv = Engine.exportCsv([
    { name: '=HYPERLINK', value: 1.5 },
    { name: 'plain', value: -2 }
  ], [
    { key: 'name', label: 'name' },
    { key: 'value', label: 'value' }
  ]);
  assert.ok(csv.startsWith('"name","value"\r\n'));
  assert.ok(csv.includes('"\'=HYPERLINK","1.5"\r\n'));
  assert.ok(csv.endsWith('"plain","-2"\r\n'));
  assert.equal(Engine.exportCsv([{}], [{ key: 'constructor', label: 'constructor' }]), '"constructor"\r\n""\r\n');
  assert.throws(() => Engine.exportCsv([], [{ key: '', label: 'bad' }]), /column/);
  const spikeCsv = Engine.exportSpikesCsv(canonicalSession.spikes.slice(0, 4));
  const trajectoryCsv = Engine.exportTrajectoryCsv({
    type: 'open-field',
    dt: 0.5,
    duration: 1,
    times: [0, 0.5, 1],
    xs: [0, 0.2, 0.4],
    ys: [0, 0.1, 0.2]
  });
  assert.ok(spikeCsv.startsWith('"time_seconds","x_meters"'));
  assert.ok(trajectoryCsv.includes('"velocity_x_mps"'));
});

test('Markdown lab sheet export is deterministic and contains core neurophysiology measures', () => {
  const first = Engine.exportMarkdownLabSheet(canonicalSession, 'Canonical MEC Module 1');
  const second = Engine.exportMarkdownLabSheet(canonicalSession, 'Canonical MEC Module 1');
  assert.equal(first, second);
  assert.ok(first.includes('# HippocampalGridTheta neurophysiology lab sheet'));
  assert.ok(first.includes('| Sargolini gridness score |'));
  assert.ok(first.includes('rad per m'));
  assert.ok(first.includes('60 deg as unsigned axes'));
  const dashPattern = new RegExp('[\\u2013\\u2014]');
  assert.equal(dashPattern.test(first), false);
});

test('offline application artifacts contain no network literals dependencies or Unicode dash characters', () => {
  const packageJson = JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8'));
  assert.equal(packageJson.dependencies, undefined);
  assert.equal(packageJson.devDependencies, undefined);
  const urlPattern = new RegExp('https?:\\/\\/');
  const dashPattern = new RegExp('[\\u2013\\u2014]');
  const files = [
    'index.html',
    'styles.css',
    'manifest.webmanifest',
    'sw.js',
    'src/app.js',
    'src/hippocampalgridtheta_engine.js',
    'tests/hippocampalgridtheta.test.mjs'
  ];
  for (const file of files) {
    const content = readFileSync(join(projectRoot, file), 'utf8');
    assert.equal(urlPattern.test(content), false, file);
    assert.equal(dashPattern.test(content), false, file);
  }
  const manifest = JSON.parse(readFileSync(join(projectRoot, 'manifest.webmanifest'), 'utf8'));
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.icons.length, 2);
  for (const icon of manifest.icons) {
    assert.equal(icon.src.startsWith('assets/'), true);
    assert.equal(existsSync(join(projectRoot, icon.src)), true);
  }
  const sw = readFileSync(join(projectRoot, 'sw.js'), 'utf8');
  assert.ok(sw.includes('./src/hippocampalgridtheta_engine.js'));
  assert.ok(sw.includes('./assets/icon-512.png'));
});

test('UI contract includes canvases controls exports theme print and mobile support without title helpers', () => {
  const html = readFileSync(join(projectRoot, 'index.html'), 'utf8');
  const css = readFileSync(join(projectRoot, 'styles.css'), 'utf8');
  const app = readFileSync(join(projectRoot, 'src/app.js'), 'utf8');
  for (const id of [
    'arenaCanvas',
    'autocorrCanvas',
    'phaseCanvas',
    'presetSelect',
    'gridSpacingInput',
    'orientationInput',
    'noiseInput',
    'landmarkResetInput',
    'playbackInput',
    'themeToggle',
    'importJsonInput'
  ]) {
    assert.ok(html.includes('id="' + id + '"'), id);
  }
  assert.ok(html.includes('exportJsonButton'));
  assert.ok(html.includes('exportSpikesButton'));
  assert.ok(html.includes('exportTrajectoryButton'));
  assert.ok(html.includes('exportMarkdownButton'));
  assert.ok(css.includes('@media print'));
  assert.ok(css.includes('@media (max-width: 680px)'));
  assert.ok(app.includes('devicePixelRatio'));
  assert.ok(app.includes('localStorage'));
  assert.ok(app.includes('serviceWorker'));
  assert.equal(/(eyebrow|kicker|subtitle|tagline)/i.test(html + css), false);
  assert.equal(/<h1[^>]*>[^<]*<\/h1>\s*<(?:p|div|span)/i.test(html), false);
});
