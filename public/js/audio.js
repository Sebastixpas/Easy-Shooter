// Audio sintetizado con WebAudio (sin archivos). Capas por arma, reverberación generada (ConvolverNode) por
// mapa / interior, ambiente, pasos por superficie, impactos, zumbidos de bala, explosiones, motores y música.
let ctx = null, master = null, muffle = null, comp = null;
let busFx = null, busAmb = null, busMusic = null;
let noiseBuf = null, brownBuf = null;
let engine = null;
const vol = { master: 0.7, fx: 1, amb: 0.7, music: 0.5 };

// ------------------------------------------------------------------ entornos (reverb por mapa)
const ENV = {
  colinas: { decay: 1.5, wet: 0.2, damp: 0.5, taps: [[0.34, 0.16]], amb: 'forest' },
  dunas:   { decay: 0.8, wet: 0.1, damp: 0.7, taps: [], amb: 'desert' },
  nieve:   { decay: 2.1, wet: 0.26, damp: 0.3, taps: [[0.5, 0.18]], amb: 'snow' },
  ciudad:  { decay: 1.8, wet: 0.34, damp: 0.6, taps: [[0.09, 0.34], [0.19, 0.27], [0.33, 0.17]], amb: 'city' },
  puerto:  { decay: 2.3, wet: 0.3, damp: 0.8, taps: [[0.14, 0.3], [0.27, 0.24], [0.45, 0.14]], amb: 'port' },
};
const ENV_DEFAULT = ENV.colinas;
let env = ENV_DEFAULT, envId = 'colinas';
let revOut = null, revIn = null, revIndoor = null, revOutdoor = null, wetOut = null, wetIn = null;
let indoor = 0;
const irCache = new Map();

function makeIR(key, decay, damp, taps, dense) {
  if (irCache.has(key)) return irCache.get(key);
  const sr = ctx.sampleRate, len = Math.floor(sr * decay);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    const pre = Math.floor(sr * (dense ? 0.004 : 0.018));
    for (let i = pre; i < len; i++) {
      const t = (i - pre) / sr;
      const e = Math.exp(-t * 6.9 / decay);
      const a = Math.max(0.03, Math.min(1, (0.25 + damp * 0.75) * Math.exp(-t * 1.6)));   // se oscurece con el tiempo
      lp += ((Math.random() * 2 - 1) - lp) * a;
      d[i] = lp * e * (dense ? 1.3 : 1);
    }
    for (const [tt, amp] of taps) {
      const s0 = Math.floor(sr * (tt + (ch ? 0.006 : 0)));
      for (let i = 0; i < sr * 0.04 && s0 + i < len; i++) d[s0 + i] += (Math.random() * 2 - 1) * amp * Math.exp(-i / (sr * 0.012));
    }
  }
  irCache.set(key, buf);
  return buf;
}
function buildReverb() {
  const outBuf = makeIR('o:' + envId, env.decay, env.damp, env.taps, false);
  const inBuf = makeIR('i', 0.65, 0.55, [[0.012, 0.5], [0.027, 0.35]], true);
  if (revOutdoor) { try { revOutdoor.disconnect(); } catch { /* ya */ } }
  revOutdoor = ctx.createConvolver(); revOutdoor.buffer = outBuf;
  revIn.connect(revOutdoor); revOutdoor.connect(wetOut);
  if (!revIndoor) {
    revIndoor = ctx.createConvolver(); revIndoor.buffer = inBuf;
    revIn.connect(revIndoor); revIndoor.connect(wetIn);
  }
}

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch { return; }
  master = ctx.createGain(); master.gain.value = vol.master;
  muffle = ctx.createBiquadFilter(); muffle.type = 'lowpass'; muffle.frequency.value = 22000; muffle.Q.value = 0.5;
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14; comp.knee.value = 14; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.2;
  master.connect(muffle); muffle.connect(comp); comp.connect(ctx.destination);
  busFx = ctx.createGain(); busFx.gain.value = vol.fx; busFx.connect(master);
  busAmb = ctx.createGain(); busAmb.gain.value = vol.amb; busAmb.connect(master);
  busMusic = ctx.createGain(); busMusic.gain.value = 0; busMusic.connect(master);
  // generadores de ruido
  const sr = ctx.sampleRate;
  noiseBuf = ctx.createBuffer(1, sr * 2, sr);
  let d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  brownBuf = ctx.createBuffer(1, sr * 4, sr);
  d = brownBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < d.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
  // reverb: envío común -> convoluciones (exterior / interior) -> salida
  revIn = ctx.createGain(); revIn.gain.value = 1;
  wetOut = ctx.createGain(); wetOut.gain.value = 1;
  wetIn = ctx.createGain(); wetIn.gain.value = 0;
  wetOut.connect(busFx); wetIn.connect(busFx);
  buildReverb();
  if (pendingAmb) { const m = pendingAmb; pendingAmb = null; setEnvironment(m); }
  applyMusicMode();
}
export function audioReady() { return !!ctx; }
export function setVolume(v) { vol.master = v; if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.03); }
export function setVolumes({ fx, amb, music } = {}) {
  if (fx !== undefined) vol.fx = fx;
  if (amb !== undefined) vol.amb = amb;
  if (music !== undefined) vol.music = music;
  if (!ctx) return;
  busFx.gain.setTargetAtTime(vol.fx, ctx.currentTime, 0.03);
  busAmb.gain.setTargetAtTime(vol.amb, ctx.currentTime, 0.03);
  applyMusicMode();
}

