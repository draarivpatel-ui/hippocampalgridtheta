(function () {
  'use strict';

  const Engine = window.HippocampalGridThetaEngine;
  const STORAGE_KEY = 'hippocampalgridtheta.workspace.v1';
  const PLAYBACK_SPEED = 4;

  const elements = {
    offlineState: document.getElementById('offlineState'),
    themeToggle: document.getElementById('themeToggle'),
    presetSelect: document.getElementById('presetSelect'),
    gridSpacingInput: document.getElementById('gridSpacingInput'),
    gridSpacingValue: document.getElementById('gridSpacingValue'),
    orientationInput: document.getElementById('orientationInput'),
    orientationValue: document.getElementById('orientationValue'),
    noiseInput: document.getElementById('noiseInput'),
    noiseValue: document.getElementById('noiseValue'),
    landmarkResetInput: document.getElementById('landmarkResetInput'),
    playPauseButton: document.getElementById('playPauseButton'),
    playbackInput: document.getElementById('playbackInput'),
    playbackValue: document.getElementById('playbackValue'),
    simulationStatus: document.getElementById('simulationStatus'),
    exportJsonButton: document.getElementById('exportJsonButton'),
    importJsonInput: document.getElementById('importJsonInput'),
    exportSpikesButton: document.getElementById('exportSpikesButton'),
    exportTrajectoryButton: document.getElementById('exportTrajectoryButton'),
    exportMarkdownButton: document.getElementById('exportMarkdownButton'),
    gridnessMetric: document.getElementById('gridnessMetric'),
    slopeMetric: document.getElementById('slopeMetric'),
    spikeMetric: document.getElementById('spikeMetric'),
    resetMetric: document.getElementById('resetMetric'),
    decodeMetric: document.getElementById('decodeMetric'),
    arenaReadout: document.getElementById('arenaReadout'),
    gridnessReadout: document.getElementById('gridnessReadout'),
    phaseReadout: document.getElementById('phaseReadout'),
    arenaCanvas: document.getElementById('arenaCanvas'),
    autocorrCanvas: document.getElementById('autocorrCanvas'),
    phaseCanvas: document.getElementById('phaseCanvas')
  };

  const state = {
    presetId: 'canonical-mec-module-1',
    params: null,
    session: null,
    theme: 'dark',
    playbackSeconds: 0,
    playing: false,
    animationFrame: 0,
    lastFrameTime: 0,
    simulationTimer: 0,
    saveTimer: 0,
    simulationVersion: 0,
    autocorrCacheKey: '',
    lastPlaybackAutosave: 0
  };

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function formatNumber(value, digits) {
    if (!Number.isFinite(value)) return 'n/a';
    return Number(value).toFixed(digits);
  }

  function formatSigned(value, digits) {
    if (!Number.isFinite(value)) return 'n/a';
    return (value >= 0 ? '+' : '') + Number(value).toFixed(digits);
  }

  function setStatus(text) {
    elements.simulationStatus.textContent = text;
  }

  function selectedPresetName() {
    try {
      return Engine.getPreset(state.presetId).name;
    } catch (error) {
      return 'Custom configuration';
    }
  }

  function populatePresets() {
    elements.presetSelect.textContent = '';
    for (const preset of Engine.listPresets()) {
      const option = document.createElement('option');
      option.value = preset.id;
      option.textContent = preset.name;
      option.title = preset.description;
      elements.presetSelect.appendChild(option);
    }
  }

  function loadSavedWorkspace() {
    try {
      const serialized = window.localStorage.getItem(STORAGE_KEY);
      if (!serialized) return false;
      const workspace = Engine.deserializeWorkspace(serialized);
      state.presetId = workspace.presetId;
      state.params = workspace.params;
      state.theme = workspace.ui.theme;
      state.playbackSeconds = workspace.ui.playbackSeconds;
      return true;
    } catch (error) {
      window.localStorage.removeItem(STORAGE_KEY);
      return false;
    }
  }

  function workspaceObject() {
    return Engine.createWorkspace(state.presetId, state.params, {
      theme: state.theme,
      playbackSeconds: state.playbackSeconds
    });
  }

  function saveWorkspace() {
    if (!state.params) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, Engine.serializeWorkspace(workspaceObject()));
    } catch (error) {
      setStatus('autosave unavailable');
    }
  }

  function scheduleSave() {
    window.clearTimeout(state.saveTimer);
    state.saveTimer = window.setTimeout(saveWorkspace, 350);
  }

  function syncControls() {
    if (!state.params) return;
    elements.presetSelect.value = state.presetId;
    elements.gridSpacingInput.value = state.params.gridSpacingMeters;
    elements.orientationInput.value = state.params.orientationDeg;
    elements.noiseInput.value = state.params.velocityNoiseMetersPerSqrtSecond;
    elements.landmarkResetInput.checked = state.params.landmarkReset;
    elements.playbackInput.max = state.params.durationSeconds;
    elements.playbackInput.value = state.playbackSeconds;
    syncControlOutputs();
  }

  function syncControlOutputs() {
    if (!state.params) return;
    elements.gridSpacingValue.textContent = formatNumber(state.params.gridSpacingMeters, 2) + ' m';
    elements.orientationValue.textContent = formatNumber(state.params.orientationDeg, 1) + ' deg';
    elements.noiseValue.textContent = formatNumber(state.params.velocityNoiseMetersPerSqrtSecond, 3);
    elements.playbackValue.textContent = formatNumber(state.playbackSeconds, 2) + ' s';
  }

  function applyTheme() {
    document.documentElement.dataset.theme = state.theme;
    elements.themeToggle.textContent = state.theme + ' theme';
    elements.themeToggle.setAttribute('aria-pressed', state.theme === 'dark' ? 'true' : 'false');
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', state.theme === 'dark' ? '#080d18' : '#edf3f8');
  }

  function scheduleSimulation() {
    syncControlOutputs();
    setStatus('computing');
    window.clearTimeout(state.simulationTimer);
    state.simulationTimer = window.setTimeout(runSimulation, 120);
    scheduleSave();
  }

  function runSimulation() {
    if (!state.params) return;
    const started = performance.now();
    try {
      state.session = Engine.simulateSession(state.params);
      state.simulationVersion += 1;
      state.playbackSeconds = clamp(state.playbackSeconds, 0, state.params.durationSeconds);
      elements.playbackInput.max = state.params.durationSeconds;
      elements.playbackInput.value = state.playbackSeconds;
      updateMetrics();
      renderAll();
      saveWorkspace();
      setStatus('ready in ' + Math.max(1, Math.round(performance.now() - started)) + ' ms');
    } catch (error) {
      console.error(error);
      setStatus('simulation error');
    }
  }

  function updateMetrics() {
    const session = state.session;
    if (!session) return;
    const gridness = session.gridness.score;
    const slope = session.precession.slopeRadPerMeter;
    elements.gridnessMetric.textContent = formatSigned(gridness, 3);
    elements.slopeMetric.textContent = formatSigned(slope, 2) + ' rad/m';
    elements.spikeMetric.textContent = String(session.spikes.length);
    elements.resetMetric.textContent = String(session.integration.resetCount);
    elements.decodeMetric.textContent = session.decoding.errorMeters < 0.001 ? '< 1 mm' : formatNumber(session.decoding.errorMeters, 3) + ' m';
    elements.arenaReadout.textContent = session.spikes.length + ' spikes, noise ' + formatNumber(state.params.velocityNoiseMetersPerSqrtSecond, 3);
    elements.gridnessReadout.textContent = 'S ' + formatSigned(gridness, 3) + ', r60 ' + formatSigned(session.gridness.correlations.deg60, 2);
    elements.phaseReadout.textContent = 'slope ' + formatSigned(slope, 2) + ' rad/m, rcl ' + formatNumber(session.precession.circularLinearCorrelation, 2);
    syncControlOutputs();
  }

  function download(filename, content, type) {
    const blob = new Blob([content], { type });
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 500);
  }

  function exportWorkspaceJson() {
    download('hippocampalgridtheta-workspace.json', Engine.serializeWorkspace(workspaceObject()), 'application/json');
  }

  function exportSpikesCsv() {
    if (!state.session) return;
    download('hippocampalgridtheta-spikes.csv', Engine.exportSpikesCsv(state.session.spikes), 'text/csv');
  }

  function exportTrajectoryCsv() {
    if (!state.session) return;
    download('hippocampalgridtheta-trajectory.csv', Engine.exportTrajectoryCsv(state.session.trajectory), 'text/csv');
  }

  function exportMarkdown() {
    if (!state.session) return;
    download('hippocampalgridtheta-lab-sheet.md', Engine.exportMarkdownLabSheet(state.session, selectedPresetName()), 'text/markdown');
  }

  function importWorkspace(file) {
    if (!file) return;
    file.text().then((text) => {
      const workspace = Engine.deserializeWorkspace(text);
      pausePlayback();
      state.presetId = workspace.presetId;
      state.params = workspace.params;
      state.theme = workspace.ui.theme;
      state.playbackSeconds = workspace.ui.playbackSeconds;
      applyTheme();
      syncControls();
      runSimulation();
      setStatus('workspace imported');
    }).catch((error) => {
      console.error(error);
      setStatus('import rejected');
    }).finally(() => {
      elements.importJsonInput.value = '';
    });
  }

  function pausePlayback() {
    state.playing = false;
    elements.playPauseButton.textContent = 'play';
    if (state.animationFrame) window.cancelAnimationFrame(state.animationFrame);
    state.animationFrame = 0;
    saveWorkspace();
  }

  function startPlayback() {
    if (!state.session) return;
    if (state.playbackSeconds >= state.params.durationSeconds) state.playbackSeconds = 0;
    state.playing = true;
    state.lastFrameTime = 0;
    elements.playPauseButton.textContent = 'pause';
    state.animationFrame = window.requestAnimationFrame(stepPlayback);
  }

  function stepPlayback(timestamp) {
    if (!state.playing) return;
    if (!state.lastFrameTime) state.lastFrameTime = timestamp;
    const elapsed = (timestamp - state.lastFrameTime) / 1000;
    state.lastFrameTime = timestamp;
    state.playbackSeconds += elapsed * PLAYBACK_SPEED;
    if (state.playbackSeconds >= state.params.durationSeconds) {
      state.playbackSeconds = 0;
    }
    if (Math.abs(state.playbackSeconds - state.lastPlaybackAutosave) > 5) {
      state.lastPlaybackAutosave = state.playbackSeconds;
      scheduleSave();
    }
    elements.playbackInput.value = state.playbackSeconds;
    syncControlOutputs();
    renderAll();
    state.animationFrame = window.requestAnimationFrame(stepPlayback);
  }

  function setPlayback(value) {
    state.playbackSeconds = clamp(Number(value) || 0, 0, state.params ? state.params.durationSeconds : 0);
    syncControlOutputs();
    renderAll();
    scheduleSave();
  }

  function canvasColors() {
    if (state.theme === 'light') {
      return {
        background: '#f7fbff',
        panel: '#eef5fa',
        text: '#102033',
        muted: '#52677e',
        grid: '#b8c9da',
        trajectory: '#087e9b',
        trajectoryFull: 'rgba(8, 126, 155, 0.24)',
        estimate: 'rgba(166, 37, 82, 0.62)',
        spike: '#b95c00',
        reset: '#157b31',
        animal: '#102033',
        membrane: '#087e9b',
        positive: '#e07b22',
        negative: '#4b65c7'
      };
    }
    return {
      background: '#070b13',
      panel: '#0d1524',
      text: '#edf4ff',
      muted: '#9eb0c9',
      grid: '#29405f',
      trajectory: '#61daf2',
      trajectoryFull: 'rgba(97, 218, 242, 0.22)',
      estimate: 'rgba(255, 111, 145, 0.68)',
      spike: '#ffb44d',
      reset: '#96ff9c',
      animal: '#ffffff',
      membrane: '#61daf2',
      positive: '#ffb44d',
      negative: '#7188ff'
    };
  }

  function prepareCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    const ratio = Math.min(2.5, window.devicePixelRatio || 1);
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    return { ctx, width, height };
  }

  function paletteInterpolation(stops, value) {
    const t = clamp(value, 0, 1);
    for (let i = 0; i < stops.length - 1; i += 1) {
      const a = stops[i];
      const b = stops[i + 1];
      if (t >= a[0] && t <= b[0]) {
        const local = (t - a[0]) / Math.max(1e-12, b[0] - a[0]);
        const rgb = a[1].map((channel, index) => Math.round(channel + (b[1][index] - channel) * local));
        return 'rgb(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ')';
      }
    }
    const last = stops[stops.length - 1][1];
    return 'rgb(' + last[0] + ', ' + last[1] + ', ' + last[2] + ')';
  }

  function heatColor(value) {
    return paletteInterpolation([
      [0, [7, 11, 19]],
      [0.35, [20, 57, 104]],
      [0.68, [30, 174, 190]],
      [1, [255, 184, 82]]
    ], Math.pow(clamp(value, 0, 1), 0.58));
  }

  function divergenceColor(value, colors) {
    const t = clamp((value + 1) / 2, 0, 1);
    if (t < 0.5) {
      const local = t / 0.5;
      return paletteInterpolation([
        [0, state.theme === 'light' ? [74, 87, 180] : [55, 67, 158]],
        [1, state.theme === 'light' ? [247, 251, 255] : [10, 14, 24]]
      ], local);
    }
    const local = (t - 0.5) / 0.5;
    return paletteInterpolation([
      [0, state.theme === 'light' ? [247, 251, 255] : [10, 14, 24]],
      [1, state.theme === 'light' ? [198, 91, 16] : [255, 177, 73]]
    ], local);
  }

  function drawText(ctx, text, x, y, color, align) {
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, x, y);
  }

  function trajectoryPositionAt(trajectory, time) {
    const indexFloat = clamp(time / trajectory.dt, 0, trajectory.times.length - 1);
    const index = Math.min(trajectory.times.length - 2, Math.floor(indexFloat));
    const fraction = clamp(indexFloat - index, 0, 1);
    return {
      x: trajectory.xs[index] + (trajectory.xs[index + 1] - trajectory.xs[index]) * fraction,
      y: trajectory.ys[index] + (trajectory.ys[index + 1] - trajectory.ys[index]) * fraction
    };
  }

  function drawArena() {
    const session = state.session;
    if (!session) return;
    const colors = canvasColors();
    const prepared = prepareCanvas(elements.arenaCanvas);
    const ctx = prepared.ctx;
    const width = prepared.width;
    const height = prepared.height;
    const params = session.params;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    const margin = Math.max(18, Math.min(width, height) * 0.045);
    const scale = Math.min((width - margin * 2) / params.arenaWidthMeters, (height - margin * 2) / params.arenaHeightMeters);
    const plotWidth = params.arenaWidthMeters * scale;
    const plotHeight = params.arenaHeightMeters * scale;
    const originX = (width - plotWidth) / 2;
    const originY = (height - plotHeight) / 2;
    function mapX(x) {
      return originX + x / params.arenaWidthMeters * plotWidth;
    }
    function mapY(y) {
      return originY + plotHeight - y / params.arenaHeightMeters * plotHeight;
    }
    const observed = session.observed;
    let maximumRate = 1e-9;
    for (const row of observed.rateMap) {
      for (const value of row) maximumRate = Math.max(maximumRate, value);
    }
    for (let row = 0; row < observed.binsY; row += 1) {
      for (let col = 0; col < observed.binsX; col += 1) {
        const x0 = mapX(col / observed.binsX * params.arenaWidthMeters);
        const x1 = mapX((col + 1) / observed.binsX * params.arenaWidthMeters);
        const y0 = mapY((row + 1) / observed.binsY * params.arenaHeightMeters);
        const y1 = mapY(row / observed.binsY * params.arenaHeightMeters);
        ctx.fillStyle = heatColor(observed.rateMap[row][col] / maximumRate);
        ctx.fillRect(x0, y0, x1 - x0 + 0.5, y1 - y0 + 0.5);
      }
    }
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(originX, originY, plotWidth, plotHeight);
    const trajectory = session.trajectory;
    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.trajectoryFull;
    ctx.beginPath();
    for (let i = 0; i < trajectory.times.length; i += 4) {
      const x = mapX(trajectory.xs[i]);
      const y = mapY(trajectory.ys[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (params.velocityNoiseMetersPerSqrtSecond > 0) {
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = colors.estimate;
      ctx.beginPath();
      let started = false;
      for (let i = 0; i < session.integration.samples.length; i += 12) {
        const sample = session.integration.samples[i];
        if (sample.time > state.playbackSeconds) break;
        const x = mapX(sample.estX);
        const y = mapY(sample.estY);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
      ctx.restore();
    }
    const currentIndex = clamp(Math.floor(state.playbackSeconds / trajectory.dt), 0, trajectory.times.length - 1);
    ctx.lineWidth = 2;
    ctx.strokeStyle = colors.trajectory;
    ctx.beginPath();
    for (let i = 0; i <= currentIndex; i += 1) {
      const x = mapX(trajectory.xs[i]);
      const y = mapY(trajectory.ys[i]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = colors.spike;
    for (const spike of session.spikes) {
      if (spike.time > state.playbackSeconds) break;
      ctx.beginPath();
      ctx.arc(mapX(spike.x), mapY(spike.y), 1.8, 0, Engine.TAU);
      ctx.fill();
    }
    ctx.strokeStyle = colors.reset;
    ctx.lineWidth = 1.4;
    for (const sample of session.integration.samples) {
      if (sample.time > state.playbackSeconds) break;
      if (!sample.resetApplied) continue;
      const x = mapX(sample.x);
      const y = mapY(sample.y);
      ctx.beginPath();
      ctx.moveTo(x - 3, y - 3);
      ctx.lineTo(x + 3, y + 3);
      ctx.moveTo(x + 3, y - 3);
      ctx.lineTo(x - 3, y + 3);
      ctx.stroke();
    }
    const animal = trajectoryPositionAt(trajectory, state.playbackSeconds);
    const animalX = mapX(animal.x);
    const animalY = mapY(animal.y);
    ctx.fillStyle = colors.animal;
    ctx.beginPath();
    ctx.arc(animalX, animalY, 5, 0, Engine.TAU);
    ctx.fill();
    ctx.strokeStyle = colors.trajectory;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(animalX, animalY, 8, 0, Engine.TAU);
    ctx.stroke();
    const scaleMeters = params.arenaWidthMeters >= 2 ? 0.5 : 0.25;
    const scalePixels = scaleMeters * scale;
    const scaleY = originY + plotHeight + Math.min(15, margin * 0.5);
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(originX, scaleY);
    ctx.lineTo(originX + scalePixels, scaleY);
    ctx.stroke();
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    drawText(ctx, scaleMeters + ' m', originX + scalePixels + 6, scaleY, colors.muted);
    drawText(ctx, params.velocityNoiseMetersPerSqrtSecond > 0 ? 'solid path: true, dashed: path integrator' : 'solid path: true trajectory', originX + 4, originY + 12, colors.muted);
  }

  function drawAutocorrelogram() {
    const session = state.session;
    if (!session) return;
    const rect = elements.autocorrCanvas.getBoundingClientRect();
    const cacheKey = [state.simulationVersion, state.theme, Math.round(rect.width), Math.round(rect.height), window.devicePixelRatio || 1].join('|');
    if (cacheKey === state.autocorrCacheKey) return;
    const colors = canvasColors();
    const prepared = prepareCanvas(elements.autocorrCanvas);
    const ctx = prepared.ctx;
    const width = prepared.width;
    const height = prepared.height;
    const autocorr = session.autocorrelogram;
    const values = autocorr.values;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    const margin = Math.max(22, Math.min(width, height) * 0.07);
    const plotWidth = width - margin * 2;
    const plotHeight = height - margin * 2;
    const cellX = plotWidth / autocorr.cols;
    const cellY = plotHeight / autocorr.rows;
    for (let row = 0; row < autocorr.rows; row += 1) {
      for (let col = 0; col < autocorr.cols; col += 1) {
        ctx.fillStyle = divergenceColor(values[row][col], colors);
        ctx.fillRect(margin + col * cellX, margin + row * cellY, cellX + 0.4, cellY + 0.4);
      }
    }
    ctx.strokeStyle = colors.text;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(margin, margin, plotWidth, plotHeight);
    const centerX = margin + (autocorr.centerCol + 0.5) * cellX;
    const centerY = margin + (autocorr.centerRow + 0.5) * cellY;
    ctx.strokeStyle = colors.muted;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(centerX, margin);
    ctx.lineTo(centerX, margin + plotHeight);
    ctx.moveTo(margin, centerY);
    ctx.lineTo(margin + plotWidth, centerY);
    ctx.stroke();
    const params = session.params;
    const lagBinsX = params.gridSpacingMeters / params.arenaWidthMeters * autocorr.sourceCols;
    const lagBinsY = params.gridSpacingMeters / params.arenaHeightMeters * autocorr.sourceRows;
    const radiusX = lagBinsX * cellX;
    const radiusY = lagBinsY * cellY;
    ctx.strokeStyle = colors.trajectory;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(centerX, centerY, radiusX, radiusY, 0, 0, Engine.TAU);
    ctx.stroke();
    ctx.setLineDash([]);
    const orientation = params.orientationDeg * Math.PI / 180 + Math.PI / 6;
    ctx.fillStyle = colors.spike;
    for (let i = 0; i < 6; i += 1) {
      const angle = orientation + i * Math.PI / 3;
      ctx.beginPath();
      ctx.arc(centerX + Math.cos(angle) * radiusX, centerY - Math.sin(angle) * radiusY, 3.2, 0, Engine.TAU);
      ctx.fill();
    }
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    drawText(ctx, '-1', margin - 4, centerY, colors.muted, 'right');
    drawText(ctx, '+1 lag x', margin + plotWidth + 5, centerY, colors.muted, 'left');
    drawText(ctx, 'lag y', centerX, margin - 10, colors.muted, 'center');
    drawText(ctx, 'blue negative, orange positive', margin + 5, margin + plotHeight - 12, colors.muted);
    state.autocorrCacheKey = cacheKey;
  }

  function drawPhaseCanvas() {
    const session = state.session;
    if (!session) return;
    const colors = canvasColors();
    const prepared = prepareCanvas(elements.phaseCanvas);
    const ctx = prepared.ctx;
    const width = prepared.width;
    const height = prepared.height;
    const params = session.params;
    ctx.fillStyle = colors.background;
    ctx.fillRect(0, 0, width, height);
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    const membraneBottom = Math.max(110, height * 0.42);
    const membraneLeft = 48;
    const membraneRight = width - 20;
    const membraneTop = 20;
    const membranePlotBottom = membraneBottom - 24;
    const windowSeconds = Math.min(2.5, Math.max(1.2, params.durationSeconds / 20));
    let windowStart = clamp(state.playbackSeconds - windowSeconds * 0.5, 0, Math.max(0, params.durationSeconds - windowSeconds));
    const windowEnd = windowStart + windowSeconds;
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(membraneLeft, membraneTop, membraneRight - membraneLeft, membranePlotBottom - membraneTop);
    ctx.stroke();
    const minMv = -10;
    const maxMv = 12;
    function membraneX(time) {
      return membraneLeft + (time - windowStart) / windowSeconds * (membraneRight - membraneLeft);
    }
    function membraneY(value) {
      return membranePlotBottom - (value - minMv) / (maxMv - minMv) * (membranePlotBottom - membraneTop);
    }
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 0.7;
    for (const value of [-5, 0, 5, 10]) {
      const y = membraneY(value);
      ctx.beginPath();
      ctx.moveTo(membraneLeft, y);
      ctx.lineTo(membraneRight, y);
      ctx.stroke();
      drawText(ctx, String(value), membraneLeft - 7, y, colors.muted, 'right');
    }
    ctx.strokeStyle = colors.membrane;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let drawing = false;
    for (const sample of session.integration.samples) {
      if (sample.time < windowStart) continue;
      if (sample.time > windowEnd) break;
      const x = membraneX(sample.time);
      const y = membraneY(sample.membraneMv);
      if (!drawing) {
        ctx.moveTo(x, y);
        drawing = true;
      } else {
        ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
    ctx.strokeStyle = colors.spike;
    ctx.lineWidth = 1.1;
    for (const spike of session.spikes) {
      if (spike.time < windowStart) continue;
      if (spike.time > windowEnd) break;
      const x = membraneX(spike.time);
      ctx.beginPath();
      ctx.moveTo(x, membranePlotBottom);
      ctx.lineTo(x, membranePlotBottom - 9);
      ctx.stroke();
    }
    const playbackX = membraneX(clamp(state.playbackSeconds, windowStart, windowEnd));
    ctx.strokeStyle = colors.text;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.moveTo(playbackX, membraneTop);
    ctx.lineTo(playbackX, membranePlotBottom);
    ctx.stroke();
    ctx.setLineDash([]);
    drawText(ctx, 'mV', membraneLeft - 32, membraneTop - 8, colors.muted);
    drawText(ctx, formatNumber(windowStart, 2) + ' s', membraneLeft, membranePlotBottom + 14, colors.muted);
    drawText(ctx, formatNumber(windowEnd, 2) + ' s', membraneRight, membranePlotBottom + 14, colors.muted, 'right');
    drawText(ctx, 'theta membrane with spike ticks', membraneLeft + 5, membraneTop + 11, colors.muted);

    const scatterTop = membraneBottom + 22;
    const scatterBottom = height - 34;
    const scatterLeft = 52;
    const scatterRight = width - 24;
    const maxPosition = Math.max(0.18, params.gridSpacingMeters * 0.42);
    function scatterX(position) {
      return scatterLeft + (position + maxPosition) / (2 * maxPosition) * (scatterRight - scatterLeft);
    }
    function scatterY(phaseDeg) {
      return scatterBottom - (phaseDeg + 180) / 360 * (scatterBottom - scatterTop);
    }
    ctx.strokeStyle = colors.grid;
    ctx.lineWidth = 1;
    ctx.strokeRect(scatterLeft, scatterTop, scatterRight - scatterLeft, scatterBottom - scatterTop);
    ctx.lineWidth = 0.7;
    for (const phase of [-180, -90, 0, 90, 180]) {
      const y = scatterY(phase);
      ctx.beginPath();
      ctx.moveTo(scatterLeft, y);
      ctx.lineTo(scatterRight, y);
      ctx.stroke();
      drawText(ctx, String(phase), scatterLeft - 8, y, colors.muted, 'right');
    }
    for (const pos of [-maxPosition, 0, maxPosition]) {
      const x = scatterX(pos);
      ctx.beginPath();
      ctx.moveTo(x, scatterTop);
      ctx.lineTo(x, scatterBottom);
      ctx.stroke();
      drawText(ctx, formatNumber(pos, 2), x, scatterBottom + 15, colors.muted, 'center');
    }
    ctx.fillStyle = colors.spike;
    let plotted = 0;
    for (const spike of session.spikes) {
      if (spike.time > state.playbackSeconds) break;
      const x = scatterX(spike.precessionPositionMeters);
      const y = scatterY(spike.thetaPhaseDeg);
      if (x < scatterLeft || x > scatterRight) continue;
      ctx.globalAlpha = 0.66;
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Engine.TAU);
      ctx.fill();
      plotted += 1;
    }
    ctx.globalAlpha = 1;
    const slopeDegPerMeter = session.precession.slopeRadPerMeter * 180 / Math.PI;
    const x0 = scatterX(-maxPosition);
    const y0 = scatterY(clamp(slopeDegPerMeter * -maxPosition, -180, 180));
    const x1 = scatterX(maxPosition);
    const y1 = scatterY(clamp(slopeDegPerMeter * maxPosition, -180, 180));
    ctx.strokeStyle = colors.reset;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
    drawText(ctx, 'field longitudinal position (m)', (scatterLeft + scatterRight) / 2, height - 10, colors.muted, 'center');
    drawText(ctx, 'theta phase (deg)', 13, (scatterTop + scatterBottom) / 2, colors.muted, 'center');
    drawText(ctx, plotted + ' spikes through playback time', scatterLeft + 5, scatterTop + 11, colors.muted);
  }

  function renderAll() {
    if (!state.session) return;
    drawArena();
    drawAutocorrelogram();
    drawPhaseCanvas();
  }

  function bindEvents() {
    elements.presetSelect.addEventListener('change', () => {
      pausePlayback();
      state.presetId = elements.presetSelect.value;
      state.params = Engine.createParams(state.presetId);
      state.playbackSeconds = 0;
      syncControls();
      scheduleSimulation();
    });
    elements.gridSpacingInput.addEventListener('input', () => {
      state.params = Object.assign({}, state.params, { gridSpacingMeters: Number(elements.gridSpacingInput.value) });
      state.playbackSeconds = 0;
      scheduleSimulation();
    });
    elements.orientationInput.addEventListener('input', () => {
      state.params = Object.assign({}, state.params, { orientationDeg: Number(elements.orientationInput.value) });
      scheduleSimulation();
    });
    elements.noiseInput.addEventListener('input', () => {
      state.params = Object.assign({}, state.params, { velocityNoiseMetersPerSqrtSecond: Number(elements.noiseInput.value) });
      scheduleSimulation();
    });
    elements.landmarkResetInput.addEventListener('change', () => {
      state.params = Object.assign({}, state.params, { landmarkReset: elements.landmarkResetInput.checked });
      scheduleSimulation();
    });
    elements.playbackInput.addEventListener('input', () => setPlayback(elements.playbackInput.value));
    elements.playPauseButton.addEventListener('click', () => {
      if (state.playing) pausePlayback();
      else startPlayback();
    });
    elements.themeToggle.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      applyTheme();
      renderAll();
      saveWorkspace();
    });
    elements.exportJsonButton.addEventListener('click', exportWorkspaceJson);
    elements.exportSpikesButton.addEventListener('click', exportSpikesCsv);
    elements.exportTrajectoryButton.addEventListener('click', exportTrajectoryCsv);
    elements.exportMarkdownButton.addEventListener('click', exportMarkdown);
    elements.importJsonInput.addEventListener('change', () => importWorkspace(elements.importJsonInput.files[0]));
    let resizeTimer = 0;
    window.addEventListener('resize', () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(renderAll, 80);
    });
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) {
      elements.offlineState.textContent = 'offline cache unsupported';
      return;
    }
    navigator.serviceWorker.register('sw.js').then(() => {
      elements.offlineState.textContent = 'offline ready';
    }).catch(() => {
      elements.offlineState.textContent = 'offline cache unavailable';
    });
  }

  function initialize() {
    populatePresets();
    if (!loadSavedWorkspace()) {
      state.params = Engine.createParams(state.presetId);
    }
    applyTheme();
    syncControls();
    bindEvents();
    runSimulation();
    registerServiceWorker();
  }

  initialize();
})();
