import { CHAR, ENHANCE_MAX, SCOUT, rollChar, type ScoutKind } from './characters';
import { levelOf, mercCapacity } from './game';
import { START_GUN } from './ops/equipment';
import { hireMerc } from './people';
import type { GameState } from './types';

export type ScoutOutcome =
  | { kind: 'new'; charId: string; mercId: number }
  | { kind: 'dup'; charId: string; dupOf: number };

/** スカウトできるか。できないときは理由 */
export function scoutBlocker(s: GameState, kind: ScoutKind = 'normal'): string | null {
  const k = SCOUT[kind];
  if (s.scoutResult) return '前のスカウトの結果を選んでいない';
  if (levelOf(s, 'hq') < k.hq) return `司令部 Lv${k.hq} が必要`;
  if (s.mercs.length >= mercCapacity(s)) return '兵舎がいっぱい';
  if (s.resources.funds < k.cost.funds) return '資金が足りない';
  if (s.resources.fame < k.cost.fame) return '名声が足りない';
  return null;
}

/**
 * 1人スカウトする。x は 0〜1 の乱数（来る部隊＝キャラを決める）。
 * まだいないキャラならすぐ雇う。もういるキャラなら、強化の素材にするか2人目として雇うかを選ぶまで置いておく。
 */
export function scout(prev: GameState, x: number, kind: ScoutKind = 'normal'): { ok: false; reason: string } | { ok: true; state: GameState; outcome: ScoutOutcome } {
  const why = scoutBlocker(prev, kind);
  if (why) return { ok: false, reason: why };
  const s = structuredClone(prev);
  s.resources.funds -= SCOUT[kind].cost.funds;
  s.resources.fame -= SCOUT[kind].cost.fame;
  const ch = rollChar(x, kind);
  // 同じキャラが何人かいるときは、強化の少ない子に重ねる（上限の子は避ける）
  const same = s.mercs.filter((m) => m.charId === ch.id).sort((a, b) => (a.enhance ?? 0) - (b.enhance ?? 0));
  if (same.length) {
    s.scoutResult = { charId: ch.id, dupOf: same[0].id };
    return { ok: true, state: s, outcome: { kind: 'dup', charId: ch.id, dupOf: same[0].id } };
  }
  s.mercSeq += 1;
  const m = hireMerc(s.mercSeq, ch.id);
  // 初めて来たキャラは、得意な種類の★1の銃と小さいバックパックを持ってくる（2人目は手ぶら）
  m.gear = { weapon: START_GUN[ch.gun], pack: 'pack_s' };
  for (const id of Object.values(m.gear)) if (id && !s.codex.includes(id)) s.codex.push(id);
  s.mercs.push(m);
  note(s, `スカウト：${ch.name}が仲間になった`);
  return { ok: true, state: s, outcome: { kind: 'new', charId: ch.id, mercId: s.mercSeq } };
}

/** 被ったとき、強化の素材にできるか（強化が上限なら不可） */
export function canEnhance(s: GameState): boolean {
  const r = s.scoutResult;
  const m = r && s.mercs.find((x) => x.id === r.dupOf);
  return !!m && (m.enhance ?? 0) < ENHANCE_MAX;
}

/** 被ったときの選択：enhance＝強化の素材にする、hire＝2人目として雇う */
export function resolveScout(prev: GameState, choice: 'enhance' | 'hire'): GameState {
  const r = prev.scoutResult;
  if (!r) return prev;
  const s = structuredClone(prev);
  const name = CHAR[r.charId].name;
  if (choice === 'enhance' && canEnhance(s)) {
    const m = s.mercs.find((x) => x.id === r.dupOf)!;
    m.enhance = (m.enhance ?? 0) + 1;
    note(s, `スカウト：${name}を強化した（${m.enhance}回目）`);
  } else {
    // 兵舎の空きはスカウトする前に確かめてある
    s.mercSeq += 1;
    s.mercs.push(hireMerc(s.mercSeq, r.charId));
    note(s, `スカウト：2人目の${name}が仲間になった`);
  }
  s.scoutResult = null;
  return s;
}

/** 副官にする */
export function setAdjutant(prev: GameState, mercId: number): GameState {
  if (!prev.mercs.some((m) => m.id === mercId)) return prev;
  return { ...prev, adjutant: mercId };
}

function note(s: GameState, text: string) {
  s.noticeSeq += 1;
  s.notices = [...s.notices, { id: s.noticeSeq, at: s.lastTick, text }].slice(-20);
}