// ------------------------------------------------------------------ utilidades de nodos
// Salida de un sonido: ganancia -> (filtro por distancia) -> paneo -> bus, con envío a reverb.
function mkOut(gain, pan = 0, dist = 0, wet = 0.2, bus = null) {
  const g = ctx.createGain(); g.gain.value = gain;
  let node = g;
  if (dist > 25) {
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.value = Math.max(600, 16000 / (1 + (dist - 25) / 35)); lp.Q.value = 0.3;
    node.connect(lp); node = lp;
  }
  let tail = node;
  if (ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0));
    node.connect(p); tail = p;
  }
  tail.connect(bus || busFx);
  if (wet > 0) {
    const s = ctx.createGain(); s.gain.value = wet;
    node.connect(s); s.connect(revIn);
  }
  return g;
}
function nsrc(t0, dur, brown = false, off = true) {
  const src = ctx.createBufferSource(); src.buffer = brown ? brownBuf : noiseBuf; src.loop = true;
  src.start(t0, off ? Math.random() * 1.5 : 0); src.stop(t0 + dur);
  return src;
}
// ráfaga de ruido filtrado con envolvente
function noise(dest, t0, dur, type, freq, q, peak, decay, o = {}) {
  const src = nsrc(t0, dur + 0.05, !!o.brown);
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.setValueAtTime(freq, t0);
  if (o.f2) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + dur);
  const g = ctx.createGain();
  const att = o.attack || 0.003;
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(att + 0.005, decay));
  src.connect(f); f.connect(g); g.connect(dest);
  return f;
}
function thump(dest, t0, f0, f1, dur, peak, type = 'sine', att = 0.002) {
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t0); o.frequency.exponentialRampToValueAtTime(Math.max(5, f1), t0 + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + att);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(dest); o.start(t0); o.stop(t0 + dur + 0.03);
}
const rr = (a, b) => a + Math.random() * (b - a);

// Calcula volumen y paneo respecto al oyente
export function spatial(x, z, L) {
  const dx = x - L.x, dz = z - L.z;
  const d = Math.hypot(dx, dz);
  const rx = Math.cos(L.yaw), rz = -Math.sin(L.yaw);
  const pan = d > 0.5 ? (dx * rx + dz * rz) / d : 0;
  return { d, pan: pan * 0.85 };
}
const travel = (d) => Math.min(0.9, d / 520);   // retardo de propagación (suavizado)

// ------------------------------------------------------------------ entorno / interior
export function setEnvironment(mapId) {
  if (!ctx) { pendingAmb = mapId; return; }
  envId = ENV[mapId] ? mapId : 'colinas';
  env = ENV[envId];
  buildReverb();
  startAmbient(env.amb);
}
let pendingAmb = null;
// k: 0 = campo abierto … 1 = muy encerrado (entre edificios, bajo grúas): más reverb corta y ambiente apagado
export function setEnclosure(k) {
  if (!ctx) return;
  k = Math.max(0, Math.min(1, k));
  if (Math.abs(k - indoor) < 0.04) return;
  indoor = k;
  const t = ctx.currentTime;
  wetIn.gain.setTargetAtTime(k * 0.9, t, 0.25);
  wetOut.gain.setTargetAtTime(1 - k * 0.55, t, 0.25);
  if (ambLP) ambLP.frequency.setTargetAtTime(ambLPFreq * (1 - k * 0.75), t, 0.3);
}

