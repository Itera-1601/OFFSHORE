import { createInitialState } from './game';
import type { GameState } from './types';

const KEY = 'offshore-save-v1';

export function loadGame(now: number): GameState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as GameState;
      if (s.version === 1 && Array.isArray(s.platforms)) return s;
    }
  } catch {
    // 壊れたセーブは無視して新規開始
  }
  return createInitialState(now);
}

export function saveGame(s: GameState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 保存できない環境（プライベートモード等）では諦める
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
