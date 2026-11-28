// Thin wrapper around the browser's Web Speech API.
// Keeps the recogniser alive (browsers end sessions on their own after
// silence) and reports plain states the UI can show.

export function createSpeech({ onResult, onState, lang = 'en-US' }) {
  const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
  let rec = null;
  let session = 0;
  let wanted = false;
  let continuous = true;
  let startedAt = 0;
  let quickEnds = 0;
  let timer = null;
  const info = { supported: !!SR, state: 'idle', lastError: '', results: 0, sessions: 0, lastText: '', fellBack: false };

  function setState(state) {
    info.state = state;
    onState?.(state, info);
  }

  function begin() {
    clearTimeout(timer);
    const my = ++session;
    info.sessions++;
    try {
      rec = new SR();
      rec.lang = lang;
      rec.continuous = continuous;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.onstart = () => { if (my === session) { startedAt = Date.now(); setState('listening'); } };
      rec.onresult = (e) => {
        if (my !== session) return;
        quickEnds = 0;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          const alternatives = [];
          for (let j = 0; j < r.length; j++) alternatives.push(r[j].transcript || '');
          info.results++;
          info.lastText = alternatives[0] || '';
          onResult?.({ key: `${my}:${i}`, alternatives, isFinal: !!r.isFinal });
        }
      };
      rec.onerror = (e) => {
        if (my !== session) return;
        info.lastError = e.error || 'unknown';
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { wanted = false; setState('blocked'); }
      };
      rec.onend = () => {
        if (my !== session) return;
        if (!wanted) { if (info.state !== 'blocked') setState('idle'); return; }
        // Sessions end on their own after silence; start the next one.
        quickEnds = Date.now() - startedAt < 1500 ? quickEnds + 1 : 0;
        if (quickEnds > 8) {
          // "Always on" keeps dying on this device: fall back to one phrase at a time, once.
          if (continuous) { continuous = false; info.fellBack = true; quickEnds = 0; }
          else { wanted = false; setState('stopped'); return; }
        }
        timer = setTimeout(begin, Math.min(150 * quickEnds, 1500));
      };
      startedAt = Date.now();
      rec.start();
      if (info.state !== 'listening') setState('starting');
    } catch (err) {
      info.lastError = String(err?.message || err);
      wanted = false;
      setState('stopped');
    }
  }

  return {
    info,
    get supported() { return info.supported; },
    setContinuous(v) { continuous = !!v; info.fellBack = false; },
    get continuous() { return continuous; },
    /** Call from a tap the first time, so the browser can ask for the mic. */
    start() {
      if (!SR) return;
      wanted = true;
      quickEnds = 0;
      info.lastError = '';
      this.halt();
      begin();
    },
    stop() {
      wanted = false;
      this.halt();
      setState('idle');
    },
    halt() {
      clearTimeout(timer);
      session++;
      try { rec?.abort(); } catch { /* already stopped */ }
      rec = null;
    },
  };
}
