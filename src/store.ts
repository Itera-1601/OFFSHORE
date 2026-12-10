import { useSyncExternalStore } from 'react';
import {
  beginDeploy, createBattle, deployTo, report, retreat, runToEnd, useSkill, type Battle, type SquadEntry,
} from './core/battle';
import { createDefense, defenseSetup } from './core/defense';
import { closeWeekReport, endWeek } from './core/calendar';
import { resolveScout, scout, setAdjutant, type ScoutOutcome } from './core/scout';
import type { ScoutKind } from './core/characters';
import {
  POST, POST_SLOTS, applyRaid, autoPicks, createRaid, nextWave, pullBack, raidDue, raidPrepBlocker, stationHeal, supply, supplyAll,
  type RaidPick, type RaidSummary,
} from './core/raid';
import {
  expandSlots, improve, researchFort, scrapFort, setDevice, setWeapon, upgradeFort, type FortResearch, type OwnedFort, type PostId,
} from './core/fortify';
import { toggleRepair } from './core/repair';
import { applyMod, reroll, toggleLock } from './core/mod';
import { research, type ResearchSize } from './core/research';
import type { ItemDef } from './core/ops/equipment';
import {
  MIN_SORTIE_HP, applyBattle, applyDefense, assignDept, buildDefense, busyUnits, crewAtkMult, crewFor, markReportsRead,
  setAnalysisTarget, startDispatch, upgradeDefense, createInitialState, fastForward, levelOf, resolveRecon, sortieBlocker,
  squadLimit, startBuild, startExpand, startProduction, startUpgrade,
  type BattleSummary, type Result, type SquadPick,
} from './core/game';
import type { Hex } from './core/hex';
import { TYPES, WEAPON, ammoSplit, autoLoadout, powerOf, statsOf, totalShots, type AmmoKind, type Loadout } from './core/military';
import { enemyBranches, type Mission } from './core/missions';
import { trustTier, type Merc } from './core/people';
import { clearSave, hasSave, loadGame, saveGame } from './core/save';
import { TUTORIAL } from './ui/tutorial';
import type { FacilityId, GameState } from './core/types';
import { mercCapacity, busyMercs, hqUpgradeTarget, startHqBuild } from './core/game';
import { soldierOf } from './core/ops/gear';
import { FATIGUE_MUL, fatigueOf, tierOf } from './core/ops/fatigue';
import { ITEM, craft, equip, scrap, magSpecOf, packOf, weaponOf, type Slot } from './core/ops/equipment';

import {
  DT, applySortie, candidates, createSortie, defaultLoad, loadBlocker, loadRounds, loadWeight, heal, setFireMode, switchWeapon, rescue, retreat as retreatSortie, step, toggleHide,
  type FireMode, type Load, type Sortie, type SortieSummary, type SquadChoice,
} from './core/ops/sortie';
import { playEvents } from './ui/sound';

export type Tab = 'base' | 'missions' | 'squads' | 'weapons' | 'people' | 'gear';

export interface UIState {
  selected: Hex | null;
  tab: Tab;
  toast: { id: number; text: string; bad?: boolean } | null;
  missionId: number | null;
  squad: SquadPick[];
  mode: 'base' | 'battle' | 'op';
  speed: number;
  result: (BattleSummary & { title: string }) | null;
  screen: 'title' | 'game';
  hasSave: boolean;
  deploySel: number | null; // 配置フェーズで選んでいる兵器（戦闘内ID）
  opPrep: { missionId: number; picks: SquadChoice[] } | null;
  opSel: number | null;
  opSummary: SortieSummary | null;
  /** 襲撃：持ち場を決めている */
  raidPrep: { picks: RaidPick[] } | null;
  raidSummary: RaidSummary | null;
}

export interface Snapshot {
  game: GameState;
  ui: UIState;
  now: number;
  battle: Battle | null;
  so: Sortie | null;
  rev: number;
}

type Listener = () => void;

const initialUI = (): UIState => ({
  selected: null, tab: 'base', toast: null, missionId: null, squad: [], mode: 'base', speed: 1, result: null,
  screen: 'title', hasSave: false, deploySel: null, raidPrep: null, raidSummary: null,
  opPrep: null, opSel: null, opSummary: null,
});

class Store {
  private snap: Snapshot;
  private listeners = new Set<Listener>();
  private toastSeq = 0;
  private sortieSquad: SquadPick[] = [];
  private sortieCrew: number[] = [];