// ------------------------------------------------------------------ disparos
// [crack(Hz), cuerpo f0, cuerpo f1, duración cuerpo, cola, nivel, grave]
const SHOT = {
  ar:       { crack: 3200, f0: 190, f1: 55, body: 0.1,  tail: 0.55, lvl: 0.95, lo: 1500 },
  carbine:  { crack: 3600, f0: 200, f1: 60, body: 0.09, tail: 0.5,  lvl: 0.9,  lo: 1700 },
  smg:      { crack: 4200, f0: 230, f1: 70, body: 0.07, tail: 0.38, lvl: 0.8,  lo: 2100 },
  lmg:      { crack: 2800, f0: 150, f1: 45, body: 0.13, tail: 0.65, lvl: 1.05, lo: 1200 },
  shotgun:  { crack: 2200, f0: 130, f1: 38, body: 0.2,  tail: 0.8,  lvl: 1.25, lo: 1000, pump: true },
  dmr:      { crack: 2600, f0: 140, f1: 42, body: 0.16, tail: 0.9,  lvl: 1.15, lo: 1100 },
  sniper:   { crack: 2000, f0: 110, f1: 32, body: 0.26, tail: 1.5,  lvl: 1.4,  lo: 900, bolt: true },
  pistol:   { crack: 4600, f0: 260, f1: 90, body: 0.06, tail: 0.3,  lvl: 0.7,  lo: 2400 },
  revolver: { crack: 2500, f0: 150, f1: 48, body: 0.15, tail: 0.7,  lvl: 1.1,  lo: 1300 },
  none:     { crack: 3200, f0: 190, f1: 55, body: 0.1,  tail: 0.5,  lvl: 0.9,  lo: 1500 },
};
let shotBudget = 0, shotBudgetT = 0;
export function playShot(model, dist, pan, silent) {
  if (!ctx) return;
  const near = dist < 1;
  if (!near) {                                  // límite de voces por ráfagas masivas
    const now = ctx.currentTime;
    if (now - shotBudgetT > 0.12) { shotBudgetT = now; shotBudget = 0; }
    if (++shotBudget > 7 && dist > 30) return;
  }
  const P = SHOT[model] || SHOT.ar;
  const far = 1 / (1 + dist / 22);
  if (far < 0.025) return;
  const t = ctx.currentTime + (near ? 0 : travel(dist));
  const pitch = rr(0.94, 1.06);
  const wet = (silent ? 0.06 : 0.14) + Math.min(0.45, dist / 220) + (env.wet * 0.5);
  const o = mkOut(far * P.lvl * (silent ? 0.3 : 0.62), pan, dist, wet);
  const dry = near ? 1 : Math.max(0.15, 1 - dist / 120);
  if (silent) {
    // supresor: "pfft" amortiguado + clic mecánico
    noise(o, t, 0.12, 'bandpass', 1900 * pitch, 0.8, 0.5, 0.1);
    noise(o, t, 0.05, 'bandpass', 5200, 1.5, 0.18 * dry, 0.03);
    thump(o, t, 120, 50, 0.07, 0.35);
    noise(o, t + 0.02, 0.04, 'bandpass', 2800, 2.5, 0.22, 0.03);
    return;
  }
  // 1) chasquido supersónico (agudo, muy corto)
  noise(o, t, 0.045, 'highpass', P.crack * pitch, 0.7, 0.85 * dry, 0.03, { f2: P.crack * 0.5 });
  // 2) cuerpo (estallido + golpe grave)
  noise(o, t, P.body + 0.05, 'lowpass', P.lo * 2.4 * pitch, 0.7, 1, P.body, { f2: P.lo * 0.5 });
  thump(o, t, P.f0 * pitch, P.f1, P.body * 1.3, 0.95 * P.lvl);
  // 3) cola (eco / entorno) — más presente con la distancia
  noise(o, t + 0.01, P.tail + 0.1, 'lowpass', P.lo * 1.1, 0.5, 0.42, P.tail, { brown: true, f2: 200, attack: 0.012 });
  // 4) mecánica: cierre del cerrojo / bombeo
  if (near) {
    if (P.pump) { noise(o, t + 0.34, 0.06, 'bandpass', 1700, 3, 0.35, 0.05); noise(o, t + 0.46, 0.06, 'bandpass', 1300, 3, 0.4, 0.06); }
    if (P.bolt) { noise(o, t + 0.5, 0.05, 'bandpass', 2300, 4, 0.32, 0.04); noise(o, t + 0.68, 0.06, 'bandpass', 1500, 4, 0.4, 0.05); thump(o, t + 0.68, 220, 120, 0.05, 0.25, 'square'); }
    else if (model === 'dmr') noise(o, t + 0.06, 0.05, 'bandpass', 3400, 3, 0.15, 0.04);
  }
}
// zumbido de bala que pasa cerca; side: -1..1, close 0..1
export function playWhiz(pan, close = 0.6) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = mkOut(0.35 + close * 0.4, pan, 0, 0.12);
  noise(o, t, 0.18, 'bandpass', 4200, 2.2, 0.8, 0.16, { f2: 1100, attack: 0.04 });
  thump(o, t, 2300, 850, 0.14, 0.12, 'sawtooth', 0.04);
  if (close > 0.7) noise(o, t, 0.03, 'highpass', 5500, 1, 0.5, 0.02);
}
// impactos por material: flesh | metal | concrete | rock | wood | dirt | sand | snow | glass
export function playImpact(surface, dist, pan) {
  if (!ctx) return;
  const far = 1 / (1 + dist / 16);
  if (far < 0.06) return;
  const t = ctx.currentTime + (dist > 20 ? travel(dist) : 0);
  const o = mkOut(far * 0.55, pan, dist, 0.1 + env.wet * 0.3);
  switch (surface) {
    case 'flesh': thump(o, t, 170, 60, 0.09, 0.8); noise(o, t, 0.08, 'lowpass', 900, 0.6, 0.6, 0.07); break;
    case 'metal': {
      const f = rr(1500, 2600);
      noise(o, t, 0.03, 'highpass', 3000, 1, 0.6, 0.02);
      thump(o, t, f, f * 0.98, 0.22, 0.38, 'triangle'); thump(o, t, f * 1.62, f * 1.6, 0.14, 0.2, 'sine');
      thump(o, t, f * 0.5, f * 0.49, 0.3, 0.16, 'sine'); break;
    }
    case 'concrete': noise(o, t, 0.1, 'bandpass', 2400, 0.9, 0.9, 0.07); thump(o, t, 200, 80, 0.06, 0.4); noise(o, t + 0.05, 0.08, 'bandpass', 1200, 1.5, 0.2, 0.06); break;
    case 'rock': noise(o, t, 0.08, 'bandpass', 3000, 1.1, 0.8, 0.05); thump(o, t, 260, 110, 0.05, 0.35); break;
    case 'wood': thump(o, t, 420, 170, 0.07, 0.6, 'triangle'); noise(o, t, 0.06, 'bandpass', 1500, 1.2, 0.5, 0.05); break;
    case 'snow': noise(o, t, 0.12, 'lowpass', 1100, 0.5, 0.35, 0.1); break;
    case 'sand': noise(o, t, 0.14, 'lowpass', 1400, 0.5, 0.4, 0.11); thump(o, t, 120, 60, 0.07, 0.25); break;
    case 'glass': noise(o, t, 0.1, 'highpass', 4500, 1, 0.5, 0.08); thump(o, t, 3200, 2800, 0.1, 0.2, 'triangle'); break;
    default: noise(o, t, 0.1, 'lowpass', 800, 0.6, 0.6, 0.08); thump(o, t, 140, 55, 0.08, 0.35); break;   // dirt
  }
}
// ------------------------------------------------------------------ explosiones y lanzamientos
export function playExplosion(dist, pan, big, size = 1) {
  if (!ctx) return;
  const far = 1 / (1 + dist / 55);
  const t = ctx.currentTime + travel(dist);
  const o = mkOut(far * (big ? 1.35 : 1) * size, pan, dist, 0.35 + env.wet * 0.8);
  noise(o, t, 0.12, 'highpass', 2500, 0.7, 0.7, 0.07);                                  // chasquido inicial
  noise(o, t, 0.8, 'lowpass', 1400, 0.6, 1, big ? 0.9 : 0.6, { f2: 220 });              // estallido
  thump(o, t, 95, 22, big ? 1.1 : 0.8, 1.35);                                           // golpe de aire
  noise(o, t + 0.05, (big ? 2.8 : 1.8) + 0.2, 'lowpass', 380, 0.5, 0.7, big ? 2.8 : 1.8, { brown: true, f2: 70, attack: 0.08 });   // retumbo
  // lluvia de escombros
  const n = big ? 12 : 7;
  for (let i = 0; i < n; i++) noise(o, t + 0.25 + Math.random() * (big ? 1.6 : 1), 0.06, 'bandpass', rr(900, 3500), 1.8, rr(0.08, 0.22), 0.05);
  if (dist < 22) duck(Math.min(1, (22 - dist) / 22) * (big ? 1 : 0.7));
}
let duckT = 0;
function duck(k) {
  if (!ctx || k < 0.15) return;
  const t = ctx.currentTime;
  muffle.frequency.cancelScheduledValues(t);
  muffle.frequency.setValueAtTime(Math.max(500, 9000 * (1 - k * 0.92)), t);
  muffle.frequency.exponentialRampToValueAtTime(22000, t + 0.6 + k * 1.6);
  if (k > 0.45 && t - duckT > 3) {                            // pitido en los oídos
    duckT = t;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 6200;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.035 * k, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6 + k);
    o.connect(g); g.connect(busFx); o.start(t); o.stop(t + 3);
  }
}
export function playLaunch(kind, dist, pan) {
  if (!ctx) return;
  const far = 1 / (1 + dist / 28);
  const t = ctx.currentTime + (dist > 5 ? travel(dist) : 0);
  const o = mkOut(far * 0.85, pan, dist, 0.2 + env.wet * 0.5);
  if (kind === 'shell') {
    noise(o, t, 0.06, 'highpass', 2200, 0.7, 0.8, 0.04);
    noise(o, t, 0.9, 'lowpass', 900, 0.6, 1, 0.8, { f2: 140 });
    thump(o, t, 110, 26, 0.7, 1.5);
    noise(o, t + 0.05, 1.8, 'lowpass', 300, 0.5, 0.5, 1.7, { brown: true, f2: 60 });
    noise(o, t + 0.9, 0.08, 'bandpass', 1500, 3, 0.3, 0.06);   // recámara
    if (dist < 1) duck(0.3);
  } else if (kind === 'rpg') {
    noise(o, t, 0.05, 'highpass', 2500, 0.8, 0.6, 0.03);
    noise(o, t, 1.3, 'bandpass', 900, 0.6, 0.85, 1.2, { f2: 2400, attack: 0.05 });          // siseo del cohete
    thump(o, t, 180, 55, 0.35, 0.7);
    noise(o, t + 0.1, 1.5, 'lowpass', 500, 0.5, 0.45, 1.4, { brown: true, f2: 120 });
  } else {                                                   // granada: anilla + lanzamiento
    noise(o, t, 0.05, 'bandpass', 4200, 3, 0.4, 0.035); noise(o, t + 0.06, 0.12, 'highpass', 1800, 0.8, 0.14, 0.1);
  }
}
// ------------------------------------------------------------------ retroalimentación de combate
export function playHit(kind, veh = false) {
  if (!ctx) return;
  const t = ctx.currentTime;
  const o = mkOut(kind === 'kill' ? 0.5 : 0.34, 0, 0, 0.05);
  if (veh) { thump(o, t, 1900, 1600, 0.12, 0.5, 'triangle'); noise(o, t, 0.04, 'highpass', 3500, 1, 0.5, 0.03); return; }
  if (kind === 'head') {
    thump(o, t, 2600, 2300, 0.14, 0.55, 'triangle'); thump(o, t + 0.045, 3500, 3200, 0.16, 0.4, 'triangle'); thump(o, t, 160, 70, 0.08, 0.5);
  } else if (kind === 'kill') {
    thump(o, t, 820, 760, 0.1, 0.5, 'square'); thump(o, t + 0.08, 1240, 1180, 0.2, 0.55, 'triangle');
    thump(o, t, 120, 40, 0.18, 0.9); noise(o, t, 0.05, 'highpass', 3000, 1, 0.35, 0.04);
  } else {
    thump(o, t, 1700, 1400, 0.045, 0.45, 'square'); noise(o, t, 0.03, 'highpass', 4000, 1, 0.3, 0.025);
  }
}
export function playClick() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.3, 0, 0, 0.03);
  thump(o, t, 2000, 1300, 0.025, 0.5, 'square'); noise(o, t, 0.02, 'bandpass', 3500, 3, 0.3, 0.015);
}
// recarga con clics mecánicos; kind: mag | shotgun | bolt | revolver | rpg; dur = tiempo de recarga
export function playReload(kind = 'mag', dur = 2) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.42, 0, 0, 0.05);
  const clk = (tt, f, v = 0.6) => { noise(o, tt, 0.05, 'bandpass', f, 3, v, 0.045); thump(o, tt, f * 0.15, f * 0.07, 0.04, v * 0.4, 'square'); };
  if (kind === 'shotgun') {
    const n = 7, step = Math.min(0.42, (dur - 0.7) / n);
    for (let i = 0; i < n; i++) clk(t + 0.25 + i * step, rr(1700, 2200), 0.55);
    clk(t + dur - 0.35, 1400, 0.8); clk(t + dur - 0.2, 1000, 0.7);
  } else if (kind === 'revolver') {
    clk(t + 0.1, 1500, 0.7);
    for (let i = 0; i < 6; i++) clk(t + 0.5 + i * 0.12, rr(2300, 3000), 0.3);
    clk(t + dur - 0.3, 1200, 0.8);
  } else if (kind === 'rpg') {
    clk(t + 0.2, 900, 0.8); noise(o, t + 0.5, 0.4, 'bandpass', 600, 1, 0.3, 0.35); clk(t + dur - 0.5, 1000, 0.9); thump(o, t + dur - 0.5, 90, 50, 0.1, 0.5);
  } else {
    clk(t + 0.05, 1800, 0.7);                                                     // soltar cargador
    noise(o, t + 0.12, 0.3, 'bandpass', 2800, 1.5, 0.22, 0.25, { f2: 1400 });    // deslizar
    clk(t + dur * 0.62, 1400, 0.95); thump(o, t + dur * 0.62, 120, 60, 0.05, 0.5);   // cargador dentro
    clk(t + dur * 0.62 + 0.12, 2400, 0.4);
    if (kind === 'bolt') { clk(t + dur - 0.8, 1700, 0.5); clk(t + dur - 0.5, 1300, 0.7); }
    else { clk(t + dur - 0.35, 2100, 0.8); clk(t + dur - 0.25, 1300, 0.9); }       // cerrojo
  }
}
export function playSwap() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.3, 0, 0, 0.03);
  noise(o, t, 0.18, 'bandpass', 1500, 0.8, 0.28, 0.16, { f2: 700 }); noise(o, t + 0.12, 0.04, 'bandpass', 2600, 3, 0.4, 0.035);
}
export function playTone(f, dur = 0.12, vol2 = 0.2) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(vol2, 0, 0, 0.08);
  thump(o, t, f, f * 1.01, dur, 0.7, 'triangle');
}
export function playHurt(hp = 100) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.55, 0, 0, 0.05);
  thump(o, t, 130, 45, 0.18, 0.9); noise(o, t, 0.1, 'lowpass', 1200, 0.7, 0.45, 0.09);
  if (hp < 40) noise(o, t, 0.5, 'bandpass', 380, 4, 0.2, 0.45, { f2: 200 });
}
let nextBeat = 0;
export function heartbeat(hp) {                  // latido con poca salud
  if (!ctx || hp >= 30 || hp <= 0) return;
  const t = ctx.currentTime;
  if (t < nextBeat) return;
  nextBeat = t + 0.55 + (hp / 30) * 0.45;
  const o = mkOut(0.55, 0, 0, 0);
  thump(o, t, 65, 38, 0.14, 0.9); thump(o, t + 0.2, 55, 34, 0.14, 0.6);
}
export function playUi(kind = 'click') {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.22, 0, 0, 0.06);
  if (kind === 'deploy') { thump(o, t, 520, 520, 0.09, 0.5, 'triangle'); thump(o, t + 0.1, 780, 780, 0.18, 0.5, 'triangle'); }
  else thump(o, t, 900, 800, 0.04, 0.4, 'triangle');
}
export function playCapture(mine) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.3, 0, 0, 0.2);
  const seq = mine ? [523, 659, 784, 1046] : [494, 392, 311];
  seq.forEach((f, i) => { thump(o, t + i * 0.1, f, f, 0.3, 0.55, 'triangle'); thump(o, t + i * 0.1, f * 2, f * 2, 0.2, 0.12, 'sine'); });
}
export function playDeath() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.6, 0, 0, 0.1);
  thump(o, t, 90, 30, 0.5, 1); noise(o, t, 0.5, 'lowpass', 900, 0.6, 0.4, 0.4, { f2: 150 });
  if (muffle) { muffle.frequency.cancelScheduledValues(t); muffle.frequency.setValueAtTime(900, t); muffle.frequency.exponentialRampToValueAtTime(22000, t + 2.2); }
}
export function playHorn() {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.3, 0, 0, 0.3);
  for (const f of [196, 247, 294]) thump(o, t, f, f, 1.1, 0.35, 'sawtooth', 0.12);
}

