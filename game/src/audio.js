// Procedural WebAudio: radial-engine hum tied to throttle, wind rush tied
// to airspeed, chimes for rings, a splash thud, and a little post-horn
// fanfare. Everything is synthesised; no audio files are shipped.
let ctx = null, master = null, engineOsc = null, engineGain = null;
let windSrc = null, windGain = null, windFilter = null, muted = false;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  master = ctx.createGain(); master.gain.value = muted ? 0 : 0.55;
  master.connect(ctx.destination);

  // Engine: two detuned saws through a lowpass, pitch follows throttle.
  engineOsc = ctx.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 62;
  const sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 31;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 2;
  engineGain = ctx.createGain(); engineGain.gain.value = 0;
  engineOsc.connect(lp); sub.connect(lp); lp.connect(engineGain); engineGain.connect(master);
  engineOsc.start(); sub.start();
  engineOsc._sub = sub; engineOsc._lp = lp;

  // Wind: looped filtered noise.
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  windSrc = ctx.createBufferSource(); windSrc.buffer = buf; windSrc.loop = true;
  windFilter = ctx.createBiquadFilter(); windFilter.type = 'bandpass'; windFilter.frequency.value = 700; windFilter.Q.value = 0.6;
  windGain = ctx.createGain(); windGain.gain.value = 0;
  windSrc.connect(windFilter); windFilter.connect(windGain); windGain.connect(master);
  windSrc.start();
}

export function updateAudio(throttle, speed, flying) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const rpm = 48 + throttle * 86;
  engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
  engineOsc._sub.frequency.setTargetAtTime(rpm / 2, t, 0.08);
  engineOsc._lp.frequency.setTargetAtTime(300 + throttle * 900, t, 0.1);
  engineGain.gain.setTargetAtTime(flying ? 0.05 + throttle * 0.075 : 0, t, 0.12);
  windFilter.frequency.setTargetAtTime(380 + speed * 11, t, 0.15);
  windGain.gain.setTargetAtTime(flying ? Math.min(0.14, speed / 700) : 0, t, 0.2);
}

function tone(freq, dur, type = 'sine', vol = 0.2, delay = 0, slideTo = null) {
  if (!ctx) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator(); osc.type = type; osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g); g.connect(master);
  osc.start(t0); osc.stop(t0 + dur + 0.05);
}

export function ringChime(centred) {
  tone(880, 0.35, 'sine', 0.22);
  tone(1318, 0.45, 'sine', 0.18, 0.07);
  if (centred) tone(1760, 0.6, 'triangle', 0.2, 0.14);
}
export function missBuzz() { tone(196, 0.3, 'square', 0.08, 0, 147); }
export function splashThud(hard) {
  tone(hard ? 70 : 95, 0.4, 'sine', hard ? 0.4 : 0.22, 0, 38);
  if (hard) tone(220, 0.25, 'sawtooth', 0.1, 0, 90);
}
export function stallWarning() { tone(1175, 0.14, 'square', 0.05); }
export function postHorn() {
  // The mail horn: a cheerful three-note call.
  tone(392, 0.22, 'triangle', 0.26);
  tone(523, 0.22, 'triangle', 0.26, 0.18);
  tone(784, 0.55, 'triangle', 0.3, 0.36);
  tone(1047, 0.7, 'sine', 0.16, 0.36);
}
export function crashNoise() {
  tone(55, 0.9, 'sawtooth', 0.4, 0, 30);
  tone(160, 0.5, 'square', 0.15, 0.05, 60);
}
export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.55;
  return muted;
}
export function isMuted() { return muted; }
