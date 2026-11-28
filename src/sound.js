// Tiny synthesised sound effects. Nothing is created until sound is enabled,
// because on some phones playing audio can interrupt the microphone.

export function createSound() {
  let ctx = null;
  let on = false;

  function tone(freq, dur, type = 'sine', gain = 0.15, when = 0, slideTo = 0) {
    if (!on || !ctx) return;
    try {
      const t = ctx.currentTime + when;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(gain, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + dur + 0.02);
    } catch { /* audio is optional */ }
  }

  return {
    enable(v) {
      on = !!v;
      if (!on) return;
      try {
        ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch { on = false; }
    },
    good(tier = 1) {
      const base = [0, 523, 587, 659, 784, 880][tier] || 523;
      tone(base, 0.12, 'triangle', 0.18);
      tone(base * 1.5, 0.18, 'triangle', 0.16, 0.09);
      if (tier >= 4) tone(base * 2, 0.3, 'triangle', 0.14, 0.2);
    },
    bad() { tone(180, 0.22, 'sawtooth', 0.12, 0, 120); },
    tick() { tone(1100, 0.04, 'square', 0.05); },
    boom() { tone(140, 0.5, 'sawtooth', 0.25, 0, 40); tone(90, 0.7, 'square', 0.15, 0.02, 30); },
  };
}