// ------------------------------------------------------------------ pasos por superficie
// surface: grass | sand | snow | asphalt | concrete | metal | wood | rock | dirt
export function playStep(surface, intensity = 1, dist = 0, pan = 0) {
  if (!ctx) return;
  const far = 1 / (1 + dist / 9);
  if (far < 0.08) return;
  const t = ctx.currentTime;
  const o = mkOut(0.3 * intensity * far, pan, dist, 0.06 + env.wet * 0.2);
  const v = rr(0.85, 1.15);
  switch (surface) {
    case 'sand': noise(o, t, 0.16, 'lowpass', 1000 * v, 0.5, 0.7, 0.14); noise(o, t, 0.1, 'bandpass', 2200, 1, 0.12, 0.08); break;
    case 'snow': noise(o, t, 0.07, 'bandpass', 3400 * v, 1.2, 0.5, 0.05); noise(o, t + 0.04, 0.1, 'bandpass', 2400 * v, 1.2, 0.45, 0.08); thump(o, t, 110, 70, 0.07, 0.25); break;
    case 'grass': noise(o, t, 0.11, 'bandpass', 1500 * v, 0.7, 0.55, 0.09); thump(o, t, 100, 60, 0.07, 0.35); break;
    case 'dirt': noise(o, t, 0.09, 'lowpass', 1300 * v, 0.6, 0.65, 0.07); thump(o, t, 95, 55, 0.07, 0.4); break;
    case 'metal': noise(o, t, 0.04, 'bandpass', 2600 * v, 3, 0.55, 0.03); thump(o, t, 700 * v, 650, 0.12, 0.28, 'triangle'); thump(o, t, 120, 70, 0.06, 0.4); break;
    case 'wood': thump(o, t, 320 * v, 180, 0.08, 0.55, 'triangle'); noise(o, t, 0.05, 'bandpass', 1400, 1.5, 0.3, 0.04); break;
    case 'rock': noise(o, t, 0.05, 'bandpass', 2800 * v, 1.5, 0.55, 0.035); thump(o, t, 160, 90, 0.05, 0.35); break;
    default: noise(o, t, 0.05, 'bandpass', 2200 * v, 1.1, 0.7, 0.04); thump(o, t, 130, 70, 0.06, 0.5); break;   // asfalto / hormigón
  }
}
export function playLand(surface, hard = 0.5) {
  if (!ctx) return;
  playStep(surface, 1.2 + hard);
  const t = ctx.currentTime; const o = mkOut(0.3 * (0.4 + hard), 0, 0, 0.05);
  thump(o, t, 90, 40, 0.14, 0.7);
}

