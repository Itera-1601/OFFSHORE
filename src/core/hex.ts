// 六角形グリッド（フラットトップ、軸座標 q,r）
export interface Hex { q: number; r: number }

export const HEX_SIZE = 32; // 中心から頂点まで（内部ピクセル）
export const HEX_W = HEX_SIZE * 2; // 64
export const HEX_H = Math.round(Math.sqrt(3) * HEX_SIZE); // 55

export const hexKey = (h: Hex) => `${h.q},${h.r}`;

const DIRS: Hex[] = [
  { q: 1, r: 0 }, { q: 1, r: -1 }, { q: 0, r: -1 },
  { q: -1, r: 0 }, { q: -1, r: 1 }, { q: 0, r: 1 },
];

export const neighbors = (h: Hex): Hex[] => DIRS.map((d) => ({ q: h.q + d.q, r: h.r + d.r }));

export function hexToPixel(h: Hex): { x: number; y: number } {
  return {
    x: Math.round(HEX_SIZE * 1.5 * h.q),
    y: Math.round(HEX_SIZE * Math.sqrt(3) * (h.r + h.q / 2)),
  };
}

export function pixelToHex(x: number, y: number): Hex {
  const q = ((2 / 3) * x) / HEX_SIZE;
  const r = ((-1 / 3) * x + (Math.sqrt(3) / 3) * y) / HEX_SIZE;
  return hexRound(q, r);
}

function hexRound(fq: number, fr: number): Hex {
  const fs = -fq - fr;
  let q = Math.round(fq);
  let r = Math.round(fr);
  const s = Math.round(fs);
  const dq = Math.abs(q - fq);
  const dr = Math.abs(r - fr);
  const ds = Math.abs(s - fs);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r };
}

/** 頂点（フラットトップ）。scale で少し縮めて隙間を作る */
export function hexCorners(cx: number, cy: number, scale = 1): { x: number; y: number }[] {
  const s = HEX_SIZE * scale;
  const h = (HEX_H / 2) * scale;
  return [
    { x: cx + s, y: cy },
    { x: cx + s / 2, y: cy + h },
    { x: cx - s / 2, y: cy + h },
    { x: cx - s, y: cy },
    { x: cx - s / 2, y: cy - h },
    { x: cx + s / 2, y: cy - h },
  ];
}
