import type { GunId } from '../core/ops/gear';
import type { SoundEvent } from '../core/ops/sortie';

/** 効果音（音声ファイルを使わず、その場で合成する） */

const MUTE_KEY = 'offshore-mute';
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let muted = (() => {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
})();

export const isMuted = () => muted;
export function setMuted(v: boolean) {
  muted = v;
  try {
    localStorage.setItem(MUTE_KEY, v ? '1' : '0');
  } catch {
    /* 保存できなくても動く */
  }
  if (!v) audio();
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = 0.32;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

// 最初のタップで音を使えるようにする（ブラウザの決まり）
if (typeof window !== 'undefined') {
  window.addEventListener('pointerdown', () => {
    if (!muted) audio();
  }, { once: true });
}

interface Burst {
  dur: number;
  freq: number;
  q?: number;
  gain: number;
  filter?: BiquadFilterType;
  delay?: number;
}

function burst(b: Burst) {
  const c = audio();
  if (!c || !master || !noiseBuf) return;
  const t0 = c.currentTime + (b.delay ?? 0);
  const src = c.createBufferSource();
  src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = c.createBiquadFilter();
  f.type = b.filter ?? 'bandpass';
  f.frequency.value = b.freq;
  f.Q.value = b.q ?? 0.8;
  const g = c.createGain();
  g.gain.setValueAtTime(b.gain, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + b.dur);
  src.connect(f).connect(g).connect(master);
  src.start(t0, Math.random() * 0.5, b.dur + 0.05);
}

function tone(freq: number, dur: number, gain: number, type: OscillatorType = 'square', slideTo?: number, delay = 0) {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + delay;
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** 武器ごとの発射音 */
const SHOT: Record<GunId, (k: number) => void> = {
  hg: (k) => burst({ dur: 0.1, freq: 1700, gain: 0.45 * k }),
  smg: (k) => burst({ dur: 0.06, freq: 2300, q: 1.2, gain: 0.3 * k }),
  sg: (k) => {
    burst({ dur: 0.35, freq: 500, filter: 'lowpass', gain: 0.9 * k });
    burst({ dur: 0.12, freq: 1500, gain: 0.3 * k });
  },
  ar: (k) => burst({ dur: 0.11, freq: 1300, gain: 0.45 * k }),
  mg: (k) => {
    burst({ dur: 0.09, freq: 850, gain: 0.5 * k });
    burst({ dur: 0.15, freq: 220, filter: 'lowpass', gain: 0.35 * k });
  },
  dmr: (k) => {
    burst({ dur: 0.07, freq: 2600, q: 1.3, gain: 0.5 * k });
    burst({ dur: 0.3, freq: 450, filter: 'lowpass', gain: 0.45 * k });
  },
  gl: (k) => {
    tone(140, 0.12, 0.4 * k, 'sine', 60);
    burst({ dur: 0.08, freq: 600, filter: 'lowpass', gain: 0.3 * k });
  },
  sr: (k) => {
    burst({ dur: 0.08, freq: 3000, q: 1.5, gain: 0.6 * k });
    burst({ dur: 0.6, freq: 380, filter: 'lowpass', gain: 0.6 * k });
    burst({ dur: 0.4, freq: 700, gain: 0.12 * k, delay: 0.18 });
  },
};

const lastAt: Record<string, number> = {};
let windowStart = 0;
let inWindow = 0;

/** 戦闘で起きたことを音にする。同じ音が重なりすぎないよう間引く */
export function playEvents(evs: SoundEvent[]) {
  if (muted || evs.length === 0) return;
  const now = performance.now();
  if (now - windowStart > 250) {
    windowStart = now;
    inWindow = 0;
  }
  for (const e of evs) {
    const key = e.kind === 'shot' ? `shot-${e.gun}-${e.side}` : e.kind;
    const gap = e.kind === 'shot' ? (e.gun === 'mg' || e.gun === 'smg' ? 70 : 40) : 120;
    if (now - (lastAt[key] ?? 0) < gap) continue;
    if (inWindow >= 8 && e.kind === 'shot') continue;
    lastAt[key] = now;
    inWindow += 1;
    switch (e.kind) {
      case 'shot':
        SHOT[e.gun](e.side === 'ally' ? 1 : 0.55);
        break;
      case 'reload':
        tone(1400, 0.03, 0.12, 'square');
        tone(900, 0.04, 0.12, 'square', undefined, 0.14);
        break;
      case 'hit':
        burst({ dur: 0.08, freq: 180, filter: 'lowpass', gain: 0.5 });
        break;
      case 'break':
        burst({ dur: 0.45, freq: 350, filter: 'lowpass', gain: 0.7 });
        burst({ dur: 0.25, freq: 2500, gain: 0.15, delay: 0.05 });
        break;
      case 'radio':
        burst({ dur: 0.12, freq: 3200, q: 2, gain: 0.08 });
        tone(e.danger ? 880 : 1000, 0.09, 0.1, 'triangle', undefined, 0.05);
        if (e.danger) tone(660, 0.12, 0.1, 'triangle', undefined, 0.17);
        break;
      case 'boom':
        burst({ dur: 0.7, freq: 160, filter: 'lowpass', gain: 0.9 });
        burst({ dur: 0.3, freq: 900, gain: 0.25, delay: 0.02 });
        break;
      case 'down':
        tone(170, 0.35, 0.18, 'sawtooth', 70);
        break;
    }
  }
}
