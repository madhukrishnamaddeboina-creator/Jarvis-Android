(() => {
  'use strict';
  const native = window.NativeVoice;
  const $ = (id) => document.getElementById(id);
  const visual = window.BumbleVisual;
  visual.reactor($('core'));
  visual.wave($('wave'));

  let recognition = null;
  let waiting = false;   // a confirmation is pending
  let closeTimer = 0;
  let requestId = 0;

  const state = (text) => { $('state').textContent = text; };
  const closeSoon = (ms) => { clearTimeout(closeTimer); closeTimer = setTimeout(() => native.close(), ms); };

  function listen() {
    clearTimeout(closeTimer);
    speechSynthesis.cancel();
    if (recognition) return;
    const rec = new SpeechRecognition();
    rec.lang = navigator.language || 'en-IN';
    rec.onstart = () => { visual.listening = true; state('LISTENING'); };
    rec.onresult = (event) => {
      const result = event.results[0];
      $('heard').textContent = result[0].transcript;
      if (result.isFinal) ask(result[0].transcript);
    };
    rec.onerror = (event) => { if (event.error === 'not-allowed') $('reply').textContent = 'Open Bumble and allow the microphone.'; };
    rec.onend = () => {
      recognition = null;
      visual.listening = false;
      if ($('state').textContent === 'LISTENING' || $('state').textContent === 'STARTING') { state('STANDBY'); closeSoon(12000); }
    };
    recognition = rec;
    state('STARTING');
    native.chime();
    setTimeout(() => rec.start(), 200);
  }

  function ask(text) {
    state('THINKING');
    requestId += 1;
    native.ask('hud' + requestId, text);
  }

  window.__bumbleReply = (id, json) => {
    if (id !== 'hud' + requestId) return;
    const answer = JSON.parse(json);
    waiting = answer.confirm;
    $('reply').textContent = answer.text;
    $('confirm').hidden = !answer.confirm;
    state(answer.error ? 'ERROR' : (answer.provider || 'BUMBLE').toUpperCase());
    if (answer.unlock) native.unlock();
    const speech = new SpeechSynthesisUtterance(answer.error ? "I couldn't reach the AI brain." : answer.text);
    const after = () => {
      visual.speaking = false;
      if (answer.unlock) closeSoon(60000);
      else if (waiting) listen();
      else closeSoon(answer.error ? 15000 : 5000);
    };
    speech.onstart = () => { visual.speaking = true; };
    speech.onend = after;
    speech.onerror = after;
    speechSynthesis.speak(speech);
  };

  $('talk').onclick = listen;
  $('close').onclick = () => native.close();
  $('yes').onclick = () => ask('yes');
  $('no').onclick = () => ask('no');
  // Saying "Hey Bumble" again while the HUD is open is handled by the Talk button.
  setTimeout(listen, 300);
})();