// ------------------------------------------------------------------ motores de vehículo
function mkEngineVoice(tank, bus, wet) {
  const out = ctx.createGain(); out.gain.value = 0;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; lp.Q.value = 1.2;
  const o1 = ctx.createOscillator(); o1.type = 'sawtooth';
  const o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.detune.value = 14;
  const sub = ctx.createOscillator(); sub.type = 'square';
  const subG = ctx.createGain(); subG.gain.value = 0.35;
  o1.connect(lp); o2.connect(lp); sub.connect(subG); subG.connect(lp);
  // temblor del motor (AM) a la frecuencia de explosiones
  const am = ctx.createGain(); am.gain.value = 0.8;
  const lfo = ctx.createOscillator(); lfo.type = 'sine';
  const lfoG = ctx.createGain(); lfoG.gain.value = 0.2;
  lfo.connect(lfoG); lfoG.connect(am.gain);
  lp.connect(am); am.connect(out);
  // rumor de aire / orugas
  const rum = nsrc(ctx.currentTime, 3600, true, true);
  const rf = ctx.createBiquadFilter(); rf.type = tank ? 'bandpass' : 'lowpass'; rf.frequency.value = tank ? 700 : 300; rf.Q.value = tank ? 1.5 : 0.5;
  const rg = ctx.createGain(); rg.gain.value = 0;
  rum.connect(rf); rf.connect(rg); rg.connect(out);
  let rl = null;
  if (tank) {   // traqueteo de orugas
    const clk = ctx.createOscillator(); clk.type = 'square';
    const cg = ctx.createGain(); cg.gain.value = 0;
    const cf = ctx.createBiquadFilter(); cf.type = 'bandpass'; cf.frequency.value = 220; cf.Q.value = 2;
    clk.connect(cf); cf.connect(cg); cg.connect(out); clk.start();
    rl = { clk, cg };
  }
  out.connect(bus);
  if (wet) { const s = ctx.createGain(); s.gain.value = wet; out.connect(s); s.connect(revIn); }
  o1.start(); o2.start(); sub.start(); lfo.start();
  return { out, lp, o1, o2, sub, lfo, lfoG, rg, rf, rl, rum, tank };
}
function killVoice(v) {
  for (const n of [v.o1, v.o2, v.sub, v.lfo, v.rum, v.rl && v.rl.clk]) { if (n) { try { n.stop(); } catch { /* ya */ } } }
  try { v.rg.disconnect(); v.out.disconnect(); } catch { /* ya */ }
}
function setEngineVoice(e, ratio, level, tank) {
  const t = ctx.currentTime;
  const base = tank ? 34 : 52, span = tank ? 38 : 92;
  const f = base + ratio * span;
  e.o1.frequency.setTargetAtTime(f, t, 0.12); e.o2.frequency.setTargetAtTime(f * 1.005, t, 0.12);
  e.sub.frequency.setTargetAtTime(f * 0.5, t, 0.12);
  e.lfo.frequency.setTargetAtTime(6 + ratio * (tank ? 9 : 22), t, 0.15);
  e.lp.frequency.setTargetAtTime((tank ? 260 : 340) + ratio * (tank ? 380 : 900), t, 0.12);
  e.rg.gain.setTargetAtTime((0.1 + ratio * 0.35) * (tank ? 0.9 : 0.5), t, 0.15);
  e.rf.frequency.setTargetAtTime((tank ? 450 : 250) + ratio * (tank ? 900 : 1500), t, 0.15);
  if (e.rl) { e.rl.clk.frequency.setTargetAtTime(6 + ratio * 14, t, 0.1); e.rl.cg.gain.setTargetAtTime(ratio * 0.6, t, 0.1); }
  e.out.gain.setTargetAtTime(level, t, 0.12);
}
// Motor del vehículo propio
export function setEngine(on, speedRatio = 0, tank = false) {
  if (!ctx) return;
  if (on && !engine) engine = { v: mkEngineVoice(tank, busFx, 0.05), tank };
  if (!on && engine) {
    const e = engine; engine = null;
    e.v.out.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
    setTimeout(() => killVoice(e.v), 700);
    return;
  }
  if (engine) setEngineVoice(engine.v, Math.max(0, Math.min(1, speedRatio)), 0.1 + speedRatio * 0.07, engine.tank);
}
// Vehículos ajenos cercanos: list = [{ id, d, pan, ratio, tank }] (se usan las 2 voces más cercanas)
const vVoices = new Map();
export function updateVehicleSounds(list) {
  if (!ctx) return;
  const use = list.filter((v) => v.d < 90).sort((a, b) => a.d - b.d).slice(0, 2);
  const keep = new Set(use.map((u) => u.id));
  for (const [id, vv] of vVoices) {
    if (keep.has(id)) continue;
    vv.v.out.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
    vVoices.delete(id);
    setTimeout(() => killVoice(vv.v), 800);
  }
  for (const u of use) {
    let vv = vVoices.get(u.id);
    if (!vv) { vv = { v: mkEngineVoice(u.tank, busFx, 0.2) }; vVoices.set(u.id, vv); }
    setEngineVoice(vv.v, u.ratio, (0.1 + u.ratio * 0.08) / (1 + u.d / 22), u.tank);
  }
}
export function stopVehicleSounds() { if (ctx) updateVehicleSounds([]); }

