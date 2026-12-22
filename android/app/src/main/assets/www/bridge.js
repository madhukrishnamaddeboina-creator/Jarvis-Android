/* Android WebView has no Web Speech API; map it onto the native NativeVoice bridge. */
(() => {
  'use strict';
  const native = window.NativeVoice;
  if (!native) return;
  const define = (name, value) => Object.defineProperty(window, name, { value, configurable: true, writable: true });

  let rec = null;
  class Recognition {
    constructor() { this.lang = 'en-US'; }
    start() {
      if (rec) throw new Error('recognition already started');
      rec = this;
      native.startListening(this.lang || 'en-US');
    }
    stop() { native.stopListening(); }
    abort() { native.stopListening(); }
  }
  window.__bumbleRec = (type, data) => {
    const r = rec;
    if (!r) return;
    if (type === 'end') { rec = null; if (r.onend) r.onend(); return; }
    if (type === 'start') { if (r.onstart) r.onstart(); return; }
    if (type === 'error') { if (r.onerror) r.onerror({ error: data }); return; }
    const result = [{ transcript: data }];
    result.isFinal = type === 'final';
    if (r.onresult) r.onresult({ resultIndex: 0, results: [result] });
  };

  const pending = new Map();
  let nextId = 0;
  class Utterance {
    constructor(text) { this.text = String(text); this.rate = 1; this.pitch = 1; }
  }
  const synth = {
    getVoices: () => [],
    speak(u) {
      const id = String(++nextId);
      pending.set(id, u);
      native.speak(id, u.text, u.rate, u.pitch);
    },
    cancel() { native.stopSpeaking(); }
  };
  window.__bumbleTts = (id, type) => {
    const u = pending.get(id);
    if (!u) return;
    if (type !== 'start') pending.delete(id);
    const handler = u['on' + type];
    if (handler) handler();
  };

  define('SpeechRecognition', Recognition);
  define('SpeechSynthesisUtterance', Utterance);
  define('speechSynthesis', synth);
})();
