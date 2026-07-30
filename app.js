(() => {
  'use strict';

  const canvas = document.getElementById('visualizer');
  const ctx = canvas.getContext('2d', { alpha: false });
  const audio = document.getElementById('audio');
  const bgVideo = document.getElementById('backgroundVideo');
  const stageWrap = document.getElementById('stageWrap');
  const status = document.getElementById('status');

  const ui = {
    audioInput: document.getElementById('audioInput'),
    coverInput: document.getElementById('coverInput'),
    backgroundInput: document.getElementById('backgroundInput'),
    clearBackgroundBtn: document.getElementById('clearBackgroundBtn'),
    titleInput: document.getElementById('titleInput'),
    artistInput: document.getElementById('artistInput'),
    colorInput: document.getElementById('colorInput'),
    highlightInput: document.getElementById('highlightInput'),
    accentInput: document.getElementById('accentInput'),
    sensitivityInput: document.getElementById('sensitivityInput'),
    smoothingInput: document.getElementById('smoothingInput'),
    borderInput: document.getElementById('borderInput'),
    dimInput: document.getElementById('dimInput'),
    sensitivityOut: document.getElementById('sensitivityOut'),
    smoothingOut: document.getElementById('smoothingOut'),
    borderOut: document.getElementById('borderOut'),
    dimOut: document.getElementById('dimOut'),
    particlesToggle: document.getElementById('particlesToggle'),
    miniBarsToggle: document.getElementById('miniBarsToggle'),
    beatZoomToggle: document.getElementById('beatZoomToggle'),
    showTextToggle: document.getElementById('showTextToggle'),
    playBtn: document.getElementById('playBtn'),
    restartBtn: document.getElementById('restartBtn'),
    fullscreenBtn: document.getElementById('fullscreenBtn'),
    recordBtn: document.getElementById('recordBtn'),
    stopRecordBtn: document.getElementById('stopRecordBtn'),
    hidePanelBtn: document.getElementById('hidePanelBtn'),
    showPanelBtn: document.getElementById('showPanelBtn')
  };

  let audioContext = null;
  let analyser = null;
  let sourceNode = null;
  let mediaDestination = null;
  let freqData = new Uint8Array(1024);
  let coverImage = null;
  let backgroundImage = null;
  let objectUrls = [];
  let recorder = null;
  let recordChunks = [];
  let recordingStartedPlayback = false;
  let rafId = 0;
  let previousTime = performance.now();
  let visualTime = 0;
  let bassSmooth = 0;
  let midSmooth = 0;
  let highSmooth = 0;
  let beatPulse = 0;
  let lastBeatAt = 0;
  const bassHistory = [];

  const particles = Array.from({ length: 130 }, (_, i) => ({
    seed: i * 97.13,
    x: Math.random(),
    y: Math.random(),
    size: 0.7 + Math.random() * 2.7,
    speed: 0.012 + Math.random() * 0.045,
    drift: Math.random() * Math.PI * 2,
    alpha: 0.12 + Math.random() * 0.62
  }));

  const miniBarSpots = [
    [0.43, 0.12], [0.58, 0.17], [0.75, 0.27], [0.88, 0.21],
    [0.53, 0.46], [0.68, 0.55], [0.86, 0.67], [0.31, 0.84],
    [0.56, 0.81], [0.77, 0.86], [0.93, 0.49], [0.17, 0.17]
  ];

  function setStatus(message) {
    status.textContent = message;
  }

  function keepUrl(url) {
    objectUrls.push(url);
    return url;
  }

  function setupAudioGraph() {
    if (audioContext) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) throw new Error('Este navegador não oferece Web Audio API.');
    audioContext = new AudioCtx();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = Number(ui.smoothingInput.value);
    freqData = new Uint8Array(analyser.frequencyBinCount);

    sourceNode = audioContext.createMediaElementSource(audio);
    mediaDestination = audioContext.createMediaStreamDestination();
    sourceNode.connect(analyser);
    analyser.connect(audioContext.destination);
    analyser.connect(mediaDestination);
  }

  async function ensureAudioReady() {
    setupAudioGraph();
    if (audioContext.state === 'suspended') await audioContext.resume();
  }

  function averageRange(startHz, endHz) {
    if (!analyser || !audioContext) return 0;
    const nyquist = audioContext.sampleRate / 2;
    const start = Math.max(0, Math.floor((startHz / nyquist) * freqData.length));
    const end = Math.min(freqData.length - 1, Math.ceil((endHz / nyquist) * freqData.length));
    let sum = 0;
    let count = 0;
    for (let i = start; i <= end; i++) {
      sum += freqData[i];
      count++;
    }
    return count ? sum / count / 255 : 0;
  }

  function updateAudioEnergy(now) {
    if (analyser) analyser.getByteFrequencyData(freqData);
    const sensitivity = Number(ui.sensitivityInput.value);
    const bass = Math.min(1.45, averageRange(32, 170) * sensitivity);
    const mids = Math.min(1.2, averageRange(170, 2200) * (0.88 + sensitivity * 0.18));
    const highs = Math.min(1.1, averageRange(2200, 12000) * (0.9 + sensitivity * 0.12));

    bassSmooth += (bass - bassSmooth) * 0.19;
    midSmooth += (mids - midSmooth) * 0.13;
    highSmooth += (highs - highSmooth) * 0.16;

    bassHistory.push(bassSmooth);
    if (bassHistory.length > 48) bassHistory.shift();
    const avg = bassHistory.reduce((a, b) => a + b, 0) / Math.max(1, bassHistory.length);
    const beatThreshold = Math.max(0.28, avg * 1.38);
    if (bassSmooth > beatThreshold && now - lastBeatAt > 160) {
      beatPulse = Math.min(1.3, beatPulse + 0.78);
      lastBeatAt = now;
    }
    beatPulse *= 0.88;
  }

  function hexToRgb(hex) {
    const clean = hex.replace('#', '');
    const value = parseInt(clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean, 16);
    return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
  }

  function rgba(hex, a) {
    const c = hexToRgb(hex);
    return `rgba(${c.r},${c.g},${c.b},${a})`;
  }

  function drawCoverImage(img, x, y, w, h, radius = 0) {
    if (!img) return;
    const srcW = img.videoWidth || img.naturalWidth || img.width;
    const srcH = img.videoHeight || img.naturalHeight || img.height;
    if (!srcW || !srcH) return;
    const scale = Math.max(w / srcW, h / srcH);
    const sw = w / scale;
    const sh = h / scale;
    const sx = (srcW - sw) / 2;
    const sy = (srcH - sh) / 2;
    ctx.save();
    if (radius > 0) {
      roundRectPath(x, y, w, h, radius);
      ctx.clip();
    }
    ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
    ctx.restore();
  }

  function roundRectPath(x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawBackground() {
    const W = canvas.width;
    const H = canvas.height;
    const activeBg = !bgVideo.hidden && bgVideo.readyState >= 2 ? bgVideo : backgroundImage;

    ctx.save();
    ctx.fillStyle = '#14100d';
    ctx.fillRect(0, 0, W, H);

    if (activeBg) {
      ctx.filter = `blur(${10 + bassSmooth * 8}px) saturate(${1.05 + midSmooth * 0.45}) brightness(${0.88 + beatPulse * 0.08})`;
      drawCoverImage(activeBg, -42, -42, W + 84, H + 84);
      ctx.filter = 'none';
    } else {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0e0b09');
      grad.addColorStop(.45, '#3a291b');
      grad.addColorStop(1, '#0b0908');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    }

    const dim = Number(ui.dimInput.value);
    ctx.fillStyle = `rgba(10,7,5,${dim})`;
    ctx.fillRect(0, 0, W, H);

    const warm = ctx.createRadialGradient(W * .27, H * .44, 10, W * .27, H * .44, W * .7);
    warm.addColorStop(0, rgba(ui.colorInput.value, 0.12 + bassSmooth * .08));
    warm.addColorStop(.42, 'rgba(75,35,6,.06)');
    warm.addColorStop(1, 'rgba(0,0,0,.48)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, W, H);

    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 5; i++) {
      const y = H * (.18 + i * .17) + Math.sin(visualTime * .24 + i) * 55;
      const g = ctx.createLinearGradient(0, y, W, y + 120);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(.45, rgba(ui.highlightInput.value, .018 + highSmooth * .025));
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, W, 150);
    }
    ctx.restore();
  }

  function sampleFreq(normalized, offset = 0) {
    if (!freqData.length) return 0;
    const curved = Math.pow(Math.max(0, Math.min(1, normalized)), 1.7);
    const idx = Math.min(freqData.length - 1, Math.floor(curved * Math.min(freqData.length - 1, 520) + offset));
    return (freqData[idx] || 0) / 255;
  }

  function drawEdgeWave(side, layer, color, alpha, width) {
    const W = canvas.width;
    const H = canvas.height;
    const borderIntensity = Number(ui.borderInput.value);
    if (borderIntensity <= 0) return;
    const segments = side === 'top' || side === 'bottom' ? 96 : 58;
    const baseAmp = (20 + layer * 15) * borderIntensity;
    const audioAmp = (48 + layer * 24) * borderIntensity;
    const inset = 7 + layer * 17;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const f = sampleFreq(t * .9, layer * 4);
      const organic = Math.sin(t * 17 + visualTime * (1.2 + layer * .11) + layer * 2.7)
        + .55 * Math.sin(t * 39 - visualTime * .72 + layer)
        + .28 * Math.cos(t * 71 + visualTime * .4);
      const amp = baseAmp + f * audioAmp + bassSmooth * 28 + beatPulse * 18;
      let x, y;
      if (side === 'top') {
        x = t * W;
        y = inset + amp * (.52 + organic * .29);
      } else if (side === 'bottom') {
        x = t * W;
        y = H - inset - amp * (.52 + organic * .29);
      } else if (side === 'left') {
        x = inset + amp * (.5 + organic * .27);
        y = t * H;
      } else {
        x = W - inset - amp * (.5 + organic * .27);
        y = t * H;
      }
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = rgba(color, alpha);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 16 + layer * 10 + bassSmooth * 18;
    ctx.globalCompositeOperation = 'screen';
    ctx.stroke();
    ctx.restore();
  }

  function drawAllEdgeWaves() {
    const colors = [ui.colorInput.value, ui.highlightInput.value, ui.accentInput.value];
    const sides = ['top', 'right', 'bottom', 'left'];
    sides.forEach((side, s) => {
      drawEdgeWave(side, 0, colors[0], .84, 4.2);
      drawEdgeWave(side, 1, colors[1], .48, 2.5);
      if ((s + Math.floor(visualTime)) % 2 === 0) drawEdgeWave(side, 2, colors[2], .32, 2.1);
    });
  }

  function drawParticles(dt) {
    if (!ui.particlesToggle.checked) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (const p of particles) {
      p.y -= p.speed * dt * (0.65 + highSmooth * 1.7);
      p.x += Math.sin(visualTime * .33 + p.drift) * .00005 * dt;
      if (p.y < -.04) { p.y = 1.04; p.x = Math.random(); }
      const twinkle = .45 + .55 * Math.sin(visualTime * 2.1 + p.seed);
      const alpha = p.alpha * (.24 + highSmooth * .9) * twinkle;
      const r = p.size * (1 + bassSmooth * .7);
      ctx.fillStyle = rgba(ui.highlightInput.value, alpha);
      ctx.shadowColor = ui.colorInput.value;
      ctx.shadowBlur = 8 + highSmooth * 20;
      ctx.beginPath();
      ctx.arc(p.x * W, p.y * H, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawMiniBars() {
    if (!ui.miniBarsToggle.checked) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    miniBarSpots.forEach((spot, i) => {
      const x = spot[0] * W;
      const y = spot[1] * H;
      const bars = 5 + (i % 3);
      const bandBase = (i * 27) % 380;
      const color = i % 3 === 0 ? ui.accentInput.value : ui.colorInput.value;
      for (let b = 0; b < bars; b++) {
        const value = ((freqData[bandBase + b * 4] || 0) / 255) * (30 + i % 4 * 6) + 3;
        ctx.fillStyle = rgba(color, .32 + highSmooth * .48);
        ctx.shadowColor = color;
        ctx.shadowBlur = 10;
        const bw = 4;
        ctx.fillRect(x + b * 7 - bars * 3.5, y - value / 2, bw, value);
      }
    });
    ctx.restore();
  }

  function drawArtworkAndText() {
    const W = canvas.width;
    const H = canvas.height;
    const pulse = ui.beatZoomToggle.checked ? 1 + bassSmooth * .022 + beatPulse * .018 : 1;
    const coverSize = 710;
    const coverX = 112;
    const coverY = (H - coverSize) / 2;

    ctx.save();
    const centerX = coverX + coverSize / 2;
    const centerY = coverY + coverSize / 2;
    ctx.translate(centerX, centerY);
    ctx.scale(pulse, pulse);
    ctx.translate(-centerX, -centerY);

    ctx.shadowColor = rgba(ui.colorInput.value, .65);
    ctx.shadowBlur = 38 + bassSmooth * 38 + beatPulse * 25;
    ctx.fillStyle = 'rgba(0,0,0,.32)';
    roundRectPath(coverX - 5, coverY - 5, coverSize + 10, coverSize + 10, 5);
    ctx.fill();
    ctx.shadowBlur = 0;

    if (coverImage) {
      drawCoverImage(coverImage, coverX, coverY, coverSize, coverSize, 2);
    } else {
      const grad = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
      grad.addColorStop(0, '#efe5d8');
      grad.addColorStop(.5, '#6d4a2b');
      grad.addColorStop(1, '#170e08');
      ctx.fillStyle = grad;
      ctx.fillRect(coverX, coverY, coverSize, coverSize);
      ctx.fillStyle = rgba(ui.highlightInput.value, .9);
      ctx.font = '900 80px Arial Black, Impact, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SUA CAPA', coverX + coverSize / 2, coverY + coverSize / 2);
    }

    const shine = ctx.createLinearGradient(coverX, coverY, coverX + coverSize, coverY + coverSize);
    shine.addColorStop(0, 'rgba(255,255,255,.24)');
    shine.addColorStop(.32, 'rgba(255,255,255,0)');
    shine.addColorStop(1, rgba(ui.colorInput.value, .15));
    ctx.fillStyle = shine;
    ctx.fillRect(coverX, coverY, coverSize, coverSize);
    ctx.restore();

    if (!ui.showTextToggle.checked) return;
    const textX = 875;
    const maxWidth = 920;
    const title = (ui.titleInput.value || 'SEM TÍTULO').trim().toUpperCase();
    const artist = (ui.artistInput.value || 'ARTISTA').trim().toUpperCase();
    const lines = wrapTitle(title, 15);
    const fontSize = lines.length > 2 ? 112 : 132;
    const lineHeight = fontSize * .82;
    const totalH = lines.length * lineHeight + 95;
    let textY = H / 2 - totalH / 2 + fontSize * .72;

    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `950 ${fontSize}px Arial Black, Impact, sans-serif`;
    ctx.lineJoin = 'round';
    for (const line of lines) {
      ctx.strokeStyle = 'rgba(40,20,6,.72)';
      ctx.lineWidth = 18;
      ctx.strokeText(line, textX, textY, maxWidth);
      ctx.fillStyle = ui.highlightInput.value;
      ctx.shadowColor = rgba(ui.colorInput.value, .5);
      ctx.shadowBlur = 20 + bassSmooth * 18;
      ctx.fillText(line, textX, textY, maxWidth);
      textY += lineHeight;
    }

    ctx.shadowBlur = 14;
    ctx.font = `900 58px Arial Narrow, Impact, sans-serif`;
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#3c260d';
    ctx.strokeText(artist, textX + 4, textY + 16, maxWidth);
    ctx.fillStyle = ui.colorInput.value;
    ctx.fillText(artist, textX + 4, textY + 16, maxWidth);
    ctx.restore();
  }

  function wrapTitle(text, preferredLength) {
    const words = text.split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const word of words) {
      const trial = line ? `${line} ${word}` : word;
      if (trial.length > preferredLength && line) {
        lines.push(line);
        line = word;
      } else {
        line = trial;
      }
    }
    if (line) lines.push(line);
    if (lines.length > 3) return [lines.slice(0, 2).join(' '), lines.slice(2).join(' ')];
    return lines;
  }

  function drawVignetteAndFlash() {
    const W = canvas.width;
    const H = canvas.height;
    ctx.save();
    const vignette = ctx.createRadialGradient(W / 2, H / 2, H * .18, W / 2, H / 2, W * .72);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(.7, 'rgba(0,0,0,.08)');
    vignette.addColorStop(1, 'rgba(0,0,0,.7)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, W, H);

    if (beatPulse > .12) {
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = rgba(ui.highlightInput.value, Math.min(.11, beatPulse * .055));
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  function render(now) {
    const rawDt = Math.min(50, now - previousTime);
    previousTime = now;
    const dt = rawDt / 16.6667;
    visualTime += rawDt / 1000;
    updateAudioEnergy(now);

    ctx.save();
    if (ui.beatZoomToggle.checked) {
      const shake = beatPulse * 5;
      ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
      const zoom = 1 + bassSmooth * .004 + beatPulse * .004;
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-canvas.width / 2, -canvas.height / 2);
    }

    drawBackground();
    drawParticles(dt);
    drawArtworkAndText();
    drawMiniBars();
    drawAllEdgeWaves();
    drawVignetteAndFlash();
    ctx.restore();

    rafId = requestAnimationFrame(render);
  }

  async function togglePlayback() {
    if (!audio.src) {
      setStatus('Escolha um arquivo de música primeiro.');
      ui.audioInput.click();
      return;
    }
    try {
      await ensureAudioReady();
      if (audio.paused) await audio.play(); else audio.pause();
    } catch (err) {
      setStatus(`Não foi possível reproduzir: ${err.message}`);
    }
  }

  function setPanelHidden(hidden) {
    document.body.classList.toggle('panel-hidden', hidden);
    ui.showPanelBtn.hidden = !hidden;
  }

  function loadImageFile(file, target) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error(`Falha ao abrir ${target}.`));
      img.src = keepUrl(URL.createObjectURL(file));
    });
  }

  async function handleAudioFile(file) {
    if (!file || !file.type.startsWith('audio/')) return;
    audio.src = keepUrl(URL.createObjectURL(file));
    audio.load();
    setStatus(`Música carregada: ${file.name}`);
  }

  async function handleCoverFile(file) {
    if (!file || !file.type.startsWith('image/')) return;
    coverImage = await loadImageFile(file, 'a capa');
    setStatus(`Capa carregada: ${file.name}`);
  }

  async function handleBackgroundFile(file) {
    if (!file) return;
    if (file.type.startsWith('video/')) {
      backgroundImage = null;
      bgVideo.src = keepUrl(URL.createObjectURL(file));
      bgVideo.hidden = false;
      bgVideo.load();
      try { await bgVideo.play(); } catch (_) { /* starts after user interaction */ }
      setStatus(`Vídeo de fundo carregado: ${file.name}`);
    } else if (file.type.startsWith('image/')) {
      bgVideo.pause();
      bgVideo.removeAttribute('src');
      bgVideo.hidden = true;
      backgroundImage = await loadImageFile(file, 'o fundo');
      setStatus(`Imagem de fundo carregada: ${file.name}`);
    }
  }

  async function startRecording() {
    if (!window.MediaRecorder || !canvas.captureStream) {
      setStatus('Seu navegador não suporta gravação interna. Use o OBS Studio.');
      return;
    }
    if (!audio.src) {
      setStatus('Carregue uma música antes de gravar.');
      return;
    }

    try {
      await ensureAudioReady();
      const canvasStream = canvas.captureStream(60);
      const mixedStream = new MediaStream([
        ...canvasStream.getVideoTracks(),
        ...mediaDestination.stream.getAudioTracks()
      ]);
      const mimeCandidates = [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm'
      ];
      const mimeType = mimeCandidates.find(type => MediaRecorder.isTypeSupported(type)) || '';
      recorder = new MediaRecorder(mixedStream, mimeType ? { mimeType, videoBitsPerSecond: 14_000_000 } : undefined);
      recordChunks = [];
      recorder.ondataavailable = e => { if (e.data && e.data.size) recordChunks.push(e.data); };
      recorder.onstop = saveRecording;
      recorder.start(1000);
      ui.recordBtn.disabled = true;
      ui.stopRecordBtn.disabled = false;
      recordingStartedPlayback = audio.paused;
      audio.currentTime = 0;
      await audio.play();
      setStatus('Gravando em 1920×1080. Não feche a aba.');
    } catch (err) {
      setStatus(`Erro ao iniciar gravação: ${err.message}`);
    }
  }

  function stopRecording() {
    if (!recorder || recorder.state === 'inactive') return;
    recorder.stop();
    if (recordingStartedPlayback) audio.pause();
    ui.recordBtn.disabled = false;
    ui.stopRecordBtn.disabled = true;
    setStatus('Finalizando arquivo…');
  }

  function saveRecording() {
    const blob = new Blob(recordChunks, { type: recorder.mimeType || 'video/webm' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeTitle = (ui.titleInput.value || 'visualizer').replace(/[^a-z0-9_-]+/gi, '_');
    a.href = url;
    a.download = `${safeTitle}_SrKazu_Visualizer.webm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    setStatus('Vídeo WebM salvo. Para MP4, converta no CapCut, HandBrake ou FFmpeg.');
  }

  ui.audioInput.addEventListener('change', e => handleAudioFile(e.target.files[0]).catch(err => setStatus(err.message)));
  ui.coverInput.addEventListener('change', e => handleCoverFile(e.target.files[0]).catch(err => setStatus(err.message)));
  ui.backgroundInput.addEventListener('change', e => handleBackgroundFile(e.target.files[0]).catch(err => setStatus(err.message)));
  ui.clearBackgroundBtn.addEventListener('click', () => {
    backgroundImage = null;
    bgVideo.pause();
    bgVideo.removeAttribute('src');
    bgVideo.hidden = true;
    setStatus('Fundo removido.');
  });

  ui.playBtn.addEventListener('click', togglePlayback);
  ui.restartBtn.addEventListener('click', async () => {
    if (!audio.src) return;
    audio.currentTime = 0;
    await ensureAudioReady();
    await audio.play();
  });
  ui.fullscreenBtn.addEventListener('click', () => {
    const target = stageWrap;
    if (!document.fullscreenElement) target.requestFullscreen?.(); else document.exitFullscreen?.();
  });
  ui.recordBtn.addEventListener('click', startRecording);
  ui.stopRecordBtn.addEventListener('click', stopRecording);
  ui.hidePanelBtn.addEventListener('click', () => setPanelHidden(true));
  ui.showPanelBtn.addEventListener('click', () => setPanelHidden(false));

  audio.addEventListener('play', async () => {
    try { await ensureAudioReady(); } catch (_) {}
    ui.playBtn.textContent = '⏸ Pausar';
    if (!bgVideo.hidden) bgVideo.play().catch(() => {});
  });
  audio.addEventListener('pause', () => { ui.playBtn.textContent = '▶ Reproduzir'; });
  audio.addEventListener('ended', () => {
    ui.playBtn.textContent = '▶ Reproduzir';
    if (recorder && recorder.state !== 'inactive') stopRecording();
  });

  ui.smoothingInput.addEventListener('input', () => {
    ui.smoothingOut.value = Number(ui.smoothingInput.value).toFixed(2);
    if (analyser) analyser.smoothingTimeConstant = Number(ui.smoothingInput.value);
  });
  ui.sensitivityInput.addEventListener('input', () => { ui.sensitivityOut.value = Number(ui.sensitivityInput.value).toFixed(2); });
  ui.borderInput.addEventListener('input', () => { ui.borderOut.value = Number(ui.borderInput.value).toFixed(2); });
  ui.dimInput.addEventListener('input', () => { ui.dimOut.value = Number(ui.dimInput.value).toFixed(2); });

  stageWrap.addEventListener('dragover', e => { e.preventDefault(); stageWrap.classList.add('dragging'); });
  stageWrap.addEventListener('dragleave', () => stageWrap.classList.remove('dragging'));
  stageWrap.addEventListener('drop', async e => {
    e.preventDefault();
    stageWrap.classList.remove('dragging');
    for (const file of e.dataTransfer.files) {
      try {
        if (file.type.startsWith('audio/')) await handleAudioFile(file);
        else if (file.type.startsWith('image/') && !coverImage) await handleCoverFile(file);
        else if (file.type.startsWith('image/') || file.type.startsWith('video/')) await handleBackgroundFile(file);
      } catch (err) { setStatus(err.message); }
    }
  });

  document.addEventListener('keydown', e => {
    const editing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
    if (editing) return;
    if (e.code === 'Space') { e.preventDefault(); togglePlayback(); }
    if (e.key.toLowerCase() === 'f') ui.fullscreenBtn.click();
    if (e.key.toLowerCase() === 'h') setPanelHidden(!document.body.classList.contains('panel-hidden'));
  });

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    objectUrls.forEach(url => URL.revokeObjectURL(url));
  });

  requestAnimationFrame(render);
})();
