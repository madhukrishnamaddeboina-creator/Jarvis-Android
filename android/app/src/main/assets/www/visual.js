/* Arc reactor drawing and the reactive voice waveform, shared by the app and the HUD. */
(() => {
  'use strict';
  let level = 0;
  window.__bumbleLevel = (rms) => { level = Math.max(level, Math.min(1, (rms + 2) / 12)); };

  window.BumbleVisual = {
    speaking: false,
    listening: false,
    reactor(canvas) {
      const ctx = canvas.getContext('2d');
      const size = canvas.width = canvas.height = 640;
      const c = size / 2;
      const arc = (r, from, length, width, alpha) => {
        ctx.beginPath(); ctx.arc(c, c, r, from, from + length);
        ctx.lineWidth = width; ctx.strokeStyle = `rgba(0,229,255,${alpha})`; ctx.stroke();
      };
      const draw = (ms) => {
        if (!canvas.isConnected) return;
        const t = ms / 1000;
        const pulse = (Math.sin(t * 3) + 1) / 2;
        ctx.clearRect(0, 0, size, size);
        arc(290, t * 0.6, Math.PI * 1.4, 3, 0.8);
        arc(268, -t * 0.9, Math.PI * 0.8, 10, 0.35);
        for (let i = 0; i < 60; i++) arc(235, t * 0.3 + i * Math.PI / 30, 0.03, 16, i % 5 ? 0.3 : 0.9);
        for (let i = 0; i < 3; i++) arc(195, -t * 1.4 + i * Math.PI * 2 / 3, 1.3, 6, 0.7);
        for (let i = 0; i < 10; i++) arc(140, t * 0.5 + i * Math.PI / 5, 0.42, 34, 0.55 + 0.3 * level);
        const r = 90 + 14 * pulse + 40 * level;
        const glow = ctx.createRadialGradient(c, c, 0, c, c, r);
        glow.addColorStop(0, '#ffffff'); glow.addColorStop(0.35, 'rgba(0,229,255,0.9)'); glow.addColorStop(1, 'rgba(0,229,255,0)');
        ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(c, c, r, 0, Math.PI * 2); ctx.fill();
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
    },
    wave(canvas) {
      const ctx = canvas.getContext('2d');
      const draw = (ms) => {
        const w = canvas.width = canvas.clientWidth || 300;
        const h = canvas.height = canvas.clientHeight || 46;
        const talk = this.speaking ? 0.35 + 0.3 * Math.abs(Math.sin(ms / 130) * Math.sin(ms / 317)) : 0;
        const amp = Math.max(level, talk, this.listening ? 0.12 : 0.03);
        const bars = 48;
        ctx.fillStyle = '#00e5ff';
        for (let i = 0; i < bars; i++) {
          const shape = Math.sin(Math.PI * (i + 0.5) / bars);
          const bar = Math.max(2, h * amp * shape * (0.55 + 0.45 * Math.sin(ms / 90 + i * 0.9)));
          ctx.globalAlpha = 0.35 + 0.65 * shape;
          ctx.fillRect(i * w / bars, (h - bar) / 2, w / bars * 0.55, bar);
        }
        level *= 0.9;
        requestAnimationFrame(draw);
      };
      requestAnimationFrame(draw);
    }
  };
})();