// ------------------------------------------------------------------ ambiente
let ambKind = null, ambNodes = null, ambTimer = 0, ambLP = null, ambLPFreq = 2000;
function stopAmbient() {
  clearTimeout(ambTimer); ambTimer = 0;
  if (ambNodes) {
    const a = ambNodes; ambNodes = null; ambLP = null;
    a.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
    setTimeout(() => { for (const n of a.srcs) { try { n.stop(); } catch { /* ya */ } } try { a.gain.disconnect(); } catch { /* ya */ } }, 2500);
  }
}
function startAmbient(kind) {
  if (!ctx) return;
  if (kind === ambKind && ambNodes) return;
  stopAmbient();
  ambKind = kind;
  const t = ctx.currentTime;
  const gain = ctx.createGain(); gain.gain.value = 0; gain.gain.setTargetAtTime(1, t, 1.5);
  gain.connect(busAmb);
  const srcs = [];
  const W = {      // viento: [nivel, freq medio, q, velocidad de ráfaga]
    forest: [0.2, 480, 0.6, 0.11], desert: [0.4, 650, 0.7, 0.14], snow: [0.5, 380, 0.9, 0.09], city: [0.1, 300, 0.6, 0.08], port: [0.25, 420, 0.7, 0.12],
  }[kind] || [0.2, 450, 0.6, 0.1];
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; ambLPFreq = 3000; lp.frequency.value = ambLPFreq; ambLP = lp;
  lp.connect(gain);
  // viento = ruido marrón + banda con ráfagas lentas
  const n1 = ctx.createBufferSource(); n1.buffer = brownBuf; n1.loop = true; n1.start(t, Math.random() * 3); srcs.push(n1);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = W[1]; bp.Q.value = W[2];
  const wg = ctx.createGain(); wg.gain.value = W[0];
  n1.connect(bp); bp.connect(wg); wg.connect(lp);
  const lfo = ctx.createOscillator(); lfo.frequency.value = W[3]; srcs.push(lfo);
  const lg = ctx.createGain(); lg.gain.value = W[0] * 0.7; lfo.connect(lg); lg.connect(wg.gain);
  const lfo2 = ctx.createOscillator(); lfo2.frequency.value = W[3] * 1.7; srcs.push(lfo2);
  const lg2 = ctx.createGain(); lg2.gain.value = W[1] * 0.45; lfo2.connect(lg2); lg2.connect(bp.frequency);
  lfo.start(t); lfo2.start(t);
  // base grave: ciudad = zumbido urbano, puerto = oleaje, nieve = aullido
  if (kind === 'city' || kind === 'port') {
    const n2 = ctx.createBufferSource(); n2.buffer = brownBuf; n2.loop = true; n2.start(t, Math.random() * 3); srcs.push(n2);
    const f2 = ctx.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = kind === 'city' ? 130 : 220;
    const g2 = ctx.createGain(); g2.gain.value = kind === 'city' ? 0.5 : 0.45;
    n2.connect(f2); f2.connect(g2); g2.connect(lp);
    if (kind === 'port') { const sw = ctx.createOscillator(); sw.frequency.value = 0.13; srcs.push(sw); const sg = ctx.createGain(); sg.gain.value = 0.3; sw.connect(sg); sg.connect(g2.gain); sw.start(t); }
  }
  ambNodes = { gain, srcs };
  if (indoor) lp.frequency.value = ambLPFreq * (1 - indoor * 0.75);
  scheduleAmbientEvents(kind);
}
function chirp(dest, t, f, dur, vol2 = 0.1, sweep = 1.25, pan = 0) {
  const o = ctx.createOscillator(); o.type = 'sine';
  o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * sweep, t + dur * 0.5); o.frequency.exponentialRampToValueAtTime(f * 0.92, t + dur);
  const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol2, t + dur * 0.15); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  let n = g;
  if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); n = p; }
  o.connect(g); n.connect(dest); o.start(t); o.stop(t + dur + 0.02);
}
function scheduleAmbientEvents(kind) {
  const step = () => {
    if (!ctx || kind !== ambKind || !ambNodes) return;
    const t = ctx.currentTime + 0.05;
    const dest = ambNodes.gain;
    const pan = rr(-0.9, 0.9);
    if (kind === 'forest') {                              // pájaros
      const n = 2 + Math.floor(Math.random() * 4), base = rr(2200, 4200);
      for (let i = 0; i < n; i++) chirp(dest, t + i * rr(0.09, 0.16), base * rr(0.9, 1.15), rr(0.06, 0.12), rr(0.03, 0.08), rr(1.1, 1.5), pan);
      ambTimer = setTimeout(step, rr(1800, 6000));
    } else if (kind === 'desert') {                       // grillos / insecto lejano + ráfaga
      for (let i = 0; i < 14; i++) chirp(dest, t + i * 0.055, 4600, 0.03, 0.012, 1.02, pan);
      ambTimer = setTimeout(step, rr(5000, 12000));
    } else if (kind === 'snow') {                         // crujido de hielo / cuervo lejano
      if (Math.random() < 0.5) { chirp(dest, t, rr(500, 700), 0.35, 0.05, 0.7, pan); chirp(dest, t + 0.4, rr(450, 600), 0.4, 0.05, 0.7, pan); }
      else noise(dest, t, 0.6, 'bandpass', rr(900, 1600), 8, 0.05, 0.5, { f2: 400 });
      ambTimer = setTimeout(step, rr(8000, 18000));
    } else if (kind === 'city') {                         // golpes lejanos / sirena / perro
      const r = Math.random();
      if (r < 0.45) { thump(dest, t, 70, 30, 0.8, 0.12); noise(dest, t, 1.3, 'lowpass', 300, 0.6, 0.12, 1.2, { brown: true, f2: 90 }); }
      else if (r < 0.75) { for (let i = 0; i < 3; i++) chirp(dest, t + i * 0.9, 640, 0.8, 0.018, 1.25, pan); }
      else { chirp(dest, t, 420, 0.16, 0.05, 1.5, pan); chirp(dest, t + 0.28, 400, 0.18, 0.05, 1.4, pan); }
      ambTimer = setTimeout(step, rr(6000, 15000));
    } else if (kind === 'port') {                         // gaviotas, sirena de barco, chirridos metálicos
      const r = Math.random();
      if (r < 0.5) { const f = rr(1300, 1900); chirp(dest, t, f, 0.45, 0.06, 0.7, pan); chirp(dest, t + 0.5, f * 1.1, 0.35, 0.05, 0.7, pan); }
      else if (r < 0.7) { thump(dest, t, 110, 108, 2.2, 0.06, 'sawtooth', 0.4); thump(dest, t, 165, 163, 2.2, 0.04, 'sawtooth', 0.4); }
      else noise(dest, t, 0.7, 'bandpass', rr(1400, 2400), 12, 0.04, 0.6, { f2: rr(700, 1000) });
      ambTimer = setTimeout(step, rr(4000, 11000));
    }
  };
  ambTimer = setTimeout(step, 1500);
}

