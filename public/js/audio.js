// Sonidos sintetizados con WebAudio (no hacen falta archivos de audio)
let ctx = null, master = null, noiseBuf = null, engine = null;
let volume = 0.7;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch { return; }
  master = ctx.createGain();
  master.gain.value = volume;
  const comp = ctx.createDynamicsCompressor();
  master.connect(comp); comp.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
export function setVolume(v) { volume = v; if (master) master.gain.value = v; }

function out(gain, pan) {
  const g = ctx.createGain(); g.gain.value = gain;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0));
    g.connect(p); p.connect(master);
  } else g.connect(master);
  return g;
}
function noise(dest, t0, dur, type, freq, q, peak, decay) {
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(peak, t0 + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
  src.connect(f); f.connect(g); g.connect(dest);
  src.start(t0, Math.random() * 0.5); src.stop(t0 + dur);
  return f;
}
function thump(dest, t0, f0, f1, dur, peak, type = 'sine') {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(peak, t0); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.02);
}

// Calcula volumen y paneo respecto al oyente
export function spatial(x, z, L) {
  const dx = x - L.x, dz = z - L.z;
  const d = Math.hypot(dx, dz);
  const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
  const pan = d > 0.5 ? (dx * rx + dz * rz) / d : 0;
  return { d, pan: pan * 0.8 };
}

const SHOT = {
  ar: [1700, 0.16, 0.9], carbine: [1900, 0.14, 0.85], smg: [2300, 0.11, 0.7], lmg: [1400, 0.18, 1],
  shotgun: [900, 0.3, 1.2], dmr: [1300, 0.25, 1.1], sniper: [1000, 0.45, 1.3], pistol: [2600, 0.1, 0.6],
  revolver: [1200, 0.22, 1], none: [1500, 0.14, 0.85],
};
export function playShot(model, dist, pan, silent) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const [freq, decay, power] = SHOT[model] || SHOT.ar;
  const far = 1 / (1 + dist / 18);
  if (far < 0.02) return;
  const o = out(far * (silent ? 0.25 : 0.55) * power, pan);
  const lp = dist > 60 ? 0.35 : 1;
  noise(o, t, decay + 0.1, 'lowpass', (silent ? freq * 2.5 : freq * 2.2) * lp, 0.7, 1, decay);
  if (!silent) {
    noise(o, t, 0.06, 'bandpass', freq * lp, 1.2, 0.8, 0.05);
    thump(o, t, 160, 45, 0.12 + decay * 0.3, 0.9 * power);
  }
}
export function playExplosion(dist, pan, big) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const far = 1 / (1 + dist / 40);
  const o = out(far * (big ? 1.2 : 0.9), pan);
  noise(o, t, 1.4, 'lowpass', 900, 0.5, 1, big ? 1.3 : 0.9);
  noise(o, t, 0.3, 'lowpass', 3000, 0.5, 0.5, 0.25);
  thump(o, t, 90, 25, 0.8, 1.2);
}
export function playLaunch(kind, dist, pan) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const far = 1 / (1 + dist / 25);
  const o = out(far * 0.8, pan);
  if (kind === 'shell') { noise(o, t, 0.8, 'lowpass', 700, 0.6, 1, 0.7); thump(o, t, 120, 30, 0.5, 1.4); }
  else if (kind === 'rpg') { noise(o, t, 0.9, 'bandpass', 1200, 0.8, 0.8, 0.8); thump(o, t, 200, 60, 0.3, 0.5); }
  else noise(o, t, 0.1, 'highpass', 2500, 0.8, 0.2, 0.08);
}
export function playHit(kind) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = out(kind === 'kill' ? 0.35 : 0.22, 0);
  thump(o, t, kind === 'head' ? 1800 : kind === 'kill' ? 900 : 1300, kind === 'kill' ? 400 : 1100, 0.06, 0.6, 'square');
}
export function playClick() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = out(0.25, 0);
  thump(o, t, 2200, 1500, 0.03, 0.5, 'square');
}
export function playReload() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = out(0.25, 0);
  noise(o, t, 0.08, 'bandpass', 3000, 3, 0.6, 0.06);
  noise(o, t + 0.35, 0.08, 'bandpass', 2400, 3, 0.7, 0.07);
}
export function playTone(f, dur = 0.12, vol = 0.2) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = out(vol, 0);
  thump(o, t, f, f * 1.01, dur, 0.7, 'triangle');
}
export function playHurt() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = out(0.3, 0);
  thump(o, t, 120, 60, 0.15, 0.8);
}
// Motor del vehículo propio
export function setEngine(on, speedRatio = 0, tank = false) {
  if (!ctx) return;
  if (on && !engine) {
    const o = ctx.createOscillator(); o.type = 'sawtooth';
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 300;
    const g = ctx.createGain(); g.gain.value = 0.0;
    o.connect(f); f.connect(g); g.connect(master); o.start();
    engine = { o, f, g };
  }
  if (!on && engine) {
    engine.g.gain.setTargetAtTime(0, ctx.currentTime, 0.1);
    const e = engine; engine = null;
    setTimeout(() => e.o.stop(), 400);
    return;
  }
  if (engine) {
    const base = tank ? 32 : 55;
    engine.o.frequency.setTargetAtTime(base + speedRatio * (tank ? 40 : 90), ctx.currentTime, 0.1);
    engine.g.gain.setTargetAtTime(0.06 + speedRatio * 0.06, ctx.currentTime, 0.1);
  }
}
