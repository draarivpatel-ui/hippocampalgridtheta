(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HippocampalGridThetaEngine = factory();
  }
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const TAU = Math.PI * 2;
  const VERSION = 1;
  const WORKSPACE_SCHEMA = 'hippocampalgridtheta.workspace';
  const TRAJECTORY_TYPES = Object.freeze(['open-field', 'linear-track']);

  const DEFAULT_PARAMS = deepFreeze({
    thetaHz: 8,
    gridSpacingMeters: 0.8,
    orientationDeg: 0,
    arenaWidthMeters: 2.4,
    arenaHeightMeters: 2.4,
    durationSeconds: 120,
    dtSeconds: 0.005,
    meanSpeedMps: 0.28,
    speedVariability: 0.22,
    turnNoiseRadPerSqrtSec: 0.86,
    velocityNoiseMetersPerSqrtSecond: 0,
    landmarkReset: false,
    resetStrength: 1,
    sensoryCorrectionTimeSeconds: 0.1,
    borderResetDistanceMeters: 0.055,
    peakRateHz: 42,
    baselineRateHz: 0.05,
    fieldSharpness: 1.15,
    trajectoryType: 'open-field',
    seed: 411,
    mapBins: 64,
    precessionGain: 0.55,
    spikePhaseSigmaDeg: 25,
    spikeGain: 4,
    smoothingPasses: 1
  });

  const PARAM_SPEC = deepFreeze({
    thetaHz: { type: 'number', min: 4, max: 12 },
    gridSpacingMeters: { type: 'number', min: 0.35, max: 2.5 },
    orientationDeg: { type: 'number', min: -180, max: 180 },
    arenaWidthMeters: { type: 'number', min: 0.8, max: 4 },
    arenaHeightMeters: { type: 'number', min: 0.8, max: 4 },
    durationSeconds: { type: 'number', min: 10, max: 180 },
    dtSeconds: { type: 'number', min: 0.001, max: 0.02 },
    meanSpeedMps: { type: 'number', min: 0.05, max: 0.8 },
    speedVariability: { type: 'number', min: 0, max: 0.8 },
    turnNoiseRadPerSqrtSec: { type: 'number', min: 0, max: 3 },
    velocityNoiseMetersPerSqrtSecond: { type: 'number', min: 0, max: 0.5 },
    landmarkReset: { type: 'boolean' },
    resetStrength: { type: 'number', min: 0, max: 1 },
    sensoryCorrectionTimeSeconds: { type: 'number', min: 0.03, max: 5 },
    borderResetDistanceMeters: { type: 'number', min: 0.005, max: 0.3 },
    peakRateHz: { type: 'number', min: 1, max: 120 },
    baselineRateHz: { type: 'number', min: 0, max: 5 },
    fieldSharpness: { type: 'number', min: 0.3, max: 4 },
    trajectoryType: { type: 'enum', values: TRAJECTORY_TYPES },
    seed: { type: 'integer', min: 0, max: 4294967295 },
    mapBins: { type: 'integer', min: 24, max: 128 },
    precessionGain: { type: 'number', min: 0, max: 1.5 },
    spikePhaseSigmaDeg: { type: 'number', min: 5, max: 90 },
    spikeGain: { type: 'number', min: 0.1, max: 10 },
    smoothingPasses: { type: 'integer', min: 0, max: 4 }
  });

  const PRESETS = deepFreeze([
    {
      id: 'canonical-mec-module-1',
      name: 'Canonical MEC Module 1',
      description: 'A dorsal medial entorhinal cortex module with a stable hexagonal lattice and 8 Hz theta.',
      params: {}
    },
    {
      id: 'ventral-large-scale-grid-module',
      name: 'Ventral Large-Scale Grid Module',
      description: 'A larger spacing ventral module with slower theta and broader firing fields.',
      params: {
        thetaHz: 7.4,
        gridSpacingMeters: 1.35,
        orientationDeg: 8,
        durationSeconds: 110,
        meanSpeedMps: 0.3,
        peakRateHz: 34,
        fieldSharpness: 0.95,
        seed: 733
      }
    },
    {
      id: 'theta-phase-precession-linear-track',
      name: 'Theta Phase Precession Linear Track',
      description: 'A linear shuttle trajectory tuned for firing-field traversal and phase-position analysis.',
      params: {
        trajectoryType: 'linear-track',
        gridSpacingMeters: 0.75,
        arenaHeightMeters: 0.9,
        durationSeconds: 80,
        meanSpeedMps: 0.42,
        peakRateHz: 48,
        precessionGain: 0.68,
        seed: 901
      }
    },
    {
      id: 'noisy-dead-reckoning-drift',
      name: 'Noisy Dead-Reckoning Drift',
      description: 'Velocity integration noise accumulates without corrective sensory input.',
      params: {
        velocityNoiseMetersPerSqrtSecond: 0.16,
        turnNoiseRadPerSqrtSec: 0.78,
        seed: 1201
      }
    },
    {
      id: 'border-cell-landmark-reset',
      name: 'Border-Cell Landmark Reset',
      description: 'The same noisy path integrator with exact phase correction at arena borders.',
      params: {
        velocityNoiseMetersPerSqrtSecond: 0.16,
        landmarkReset: true,
        resetStrength: 1,
        turnNoiseRadPerSqrtSec: 0.78,
        seed: 1201
      }
    },
    {
      id: 'multi-module-spatial-decoding',
      name: 'Multi-Module Spatial Decoding',
      description: 'A slightly noisy module configured for comparison with nested multi-scale population decoding.',
      params: {
        gridSpacingMeters: 0.68,
        orientationDeg: 15,
        velocityNoiseMetersPerSqrtSecond: 0.018,
        landmarkReset: true,
        peakRateHz: 46,
        seed: 1601
      }
    }
  ]);

  function deepFreeze(value) {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const key of Object.keys(value)) {
        deepFreeze(value[key]);
      }
    }
    return value;
  }

  function isPlainObject(value) {
    return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
  }

  function finiteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function wrapPi(value) {
    let result = (value + Math.PI) % TAU;
    if (result < 0) result += TAU;
    return result - Math.PI;
  }

  function circularDifference(a, b) {
    return wrapPi(a - b);
  }

  function degToRad(degrees) {
    return degrees * Math.PI / 180;
  }

  function radToDeg(radians) {
    return radians * 180 / Math.PI;
  }

  function createRng(seed) {
    let state = (seed >>> 0) || 1;
    let spare = null;
    function next() {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return state / 4294967296;
    }
    function gaussian() {
      if (spare !== null) {
        const value = spare;
        spare = null;
        return value;
      }
      let u = 0;
      while (u <= 1e-12) u = next();
      const v = next();
      const radius = Math.sqrt(-2 * Math.log(u));
      const angle = TAU * v;
      spare = radius * Math.sin(angle);
      return radius * Math.cos(angle);
    }
    return { next, gaussian };
  }

  function validateParams(input) {
    const errors = [];
    if (!isPlainObject(input)) {
      return { valid: false, errors: ['params must be a plain object'] };
    }
    const expectedKeys = Object.keys(PARAM_SPEC);
    for (const key of Object.keys(input)) {
      if (!Object.prototype.hasOwnProperty.call(PARAM_SPEC, key)) {
        errors.push('unknown parameter key: ' + key);
      }
    }
    for (const key of expectedKeys) {
      if (!Object.prototype.hasOwnProperty.call(input, key)) {
        errors.push('missing parameter key: ' + key);
        continue;
      }
      const spec = PARAM_SPEC[key];
      const value = input[key];
      if (spec.type === 'number') {
        if (!finiteNumber(value)) {
          errors.push(key + ' must be a finite number');
        } else if (value < spec.min || value > spec.max) {
          errors.push(key + ' must be between ' + spec.min + ' and ' + spec.max);
        }
      } else if (spec.type === 'integer') {
        if (!Number.isInteger(value)) {
          errors.push(key + ' must be an integer');
        } else if (value < spec.min || value > spec.max) {
          errors.push(key + ' must be between ' + spec.min + ' and ' + spec.max);
        }
      } else if (spec.type === 'boolean') {
        if (typeof value !== 'boolean') errors.push(key + ' must be boolean');
      } else if (spec.type === 'enum') {
        if (!spec.values.includes(value)) errors.push(key + ' must be one of: ' + spec.values.join(', '));
      }
    }
    return { valid: errors.length === 0, errors };
  }

  function assertValidParams(params) {
    const result = validateParams(params);
    if (!result.valid) {
      throw new TypeError('invalid simulation parameters: ' + result.errors.join('; '));
    }
  }

  function listPresets() {
    return PRESETS.map((preset) => ({
      id: preset.id,
      name: preset.name,
      description: preset.description,
      params: Object.assign({}, preset.params)
    }));
  }

  function getPreset(id) {
    const preset = PRESETS.find((item) => item.id === id);
    if (!preset) throw new Error('unknown preset id: ' + String(id));
    return {
      id: preset.id,
      name: preset.name,
      description: preset.description,
      params: Object.assign({}, preset.params)
    };
  }

  function createParams(presetId, overrides) {
    const preset = getPreset(presetId || 'canonical-mec-module-1');
    const params = Object.assign({}, DEFAULT_PARAMS, preset.params, overrides || {});
    assertValidParams(params);
    return params;
  }

  function waveVectorMagnitude(params) {
    return 4 * Math.PI / (Math.sqrt(3) * params.gridSpacingMeters);
  }

  function getDendriteGeometry(params) {
    const orientation = degToRad(params.orientationDeg);
    const axisAngles = [0, Math.PI / 3, 2 * Math.PI / 3].map((angle) => angle + orientation);
    const signs = [1, -1, 1];
    const propagationAngles = axisAngles.map((angle, index) => angle + (signs[index] < 0 ? Math.PI : 0));
    const directions = propagationAngles.map((angle) => [Math.cos(angle), Math.sin(angle)]);
    return {
      axisAngles,
      propagationAngles,
      directions,
      waveVectorMagnitude: waveVectorMagnitude(params)
    };
  }

  function spatialRelativePhases(x, y, params) {
    const geometry = getDendriteGeometry(params);
    return geometry.directions.map((direction) => {
      return geometry.waveVectorMagnitude * (direction[0] * x + direction[1] * y);
    });
  }

  function interferenceFromRelativePhases(phases) {
    let product = 1;
    for (const phase of phases) {
      product *= 0.5 * (1 + Math.cos(phase));
    }
    return clamp(product, 0, 1);
  }

  function rateFromInterference(interference, params) {
    return params.baselineRateHz + params.peakRateHz * Math.pow(interference, params.fieldSharpness);
  }

  function spatialRateAt(x, y, params) {
    assertValidParams(params);
    return rateFromInterference(interferenceFromRelativePhases(spatialRelativePhases(x, y, params)), params);
  }

  function solveLatticePoint(n0, n1, params) {
    const geometry = getDendriteGeometry(params);
    const k = geometry.waveVectorMagnitude;
    const b0 = geometry.directions[0];
    const b1 = geometry.directions[1];
    const c0 = TAU * n0;
    const c1 = TAU * n1;
    const b0x = k * b0[0];
    const b0y = k * b0[1];
    const b1x = k * b1[0];
    const b1y = k * b1[1];
    const det = b0x * b1y - b0y * b1x;
    return {
      x: (c0 * b1y - b0y * c1) / det,
      y: (b0x * c1 - c0 * b1x) / det,
      n0,
      n1
    };
  }

  function nearestLatticeCenter(x, y, params) {
    const geometry = getDendriteGeometry(params);
    const k = geometry.waveVectorMagnitude;
    const b0 = geometry.directions[0];
    const b1 = geometry.directions[1];
    const c0 = k * (b0[0] * x + b0[1] * y) / TAU;
    const c1 = k * (b1[0] * x + b1[1] * y) / TAU;
    return solveLatticePoint(Math.round(c0), Math.round(c1), params);
  }

  function generateOpenFieldTrajectory(params) {
    assertValidParams(params);
    const dt = params.dtSeconds;
    const steps = Math.round(params.durationSeconds / dt);
    const times = new Array(steps + 1);
    const xs = new Array(steps + 1);
    const ys = new Array(steps + 1);
    const rng = createRng(params.seed + 101);
    let x = params.arenaWidthMeters * 0.5;
    let y = params.arenaHeightMeters * 0.5;
    let heading = rng.next() * TAU;
    let speed = params.meanSpeedMps;
    times[0] = 0;
    xs[0] = x;
    ys[0] = y;
    for (let i = 0; i < steps; i += 1) {
      const relaxation = (params.meanSpeedMps - speed) * dt / 1.8;
      const diffusion = params.speedVariability * params.meanSpeedMps * Math.sqrt(dt) * rng.gaussian();
      speed = clamp(speed + relaxation + diffusion, 0.045, 0.8);
      heading += params.turnNoiseRadPerSqrtSec * Math.sqrt(dt) * rng.gaussian();
      let vx = Math.cos(heading) * speed;
      let vy = Math.sin(heading) * speed;
      let nx = x + vx * dt;
      let ny = y + vy * dt;
      if (nx < 0) {
        nx = -nx;
        vx = Math.abs(vx);
      } else if (nx > params.arenaWidthMeters) {
        nx = 2 * params.arenaWidthMeters - nx;
        vx = -Math.abs(vx);
      }
      if (ny < 0) {
        ny = -ny;
        vy = Math.abs(vy);
      } else if (ny > params.arenaHeightMeters) {
        ny = 2 * params.arenaHeightMeters - ny;
        vy = -Math.abs(vy);
      }
      x = clamp(nx, 0, params.arenaWidthMeters);
      y = clamp(ny, 0, params.arenaHeightMeters);
      const actualVx = (x - xs[i]) / dt;
      const actualVy = (y - ys[i]) / dt;
      if (Math.hypot(actualVx, actualVy) > 1e-9) {
        heading = Math.atan2(actualVy, actualVx);
      }
      times[i + 1] = (i + 1) * dt;
      xs[i + 1] = x;
      ys[i + 1] = y;
    }
    return {
      type: 'open-field',
      dt,
      duration: params.durationSeconds,
      times,
      xs,
      ys
    };
  }

  function generateLinearTrackTrajectory(params) {
    assertValidParams(params);
    const dt = params.dtSeconds;
    const steps = Math.round(params.durationSeconds / dt);
    const times = new Array(steps + 1);
    const xs = new Array(steps + 1);
    const ys = new Array(steps + 1);
    const cx = params.arenaWidthMeters * 0.5;
    const cy = params.arenaHeightMeters * 0.5;
    const margin = Math.min(0.18, params.arenaWidthMeters * 0.08);
    const amplitude = Math.max(0.1, cx - margin);
    const peakVelocity = Math.max(params.meanSpeedMps * 1.35, 0.08);
    const angularFrequency = peakVelocity / amplitude;
    for (let i = 0; i <= steps; i += 1) {
      const t = i * dt;
      times[i] = t;
      xs[i] = cx + amplitude * Math.sin(angularFrequency * t);
      ys[i] = cy + Math.min(0.045, params.arenaHeightMeters * 0.04) * Math.sin(angularFrequency * t * 2.7 + 0.4);
    }
    return {
      type: 'linear-track',
      dt,
      duration: params.durationSeconds,
      times,
      xs,
      ys
    };
  }

  function generateTrajectory(params) {
    if (params.trajectoryType === 'linear-track') return generateLinearTrackTrajectory(params);
    return generateOpenFieldTrajectory(params);
  }

  function trajectoryVelocityAt(trajectory, index) {
    const last = trajectory.times.length - 1;
    const i = clamp(index, 0, last - 1);
    const dt = Math.max(1e-12, trajectory.times[i + 1] - trajectory.times[i]);
    return {
      x: (trajectory.xs[i + 1] - trajectory.xs[i]) / dt,
      y: (trajectory.ys[i + 1] - trajectory.ys[i]) / dt,
      dt
    };
  }

  function isNearBorder(x, y, params) {
    const d = params.borderResetDistanceMeters;
    return x <= d || y <= d || x >= params.arenaWidthMeters - d || y >= params.arenaHeightMeters - d;
  }

  function makeSample(time, x, y, estX, estY, somaPhase, dendritePhases, params, extras) {
    const relativePhases = dendritePhases.map((phase) => wrapPi(phase - somaPhase));
    const interference = interferenceFromRelativePhases(relativePhases);
    const envelope = Math.pow(interference, params.fieldSharpness);
    const rateHz = params.baselineRateHz + params.peakRateHz * envelope;
    return Object.assign({
      time,
      x,
      y,
      estX,
      estY,
      somaPhase,
      thetaPhase: wrapPi(somaPhase),
      dendritePhases: dendritePhases.slice(),
      relativePhases,
      interference,
      rateHz,
      membraneMv: 9.5 * envelope * Math.cos(somaPhase) + 1.8 * envelope,
      resetApplied: false,
      noiseX: 0,
      noiseY: 0,
      estimationErrorMeters: Math.hypot(estX - x, estY - y)
    }, extras || {});
  }

  function integrateVco(trajectory, params) {
    assertValidParams(params);
    if (!trajectory || !Array.isArray(trajectory.times) || !Array.isArray(trajectory.xs) || !Array.isArray(trajectory.ys)) {
      throw new TypeError('trajectory must contain times, xs, and ys arrays');
    }
    const count = trajectory.times.length;
    if (count < 2 || trajectory.xs.length !== count || trajectory.ys.length !== count) {
      throw new TypeError('trajectory arrays must have matching lengths of at least two');
    }
    const geometry = getDendriteGeometry(params);
    const k = geometry.waveVectorMagnitude;
    const omega = TAU * params.thetaHz;
    const rng = createRng(params.seed + 7907);
    let estX = trajectory.xs[0];
    let estY = trajectory.ys[0];
    let somaPhase = 0;
    const dendritePhases = geometry.directions.map((direction) => {
      return k * (direction[0] * estX + direction[1] * estY);
    });
    const samples = new Array(count);
    samples[0] = makeSample(trajectory.times[0], trajectory.xs[0], trajectory.ys[0], estX, estY, somaPhase, dendritePhases, params);
    function applyPhaseCorrection(correctionX, correctionY) {
      estX += correctionX;
      estY += correctionY;
      for (let d = 0; d < 3; d += 1) {
        const direction = geometry.directions[d];
        dendritePhases[d] += k * (direction[0] * correctionX + direction[1] * correctionY);
      }
    }
    let resetCount = 0;
    let wasInBorder = false;
    let integratedNoiseX = 0;
    let integratedNoiseY = 0;
    for (let i = 0; i < count - 1; i += 1) {
      const dt = trajectory.times[i + 1] - trajectory.times[i];
      if (!finiteNumber(dt) || dt <= 0) throw new TypeError('trajectory times must be strictly increasing');
      const dx = trajectory.xs[i + 1] - trajectory.xs[i];
      const dy = trajectory.ys[i + 1] - trajectory.ys[i];
      const noiseScale = params.velocityNoiseMetersPerSqrtSecond * Math.sqrt(dt);
      const noiseX = noiseScale * rng.gaussian();
      const noiseY = noiseScale * rng.gaussian();
      const internalDx = dx + noiseX;
      const internalDy = dy + noiseY;
      integratedNoiseX += noiseX;
      integratedNoiseY += noiseY;
      estX += internalDx;
      estY += internalDy;
      somaPhase += omega * dt;
      for (let d = 0; d < 3; d += 1) {
        const direction = geometry.directions[d];
        dendritePhases[d] += omega * dt + k * (direction[0] * internalDx + direction[1] * internalDy);
      }
      let resetApplied = false;
      if (params.landmarkReset && params.resetStrength > 0) {
        const sensoryFraction = 1 - Math.exp(-params.resetStrength * dt / params.sensoryCorrectionTimeSeconds);
        applyPhaseCorrection(
          (trajectory.xs[i + 1] - estX) * sensoryFraction,
          (trajectory.ys[i + 1] - estY) * sensoryFraction
        );
        const inBorder = isNearBorder(trajectory.xs[i + 1], trajectory.ys[i + 1], params);
        if (inBorder) {
          const correctionX = (trajectory.xs[i + 1] - estX) * params.resetStrength;
          const correctionY = (trajectory.ys[i + 1] - estY) * params.resetStrength;
          applyPhaseCorrection(correctionX, correctionY);
          resetApplied = !wasInBorder && Math.hypot(correctionX, correctionY) > 1e-12;
          if (resetApplied) resetCount += 1;
        }
        wasInBorder = inBorder;
      }
      samples[i + 1] = makeSample(
        trajectory.times[i + 1],
        trajectory.xs[i + 1],
        trajectory.ys[i + 1],
        estX,
        estY,
        somaPhase,
        dendritePhases,
        params,
        { resetApplied, noiseX, noiseY }
      );
    }
    const finalError = Math.hypot(estX - trajectory.xs[count - 1], estY - trajectory.ys[count - 1]);
    return {
      samples,
      resetCount,
      finalErrorMeters: finalError,
      integratedNoiseMeters: Math.hypot(integratedNoiseX, integratedNoiseY),
      waveVectorMagnitude: k,
      propagationDirections: geometry.directions.map((direction) => direction.slice())
    };
  }

  function fillMissingRateMap(rateMap, occupancy) {
    const rows = rateMap.length;
    const cols = rateMap[0].length;
    let knownSum = 0;
    let knownCount = 0;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (Number.isFinite(rateMap[y][x])) {
          knownSum += rateMap[y][x];
          knownCount += 1;
        }
      }
    }
    const fallback = knownCount ? knownSum / knownCount : 0;
    for (let pass = 0; pass < rows * cols && knownCount < rows * cols; pass += 1) {
      const next = rateMap.map((row) => row.slice());
      let changed = false;
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          if (Number.isFinite(rateMap[y][x])) continue;
          let sum = 0;
          let n = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              if (dx === 0 && dy === 0) continue;
              const yy = y + dy;
              const xx = x + dx;
              if (yy < 0 || yy >= rows || xx < 0 || xx >= cols) continue;
              if (Number.isFinite(rateMap[yy][xx])) {
                sum += rateMap[yy][xx];
                n += 1;
              }
            }
          }
          if (n > 0) {
            next[y][x] = sum / n;
            changed = true;
          }
        }
      }
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          if (!Number.isFinite(rateMap[y][x]) && Number.isFinite(next[y][x])) {
            rateMap[y][x] = next[y][x];
            knownCount += 1;
          }
        }
      }
      if (!changed) break;
    }
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        if (!Number.isFinite(rateMap[y][x])) rateMap[y][x] = fallback;
      }
    }
    return rateMap;
  }

  function smoothRateMap(rateMap, passes) {
    let current = rateMap.map((row) => row.slice());
    const rows = current.length;
    const cols = current[0].length;
    for (let pass = 0; pass < passes; pass += 1) {
      const next = current.map((row) => row.slice());
      for (let y = 0; y < rows; y += 1) {
        for (let x = 0; x < cols; x += 1) {
          let weighted = 0;
          let weightSum = 0;
          for (let dy = -1; dy <= 1; dy += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const yy = y + dy;
              const xx = x + dx;
              if (yy < 0 || yy >= rows || xx < 0 || xx >= cols) continue;
              const weight = (dx === 0 ? 2 : 1) * (dy === 0 ? 2 : 1);
              weighted += current[yy][xx] * weight;
              weightSum += weight;
            }
          }
          next[y][x] = weighted / weightSum;
        }
      }
      current = next;
    }
    return current;
  }

  function computeObservedRateMap(samples, params) {
    assertValidParams(params);
    const binsX = params.mapBins;
    const binsY = clamp(Math.round(params.mapBins * params.arenaHeightMeters / params.arenaWidthMeters), 12, params.mapBins);
    const occupancy = Array.from({ length: binsY }, () => new Array(binsX).fill(0));
    const weighted = Array.from({ length: binsY }, () => new Array(binsX).fill(0));
    const cellX = params.arenaWidthMeters / binsX;
    const cellY = params.arenaHeightMeters / binsY;
    const sigmaMeters = Math.max(params.gridSpacingMeters * 0.085, Math.min(cellX, cellY) * 0.75);
    const radiusX = Math.max(1, Math.ceil(3 * sigmaMeters / cellX));
    const radiusY = Math.max(1, Math.ceil(3 * sigmaMeters / cellY));
    const sigmaSquared = sigmaMeters * sigmaMeters;
    for (let i = 1; i < samples.length; i += 1) {
      const sample = samples[i];
      const dt = Math.max(0, sample.time - samples[i - 1].time);
      const centerX = clamp(Math.floor(sample.x / cellX), 0, binsX - 1);
      const centerY = clamp(Math.floor(sample.y / cellY), 0, binsY - 1);
      for (let yy = Math.max(0, centerY - radiusY); yy <= Math.min(binsY - 1, centerY + radiusY); yy += 1) {
        const binY = (yy + 0.5) * cellY;
        const dy = binY - sample.y;
        for (let xx = Math.max(0, centerX - radiusX); xx <= Math.min(binsX - 1, centerX + radiusX); xx += 1) {
          const binX = (xx + 0.5) * cellX;
          const dx = binX - sample.x;
          const weight = Math.exp(-0.5 * (dx * dx + dy * dy) / sigmaSquared) * dt;
          occupancy[yy][xx] += weight;
          weighted[yy][xx] += sample.rateHz * weight;
        }
      }
    }
    let missingCount = 0;
    const rateMap = Array.from({ length: binsY }, () => new Array(binsX).fill(Number.NaN));
    for (let y = 0; y < binsY; y += 1) {
      for (let x = 0; x < binsX; x += 1) {
        if (occupancy[y][x] > 1e-12) {
          rateMap[y][x] = weighted[y][x] / occupancy[y][x];
        } else {
          missingCount += 1;
        }
      }
    }
    fillMissingRateMap(rateMap, occupancy);
    const smoothed = smoothRateMap(rateMap, params.smoothingPasses);
    return {
      rateMap: smoothed,
      unsmoothedRateMap: rateMap,
      occupancySeconds: occupancy,
      binsX,
      binsY,
      missingCount,
      kernelSigmaMeters: sigmaMeters
    };
  }

  function computeTheoreticalRateMap(params, binsOverride) {
    assertValidParams(params);
    const binsX = binsOverride || params.mapBins;
    const binsY = clamp(Math.round(binsX * params.arenaHeightMeters / params.arenaWidthMeters), 12, binsX);
    const rateMap = Array.from({ length: binsY }, () => new Array(binsX).fill(0));
    for (let y = 0; y < binsY; y += 1) {
      const yy = (y + 0.5) * params.arenaHeightMeters / binsY;
      for (let x = 0; x < binsX; x += 1) {
        const xx = (x + 0.5) * params.arenaWidthMeters / binsX;
        rateMap[y][x] = spatialRateAt(xx, yy, params);
      }
    }
    return { rateMap, binsX, binsY };
  }

  function computeAutocorrelogram(rateMap) {
    if (!Array.isArray(rateMap) || rateMap.length === 0 || !Array.isArray(rateMap[0])) {
      throw new TypeError('rateMap must be a non-empty two dimensional array');
    }
    const rows = rateMap.length;
    const cols = rateMap[0].length;
    for (const row of rateMap) {
      if (!Array.isArray(row) || row.length !== cols) throw new TypeError('rateMap rows must have consistent lengths');
      for (const value of row) if (!finiteNumber(value)) throw new TypeError('rateMap values must be finite numbers');
    }
    const outRows = rows * 2 - 1;
    const outCols = cols * 2 - 1;
    const output = Array.from({ length: outRows }, () => new Array(outCols).fill(0));
    for (let lagY = -(rows - 1); lagY <= rows - 1; lagY += 1) {
      const yStart = Math.max(0, -lagY);
      const yEnd = Math.min(rows, rows - lagY);
      for (let lagX = -(cols - 1); lagX <= cols - 1; lagX += 1) {
        const xStart = Math.max(0, -lagX);
        const xEnd = Math.min(cols, cols - lagX);
        let n = 0;
        let sumA = 0;
        let sumB = 0;
        let sumAA = 0;
        let sumBB = 0;
        let sumAB = 0;
        for (let y = yStart; y < yEnd; y += 1) {
          const yy = y + lagY;
          for (let x = xStart; x < xEnd; x += 1) {
            const xx = x + lagX;
            const a = rateMap[y][x];
            const b = rateMap[yy][xx];
            n += 1;
            sumA += a;
            sumB += b;
            sumAA += a * a;
            sumBB += b * b;
            sumAB += a * b;
          }
        }
        let value = 0;
        if (n > 1) {
          const meanA = sumA / n;
          const meanB = sumB / n;
          const covariance = sumAB / n - meanA * meanB;
          const varianceA = sumAA / n - meanA * meanA;
          const varianceB = sumBB / n - meanB * meanB;
          const denominator = Math.sqrt(Math.max(0, varianceA) * Math.max(0, varianceB));
          if (denominator > 1e-12) value = covariance / denominator;
        }
        output[lagY + rows - 1][lagX + cols - 1] = clamp(value, -1, 1);
      }
    }
    return {
      values: output,
      rows: outRows,
      cols: outCols,
      centerRow: rows - 1,
      centerCol: cols - 1,
      sourceRows: rows,
      sourceCols: cols
    };
  }

  function sampleBilinear(map, x, y) {
    const rows = map.length;
    const cols = map[0].length;
    if (x < 0 || y < 0 || x > cols - 1 || y > rows - 1) return null;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const x1 = Math.min(cols - 1, x0 + 1);
    const y1 = Math.min(rows - 1, y0 + 1);
    const fx = x - x0;
    const fy = y - y0;
    const v00 = map[y0][x0];
    const v10 = map[y0][x1];
    const v01 = map[y1][x0];
    const v11 = map[y1][x1];
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  }

  function pearsonCorrelation(xs, ys) {
    if (xs.length !== ys.length || xs.length < 2) return 0;
    let sumX = 0;
    let sumY = 0;
    for (let i = 0; i < xs.length; i += 1) {
      sumX += xs[i];
      sumY += ys[i];
    }
    const meanX = sumX / xs.length;
    const meanY = sumY / ys.length;
    let sxy = 0;
    let sxx = 0;
    let syy = 0;
    for (let i = 0; i < xs.length; i += 1) {
      const dx = xs[i] - meanX;
      const dy = ys[i] - meanY;
      sxy += dx * dy;
      sxx += dx * dx;
      syy += dy * dy;
    }
    const denominator = Math.sqrt(sxx * syy);
    return denominator > 1e-12 ? clamp(sxy / denominator, -1, 1) : 0;
  }

  function rotationalCorrelation(autocorrelogram, angleDeg, options) {
    const values = autocorrelogram.values || autocorrelogram;
    const rows = values.length;
    const cols = values[0].length;
    const cx = (cols - 1) / 2;
    const cy = (rows - 1) / 2;
    const opts = options || {};
    const maxRadius = Math.min(cx, cy) * (opts.outerRadiusFraction || 0.88);
    const minRadius = Math.max(1.5, Math.min(cx, cy) * (opts.innerRadiusFraction || 0.22));
    const angle = degToRad(angleDeg);
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const original = [];
    const rotated = [];
    const maxRadiusSquared = maxRadius * maxRadius;
    const minRadiusSquared = minRadius * minRadius;
    for (let y = 0; y < rows; y += 1) {
      for (let x = 0; x < cols; x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        const radiusSquared = dx * dx + dy * dy;
        if (radiusSquared < minRadiusSquared || radiusSquared > maxRadiusSquared) continue;
        const rx = cx + cosA * dx - sinA * dy;
        const ry = cy + sinA * dx + cosA * dy;
        const sampled = sampleBilinear(values, rx, ry);
        if (sampled === null || !finiteNumber(sampled)) continue;
        original.push(values[y][x]);
        rotated.push(sampled);
      }
    }
    return pearsonCorrelation(original, rotated);
  }

  function computeGridness(autocorrelogram, options) {
    const angles = [30, 60, 90, 120, 150];
    const correlations = {};
    for (const angle of angles) {
      correlations['deg' + angle] = rotationalCorrelation(autocorrelogram, angle, options);
    }
    const score = Math.min(correlations.deg60, correlations.deg120) - Math.max(correlations.deg30, correlations.deg90, correlations.deg150);
    return {
      score,
      correlations
    };
  }

  function circularLinearCorrelation(phases, positions) {
    if (!Array.isArray(phases) || !Array.isArray(positions) || phases.length !== positions.length || phases.length < 3) {
      return 0;
    }
    const sinPhase = phases.map(Math.sin);
    const cosPhase = phases.map(Math.cos);
    const rs = pearsonCorrelation(sinPhase, positions);
    const rc = pearsonCorrelation(cosPhase, positions);
    const rsc = pearsonCorrelation(sinPhase, cosPhase);
    const denominator = 1 - rsc * rsc;
    if (denominator <= 1e-12) return 0;
    const value = (rc * rc + rs * rs - 2 * rc * rs * rsc) / denominator;
    return clamp(Math.sqrt(Math.max(0, value)), 0, 1);
  }

  function preferredPrecessionPhase(x, y, vx, vy, params) {
    const speed = Math.hypot(vx, vy);
    if (speed < 0.025) return null;
    const center = nearestLatticeCenter(x, y, params);
    const dirX = vx / speed;
    const dirY = vy / speed;
    const localX = x - center.x;
    const localY = y - center.y;
    const longitudinal = localX * dirX + localY * dirY;
    const k = waveVectorMagnitude(params);
    const phase = wrapPi(-params.precessionGain * k * longitudinal);
    return {
      phase,
      longitudinal,
      center,
      directionX: dirX,
      directionY: dirY,
      speed
    };
  }

  function generateSpikes(trajectory, integration, params) {
    assertValidParams(params);
    const rng = createRng(params.seed + 1299709);
    const sigma = degToRad(params.spikePhaseSigmaDeg);
    const spikes = [];
    for (let i = 0; i < integration.samples.length - 1; i += 1) {
      const sample = integration.samples[i];
      const velocity = trajectoryVelocityAt(trajectory, i);
      const precession = preferredPrecessionPhase(sample.x, sample.y, velocity.x, velocity.y, params);
      if (!precession) continue;
      const phaseDistance = circularDifference(sample.thetaPhase, precession.phase);
      const phaseKernel = Math.exp(-0.5 * Math.pow(phaseDistance / sigma, 2));
      const rateHz = sample.rateHz * params.spikeGain * (0.001 + 0.999 * phaseKernel);
      const probability = 1 - Math.exp(-Math.max(0, rateHz) * velocity.dt);
      if (rng.next() < probability) {
        spikes.push({
          time: sample.time,
          x: sample.x,
          y: sample.y,
          thetaPhase: sample.thetaPhase,
          thetaPhaseDeg: radToDeg(sample.thetaPhase),
          preferredPhase: precession.phase,
          rateHz: sample.rateHz,
          interference: sample.interference,
          precessionPositionMeters: precession.longitudinal,
          centerN0: precession.center.n0,
          centerN1: precession.center.n1,
          centerX: precession.center.x,
          centerY: precession.center.y,
          directionX: precession.directionX,
          directionY: precession.directionY,
          speedMps: precession.speed
        });
      }
    }
    return spikes;
  }

  function unwrapCircularSeries(phases) {
    if (phases.length === 0) return [];
    const output = [phases[0]];
    for (let i = 1; i < phases.length; i += 1) {
      output.push(output[i - 1] + circularDifference(phases[i], phases[i - 1]));
    }
    return output;
  }

  function analyzePhasePrecession(spikes) {
    if (!Array.isArray(spikes) || spikes.length < 4) {
      return {
        spikeCount: Array.isArray(spikes) ? spikes.length : 0,
        traversalCount: 0,
        circularLinearCorrelation: 0,
        slopeRadPerMeter: 0,
        meanTraversalSlopeRadPerMeter: 0,
        traversals: []
      };
    }
    const sorted = spikes.slice().sort((a, b) => a.time - b.time);
    const groups = [];
    let current = [];
    let previous = null;
    for (const spike of sorted) {
      const directionDot = previous ? spike.directionX * previous.directionX + spike.directionY * previous.directionY : 1;
      const sameCenter = previous && spike.centerN0 === previous.centerN0 && spike.centerN1 === previous.centerN1;
      const closeInTime = previous && spike.time - previous.time <= 1.15;
      if (!previous || !sameCenter || !closeInTime || directionDot < 0.25) {
        if (current.length >= 3) groups.push(current);
        current = [];
      }
      current.push(spike);
      previous = spike;
    }
    if (current.length >= 3) groups.push(current);
    const traversals = [];
    let slopeSxx = 0;
    let slopeSxy = 0;
    const pooledPhases = [];
    const pooledPositions = [];
    for (const group of groups) {
      const positions = group.map((spike) => spike.precessionPositionMeters);
      const phases = group.map((spike) => spike.thetaPhase);
      const unwrapped = unwrapCircularSeries(phases);
      const meanPosition = positions.reduce((sum, value) => sum + value, 0) / positions.length;
      const meanUnwrapped = unwrapped.reduce((sum, value) => sum + value, 0) / unwrapped.length;
      let sxx = 0;
      let sxy = 0;
      for (let i = 0; i < group.length; i += 1) {
        const xp = positions[i] - meanPosition;
        const yp = unwrapped[i] - meanUnwrapped;
        sxx += xp * xp;
        sxy += xp * yp;
        slopeSxx += xp * xp;
        slopeSxy += xp * yp;
        pooledPhases.push(phases[i]);
        pooledPositions.push(positions[i]);
      }
      if (sxx > 1e-12) {
        traversals.push({
          spikeCount: group.length,
          startTime: group[0].time,
          endTime: group[group.length - 1].time,
          slopeRadPerMeter: sxy / sxx,
          centerN0: group[0].centerN0,
          centerN1: group[0].centerN1
        });
      }
    }
    const slope = slopeSxx > 1e-12 ? slopeSxy / slopeSxx : 0;
    return {
      spikeCount: spikes.length,
      traversalCount: traversals.length,
      circularLinearCorrelation: circularLinearCorrelation(pooledPhases, pooledPositions),
      slopeRadPerMeter: slope,
      meanTraversalSlopeRadPerMeter: traversals.length ? traversals.reduce((sum, item) => sum + item.slopeRadPerMeter, 0) / traversals.length : 0,
      traversals
    };
  }

  function positionFromPhaseCoordinates(q0, q1, params) {
    const geometry = getDendriteGeometry(params);
    const k = geometry.waveVectorMagnitude;
    const b0 = geometry.directions[0];
    const b1 = geometry.directions[1];
    const c0 = TAU * q0;
    const c1 = TAU * q1;
    const b0x = k * b0[0];
    const b0y = k * b0[1];
    const b1x = k * b1[0];
    const b1y = k * b1[1];
    const det = b0x * b1y - b0y * b1x;
    return {
      x: (c0 * b1y - b0y * c1) / det,
      y: (b0x * c1 - c0 * b1x) / det
    };
  }

  function positiveFraction(value) {
    const result = value % 1;
    return result < 0 ? result + 1 : result;
  }

  function phaseIndexRange(params, directionIndex, fraction) {
    const geometry = getDendriteGeometry(params);
    const k = geometry.waveVectorMagnitude;
    const direction = geometry.directions[directionIndex];
    const corners = [
      [0, 0],
      [params.arenaWidthMeters, 0],
      [0, params.arenaHeightMeters],
      [params.arenaWidthMeters, params.arenaHeightMeters]
    ];
    const values = corners.map((corner) => k * (direction[0] * corner[0] + direction[1] * corner[1]) / TAU);
    return {
      min: Math.floor(Math.min(...values) - fraction) - 1,
      max: Math.ceil(Math.max(...values) - fraction) + 1
    };
  }

  function decodePositionWithModules(x, y, params, ratios) {
    assertValidParams(params);
    const moduleRatios = ratios || [1, 1.42, 1.96];
    const moduleParams = moduleRatios.map((ratio) => {
      const copy = Object.assign({}, params, {
        gridSpacingMeters: clamp(params.gridSpacingMeters * ratio, 0.35, 2.5)
      });
      assertValidParams(copy);
      return copy;
    });
    const targetPhases = moduleParams.map((module) => spatialRelativePhases(x, y, module));
    const baseParams = moduleParams[0];
    const fraction0 = positiveFraction(targetPhases[0][0] / TAU);
    const fraction1 = positiveFraction(targetPhases[0][1] / TAU);
    const range0 = phaseIndexRange(baseParams, 0, fraction0);
    const range1 = phaseIndexRange(baseParams, 1, fraction1);
    let best = null;
    let bestError = Infinity;
    for (let n0 = range0.min; n0 <= range0.max; n0 += 1) {
      for (let n1 = range1.min; n1 <= range1.max; n1 += 1) {
        const candidate = positionFromPhaseCoordinates(n0 + fraction0, n1 + fraction1, baseParams);
        if (candidate.x < -1e-9 || candidate.x > baseParams.arenaWidthMeters + 1e-9 || candidate.y < -1e-9 || candidate.y > baseParams.arenaHeightMeters + 1e-9) {
          continue;
        }
        let squaredPhaseError = 0;
        for (let moduleIndex = 0; moduleIndex < moduleParams.length; moduleIndex += 1) {
          const candidatePhases = spatialRelativePhases(candidate.x, candidate.y, moduleParams[moduleIndex]);
          for (let d = 0; d < 3; d += 1) {
            const difference = circularDifference(candidatePhases[d], targetPhases[moduleIndex][d]);
            squaredPhaseError += difference * difference;
          }
        }
        if (squaredPhaseError < bestError) {
          bestError = squaredPhaseError;
          best = candidate;
        }
      }
    }
    if (!best) {
      best = { x: params.arenaWidthMeters / 2, y: params.arenaHeightMeters / 2 };
      bestError = Infinity;
    }
    return {
      x: best.x,
      y: best.y,
      errorMeters: Math.hypot(best.x - x, best.y - y),
      squaredPhaseError: bestError,
      moduleRatios: moduleRatios.slice()
    };
  }

  function simulateSession(input, overrides) {
    const params = typeof input === 'string' ? createParams(input, overrides) : input;
    assertValidParams(params);
    const trajectory = generateTrajectory(params);
    const integration = integrateVco(trajectory, params);
    const spikes = generateSpikes(trajectory, integration, params);
    const observed = computeObservedRateMap(integration.samples, params);
    const theoretical = computeTheoreticalRateMap(params);
    const autocorrelogram = computeAutocorrelogram(observed.rateMap);
    const theoreticalAutocorrelogram = computeAutocorrelogram(theoretical.rateMap);
    const gridness = computeGridness(autocorrelogram);
    const theoreticalGridness = computeGridness(theoreticalAutocorrelogram);
    const precession = analyzePhasePrecession(spikes);
    const decoding = decodePositionWithModules(
      params.arenaWidthMeters * 0.37,
      params.arenaHeightMeters * 0.61,
      params
    );
    return {
      params: Object.assign({}, params),
      trajectory,
      integration,
      spikes,
      observed,
      theoretical,
      autocorrelogram,
      theoreticalAutocorrelogram,
      gridness,
      theoreticalGridness,
      precession,
      decoding
    };
  }

  function canonicalize(value) {
    if (Array.isArray(value)) return value.map(canonicalize);
    if (isPlainObject(value)) {
      const output = {};
      for (const key of Object.keys(value).sort()) {
        output[key] = canonicalize(value[key]);
      }
      return output;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError('cannot serialize a non-finite number');
      if (Object.is(value, -0)) return 0;
      return Number(value.toPrecision(12));
    }
    return value;
  }

  function validateWorkspace(input) {
    if (!isPlainObject(input)) throw new TypeError('workspace must be a plain object');
    const expected = ['schema', 'version', 'presetId', 'params', 'ui'].sort();
    const actual = Object.keys(input).sort();
    if (actual.join('|') !== expected.join('|')) {
      throw new TypeError('workspace keys must be exactly: ' + expected.join(', '));
    }
    if (input.schema !== WORKSPACE_SCHEMA) throw new TypeError('workspace schema mismatch');
    if (input.version !== VERSION) throw new TypeError('workspace version must be 1');
    if (!PRESETS.some((preset) => preset.id === input.presetId)) throw new TypeError('workspace presetId is not recognized');
    assertValidParams(input.params);
    if (!isPlainObject(input.ui)) throw new TypeError('workspace ui must be a plain object');
    const uiKeys = Object.keys(input.ui).sort();
    if (uiKeys.join('|') !== ['playbackSeconds', 'theme'].join('|')) {
      throw new TypeError('workspace ui keys must be exactly: playbackSeconds, theme');
    }
    if (!['light', 'dark'].includes(input.ui.theme)) throw new TypeError('workspace theme must be light or dark');
    if (!finiteNumber(input.ui.playbackSeconds) || input.ui.playbackSeconds < 0 || input.ui.playbackSeconds > input.params.durationSeconds) {
      throw new TypeError('workspace playbackSeconds must be within the simulation duration');
    }
    return canonicalize(JSON.parse(JSON.stringify(input)));
  }

  function createWorkspace(presetId, params, ui) {
    const workspace = {
      schema: WORKSPACE_SCHEMA,
      version: VERSION,
      presetId,
      params: Object.assign({}, params),
      ui: {
        theme: ui && ui.theme === 'light' ? 'light' : 'dark',
        playbackSeconds: finiteNumber(ui && ui.playbackSeconds) ? clamp(ui.playbackSeconds, 0, params.durationSeconds) : 0
      }
    };
    return validateWorkspace(workspace);
  }

  function serializeWorkspace(workspace) {
    return JSON.stringify(canonicalize(validateWorkspace(workspace)), null, 2) + '\n';
  }

  function deserializeWorkspace(serialized) {
    if (typeof serialized !== 'string' || serialized.length === 0 || serialized.length > 1024 * 1024) {
      throw new TypeError('workspace JSON must be a non-empty string within the size limit');
    }
    let parsed;
    try {
      parsed = JSON.parse(serialized);
    } catch (error) {
      throw new TypeError('workspace JSON parse failure: ' + error.message);
    }
    return validateWorkspace(parsed);
  }

  function csvEscape(value) {
    const stringInput = typeof value === 'string';
    let text;
    if (value === null || value === undefined) {
      text = '';
    } else if (typeof value === 'number') {
      if (!Number.isFinite(value)) throw new TypeError('cannot export a non-finite number to CSV');
      text = String(Number(value.toPrecision(12)));
    } else {
      text = String(value);
    }
    text = text.replace(/\0/g, '');
    if (stringInput && (/^\s*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text))) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function exportCsv(rows, columns) {
    if (!Array.isArray(rows)) throw new TypeError('rows must be an array');
    if (!Array.isArray(columns) || columns.length === 0) throw new TypeError('columns must be a non-empty array');
    for (const column of columns) {
      if (!isPlainObject(column) || typeof column.key !== 'string' || typeof column.label !== 'string' || column.key.length === 0) {
        throw new TypeError('each CSV column must define string key and label values');
      }
    }
    const lines = [columns.map((column) => csvEscape(column.label)).join(',')];
    for (const row of rows) {
      if (!isPlainObject(row)) throw new TypeError('each CSV row must be a plain object');
      lines.push(columns.map((column) => {
        const value = Object.prototype.hasOwnProperty.call(row, column.key) ? row[column.key] : undefined;
        return csvEscape(value);
      }).join(','));
    }
    return lines.join('\r\n') + '\r\n';
  }

  function exportSpikesCsv(spikes) {
    return exportCsv(spikes, [
      { key: 'time', label: 'time_seconds' },
      { key: 'x', label: 'x_meters' },
      { key: 'y', label: 'y_meters' },
      { key: 'thetaPhaseDeg', label: 'theta_phase_degrees' },
      { key: 'precessionPositionMeters', label: 'field_longitudinal_position_meters' },
      { key: 'rateHz', label: 'vco_rate_hz' },
      { key: 'centerN0', label: 'lattice_index_0' },
      { key: 'centerN1', label: 'lattice_index_1' }
    ]);
  }

  function exportTrajectoryCsv(trajectory) {
    const rows = [];
    for (let i = 0; i < trajectory.times.length; i += 1) {
      const velocity = trajectoryVelocityAt(trajectory, Math.min(i, trajectory.times.length - 2));
      rows.push({
        time: trajectory.times[i],
        x: trajectory.xs[i],
        y: trajectory.ys[i],
        vx: velocity.x,
        vy: velocity.y
      });
    }
    return exportCsv(rows, [
      { key: 'time', label: 'time_seconds' },
      { key: 'x', label: 'x_meters' },
      { key: 'y', label: 'y_meters' },
      { key: 'vx', label: 'velocity_x_mps' },
      { key: 'vy', label: 'velocity_y_mps' }
    ]);
  }

  function markdownEscape(value) {
    return String(value).replace(/\|/g, '\\|').replace(/`/g, '\\`');
  }

  function formatMetric(value, digits) {
    return finiteNumber(value) ? Number(value.toPrecision(digits || 5)).toString() : 'not available';
  }

  function exportMarkdownLabSheet(session, presetName) {
    if (!session || !session.params) throw new TypeError('a simulation session is required');
    const params = session.params;
    const lines = [
      '# HippocampalGridTheta neurophysiology lab sheet',
      '',
      '## Experiment configuration',
      '',
      '| Quantity | Value |',
      '| --- | --- |',
      '| Preset | ' + markdownEscape(presetName || 'Custom configuration') + ' |',
      '| Theta frequency | ' + formatMetric(params.thetaHz) + ' Hz |',
      '| Grid spacing | ' + formatMetric(params.gridSpacingMeters) + ' m |',
      '| Orientation | ' + formatMetric(params.orientationDeg) + ' deg |',
      '| Velocity noise | ' + formatMetric(params.velocityNoiseMetersPerSqrtSecond) + ' m per sqrt(s) |',
      '| Border reset enabled | ' + (params.landmarkReset ? 'yes' : 'no') + ' |',
      '| Sensory correction time constant | ' + formatMetric(params.sensoryCorrectionTimeSeconds) + ' s |',
      '| Trajectory type | ' + markdownEscape(params.trajectoryType) + ' |',
      '',
      '## Measured outcomes',
      '',
      '| Measure | Value |',
      '| --- | --- |',
      '| Sargolini gridness score | ' + formatMetric(session.gridness && session.gridness.score) + ' |',
      '| Correlation at 60 deg | ' + formatMetric(session.gridness && session.gridness.correlations.deg60) + ' |',
      '| Correlation at 120 deg | ' + formatMetric(session.gridness && session.gridness.correlations.deg120) + ' |',
      '| Phase precession slope | ' + formatMetric(session.precession && session.precession.slopeRadPerMeter) + ' rad per m |',
      '| Circular-linear correlation | ' + formatMetric(session.precession && session.precession.circularLinearCorrelation) + ' |',
      '| Spike count | ' + formatMetric(session.spikes && session.spikes.length, 8) + ' |',
      '| Border reset count | ' + formatMetric(session.integration && session.integration.resetCount, 8) + ' |',
      '| Final path integration error | ' + formatMetric(session.integration && session.integration.finalErrorMeters) + ' m |',
      '',
      '## Analysis notes',
      '',
      '1. The three dendritic axes are spaced by 60 deg as unsigned axes. Their signed propagation vectors are separated by 120 deg, so the three wave vectors sum to zero and produce a triangular lattice with hexagonal symmetry.',
      '2. The Sargolini score is min(r60, r120) minus max(r30, r90, r150), computed from Pearson spatial autocorrelations.',
      '3. Phase precession slope is estimated after circular unwrapping within contiguous firing-field traversals.',
      '4. Velocity noise is integrated as controlled displacement noise in the path integrator. Landmark stabilization applies continuous sensory correction, and border contact applies an exact phase reset of the estimated position and all three VCO phases.',
      ''
    ];
    return lines.join('\n');
  }

  return Object.freeze({
    TAU,
    VERSION,
    WORKSPACE_SCHEMA,
    DEFAULT_PARAMS,
    PRESETS,
    listPresets,
    getPreset,
    createParams,
    validateParams,
    waveVectorMagnitude,
    getDendriteGeometry,
    spatialRelativePhases,
    interferenceFromRelativePhases,
    spatialRateAt,
    solveLatticePoint,
    nearestLatticeCenter,
    generateOpenFieldTrajectory,
    generateLinearTrackTrajectory,
    generateTrajectory,
    trajectoryVelocityAt,
    integrateVco,
    computeObservedRateMap,
    computeTheoreticalRateMap,
    computeAutocorrelogram,
    rotationalCorrelation,
    computeGridness,
    circularLinearCorrelation,
    preferredPrecessionPhase,
    generateSpikes,
    analyzePhasePrecession,
    positionFromPhaseCoordinates,
    phaseIndexRange,
    decodePositionWithModules,
    simulateSession,
    createWorkspace,
    validateWorkspace,
    serializeWorkspace,
    deserializeWorkspace,
    csvEscape,
    exportCsv,
    exportSpikesCsv,
    exportTrajectoryCsv,
    exportMarkdownLabSheet,
    wrapPi,
    circularDifference,
    createRng,
    pearsonCorrelation
  });
});