// ------------------------------------------------------------------ música (menú / fin de ronda), generada en el momento
let musicMode = 'off', musicTimer = 0, musicStep = 0;
const PROG = {
  menu: { chords: [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]], len: 6, arp: false, bright: 700 },
  win:  { chords: [[60, 64, 67], [65, 69, 72], [67, 71, 74], [60, 64, 67]], len: 4.6, arp: true, bright: 1500 },
  lose: { chords: [[57, 60, 64], [52, 55, 59], [53, 57, 60], [52, 56, 59]], len: 6.4, arp: false, bright: 500 },
};
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
function padNote(dest, t, midi, dur, level, bright) {
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(midi); o.detune.value = det;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = bright; f.Q.value = 0.3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(level, t + dur * 0.35); g.gain.linearRampToValueAtTime(level * 0.7, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 1.2);
    o.connect(f); f.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 1.4);
  }
}
function musicBeat() {
  if (!ctx || musicMode === 'off') return;
  const P = PROG[musicMode] || PROG.menu;
  const chord = P.chords[musicStep % P.chords.length]; musicStep++;
  const t = ctx.currentTime + 0.05;
  const o = ctx.createGain(); o.gain.value = 1; o.connect(busMusic);
  const s = ctx.createGain(); s.gain.value = 0.5; o.connect(s); s.connect(revIn);
  for (const n of chord) padNote(o, t, n, P.len, 0.05, P.bright);
  padNote(o, t, chord[0] - 12, P.len, 0.09, 300);
  thump(o, t, mtof(chord[0] - 24), mtof(chord[0] - 24), P.len * 0.8, 0.12, 'sine', 0.8);
  if (P.arp) chord.concat([chord[0] + 12]).forEach((n, i) => thump(o, t + 0.5 + i * 0.4, mtof(n + 12), mtof(n + 12), 0.9, 0.05, 'sine', 0.01));
  else if (Math.random() < 0.6) { const n = chord[Math.floor(Math.random() * 3)] + 12; thump(o, t + rr(1, 3), mtof(n), mtof(n), 1.4, 0.04, 'sine', 0.01); }
  musicTimer = setTimeout(musicBeat, P.len * 1000);
}
function applyMusicMode() {
  if (!ctx) return;
  const target = musicMode === 'off' ? 0 : vol.music * 0.8;
  busMusic.gain.setTargetAtTime(target, ctx.currentTime, musicMode === 'off' ? 0.5 : 1.2);
  if (musicMode !== 'off' && vol.music > 0 && !musicTimer) { musicStep = 0; musicTimer = setTimeout(musicBeat, 50); }
  if ((musicMode === 'off' || vol.music <= 0) && musicTimer) { clearTimeout(musicTimer); musicTimer = 0; }
}
export function setMusic(mode) {            // 'off' | 'menu' | 'win' | 'lose'
  if (mode === musicMode) return;
  if (musicTimer) { clearTimeout(musicTimer); musicTimer = 0; }
  musicMode = mode;
  applyMusicMode();
}
export function playStinger(won) {
  if (!ctx) return;
  const t = ctx.currentTime; const o = mkOut(0.35, 0, 0, 0.5);
  const seq = won ? [392, 494, 587, 784] : [330, 311, 262, 196];
  seq.forEach((f, i) => { thump(o, t + i * 0.16, f, f, 0.9, 0.5, 'triangle', 0.02); thump(o, t + i * 0.16, f * 0.5, f * 0.5, 0.9, 0.3, 'sine', 0.02); });
}