  constructor() {
    const existed = hasSave();
    const game = loadGame(Date.now());
    this.snap = { game, ui: { ...initialUI(), hasSave: existed }, now: game.lastTick, battle: null, so: null, rev: 0 };
  }

  get = () => this.snap;

  subscribe = (l: Listener) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private checking = false;

  private emit() {
    this.checkTutorial();
    for (const l of this.listeners) l();
  }

  /** チュートリアルの条件を満たしたら次の手順へ */
  private checkTutorial() {
    if (this.checking) return;
    const tut = this.snap.game.tutorial;
    if (!tut || tut.done || this.snap.ui.screen !== 'game') return;
    const step = TUTORIAL[tut.step];
    if (!step?.done || !step.done(this.snap)) return;
    this.checking = true;
    this.setTutorial(tut.step + 1);
    this.checking = false;
  }

  private setTutorial(step: number) {
    const done = step >= TUTORIAL.length;
    this.snap = { ...this.snap, game: { ...this.snap.game, tutorial: { step: Math.min(step, TUTORIAL.length - 1), done } } };
    this.save();
  }

  tutorialNext() {
    this.setTutorial(this.snap.game.tutorial.step + 1);
    this.emit();
  }

  tutorialSkip() {
    this.setTutorial(TUTORIAL.length);
    this.emit();
  }

  // ---------- タイトル ----------
  continueGame() {
    this.setUI({ screen: 'game' });
  }

  newGame() {
    clearSave();
    const game = createInitialState(Date.now() /* 種に使うだけ */);
    this.snap = { ...this.snap, game, now: game.lastTick, ui: { ...initialUI(), screen: 'game', hasSave: true }, battle: null, so: null };
    this.save();
    this.emit();
  }

  toTitle() {
    this.save();
    this.setUI({ screen: 'title', hasSave: true, selected: null, tab: 'base' });
  }

  private setUI(patch: Partial<UIState>) {
    this.snap = { ...this.snap, ui: { ...this.snap.ui, ...patch } };
    this.emit();
  }

  private setGame(game: GameState) {
    const seenBefore = this.snap.game.noticeSeq;
    this.snap = { ...this.snap, game, now: game.lastTick };
    if (game.noticeSeq > seenBefore && this.snap.ui.mode === 'base') {
      const latest = game.notices[game.notices.length - 1];
      this.toast(latest.text);
    }
    this.emit();
  }

  /** 時計は実時間では進まない（任務か「1週休む」で進む） */
  update() {
    // 何もしない。以前はここで実時間ぶん生産を進めていた
  }

  /** ゲームの中の今の時刻 */
  private clock() {
    return this.snap.game.lastTick;
  }

  // ---------- スカウト ----------
  /** 1人スカウトする。来た結果を返す（できなければ null） */
  scout(kind: ScoutKind = 'normal'): ScoutOutcome | null {
    const r = scout(this.snap.game, Math.random(), kind);
    if (!r.ok) {
      this.toast(r.reason, true);
      return null;
    }
    this.setGame(r.state);
    this.save();
    return r.outcome;
  }

  resolveScout(choice: 'enhance' | 'hire') {
    this.setGame(resolveScout(this.snap.game, choice));
    this.save();
  }

  setAdjutant(mercId: number) {
    this.setGame(setAdjutant(this.snap.game, mercId));
    this.save();
    const m = this.snap.game.mercs.find((x) => x.id === mercId);
    if (m) this.toast(`${m.name}を副官にした`);
  }

  /** 1週休む */
  restWeek() {
    if (this.snap.game.weekReport) return;
    if (raidDue(this.snap.game)) {
      this.toast('襲撃の夜。先に本部で迎え撃つ', true);
      return;
    }
    this.setGame(endWeek(this.snap.game, { rest: true }));
    this.save();
  }

  closeWeekReport() {
    this.setGame(closeWeekReport(this.snap.game));
    this.save();
  }

  save() {
    saveGame(this.snap.game);
  }

  select(h: Hex | null) {
    this.setUI({ selected: h, tab: 'base' });
  }

  setTab(tab: Tab) {
    if (this.snap.ui.tab === 'missions' && tab !== 'missions') this.readReports();
    if (tab === 'squads' && this.snap.ui.squad.length === 0) this.prefillSquad();
    this.setUI({ tab, selected: tab === 'base' ? this.snap.ui.selected : null });
  }

