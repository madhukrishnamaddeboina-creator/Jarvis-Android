/* Startup animation. Tap to skip. */
(() => {
  'use strict';
  const overlay = document.getElementById('boot');
  if (!overlay) return;
  if (sessionStorage.getItem('booted')) { overlay.remove(); return; }
  sessionStorage.setItem('booted', '1');
  window.BumbleVisual.reactor(overlay.querySelector('canvas'));
  const text = document.getElementById('bootText');
  const steps = ['Initializing systems...', 'Connecting neural core...', 'Bumble online'];
  const show = (line) => {
    text.style.opacity = 0;
    setTimeout(() => { text.textContent = line; text.style.opacity = 1; }, 200);
  };
  steps.forEach((line, i) => setTimeout(() => show(line), i * 1000));
  const end = () => { overlay.classList.add('done'); setTimeout(() => overlay.remove(), 600); };
  overlay.addEventListener('click', (e) => { e.stopPropagation(); end(); });
  setTimeout(end, 3500);
})();
