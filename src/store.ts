import { useSyncExternalStore } from 'react';
import { createInitialState, fastForward, startBuild, startExpand, startUpgrade, tick, type Result } from './core/game';
import type { Hex } from './core/hex';
import { clearSave, loadGame, saveGame } from './core/save';
import type { FacilityId, GameState } from './core/types';

export type Tab = 'base' | 'missions' | 'squads' | 'weapons' | 'people';

export interface UIState {
  selected: Hex | null;
  tab: Tab;
  toast: { id: number; text: string; bad?: boolean } | null;
}

interface Snapshot {
  game: GameState;
  ui: UIState;
  now: number;
}

type Listener = () => void;

class Store {
  private snap: Snapshot;
  private listeners = new Set<Listener>();
  private toastSeq = 0;

  constructor() {
    const now = Date.now();
    this.snap = {
      game: tick(loadGame(now), now),
      ui: { selected: null, tab: 'base', toast: null },
      now,
    };
  }

  get = () => this.snap;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private emit() {
    for (const l of this.listeners) l();
  }

  private setGame(game: GameState) {
    const seenBefore = this.snap.game.noticeSeq;
    this.snap = { ...this.snap, game, now: Date.now() };
    if (game.noticeSeq > seenBefore) {
      const latest = game.notices[game.notices.length - 1];
      this.toast(latest.text);
    }
    this.emit();
  }

  update() {
    const now = Date.now();
    this.setGame(tick(this.snap.game, now));
  }

  save() {
    saveGame(this.snap.game);
  }

  select(h: Hex | null) {
    this.snap = { ...this.snap, ui: { ...this.snap.ui, selected: h, tab: 'base' } };
    this.emit();
  }

  setTab(tab: Tab) {
    this.snap = { ...this.snap, ui: { ...this.snap.ui, tab, selected: tab === 'base' ? this.snap.ui.selected : null } };
    this.emit();
  }

  toast(text: string, bad = false) {
    this.toastSeq += 1;
    const id = this.toastSeq;
    this.snap = { ...this.snap, ui: { ...this.snap.ui, toast: { id, text, bad } } };
    this.emit();
    setTimeout(() => {
      if (this.snap.ui.toast?.id === id) {
        this.snap = { ...this.snap, ui: { ...this.snap.ui, toast: null } };
        this.emit();
      }
    }, 2600);
  }

  private apply(r: Result) {
    if (r.ok) {
      this.setGame(r.state);
      this.save();
    } else {
      this.toast(r.reason, true);
    }
  }

  upgrade(h: Hex) {
    this.apply(startUpgrade(tick(this.snap.game, Date.now()), h, Date.now()));
  }
  build(h: Hex, type: FacilityId) {
    this.apply(startBuild(tick(this.snap.game, Date.now()), h, type, Date.now()));
  }
  expand(h: Hex) {
    this.apply(startExpand(tick(this.snap.game, Date.now()), h, Date.now()));
  }
  fastForward(ms: number) {
    this.setGame(fastForward(this.snap.game, ms, Date.now()));
    this.save();
  }
  reset() {
    clearSave();
    this.snap = { ...this.snap, game: createInitialState(Date.now()), ui: { selected: null, tab: 'base', toast: null } };
    this.save();
    this.emit();
  }
}

export const store = new Store();

export function useStore<T>(sel: (s: Snapshot) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}

export function startLoop() {
  setInterval(() => store.update(), 250);
  setInterval(() => store.save(), 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') store.save();
    else store.update();
  });
  window.addEventListener('pagehide', () => store.save());
}