  toast(text: string, bad = false) {
    this.toastSeq += 1;
    const id = this.toastSeq;
    this.setUI({ toast: { id, text, bad } });
    setTimeout(() => {
      if (this.snap.ui.toast?.id === id) this.setUI({ toast: null });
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

  private fresh() {
    return this.snap.game;
  }

  // ---------- 基地 ----------
  upgrade(h: Hex) {
    this.apply(startUpgrade(this.fresh(), h, this.clock()));
  }
  build(h: Hex, type: FacilityId) {
    this.apply(startBuild(this.fresh(), h, type, this.clock()));
  }
  hqBuild(type: FacilityId) {
    this.apply(startHqBuild(this.fresh(), type, this.clock()));
  }
  hqUpgrade(type: FacilityId) {
    const t = hqUpgradeTarget(this.fresh(), type);
    if (!t) {
      this.toast('工事中か、まだ建っていない', true);
      return;
    }
    this.upgrade({ q: t.q, r: t.r });
  }
  expand(h: Hex) {
    this.apply(startExpand(this.fresh(), h, this.clock()));
  }
  produce(weaponId: string) {
    this.apply(startProduction(this.fresh(), weaponId, this.clock()));
  }
  fastForward(ms: number) {
    this.setGame(fastForward(this.snap.game, ms, this.clock()));
    this.save();
  }
  reset() {
    this.newGame();
  }

  // ---------- 任務と編成 ----------
  mission(): Mission | undefined {
    return this.snap.game.missions.find((m) => m.id === this.snap.ui.missionId);
  }

  /** 敵の兵種がわかる範囲で弾種を配分する */
  private autoFor(uid: number) {
    const u = this.snap.game.units.find((x) => x.uid === uid)!;
    const m = this.mission();
    return autoLoadout(u.weaponId, m ? enemyBranches(m) : null);
  }

  selectMission(id: number | null) {
    this.setUI({ missionId: id });
  }

  goSquad(id: number) {
    this.setUI({ missionId: id });
    this.prefillSquad();
    this.setUI({ tab: 'squads', selected: null });
  }

  private prefillSquad() {
    const g = this.snap.game;
    const busy = busyUnits(g);
    const usable = (uid: number) => {
      const u = g.units.find((x) => x.uid === uid);
      return u && u.hp >= MIN_SORTIE_HP && !busy.has(uid);
    };
    let uids = g.lastSquad.filter(usable);
    if (uids.length === 0) {
      uids = [...g.units]
        .filter((u) => u.hp >= MIN_SORTIE_HP && !busy.has(u.uid))
        .sort((a, b) => statsOf(b.weaponId).hp - statsOf(a.weaponId).hp)
        .slice(0, squadLimit(g))
        .map((u) => u.uid);
    }
    uids = uids.slice(0, squadLimit(g));
    this.setUI({ squad: uids.map((uid) => ({ uid, loadout: g.lastLoadouts[uid] ?? this.autoFor(uid) })) });
  }

  toggleUnit(uid: number) {
    const sq = this.snap.ui.squad;
    if (sq.some((p) => p.uid === uid)) {
      this.setUI({ squad: sq.filter((p) => p.uid !== uid) });
    } else if (sq.length >= squadLimit(this.snap.game)) {
      this.toast(`出撃は${squadLimit(this.snap.game)}両まで（ヘリポートで増える）`, true);
    } else {
      const loadout = this.snap.game.lastLoadouts[uid] ?? this.autoFor(uid);
      this.setUI({ squad: [...sq, { uid, loadout }] });
    }
  }

  changeAmmo(uid: number, kind: AmmoKind, dir: 1 | -1) {
    const u = this.snap.game.units.find((x) => x.uid === uid)!;
    const t = TYPES[WEAPON[u.weaponId].type];
    const squad = this.snap.ui.squad.map((p) => {
      if (p.uid !== uid) return p;
      const l = { ...p.loadout };
      const cur = l[kind] ?? 0;
      const room = t.load - totalShots(l);
      const delta = dir > 0 ? Math.min(t.step, room) : -Math.min(t.step, cur);
      l[kind] = cur + delta;
      return { ...p, loadout: l };
    });
    this.setUI({ squad });
  }

  autoAll() {
    this.setUI({ squad: this.snap.ui.squad.map((p) => ({ ...p, loadout: this.autoFor(p.uid) })) });
  }

  sameAsLast() {
    const g = this.snap.game;
    if (g.lastSquad.length === 0) {
      this.toast('前回の出撃がない', true);
      return;
    }
    this.setUI({ squad: [] });
    this.prefillSquad();
  }

  private entriesFor(g: GameState, squad: SquadPick[], crew: Merc[]): SquadEntry[] {
    return squad.map((p, i) => {
      const u = g.units.find((x) => x.uid === p.uid)!;
      return {
        uid: u.uid, weaponId: u.weaponId, hp: u.hp, loadout: p.loadout,
        atkMult: crewAtkMult(crew[i]), devoted: !!crew[i] && trustTier(crew[i].trust) === 'devoted',
      };
    });
  }

  /** 出撃して指揮する：配置フェーズから */
  sortie() {
    const g = this.fresh();
    const m = this.mission();
    const why = sortieBlocker(g, m, this.snap.ui.squad, this.clock());
    if (why || !m) {
      this.toast(why ?? '任務を選んでいない', true);
      return;
    }
    this.sortieSquad = this.snap.ui.squad;
    const crew = crewFor(g, this.sortieSquad.length, this.clock());
    this.sortieCrew = crew.map((c) => c.id);
    const b = createBattle(m, this.entriesFor(g, this.sortieSquad, crew));
    beginDeploy(b);
    this.snap = { ...this.snap, game: g, battle: b };
    this.setUI({ mode: 'battle', speed: 1, result: null, toast: null, deploySel: null });
  }

  /** 派遣：時間がたつと帰還して結果が届く */
  dispatch() {
    const m = this.mission();
    if (!m) return;
    const squad = this.snap.ui.squad;
    const g0 = this.fresh();
    const r = startDispatch(g0, m.id, squad, this.clock(), (mission, crew) => {
      const b = createBattle(mission, this.entriesFor(g0, squad, crew));
      runToEnd(b);
      return report(b);
    });
    if (!r.ok) {
      this.toast(r.reason, true);
      return;
    }
    this.setGame(r.state);
    this.save();
    this.toast(`${m.title} に派遣した`);
    this.setUI({ tab: 'missions', missionId: null, squad: [] });
  }

  readReports() {
    if ((this.snap.game.reports ?? []).some((r) => !r.read)) {
      this.setGame(markReportsRead(this.snap.game));
      this.save();
    }
  }

  showReport(id: number) {
    const r = (this.snap.game.reports ?? []).find((x) => x.id === id);
    if (r) this.setUI({ result: { ...r.summary, title: r.title } });
  }

  // ---------- 指揮 ----------
  deploySelect(unitId: number) {
    this.setUI({ deploySel: this.snap.ui.deploySel === unitId ? null : unitId });
  }

  deployTile(tile: number) {
    const b = this.snap.battle;
    const sel = this.snap.ui.deploySel;
    if (!b || sel == null) return;
    deployTo(b, sel, tile);
    this.setUI({ deploySel: null });
  }

  startFight() {
    const b = this.snap.battle;
    if (!b) return;
    b.phase = 'fight';
    this.setUI({ deploySel: null });
  }

  skill(unitId: number) {
    const b = this.snap.battle;
    if (!b) return;
    if (useSkill(b, unitId)) this.emit();
  }

  toggleAutoSkill() {
    const b = this.snap.battle;
    if (!b) return;
    b.autoSkill = !b.autoSkill;
    this.emit();
  }

  recon(id: number) {
    const m = this.snap.game.missions.find((x) => x.id === id)!;
    const { state, summary } = resolveRecon(this.fresh(), id, this.clock());
    this.setGame(state);
    this.save();
    this.setUI({ result: { ...summary, title: m.title }, missionId: null });
  }

  // ---------- 人材と解析 ----------
  assign(mercId: number, dept: import('./core/people').Dept) {
    this.apply(assignDept(this.fresh(), mercId, dept, this.clock()));
  }

  analyze(weaponId: string | null) {
    this.setGame(setAnalysisTarget(this.snap.game, weaponId));
    this.save();
  }

  // ---------- 防衛 ----------
  buildDefense(h: Hex, slot: number, id: string) {
    this.apply(buildDefense(this.fresh(), h, slot, id));
  }

  upgradeDefense(h: Hex, slot: number) {
    this.apply(upgradeDefense(this.fresh(), h, slot));
  }

  /** 守備隊：戦える乗員の数と出撃上限まで、強い兵器から。弾は在庫に合わせて減らす */
  garrison(): { picks: SquadPick[]; entries: SquadEntry[]; crewIds: number[] } {
    const g = this.snap.game;
    const raid = g.raid;
    const crew = crewFor(g, squadLimit(g), this.clock());
    const busy = busyUnits(g);
    const units = [...g.units]
      .filter((u) => u.hp >= MIN_SORTIE_HP && !busy.has(u.uid))
      .sort((a, b) => powerOf(b.weaponId, b.hp) - powerOf(a.weaponId, a.hp))
      .slice(0, crew.length);
    let ammo = g.resources.ammo * 0.6; // 4割は防衛設備のために残す
    let rare = g.resources.rare;
    const picks: SquadPick[] = [];
    const entries: SquadEntry[] = [];
    units.forEach((u, i) => {
      let loadout: Loadout = g.lastLoadouts[u.uid] ?? autoLoadout(u.weaponId, raid ? enemyBranches(raid) : null);
      const c = ammoSplit(u.weaponId, loadout);
      const cost = c.ammo + c.rare;
      const stock = c.rare > 0 ? rare : ammo;
      if (cost > stock) {
        const f = Math.max(0, stock / cost);
        loadout = Object.fromEntries(Object.entries(loadout).map(([k, v]) => [k, Math.floor((v ?? 0) * f)]));
      }
      const paid = ammoSplit(u.weaponId, loadout);
      ammo -= paid.ammo;
      rare -= paid.rare;
      picks.push({ uid: u.uid, loadout });
      entries.push({
        uid: u.uid, weaponId: u.weaponId, hp: u.hp, loadout, atkMult: crewAtkMult(crew[i]),
        devoted: !!crew[i] && trustTier(crew[i].trust) === 'devoted',
      });
    });
    return { picks, entries, crewIds: crew.slice(0, units.length).map((c) => c.id) };
  }

  startDefense() {
    const g = this.fresh();
    if (!g.raid) return;
    this.snap = { ...this.snap, game: g };
    const { picks, entries, crewIds } = this.garrison();
    this.sortieSquad = picks;
    this.sortieCrew = crewIds;
    this.snap = { ...this.snap, battle: createDefense(g.raid, defenseSetup(g, entries)) };
    this.setUI({ mode: 'battle', speed: 1, result: null, selected: null });
  }

  // ---------- 戦闘 ----------
  setSpeed(speed: number) {
    this.setUI({ speed });
  }

  skip() {
    const b = this.snap.battle;
    if (b && !b.outcome) {
      runToEnd(b);
      this.finishBattle();
    }
  }

  retreat() {
    const b = this.snap.battle;
    if (b && !b.outcome) {
      retreat(b);
      this.finishBattle();
    }
  }

  /** 戦闘が終わったら結果を反映する（BattleScene から呼ばれる） */
  finishBattle() {
    const b = this.snap.battle;
    if (!b || !b.outcome || this.snap.ui.result) return;
    const r = report(b);
    const { state, summary } = b.defense
      ? applyDefense(this.snap.game, r, this.sortieSquad, this.clock(), this.sortieCrew)
      : applyBattle(this.snap.game, b.mission.id, r, this.sortieSquad, this.clock(), this.sortieCrew);
    this.setGame(state);
    this.save();
    this.setUI({ result: { ...summary, title: b.mission.title } });
  }

  closeResult() {
    const wasBattle = this.snap.ui.mode === 'battle';
    this.snap = { ...this.snap, battle: null };
    const wasDefense = this.snap.ui.result?.title.startsWith('拠点防衛');
    this.setUI({
      result: null, mode: 'base', tab: wasDefense ? 'base' : 'missions', missionId: null,
      squad: wasBattle ? [] : this.snap.ui.squad,
    });
  }
  // ───────── 任務（横スクロールの戦闘） ─────────

  private bump() {
    this.snap = { ...this.snap, rev: this.snap.rev + 1, now: this.clock() };
    this.emit();
  }

  /** 前回の持ち物（傭兵ごと） */
  private lastLoads: Record<number, Load> = {};

  /** 本部の在庫のうち、まだ誰にも割り振っていない分 */
  private freeStock(picks: SquadChoice[], except?: number) {
    const g = this.snap.game;
    const others = picks.filter((p) => p.mercId !== except);
    const rounds = (p: SquadChoice) => {
      const m = g.mercs.find((x) => x.id === p.mercId);
      return m ? loadRounds(magSpecOf(m), p.load) : 0;
    };
    return {
      ammo: Math.floor(g.resources.ammo) - others.reduce((a, p) => a + rounds(p), 0),
      kits: Math.floor(g.resources.medkit ?? 0) - others.reduce((a, p) => a + p.load.medkits, 0),
    };
  }

  private pickFor(mercId: number, picks: SquadChoice[]): SquadChoice {
    const m = this.snap.game.mercs.find((x) => x.id === mercId)!;
    const free = this.freeStock(picks, mercId);
    const last = this.lastLoads[mercId];
    const cap = packOf(m).capacity;
    const gun = magSpecOf(m);
    const load = last && loadWeight(gun, last.ammo, last.medkits, last.pistol) <= cap && loadRounds(gun, last) <= free.ammo && last.medkits <= free.kits
      ? last
      : defaultLoad(cap, gun, Math.max(0, free.ammo), Math.max(0, free.kits));
    return { mercId, load };
  }

  opPrepare(missionId: number) {
    const g = this.snap.game;
    if (raidDue(g)) {
      this.toast('襲撃の夜。先に本部で迎え撃つ', true);
      return;
    }
    const cands = candidates(g, this.clock(), busyMercs(g))
      // 疲れている隊員は後回しにする
      .map((m) => ({ m, p: soldierOf(m).power * FATIGUE_MUL[tierOf(fatigueOf(g, m, this.clock()))].acc }))
      .sort((a, b) => b.p - a.p)
      .slice(0, 4);
    const picks: SquadChoice[] = [];
    for (const { m } of cands) picks.push(this.pickFor(m.id, picks));
    this.setUI({ mode: 'op', opPrep: { missionId, picks }, opSummary: null, opSel: null, speed: 1 });
  }

  opTogglePick(mercId: number) {
    const prep = this.snap.ui.opPrep;
    if (!prep) return;
    const has = prep.picks.some((p) => p.mercId === mercId);
    if (!has && prep.picks.length >= 4) {
      this.toast('部隊は4人まで', true);
      return;
    }
    const picks = has ? prep.picks.filter((p) => p.mercId !== mercId) : [...prep.picks, this.pickFor(mercId, prep.picks)];
    this.setUI({ opPrep: { ...prep, picks } });
  }

  /** 隊員ごとの持ち物を増やす・減らす（バックパックの容量と本部の在庫まで） */
  opLoad(mercId: number, kind: keyof Load, delta: number) {
    const prep = this.snap.ui.opPrep;
    if (!prep) return;
    const p = prep.picks.find((x) => x.mercId === mercId);
    const m = this.snap.game.mercs.find((x) => x.id === mercId);
    if (!p || !m) return;
    const free = this.freeStock(prep.picks, mercId);
    const cap = packOf(m).capacity;
    const gun = magSpecOf(m);
    const next = { ...p.load, [kind]: Math.max(0, p.load[kind] + delta) };
    if (loadRounds(gun, next) > free.ammo || next.medkits > free.kits) {
      this.toast('本部の在庫が足りない', true);
      return;
    }
    if (delta > 0 && loadWeight(gun, next.ammo, next.medkits, next.pistol) > cap) {
      this.toast(`${m.name}のバックパックがいっぱい`, true);
      return;
    }
    this.lastLoads[mercId] = next;
    this.setUI({ opPrep: { ...prep, picks: prep.picks.map((x) => (x.mercId === mercId ? { ...x, load: next } : x)) } });
  }

  // ───────── 装備 ─────────

  equipItem(mercId: number, slot: Slot, id: string | null) {
    const r = equip(this.fresh(), mercId, slot, id);
    if (!r.ok) this.toast(r.reason, true);
    else {
      this.setGame(r.state);
      this.save();
    }
  }

  craftItem(id: string) {
    const r = craft(this.fresh(), id);
    if (!r.ok) this.toast(r.reason, true);
    else {
      this.setGame(r.state);
      this.save();
      this.toast(`${ITEM[id].name}を作った`);
    }
  }

  /** 研究する。出た装備を返す（できなければ null） */
  research(size: ResearchSize): { item: ItemDef; isNew: boolean } | null {
    const r = research(this.snap.game, size, [Math.random(), Math.random(), Math.random(), Math.random()]);
    if (!r.ok) {
      this.toast(r.reason, true);
      return null;
    }
    this.setGame(r.state);
    this.save();
    return { item: r.item, isNew: r.isNew };
  }

  scrapItem(id: string) {
    const r = scrap(this.fresh(), id);
    if (!r.ok) this.toast(r.reason, true);
    else {
      this.setGame(r.state);
      this.save();
      this.toast(`${ITEM[id].name}を解体した`);
    }
  }

  // ---------- 防衛兵器と設備 ----------
  private applyResult(r: { ok: true; state: GameState } | { ok: false; reason: string }, okText?: string) {
    if (!r.ok) {
      this.toast(r.reason, true);
      return false;
    }
    this.setGame(r.state);
    this.save();
    if (okText) this.toast(okText);
    return true;
  }

  fortResearch(kind: FortResearch): OwnedFort | null {
    const r = researchFort(this.snap.game, kind, Math.random(), Math.random());
    if (!r.ok) {
      this.toast(r.reason, true);
      return null;
    }
    this.setGame(r.state);
    this.save();
    return r.fort;
  }

  fortImprove(uid: number) {
    this.applyResult(improve(this.snap.game, uid), '改修した');
  }

  fortUpgrade(uid: number) {
    this.applyResult(upgradeFort(this.snap.game, uid), '更新した');
  }

  fortScrap(uid: number) {
    this.setGame(scrapFort(this.snap.game, uid));
    this.save();
    this.toast('解体した');
  }

  postWeapon(post: PostId, uid: number | null) {
    this.setGame(setWeapon(this.snap.game, post, uid));
    this.save();
  }

  postDevice(post: PostId, i: number, uid: number | null) {
    this.setGame(setDevice(this.snap.game, post, i, uid));
    this.save();
  }

  postExpand(post: PostId) {
    this.applyResult(expandSlots(this.snap.game, post), '枠を増やした');
  }

  toggleRepair(id: FacilityId, mercId: number) {
    this.applyResult(toggleRepair(this.snap.game, id, mercId));
  }

  // ---------- 改造 ----------
  modApply(mercId: number) {
    this.applyResult(applyMod(this.snap.game, mercId, Math.random), '改造した（この武器は外せない）');
  }

  modReroll(mercId: number) {
    this.applyResult(reroll(this.snap.game, mercId, Math.random), '振り直した');
  }

  modLock(mercId: number, i: number) {
    this.setGame(toggleLock(this.snap.game, mercId, i));
    this.save();
  }

  // ---------- 襲撃 ----------
  /** 持ち場を決める画面を開く（出せる隊員を、武器の立ち位置の持ち場へ自動で置く） */
  raidOpen() {
    const g = this.snap.game;
    if (!raidDue(g)) return;
    const ids = candidates(g, this.clock(), busyMercs(g)).map((m) => m.id);
    const picks = autoPicks(g, ids, (id) => soldierOf(g.mercs.find((m) => m.id === id)!).power);
    this.setUI({ mode: 'op', raidPrep: { picks }, raidSummary: null, opSel: null, speed: 1 });
  }

  /** 隊員を持ち場に置く／外す。post が null なら外す */
  raidAssign(mercId: number, post: PostId | null) {
    const prep = this.snap.ui.raidPrep;
    if (!prep) return;
    let picks = prep.picks.filter((p) => p.mercId !== mercId);
    if (post) {
      if (picks.filter((p) => p.post === post).length >= POST_SLOTS) {
        this.toast(`${POST[post].name}は${POST_SLOTS}人まで`, true);
        return;
      }
      picks = [...picks, { mercId, post }];
    }
    this.setUI({ raidPrep: { picks } });
  }

  raidCancel() {
    this.setUI({ mode: 'base', raidPrep: null, tab: 'base' });
  }

  raidStart() {
    const prep = this.snap.ui.raidPrep;
    const g = this.snap.game;
    if (!prep) return;
    const why = raidPrepBlocker(g, prep.picks);
    if (why) {
      this.toast(why, true);
      return;
    }
    this.snap = { ...this.snap, so: createRaid(g, prep.picks, this.clock()) };
    this.setUI({ raidPrep: null, opSel: null });
  }

  raidAct(kind: 'pull' | 'heal' | 'supply', allyId: number) {
    const so = this.snap.so;
    if (!so) return;
    const ok = kind === 'pull' ? pullBack(so, allyId) : kind === 'heal' ? stationHeal(so, allyId) : supply(so, allyId) > 0;
    if (!ok) this.toast(kind === 'heal' ? '救護所を使えない' : kind === 'supply' ? '補給できない' : '下げられない', true);
    this.bump();
  }

  raidSupplyAll() {
    const so = this.snap.so;
    if (!so) return;
    if (supplyAll(so) <= 0) this.toast('補給するものがない', true);
    this.bump();
  }

  raidNext() {
    const so = this.snap.so;
    if (!so) return;
    if (!nextWave(so)) this.toast('持ち場に誰もいない', true);
    this.bump();
  }

  private raidFinish() {
    const so = this.snap.so;
    if (!so?.raid || this.snap.ui.raidSummary) return;
    const { state, summary } = applyRaid(this.snap.game, so, this.clock());
    this.setGame(state);
    this.save();
    this.setUI({ raidSummary: summary });
  }

  raidClose() {
    this.snap = { ...this.snap, so: null };
    this.setUI({ mode: 'base', tab: 'base', raidSummary: null });
  }

  opCancel() {
    this.setUI({ mode: 'base', opPrep: null, tab: 'missions' });
  }

  opStart() {
    const prep = this.snap.ui.opPrep;
    const g = this.snap.game;
    const m = g.missions.find((x) => x.id === prep?.missionId);
    if (!prep || !m || prep.picks.length === 0) return;
    const why = loadBlocker(g, prep.picks);
    if (why) {
      this.toast(why, true);
      return;
    }
    this.snap = { ...this.snap, so: createSortie(g, m, prep.picks, this.clock()) };
    this.setUI({ opPrep: null, opSel: null });
  }

  soSelect(id: number) {
    const so = this.snap.so;
    const a = so?.allies.find((x) => x.id === id);
    // 瀕死の隊員を押したら、そのまま救出に向かわせる
    if (so && a?.state === 'down') {
      if (!rescue(so, id)) this.toast('助けに行ける仲間がいない', true);
      this.bump();
      return;
    }
    this.setUI({ opSel: id });
  }

  soHide() {
    const so = this.snap.so;
    const id = this.snap.ui.opSel;
    if (!so || id === null) return;
    if (!toggleHide(so, id)) this.toast('今は隠れられない', true);
    this.bump();
  }

  soHeal() {
    const so = this.snap.so;
    const id = this.snap.ui.opSel;
    if (!so || id === null) return;
    if (!heal(so, id)) this.toast('回復できない', true);
    this.bump();
  }

  soRescue(id: number) {
    const so = this.snap.so;
    if (!so) return;
    if (!rescue(so, id)) this.toast('助けに行ける仲間がいない', true);
    this.bump();
  }

  soSwitch() {
    const so = this.snap.so;
    const id = this.snap.ui.opSel;
    if (!so || id === null) return;
    if (!switchWeapon(so, id)) this.toast('持ち替えられない', true);
    this.bump();
  }

  soFireMode(mode: FireMode) {
    const so = this.snap.so;
    if (!so) return;
    setFireMode(so, mode);
    this.bump();
  }

  soRetreat() {
    const so = this.snap.so;
    if (!so) return;
    if (so.raid) {
      so.outcome = 'retreat';
      this.raidFinish();
      return;
    }
    retreatSortie(so);
    this.soFinish();
  }

  private soFinish() {
    const so = this.snap.so;
    if (so?.raid) {
      this.raidFinish();
      return;
    }
    if (!so || this.snap.ui.opSummary) return;
    const g = this.snap.game;
    const m = g.missions.find((x) => x.id === so.missionId);
    const { state, summary } = applySortie(g, so, m, this.clock(), mercCapacity(g));
    // 任務1回＝1週。帰ってきたら1週を終える（報告は基地に戻ってから出す）
    this.setGame(endWeek(state, { base: g.resources }));
    this.save();
    this.setUI({ opSummary: summary });
  }

  opClose() {
    this.snap = { ...this.snap, so: null };
    this.setUI({ mode: 'base', tab: 'missions', opSummary: null, missionId: null });
  }

  private skAcc = 0;
  /** 100ミリ秒ごとに戦闘を進める */
  skTick() {
    const so = this.snap.so;
    if (!so || this.snap.ui.mode !== 'op') return;
    if (so.outcome) {
      if (!this.snap.ui.opSummary && !this.snap.ui.raidSummary) this.soFinish();
      return;
    }
    if (so.raid?.phase === 'break') return;
    // 誰かが倒れた直後は少しゆっくりにする
    const speed = so.slowUntil > so.t ? Math.min(this.snap.ui.speed, 0.4) : this.snap.ui.speed;
    this.skAcc += speed;
    let n = 0;
    while (this.skAcc >= 1 && n < 4) {
      step(so, DT);
      this.skAcc -= 1;
      n++;
    }
    if (so.events.length) {
      playEvents(so.events);
      so.events.length = 0;
    }
    if (n > 0) this.bump();
  }

}

export const store = new Store();

export function useStore<T>(sel: (s: Snapshot) => T): T {
  return useSyncExternalStore(store.subscribe, () => sel(store.get()));
}

export const intelLevel = (g: GameState) => levelOf(g, 'intel');

export function startLoop() {
  setInterval(() => store.update(), 250);
  setInterval(() => store.skTick(), 100);
  setInterval(() => store.save(), 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') store.save();
    else store.update();
  });
  window.addEventListener('pagehide', () => store.save());
}

// 開発中だけ、ブラウザのコンソールから触れるようにする（スクショ確認用）
if (import.meta.env.DEV) (globalThis as unknown as { __offshore: Store }).__offshore = store;
