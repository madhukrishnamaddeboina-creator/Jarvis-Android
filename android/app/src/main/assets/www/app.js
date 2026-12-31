/**
 * B.U.M.B.L.E - Biometric Unified Mind & Behavioral Logic Engine
 * Personal AI Assistant - Voice + AI + HUD
 */
(() => {
  'use strict';

  // -------------------- CONFIG --------------------
  const STORAGE_KEY = 'bumble_config_v1';
  const NOTES_KEY = 'bumble_notes_v1';
  const DEFAULTS = {
    userName: 'Sir',
    assistantName: 'JARVIS',
    wakeWord: 'hey bumble',
    provider: 'local', // local | openai | gemini | opencode
    apiKey: '',
    model: '',
    endpoint: '',
    systemPrompt: '',
    voiceReplies: true,
    continuous: false,
    holoMotion: true
  };

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULTS };
      return { ...DEFAULTS, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULTS };
    }
  }
  function saveConfig(cfg) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  }
  let config = loadConfig();

  function defaultModel() {
    if (config.model && config.model.trim()) return config.model.trim();
    if (config.provider === 'openai') return 'gpt-4o-mini';
    if (config.provider === 'gemini') return 'gemini-3.8-flash';
    if (config.provider === 'opencode') return 'gpt-4o-mini';
    return '';
  }
  function defaultEndpoint() {
    if (config.endpoint && config.endpoint.trim()) return config.endpoint.trim();
    if (config.provider === 'openai') return 'https://api.openai.com/v1/chat/completions';
    if (config.provider === 'opencode') return 'https://api.openai.com/v1/chat/completions';
    return '';
  }
  function systemPrompt() {
    if (config.systemPrompt && config.systemPrompt.trim()) return config.systemPrompt.trim();
    return `You are ${config.assistantName}, a highly capable personal AI assistant inspired by JARVIS. ` +
      `You address the user as "${config.userName}" with calm respect, confidence, and subtle wit. ` +
      `You are helpful, precise, and proactive. Keep answers clear and practical. ` +
      `When asked to perform device actions you cannot truly perform from a web app, be honest and give the best alternative. ` +
      `You are running on the user's mobile device as their personal assistant. Prioritize safety, privacy, and security.`;
  }

  // -------------------- DOM --------------------
  const $ = (id) => document.getElementById(id);
  const chatLog = $('chatLog');
  const textInput = $('textInput');
  const sendBtn = $('sendBtn');
  const micBtn = $('micBtn');
  const statusDot = $('statusDot');
  const statusText = $('statusText');
  const holoState = $('holoState');
  const voiceStatus = $('voiceStatus');
  const brainStatus = $('brainStatus');
  const clockEl = $('clock');
  const dateLine = $('dateLine');
  const batteryVal = $('batteryVal');
  const batteryBar = $('batteryBar');
  const netVal = $('netVal');
  const netBar = $('netBar');
  const audioVal = $('audioVal');
  const audioBar = $('audioBar');
  const inputHint = $('inputHint');

  // Settings
  const settingsModal = $('settingsModal');
  const settingsBtn = $('settingsBtn');
  const closeSettings = $('closeSettings');
  const saveSettings = $('saveSettings');
  const resetSettings = $('resetSettings');

  // -------------------- STATE --------------------
  let listening = false;
  let speaking = false;
  let recognition = null;
  let shouldListen = false; // user intent
  let convo = []; // chat history for AI
  let audioLevel = 0;
  let remindedIds = new Set();

  // -------------------- UTIL --------------------
  function nowTime() {
    return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
  function scrollToBottom() {
    chatLog.scrollTop = chatLog.scrollHeight;
  }
  function setStatus(kind, text) {
    statusText.textContent = text;
    statusDot.className = 'status-dot ' + (kind || '');
    holoState.textContent = text === 'STANDBY' ? 'AWAITING COMMAND' : text;
  }
  // -------------------- ANDROID BRAIN --------------------
  const native = window.NativeVoice;
  let awaitingConfirm = false;
  let requestId = 0;
  const replies = new Map();
  window.__bumbleReply = (id, json) => {
    const done = replies.get(id);
    replies.delete(id);
    if (done) done(JSON.parse(json));
  };
  const nativeSettings = () => JSON.parse(native.getSettings());
  const askNative = (text) => new Promise((resolve) => {
    const id = 'main' + (++requestId);
    replies.set(id, resolve);
    native.ask(id, text);
  });

  function confirmButtons() {
    const row = document.createElement('div');
    row.className = 'confirm-row';
    ['Yes', 'No'].forEach((label) => {
      const button = document.createElement('button');
      button.className = 'chip';
      button.textContent = label;
      button.onclick = () => submitCommand(label.toLowerCase());
      row.appendChild(button);
    });
    chatLog.appendChild(row);
    scrollToBottom();
  }

  async function submitNative(raw) {
    document.querySelectorAll('.confirm-row').forEach((row) => row.remove());
    addTyping();
    setStatus('', 'PROCESSING');
    const answer = await askNative(raw);
    removeTyping();
    awaitingConfirm = answer.confirm;
    addMessage('assistant', answer.text);
    if (answer.confirm) confirmButtons();
    brainStatus.textContent = answer.error ? 'ERROR' : (answer.provider ? answer.provider.toUpperCase() : brainStatus.textContent);
    brainStatus.style.color = answer.error ? '#ff6b7a' : '#6dffb5';
    setStatus(answer.error ? 'error' : '', answer.error ? 'ERROR' : 'STANDBY');
    speak(answer.error ? "I couldn't reach the AI brain. The exact error is on screen." : answer.text);
  }

  function setBrainStatus() {
    if (native) {
      const saved = nativeSettings();
      brainStatus.textContent = saved.hasKey ? saved.first.toUpperCase() : 'NO KEY';
      brainStatus.style.color = saved.hasKey ? '#6dffb5' : '#ffb86a';
      return;
    }
    const p = config.provider;
    if (p === 'local') { brainStatus.textContent = 'LOCAL'; brainStatus.style.color = '#cfeef7'; }
    else if (p === 'openai') { brainStatus.textContent = config.apiKey ? 'CHATGPT' : 'NO KEY'; brainStatus.style.color = config.apiKey ? '#6dffb5' : '#ffb86a'; }
    else if (p === 'gemini') { brainStatus.textContent = config.apiKey ? 'GEMINI' : 'NO KEY'; brainStatus.style.color = config.apiKey ? '#6dffb5' : '#ffb86a'; }
    else if (p === 'opencode') { brainStatus.textContent = config.apiKey ? 'OPENCODE' : 'NO KEY'; brainStatus.style.color = config.apiKey ? '#6dffb5' : '#ffb86a'; }
  }

  function addMessage(role, text, opts = {}) {
    const wrap = document.createElement('div');
    wrap.className = `msg ${role === 'user' ? 'user' : 'bumble'}`;
    const avatar = document.createElement('div');
    avatar.className = 'msg-avatar';
    avatar.textContent = role === 'user' ? 'YOU' : 'B';
    const body = document.createElement('div');
    body.className = 'msg-body';
    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    if (opts.html) bubble.innerHTML = text;
    else bubble.innerHTML = escapeHtml(text).replace(/\n/g, '<br>');
    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    meta.textContent = nowTime();
    body.appendChild(bubble);
    body.appendChild(meta);
    wrap.appendChild(avatar);
    wrap.appendChild(body);
    chatLog.appendChild(wrap);
    scrollToBottom();
    return { wrap, bubble, meta };
  }

  function addTyping() {
    const el = addMessage('assistant', '<span class="typing"><span></span><span></span><span></span></span>', { html: true });
    el.wrap.id = 'typingRow';
    return el;
  }
  function removeTyping() {
    const t = document.getElementById('typingRow');
    if (t) t.remove();
  }

  // -------------------- CLOCK / TELEMETRY --------------------
  function tickClock() {
    const d = new Date();
    clockEl.textContent = d.toLocaleTimeString([], { hour12: false });
    dateLine.textContent = d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).toUpperCase();
  }
  setInterval(tickClock, 1000);
  tickClock();

  async function updateBattery() {
    if (!navigator.getBattery) {
      batteryVal.textContent = 'N/A';
      batteryBar.style.width = '50%';
      return;
    }
    try {
      const b = await navigator.getBattery();
      const render = () => {
        const pct = Math.round(b.level * 100);
        batteryVal.textContent = pct + '%' + (b.charging ? ' ⚡' : '');
        batteryBar.style.width = pct + '%';
        batteryBar.style.background = pct < 20
          ? 'linear-gradient(90deg,#d45a6a,#ff8a96)'
          : 'linear-gradient(90deg,#1aa7c2,#7af0ff)';
      };
      render();
      b.addEventListener('levelchange', render);
      b.addEventListener('chargingchange', render);
    } catch {
      batteryVal.textContent = 'N/A';
    }
  }
  updateBattery();

  function updateNetwork() {
    const on = navigator.onLine;
    const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    const type = conn ? (conn.effectiveType || conn.type || 'net') : (on ? 'online' : 'offline');
    netVal.textContent = on ? String(type).toUpperCase() : 'OFFLINE';
    netBar.style.width = on ? '85%' : '8%';
    netBar.style.background = on ? 'linear-gradient(90deg,#1aa7c2,#7af0ff)' : 'linear-gradient(90deg,#d45a6a,#ff8a96)';
  }
  updateNetwork();
  window.addEventListener('online', updateNetwork);
  window.addEventListener('offline', updateNetwork);

  // -------------------- HOLOGRAM CANVAS --------------------
  const canvas = $('holoCanvas');
  const ctx = canvas.getContext('2d');
  let t = 0;

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const size = Math.floor(rect.width * dpr);
    if (size < 50) return;
    if (canvas.width !== size || canvas.height !== size) {
      canvas.width = size;
      canvas.height = size;
    }
  }

  function drawHologram() {
    requestAnimationFrame(drawHologram);
    if (!config.holoMotion && t > 10) return; // draw once then pause
    resizeCanvas();
    const w = canvas.width;
    const h = canvas.height;
    const cx = w / 2;
    const cy = h / 2;
    const r = w * 0.28;
    ctx.clearRect(0, 0, w, h);

    // glow background
    const bg = ctx.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.7);
    bg.addColorStop(0, 'rgba(86,232,255,0.10)');
    bg.addColorStop(0.5, 'rgba(86,232,255,0.03)');
    bg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // outer arcs
    for (let i = 0; i < 3; i++) {
      const rr = r * (1.25 + i * 0.18);
      const rot = t * (0.004 + i * 0.002) * (i % 2 === 0 ? 1 : -1);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.strokeStyle = `rgba(86,232,255,${0.28 - i * 0.06})`;
      ctx.lineWidth = w * 0.006;
      ctx.arc(0, 0, rr, 0.2, Math.PI * 0.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, rr, Math.PI + 0.2, Math.PI + Math.PI * 0.85);
      ctx.stroke();
      ctx.restore();
    }

    // rotating ticks
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(t * 0.006);
    for (let i = 0; i < 60; i++) {
      const a = (Math.PI * 2 / 60) * i;
      const long = i % 5 === 0;
      const inner = r * (long ? 1.02 : 1.08);
      const outer = r * 1.15;
      ctx.beginPath();
      ctx.strokeStyle = long ? 'rgba(86,232,255,0.55)' : 'rgba(86,232,255,0.18)';
      ctx.lineWidth = long ? w * 0.005 : w * 0.0025;
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.restore();

    // core sphere
    const pulse = 1 + Math.sin(t * 0.05) * 0.025 + (speaking ? Math.sin(t * 0.25) * 0.04 : 0) + (listening ? Math.sin(t * 0.18) * 0.03 : 0);
    const coreR = r * 0.72 * pulse;
    const coreGrad = ctx.createRadialGradient(cx - coreR * 0.3, cy - coreR * 0.35, coreR * 0.1, cx, cy, coreR);
    coreGrad.addColorStop(0, 'rgba(180, 255, 255, 0.95)');
    coreGrad.addColorStop(0.25, 'rgba(86, 232, 255, 0.55)');
    coreGrad.addColorStop(0.6, 'rgba(20, 110, 140, 0.35)');
    coreGrad.addColorStop(1, 'rgba(0, 40, 60, 0.05)');
    ctx.beginPath();
    ctx.fillStyle = coreGrad;
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.fill();

    // inner ring
    ctx.beginPath();
    ctx.strokeStyle = 'rgba(160, 250, 255, 0.65)';
    ctx.lineWidth = w * 0.007;
    ctx.arc(cx, cy, coreR * 0.82, 0, Math.PI * 2);
    ctx.stroke();

    // waveform / eye
    const waveY = cy + coreR * 0.05;
    const waveW = coreR * 1.1;
    const ampBase = listening ? 0.22 : (speaking ? 0.28 : 0.07);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, coreR * 0.78, 0, Math.PI * 2);
    ctx.clip();
    // horizontal scan lines
    for (let y = cy - coreR; y < cy + coreR; y += w * 0.012) {
      const alpha = 0.03 + (Math.sin((y * 0.15) + t * 0.08) * 0.015);
      ctx.fillStyle = `rgba(86,232,255,${Math.max(0, alpha)})`;
      ctx.fillRect(cx - coreR, y, coreR * 2, w * 0.003);
    }
    // waveform
    ctx.beginPath();
    for (let x = -waveW / 2; x <= waveW / 2; x += 2) {
      const nx = x / (waveW / 2);
      const envelope = Math.cos(nx * Math.PI / 2);
      const y = waveY + Math.sin((x * 0.08) + t * 0.18) * coreR * ampBase * envelope
                    + Math.sin((x * 0.18) - t * 0.12) * coreR * ampBase * 0.35 * envelope;
      if (x === -waveW / 2) ctx.moveTo(cx + x, y);
      else ctx.lineTo(cx + x, y);
    }
    ctx.strokeStyle = 'rgba(210, 255, 255, 0.95)';
    ctx.lineWidth = w * 0.008;
    ctx.shadowColor = 'rgba(86,232,255,0.9)';
    ctx.shadowBlur = w * 0.02;
    ctx.stroke();
    ctx.shadowBlur = 0;
    // second waveform
    ctx.beginPath();
    for (let x = -waveW / 2; x <= waveW / 2; x += 2) {
      const nx = x / (waveW / 2);
      const envelope = Math.cos(nx * Math.PI / 2);
      const y = waveY + Math.sin((x * 0.06) - t * 0.14) * coreR * ampBase * 0.5 * envelope;
      if (x === -waveW / 2) ctx.moveTo(cx + x, y);
      else ctx.lineTo(cx + x, y);
    }
    ctx.strokeStyle = 'rgba(86,232,255,0.45)';
    ctx.lineWidth = w * 0.004;
    ctx.stroke();
    ctx.restore();

    // center pupil / core
    const pupilR = coreR * (0.12 + (speaking ? (Math.sin(t * 0.3) * 0.02 + 0.02) : (listening ? 0.03 : 0)));
    const pGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, pupilR * 2.2);
    pGrad.addColorStop(0, 'rgba(230,255,255,1)');
    pGrad.addColorStop(0.4, 'rgba(86,232,255,0.8)');
    pGrad.addColorStop(1, 'rgba(86,232,255,0)');
    ctx.fillStyle = pGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, pupilR * 2.2, 0, Math.PI * 2);
    ctx.fill();

    // orbiting particles
    for (let i = 0; i < 18; i++) {
      const a = t * 0.01 * (1 + (i % 3) * 0.2) + (Math.PI * 2 / 18) * i;
      const dist = r * (0.95 + Math.sin(t * 0.03 + i) * 0.18);
      const px = cx + Math.cos(a) * dist;
      const py = cy + Math.sin(a * 1.1) * dist * 0.45;
      const size = w * (0.004 + (i % 4) * 0.0015);
      ctx.beginPath();
      ctx.fillStyle = `rgba(86,232,255,${0.25 + (i % 5) * 0.08})`;
      ctx.arc(px, py, size, 0, Math.PI * 2);
      ctx.fill();
    }

    // scan beam when listening/speaking
    if (listening || speaking) {
      const scanY = cy - coreR + ((t * 4) % (coreR * 2));
      const grad = ctx.createLinearGradient(0, scanY - 20, 0, scanY + 20);
      grad.addColorStop(0, 'rgba(86,232,255,0)');
      grad.addColorStop(0.5, listening ? 'rgba(122,255,198,0.18)' : 'rgba(255,184,106,0.14)');
      grad.addColorStop(1, 'rgba(86,232,255,0)');
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, coreR * 1.15, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = grad;
      ctx.fillRect(cx - coreR * 1.2, scanY - 20, coreR * 2.4, 40);
      ctx.restore();
    }

    // bottom base platform
    ctx.save();
    ctx.translate(cx, cy + r * 1.05);
    ctx.scale(1, 0.28);
    const baseGrad = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r * 0.9);
    baseGrad.addColorStop(0, 'rgba(86,232,255,0.35)');
    baseGrad.addColorStop(0.6, 'rgba(86,232,255,0.08)');
    baseGrad.addColorStop(1, 'rgba(86,232,255,0)');
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.ellipse(cx, cy + r * 1.05, r * 0.75, r * 0.12, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(86,232,255,0.35)';
    ctx.lineWidth = w * 0.005;
    ctx.stroke();

    t += 1;
  }
  requestAnimationFrame(drawHologram);

  // -------------------- SPEECH SYNTHESIS --------------------
  function pickVoice() {
    const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    if (!voices.length) return null;
    // Prefer an English voice, slightly prefer female/Google/Microsoft natural if available
    const prefs = ['Google UK English Female', 'Google US English', 'Microsoft Zira', 'Microsoft Aria', 'Samantha', 'female'];
    for (const p of prefs) {
      const v = voices.find(x => (x.name || '').toLowerCase().includes(p.toLowerCase()));
      if (v) return v;
    }
    return voices.find(v => (v.lang || '').toLowerCase().startsWith('en')) || voices[0];
  }

  function speak(text) {
    if (!config.voiceReplies || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      const v = pickVoice();
      if (v) utter.voice = v;
      utter.rate = 1.02;
      utter.pitch = 1.05;
      utter.volume = 1;
      utter.onstart = () => { speaking = true; window.BumbleVisual.speaking = true; setStatus('speaking', 'SPEAKING'); };
      utter.onend = () => {
        speaking = false; window.BumbleVisual.speaking = false;
        if (!listening) setStatus('', 'STANDBY');
        if (awaitingConfirm) startListening(false); // hear the yes or no
      };
      utter.onerror = () => { speaking = false; window.BumbleVisual.speaking = false; if (!listening) setStatus('', 'STANDBY'); };
      speechSynthesis.speak(utter);
    } catch (e) {
      console.warn('TTS error', e);
    }
  }

  // Some browsers load voices async
  if ('speechSynthesis' in window) {
    speechSynthesis.onvoiceschanged = () => pickVoice();
  }

  // -------------------- SPEECH RECOGNITION --------------------
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  function setupRecognition() {
    if (!SpeechRecognition) return null;
    const rec = new SpeechRecognition();
    rec.lang = navigator.language || 'en-US';
    rec.interimResults = true;
    rec.continuous = false; // we'll manage restart for reliability on mobile
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      listening = true;
      window.BumbleVisual.listening = true;
      micBtn.classList.add('listening');
      setStatus('listening', 'LISTENING');
      voiceStatus.textContent = 'LISTENING';
      voiceStatus.style.color = '#7affc6';
      audioVal.textContent = 'LIVE';
      audioBar.style.width = '65%';
    };

    rec.onresult = (event) => {
      let interim = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      if (interim) {
        inputHint.textContent = 'Hearing: ' + interim;
        audioBar.style.width = Math.min(100, 30 + interim.length * 2) + '%';
      }
      if (finalText) {
        inputHint.textContent = 'Tip: say "Hey Jarvis" or press the mic.';
        handleVoiceInput(finalText.trim());
      }
    };

    rec.onerror = (event) => {
      console.warn('Speech error', event.error);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        shouldListen = false;
        voiceStatus.textContent = 'MIC BLOCKED';
        voiceStatus.style.color = '#ffb86a';
        addMessage('assistant', `Microphone permission is blocked, ${config.userName}. Please allow microphone access in your browser/app settings, then tap the mic again.`);
        speak(`Microphone permission is blocked, ${config.userName}. Please allow microphone access and try again.`);
      } else if (event.error === 'no-speech') {
        // ignore, will restart if continuous
      } else if (event.error !== 'aborted') {
        voiceStatus.textContent = 'VOICE ERROR';
        voiceStatus.style.color = '#ffb86a';
      }
    };

    rec.onend = () => {
      listening = false;
      window.BumbleVisual.listening = false;
      micBtn.classList.remove('listening');
      audioVal.textContent = 'IDLE';
      audioBar.style.width = '6%';
      if (!speaking) setStatus('', 'STANDBY');
      if (shouldListen) {
        // restart for continuous/wake mode
        setTimeout(() => {
          if (shouldListen && !listening) {
            try { rec.start(); } catch (e) { /* may already be started */ }
          }
        }, 350);
      } else {
        voiceStatus.textContent = 'READY';
        voiceStatus.style.color = '#cfeef7';
        inputHint.textContent = 'Tip: say "Hey Jarvis" or press the mic.';
      }
    };

    return rec;
  }

  recognition = setupRecognition();
  if (!recognition) {
    voiceStatus.textContent = 'NOT SUPPORTED';
    voiceStatus.style.color = '#ffb86a';
    inputHint.textContent = 'Voice recognition not supported in this browser. Use text commands.';
  }

  function startListening(continuous = false) {
    if (!recognition) {
      addMessage('assistant', `Voice recognition is not supported on this browser, ${config.userName}. You can still type commands, or open JARVIS in Chrome on Android for voice support.`);
      return;
    }
    shouldListen = continuous || config.continuous;
    if (listening) return;
    try {
      recognition.continuous = false; // we handle restart ourselves
      recognition.start();
    } catch (e) {
      // sometimes start throws if already started
      console.warn('recognition start issue', e);
    }
  }

  function stopListening() {
    shouldListen = false;
    if (recognition && listening) {
      try { recognition.stop(); } catch (e) { /* ignore */ }
    } else {
      listening = false;
      micBtn.classList.remove('listening');
      setStatus('', 'STANDBY');
      voiceStatus.textContent = 'READY';
      voiceStatus.style.color = '#cfeef7';
    }
  }

  function handleVoiceInput(text) {
    const raw = text.trim();
    if (!raw) return;
    const lower = raw.toLowerCase();
    const wake = (config.wakeWord || 'hey bumble').toLowerCase().trim();
    const name = (config.assistantName || 'bumble').toLowerCase().trim();

    // If in continuous/wake mode, only respond when wake word is heard or command is direct
    if (config.continuous || shouldListen) {
      let command = null;
      if (lower.includes(wake)) {
        command = raw.slice(lower.indexOf(wake) + wake.length).trim().replace(/^[,.\s]+/, '');
      } else if (lower.startsWith(name + ' ')) {
        command = raw.slice(name.length).trim().replace(/^[,.\s]+/, '');
      } else if (!config.continuous) {
        // manual mic press: accept directly
        command = raw;
      } else {
        // continuous mode but no wake word: ignore background speech
        inputHint.textContent = `Heard (waiting for "${config.wakeWord}"): ${raw.slice(0, 50)}`;
        return;
      }

      if (!command) {
        // Wake word only
        const greet = `Yes, ${config.userName}?`;
        addMessage('assistant', greet);
        speak(greet);
        return;
      }
      submitCommand(command);
    } else {
      submitCommand(raw);
    }
  }

  // -------------------- COMMANDS / BRAIN --------------------
  function normalize(s) { return s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim(); }

  function getNotes() {
    try { return JSON.parse(localStorage.getItem(NOTES_KEY) || '[]'); } catch { return []; }
  }
  function saveNotes(notes) { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); }

  function getReminders() {
    try { return JSON.parse(localStorage.getItem('bumble_reminders_v1') || '[]'); } catch { return []; }
  }
  function saveReminders(items) { localStorage.setItem('bumble_reminders_v1', JSON.stringify(items)); }

  function parseReminder(text) {
    // very simple: "remind me to X in 10 minutes/seconds/hours" or "remind me at HH:MM to X"
    const lower = text.toLowerCase();
    const inMatch = lower.match(/remind me (?:to )?(.+?) in (\d+)\s*(second|seconds|minute|minutes|hour|hours)/i);
    if (inMatch) {
      const what = inMatch[1].trim();
      const n = parseInt(inMatch[2], 10);
      const unit = inMatch[3];
      let ms = n * 1000;
      if (unit.startsWith('minute')) ms = n * 60 * 1000;
      if (unit.startsWith('hour')) ms = n * 60 * 60 * 1000;
      return { what, when: Date.now() + ms, label: `in ${n} ${unit}` };
    }
    const atMatch = lower.match(/remind me (?:to )?(.+?) at (\d{1,2})(?::(\d{2}))?\s*(am|pm)?/i);
    if (atMatch) {
      const what = atMatch[1].trim();
      let hour = parseInt(atMatch[2], 10);
      const minute = parseInt(atMatch[3] || '0', 10);
      const ap = (atMatch[4] || '').toLowerCase();
      if (ap === 'pm' && hour < 12) hour += 12;
      if (ap === 'am' && hour === 12) hour = 0;
      const d = new Date();
      d.setHours(hour, minute, 0, 0);
      if (d.getTime() < Date.now()) d.setDate(d.getDate() + 1);
      return { what, when: d.getTime(), label: `at ${d.toLocaleTimeString([], {hour:'2-digit', minute:'2-digit'})}` };
    }
    return null;
  }

  function scheduleReminder(rem) {
    const reminders = getReminders();
    rem.id = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
    reminders.push(rem);
    saveReminders(reminders);
    // In the Android app, also set a system notification that works when the app is closed.
    if (window.NativeVoice) window.NativeVoice.remind(rem.id, rem.what, String(rem.when));
    armReminders();
  }

  function armReminders() {
    const reminders = getReminders();
    reminders.forEach(rem => {
      if (remindedIds.has(rem.id)) return;
      const delay = rem.when - Date.now();
      if (delay <= 0) return;
      if (delay > 24 * 60 * 60 * 1000) return; // only arm within 24h
      remindedIds.add(rem.id);
      setTimeout(() => {
        const msg = `Reminder, ${config.userName}: ${rem.what}`;
        addMessage('assistant', `⏰ <strong>Reminder:</strong> ${escapeHtml(rem.what)}`, { html: true });
        speak(msg);
        // clean up
        const left = getReminders().filter(r => r.id !== rem.id);
        saveReminders(left);
      }, delay);
    });
  }
  armReminders();

  async function handleLocalCommand(text) {
    const raw = text.trim();
    const lower = raw.toLowerCase();
    const n = normalize(raw);

    // Greetings
    if (/^(hi|hello|hey|good morning|good afternoon|good evening|namaste)(\s+bumble)?$/.test(n) || n === 'hey bumble') {
      const greetings = [
        `Hello, ${config.userName}. I am ${config.assistantName}, online and ready.`,
        `Good to see you, ${config.userName}. How may I assist you?`,
        `At your service, ${config.userName}. All systems are standing by.`
      ];
      return greetings[Math.floor(Math.random() * greetings.length)];
    }

    // Identity
    if (n.includes('who are you') || n.includes('what are you') || n.includes('your name')) {
      return `I am ${config.assistantName}, your personal AI assistant. I can respond to your voice, help with tasks, answer questions, and connect to AI brains like ChatGPT, Gemini, or an OpenCode-compatible endpoint when you configure them in settings.`;
    }

    // Time / date
    if (n.includes('time') && (n.includes('what') || n.includes('tell') || n.includes('current'))) {
      return `The current time is ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}, ${config.userName}.`;
    }
    if (n.includes('date') || (n.includes('what day') || n.includes('today'))) {
      return `Today is ${new Date().toLocaleDateString([], { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}, ${config.userName}.`;
    }

    // Status
    if (n.includes('system status') || n.includes('status report') || n === 'status') {
      const batt = batteryVal.textContent || 'unknown';
      const net = netVal.textContent || 'unknown';
      return `System status report: Core is online. Voice link is ${recognition ? 'available' : 'not supported on this browser'}. AI brain is set to ${config.provider}. Battery ${batt}. Network ${net}. All local modules are operational, ${config.userName}.`;
    }

    // Battery
    if (n.includes('battery')) {
      if (navigator.getBattery) {
        try {
          const b = await navigator.getBattery();
          const pct = Math.round(b.level * 100);
          return `Battery level is ${pct} percent${b.charging ? ', and charging' : ''}, ${config.userName}.`;
        } catch {}
      }
      return `Battery information is not available on this device/browser, ${config.userName}.`;
    }

    // Open websites
    const openMap = [
      { keys: ['open youtube', 'youtube'], url: 'https://www.youtube.com', name: 'YouTube' },
      { keys: ['open google', 'google'], url: 'https://www.google.com', name: 'Google' },
      { keys: ['open gmail', 'gmail', 'email'], url: 'https://mail.google.com', name: 'Gmail' },
      { keys: ['open github', 'github'], url: 'https://github.com', name: 'GitHub' },
      { keys: ['open whatsapp', 'whatsapp'], url: 'https://web.whatsapp.com', name: 'WhatsApp' },
      { keys: ['open maps', 'google maps', 'maps'], url: 'https://maps.google.com', name: 'Google Maps' },
      { keys: ['open spotify', 'spotify'], url: 'https://open.spotify.com', name: 'Spotify' },
      { keys: ['open news'], url: 'https://news.google.com', name: 'Google News' }
    ];
    for (const item of openMap) {
      if (item.keys.some(k => n === k || n === ('open ' + k) || lower.includes(k))) {
        // avoid false positives for "google something"
        if (lower.startsWith('open') || n === item.keys[0] || n === item.name.toLowerCase()) {
          window.open(item.url, '_blank');
          return `Opening ${item.name} for you, ${config.userName}.`;
        }
      }
    }
    if (lower.startsWith('open ')) {
      const site = raw.slice(5).trim();
      if (site) {
        const url = site.match(/^https?:\/\//) ? site : 'https://' + site.replace(/\s+/g, '');
        window.open(url, '_blank');
        return `Opening ${site}, ${config.userName}.`;
      }
    }

    // Search
    if (lower.startsWith('search for ') || lower.startsWith('google ')) {
      const q = raw.replace(/^(search for|google)\s+/i, '').trim();
      if (q) {
        window.open('https://www.google.com/search?q=' + encodeURIComponent(q), '_blank');
        return `Searching the web for "${q}", ${config.userName}.`;
      }
    }

    // Notes
    if (lower.startsWith('take a note') || lower.startsWith('note ') || lower.startsWith('remember that')) {
      const note = raw.replace(/^(take a note|note|remember that)[:\s]*/i, '').trim();
      if (!note) return `What would you like me to note down, ${config.userName}?`;
      const notes = getNotes();
      notes.push({ text: note, at: new Date().toISOString() });
      saveNotes(notes);
      return `Noted, ${config.userName}: "${note}".`;
    }
    if (n.includes('show notes') || n.includes('my notes') || n === 'notes') {
      const notes = getNotes();
      if (!notes.length) return `You have no saved notes, ${config.userName}.`;
      const list = notes.slice(-10).map((x, i) => `${i + 1}. ${x.text}`).join('\n');
      return `Here are your recent notes, ${config.userName}:\n${list}`;
    }
    if (n.includes('clear notes') || n.includes('delete notes')) {
      saveNotes([]);
      return `All notes have been cleared, ${config.userName}.`;
    }

    // Reminders
    if (lower.startsWith('remind me')) {
      const rem = parseReminder(raw);
      if (!rem) return `I can set a reminder, ${config.userName}. Try: "Remind me to call mom in 10 minutes" or "Remind me to study at 6:30 PM".`;
      scheduleReminder(rem);
      return `Reminder set ${rem.label}: "${rem.what}", ${config.userName}. I will alert you.`;
    }

    // Joke
    if (n.includes('joke')) {
      const jokes = [
        `Why did the developer go broke? Because he used up all his cache, ${config.userName}.`,
        `I would tell you a UDP joke, ${config.userName}, but you might not get it.`,
        `There are 10 kinds of people in the world: those who understand binary and those who don't.`,
        `I asked the computer for a break, and it said: "No problem, I'll go to sleep."`
      ];
      return jokes[Math.floor(Math.random() * jokes.length)];
    }

    // Weather (simple open)
    if (n.includes('weather')) {
      window.open('https://www.google.com/search?q=' + encodeURIComponent('weather near me'), '_blank');
      return `Opening the latest weather for you, ${config.userName}. For built-in weather, I can also connect to a weather API in a future upgrade.`;
    }

    // Motivation
    if (n.includes('motivate') || n.includes('motivation')) {
      return `You have the vision and the discipline to build remarkable things, ${config.userName}. One focused step at a time is enough. I am here with you.`;
    }

    // Clear chat
    if (n === 'clear chat' || n === 'clear conversation') {
      chatLog.innerHTML = '';
      convo = [];
      return `Conversation cleared, ${config.userName}.`;
    }

    // Stop listening
    if (n.includes('stop listening') || n.includes('go to sleep') || n === 'sleep') {
      stopListening();
      return `Voice listening paused, ${config.userName}. Tap the mic when you need me.`;
    }

    // Help
    if (n === 'help' || n.includes('what can you do')) {
      return `I can help with:\n• Voice commands ("Hey Jarvis...")\n• Time, date, battery, system status\n• Open sites (YouTube, Google, Gmail, GitHub, etc.)\n• Web search ("search for...")\n• Notes ("take a note...") and reminders ("remind me to... in 10 minutes")\n• AI answers when you connect ChatGPT/Gemini/OpenCode in Settings\n\nFor best results, set your API key in Settings and use Chrome on Android.`;
    }

    return null; // not handled locally
  }

  async function callOpenAICompatible(messages) {
    const endpoint = defaultEndpoint();
    const model = defaultModel();
    const key = config.apiKey.trim();
    if (!key) throw new Error('No API key configured.');
    if (!endpoint) throw new Error('No endpoint configured.');

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${key}`
      },
      body: JSON.stringify({
        model: model,
        messages: messages,
        temperature: 0.7
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = data?.error?.message || data?.message || `HTTP ${res.status}`;
      throw new Error(err);
    }
    const content = data?.choices?.[0]?.message?.content;
    if (!content) throw new Error('Empty response from AI.');
    return content.trim();
  }

  async function callGemini(messages) {
    const key = config.apiKey.trim();
    if (!key) throw new Error('No API key configured.');
    const model = defaultModel() || 'gemini-1.5-flash';
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

    // Convert messages to Gemini format
    const system = messages.find(m => m.role === 'system');
    const contents = messages.filter(m => m.role !== 'system').map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }]
    }));

    const body = {
      contents,
      generationConfig: { temperature: 0.7, maxOutputTokens: 1024 }
    };
    if (system) {
      body.systemInstruction = { parts: [{ text: system.content }] };
    }

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(err);
    }
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text).join('\n');
    if (!text) throw new Error('Empty response from Gemini.');
    return text.trim();
  }

  async function askAIBrain(userText) {
    const provider = config.provider;
    if (provider === 'local') return null;

    if (!config.apiKey.trim()) {
      return `My ${provider === 'gemini' ? 'Gemini' : 'AI'} brain is not connected yet, ${config.userName}. Please open Settings and add your API key. I can still handle local commands like time, notes, reminders, and opening apps.`;
    }

    // Build conversation
    const messages = [
      { role: 'system', content: systemPrompt() },
      ...convo.slice(-12),
      { role: 'user', content: userText }
    ];

    if (provider === 'gemini') {
      return await callGemini(messages);
    }
    // openai or opencode (openai-compatible)
    return await callOpenAICompatible(messages);
  }

  async function submitCommand(text) {
    const raw = (text || '').trim();
    if (!raw) return;
    textInput.value = '';

    addMessage('user', raw);
    convo.push({ role: 'user', content: raw });

    // With an AI key, only explicit offline commands are handled here, so that a sentence
    // such as "tell mom I'll be late today" reaches the brain.
    const offline = /^(take a note|note |show (my )?notes|my notes|clear notes|remind me .* at \d|clear chat|stop listening|go to sleep)/i;
    const useLocal = !native || (!awaitingConfirm && offline.test(raw));
    const local = useLocal ? await handleLocalCommand(raw) : null;
    if (local) {
      addMessage('assistant', local);
      convo.push({ role: 'assistant', content: local });
      speak(local);
      return;
    }

    if (native) {
      await submitNative(raw);
      return;
    }

    // AI brain
    if (config.provider !== 'local') {
      addTyping();
      setStatus('', 'PROCESSING');
      try {
        const reply = await askAIBrain(raw);
        removeTyping();
        const finalReply = reply || `I heard you, ${config.userName}, but I have no response.`;
        addMessage('assistant', finalReply);
        convo.push({ role: 'assistant', content: finalReply });
        speak(finalReply);
        setStatus('', 'STANDBY');
      } catch (err) {
        removeTyping();
        const msg = `I couldn't reach the AI brain, ${config.userName}. ${err.message || 'Unknown error'}. Check your API key, model, and internet connection in Settings.`;
        addMessage('assistant', msg);
        speak(`I couldn't reach the AI brain, ${config.userName}. Please check your settings.`);
        setStatus('error', 'ERROR');
        setTimeout(() => setStatus('', 'STANDBY'), 2500);
      }
      return;
    }

    // Local-only fallback
    const fallback = `I understand, ${config.userName}. I am currently in local mode, so I can handle built-in commands (time, notes, reminders, open sites, search). For full AI answers, connect ChatGPT, Gemini, or an OpenCode-compatible brain in Settings. You can also say "help" to see what I can do.`;
    addMessage('assistant', fallback);
    convo.push({ role: 'assistant', content: fallback });
    speak(fallback);
  }

  // -------------------- SETTINGS UI --------------------
  function openSettings() {
    $('setUserName').value = config.userName;
    $('setAssistantName').value = config.assistantName;
    $('setWakeWord').value = config.wakeWord;
    $('setProvider').value = config.provider;
    $('setApiKey').value = config.apiKey;
    $('setModel').value = config.model;
    $('setEndpoint').value = config.endpoint;
    $('setSystemPrompt').value = config.systemPrompt;
    $('setVoiceReplies').checked = !!config.voiceReplies;
    $('setContinuous').checked = !!config.continuous;
    $('setHoloMotion').checked = !!config.holoMotion;
    settingsModal.classList.add('show');
    settingsModal.setAttribute('aria-hidden', 'false');
  }
  function closeSettingsModal() {
    settingsModal.classList.remove('show');
    settingsModal.setAttribute('aria-hidden', 'true');
  }

  settingsBtn.addEventListener('click', openSettings);
  closeSettings.addEventListener('click', closeSettingsModal);
  settingsModal.addEventListener('click', (e) => {
    if (e.target === settingsModal) closeSettingsModal();
  });

  saveSettings.addEventListener('click', () => {
    config.userName = $('setUserName').value.trim() || 'Sir';
    config.assistantName = $('setAssistantName').value.trim() || 'JARVIS';
    config.wakeWord = ($('setWakeWord').value.trim() || 'hey bumble').toLowerCase();
    config.provider = $('setProvider').value;
    config.apiKey = $('setApiKey').value.trim();
    config.model = $('setModel').value.trim();
    config.endpoint = $('setEndpoint').value.trim();
    config.systemPrompt = $('setSystemPrompt').value;
    config.voiceReplies = $('setVoiceReplies').checked;
    config.continuous = $('setContinuous').checked;
    config.holoMotion = $('setHoloMotion').checked;
    saveConfig(config);
    setBrainStatus();
    applyIdentity();
    closeSettingsModal();
    addMessage('assistant', `Configuration saved, ${config.userName}. I am ready.`);
    speak(`Configuration saved, ${config.userName}.`);
    // If continuous mode turned on, start listening
    if (config.continuous && !listening) {
      startListening(true);
    } else if (!config.continuous && shouldListen) {
      // keep manual mode behavior; don't force stop mid-session unless desired
    }
  });

  resetSettings.addEventListener('click', () => {
    if (!confirm('Reset all JARVIS settings to defaults?')) return;
    config = { ...DEFAULTS };
    saveConfig(config);
    setBrainStatus();
    applyIdentity();
    openSettings();
  });

  function applyIdentity() {
    document.title = `${config.assistantName.toUpperCase()} // Personal AI Assistant`;
    document.querySelector('.holo-name').textContent = config.assistantName.toUpperCase();
    textInput.placeholder = `Speak or type a command, ${config.userName}...`;
    document.querySelector('.brand-name').textContent = config.assistantName.toUpperCase().split('').join('.');
    // keep it readable if long
    if (config.assistantName.length > 8) {
      document.querySelector('.brand-name').textContent = config.assistantName.toUpperCase();
    }
  }

  // -------------------- INPUT WIRING --------------------
  sendBtn.addEventListener('click', () => submitCommand(textInput.value));
  textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      submitCommand(textInput.value);
    }
  });

  micBtn.addEventListener('click', () => {
    if (listening) {
      stopListening();
    } else {
      startListening(config.continuous);
    }
  });

  document.querySelectorAll('[data-cmd]').forEach(btn => {
    btn.addEventListener('click', () => {
      const cmd = btn.getAttribute('data-cmd');
      submitCommand(cmd);
    });
  });

  // -------------------- SERVICE WORKER / PWA --------------------
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* ignore */ });
    });
  }

  // -------------------- BOOT --------------------
  function boot() {
    if (native) config.userName = nativeSettings().userName || config.userName;
    setBrainStatus();
    applyIdentity();

    if (native) config.assistantName = 'JARVIS';
    if (native) config.continuous = false; // the Android wake word service replaces this mode
    window.BumbleApp = { refresh: () => { if (native) config.userName = nativeSettings().userName || config.userName; setBrainStatus(); applyIdentity(); } };
    const welcome = native ? `Good ${getGreetingTime()}, ${config.userName}. JARVIS online.` : `Good ${getGreetingTime()}, ${config.userName}. I am ${config.assistantName}, your personal assistant. Systems are online. ${config.provider === 'local' ? 'I am running in local mode. Connect ChatGPT, Gemini, or an OpenCode-compatible brain in Settings for full intelligence.' : `My ${config.provider} brain is connected.`} How may I help you?`;
    addMessage('assistant', welcome);
    // Don't auto-speak on load (mobile browsers block it); speak after first interaction
    let firstInteraction = true;
    const unlock = () => {
      if (!firstInteraction) return;
      firstInteraction = false;
      // speak welcome after user gesture
      speak(welcome);
      if (config.continuous) startListening(true);
      document.removeEventListener('click', unlock);
      document.removeEventListener('touchstart', unlock);
      document.removeEventListener('keydown', unlock);
    };
    document.addEventListener('click', unlock);
    document.addEventListener('touchstart', unlock);
    document.addEventListener('keydown', unlock);

    // Also show a hint
    if (config.continuous) {
      inputHint.textContent = `Continuous listening is on. Say "${config.wakeWord}" to wake me.`;
    }
  }

  function getGreetingTime() {
    const h = new Date().getHours();
    if (h < 12) return 'morning';
    if (h < 17) return 'afternoon';
    return 'evening';
  }

  boot();

})();
