/* Android-only screens: AI keys, permissions, Away Mode and the briefing card. */
(() => {
  'use strict';
  const native = window.NativeVoice;
  if (!native) return;
  const $ = (id) => document.getElementById(id);
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  // Settings handled natively replace the web-only ones.
  ['setProvider', 'setApiKey', 'setModel', 'setEndpoint', 'setSystemPrompt', 'setWakeWord'].forEach((id) => {
    $(id).closest('.field').style.display = 'none';
  });
  $('setContinuous').closest('.toggle').style.display = 'none';

  const panel = make('div', 'form-grid');
  panel.id = 'android';
  const inputs = {};
  const field = (key, label, type, placeholder) => {
    const wrap = make('label', 'field field-full');
    wrap.appendChild(make('span', '', label));
    const input = make(type === 'area' ? 'textarea' : 'input');
    if (type === 'area') input.rows = 3; else input.type = type;
    input.placeholder = placeholder || '';
    wrap.appendChild(input);
    panel.appendChild(wrap);
    inputs[key] = input;
  };
  const own = make('div', 'field field-full');
  own.appendChild(make('span', '', "BUMBLE'S OWN BRAIN (runs inside this phone, no internet or key)"));
  const ownState = make('small', '', '');
  const ownButton = make('button', 'chip', 'Download (2.6 GB, on Wi-Fi)');
  ownButton.type = 'button';
  own.appendChild(ownState);
  own.appendChild(ownButton);
  panel.appendChild(own);
  function showBrain() {
    const s = JSON.parse(native.brainStatus());
    ownButton.style.display = s.state === 'none' ? '' : 'none';
    ownState.textContent = {
      ready: 'Ready. Chats stay on your phone.',
      downloading: `Downloading: ${s.percent || 0}%. You can close JARVIS.`,
      waiting: `Paused at ${s.percent || 0}%, waiting for Wi-Fi.`,
      none: s.ram < 6 ? `Not downloaded. This phone has ${s.ram} GB RAM, so it may be slow or not fit.` : 'Not downloaded. Needs about 3 GB of free space.'
    }[s.state];
  }
  ownButton.onclick = () => { native.downloadBrain(); setTimeout(showBrain, 800); };
  setInterval(() => { if ($('settingsModal').classList.contains('show')) showBrain(); }, 3000);
  field('geminiKey', 'Gemini API key (only used until the own brain is downloaded)', 'password', 'Optional');
  field('openAiKey', 'OpenAI API key (fallback)', 'password', 'Paste your new key');
  field('geminiModel', 'Gemini model (blank = gemini-3.8-flash)', 'text');
  field('openAiModel', 'OpenAI model (blank = gpt-6-luna)', 'text');
  field('openAiUrl', 'OpenAI-compatible endpoint (optional, https)', 'text');
  field('tone', 'Preferred tone', 'text', 'warm and lightly witty');
  field('persona', 'Extra instructions for JARVIS', 'area');
  field('style', 'How I text (paste a few of your own messages)', 'area', 'haan bro coming in 10 min');
  field('aliases', 'Contact aliases, one per line', 'area', 'mom = Lakshmi');
  field('awayMessage', 'Away Mode reply (blank = default)', 'area', "I'm currently away, this is JARVIS...");

  const flags = make('div', 'toggles field-full');
  const toggle = (key, label) => {
    const wrap = make('label', 'toggle');
    const input = make('input');
    input.type = 'checkbox';
    wrap.appendChild(input);
    wrap.appendChild(make('span', '', label));
    flags.appendChild(wrap);
    inputs[key] = input;
  };
  toggle('wakeWord', '"Hey Jarvis" wake word');
  toggle('companion', 'Speak up on its own: morning briefing, low battery, late night (needs Hey Jarvis on)');
  toggle('awayMode', 'JARVIS Away Mode');
  toggle('screenControl', 'Voice screen control: "bumble next / previous / like / pause / back / home"');
  toggle('handsFree', 'Hands-free on locked phone with Bluetooth audio (anyone near the phone could use it)');
  panel.appendChild(flags);

  const perms = make('div', 'field-full');
  panel.appendChild(perms);
  const body = $('settingsModal').querySelector('.modal-body');
  body.insertBefore(panel, body.querySelector('.settings-note'));

  const PERMS = [
    ['mic', 'Microphone', 'Voice commands and the wake word'],
    ['notifications', 'Notifications', 'Reminders, missed calls, wake alerts'],
    ['overlay', 'Display over other apps', 'Show the HUD when you say Hey Jarvis'],
    ['fullscreen', 'Full-screen alerts', 'Wake the locked screen'],
    ['battery', 'Unrestricted battery', 'Stops Android closing the wake word'],
    ['contacts', 'Contacts', 'Find people by name'],
    ['phone', 'Phone', 'Calls, answer, decline, detect missed calls'],
    ['sms', 'SMS', 'Text messages and away replies'],
    ['screening', 'Caller ID and spam app', 'Lets JARVIS see who is calling'],
    ['accessibility', 'Accessibility', 'Sends in WhatsApp, and scrolls by voice'],
    ['listener', 'Notification access', 'Reads notifications aloud'],
    ['dnd', 'Do Not Disturb', 'Turn Do Not Disturb on and off']
  ];
  function showPermissions() {
    const state = JSON.parse(native.permissions());
    perms.textContent = '';
    perms.appendChild(make('span', '', 'PERMISSIONS'));
    PERMS.filter(([key]) => key in state).forEach(([key, title, why]) => {
      const row = make('div', 'perm');
      const text = make('div', '', title);
      text.appendChild(make('small', '', why));
      row.appendChild(text);
      if (state[key]) row.appendChild(make('span', 'ok', '✓ ON'));
      else {
        const button = make('button', 'chip', 'Grant');
        button.type = 'button';
        button.onclick = () => native.grant(key);
        row.appendChild(button);
      }
      perms.appendChild(row);
    });
    const help = make('div', 'perm');
    help.appendChild(make('small', '', 'Switch greyed out? Open App info, tap ⋮, then "Allow restricted settings".'));
    const info = make('button', 'chip', 'App info');
    info.type = 'button';
    info.onclick = () => native.grant('appinfo');
    help.appendChild(info);
    perms.appendChild(help);
  }

  function load() {
    const saved = JSON.parse(native.getSettings());
    Object.entries(inputs).forEach(([key, input]) => {
      if (input.type === 'checkbox') input.checked = !!saved[key];
      else input.value = saved[key] || '';
    });
    showPermissions();
    showBrain();
  }
  $('settingsBtn').addEventListener('click', load);
  $('saveSettings').addEventListener('click', () => {
    const data = { userName: $('setUserName').value.trim() || 'Sir' };
    Object.entries(inputs).forEach(([key, input]) => {
      data[key] = input.type === 'checkbox' ? input.checked : input.value;
    });
    native.saveSettings(JSON.stringify(data));
    window.BumbleApp.refresh();
  });

  // Carry over a key saved by the earlier version.
  try {
    const old = JSON.parse(localStorage.getItem('bumble_config_v1') || '{}');
    const saved = JSON.parse(native.getSettings());
    if (old.apiKey && !saved.hasKey) {
      native.saveSettings(JSON.stringify(old.provider === 'openai' ? { openAiKey: old.apiKey } : { geminiKey: old.apiKey }));
    }
  } catch { /* nothing to migrate */ }

  function briefing() {
    const old = $('briefing');
    if (old) old.remove();
    const entries = JSON.parse(native.getBriefing());
    if (!entries.length) return;
    const card = make('div', 'hud-card');
    card.id = 'briefing';
    card.appendChild(make('div', 'card-label', 'BRIEFING: WHILE YOU WERE AWAY'));
    const list = make('ul');
    entries.slice(-10).reverse().forEach((e) => {
      const time = new Date(e.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      list.appendChild(make('li', '', `${time}  ${e.who}: ${e.note}`));
    });
    card.appendChild(list);
    const clear = make('button', 'chip', 'Clear');
    clear.onclick = () => { native.clearBriefing(); card.remove(); };
    card.appendChild(clear);
    document.querySelector('.right-panel').prepend(card);
  }

  // Put the latest card and permission ticks on screen when the user returns.
  window.__bumbleResume = () => {
    briefing();
    if ($('settingsModal').classList.contains('show')) showPermissions();
  };
  window.__bumbleResume();

  const wave = make('canvas');
  wave.id = 'wave';
  const composer = document.querySelector('.composer');
  composer.parentNode.insertBefore(wave, composer);
  window.BumbleVisual.wave(wave);
  window.BumbleApp.refresh();
})();
