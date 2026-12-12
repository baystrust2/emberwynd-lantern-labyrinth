// Sound, synthesized live with WebAudio — no audio files, so the game stays offline and
// self-contained. Short blips for steps and pickups, a warm arpeggio for the finish, and a
// soft two-note ambient loop under play. M toggles mute; nothing plays before first input.

export function createAudio() {
  let ctx = null;
  let muted = false;
  let ambientTimer = 0;

  function ensure() {
    if (!ctx) {
      try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { ctx = null; }
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  function tone(freq, dur, type = 'sine', gain = 0.08, when = 0) {
    if (muted || !ensure()) return;
    const t = ctx.currentTime + when;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    step() { tone(180 + Math.random() * 30, 0.05, 'triangle', 0.02); },
    gem() { tone(880, 0.12, 'sine', 0.06); tone(1318, 0.16, 'sine', 0.05, 0.06); },
    key() { tone(659, 0.1, 'square', 0.04); tone(988, 0.18, 'square', 0.04, 0.08); },
    door() { tone(220, 0.25, 'sawtooth', 0.04); tone(440, 0.3, 'triangle', 0.05, 0.12); },
    hurt() { tone(140, 0.3, 'sawtooth', 0.08); tone(90, 0.35, 'sawtooth', 0.06, 0.08); },
    star() { [1046, 1318, 1568].forEach((f, i) => tone(f, 0.18, 'sine', 0.05, i * 0.07)); },
    portal() { tone(400, 0.3, 'sine', 0.06); tone(800, 0.3, 'sine', 0.05, 0.1); },
    flash() { tone(1568, 0.2, 'triangle', 0.06); },
    bomb() { tone(70, 0.4, 'sawtooth', 0.12); },
    blocked() { tone(120, 0.08, 'square', 0.03); },
    win() { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.35, 'triangle', 0.07, i * 0.11)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.35, 'triangle', 0.06, i * 0.14)); },
    /** Called each frame during play; a gentle pad note every few seconds. */
    ambient(dt) {
      if (muted || !ctx) return;
      ambientTimer -= dt;
      if (ambientTimer <= 0) {
        ambientTimer = 4 + Math.random() * 3;
        tone([220, 262, 330, 392][Math.floor(Math.random() * 4)], 1.6, 'sine', 0.015);
      }
    },
  };
}
