/**
 * TD版の試作：画面と操作（斜め見下ろし・クラクラ風）
 * マス目を斜め上から見た形で canvas に描き、操作は画面下の欄（DOM）で受ける。
 * スマホ横向きでもタップだけで全部操作できる。1本指で動かす・2本指で拡大縮小。
 */
import './td.css';
import { registerSW } from 'virtual:pwa-register';

declare const __BUILD__: string;
/** 画面に出す版（コミットの番号とビルドの日時） */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';
import {
  AMMO_PACK,
  BOATS,
  CANNON_LV,
  CENTER,
  CLIMB_TIME,
  DIR_NAMES,
  HIRE_COST,
  HQ,
  ITEMS,
  LOTTERY_SHARE,
  NEAR_SIGHT,
  W,
  at,
  baseRange,
  buyAmmo,
  canHire,
  canLottery,
  canRaiseHq,
  candidates,
  canStand,
  coneOf,
  dailyIncome,
  fixPosts,
  forecast,
  gradeOf,
  gunCap,
  gunCount,
  hire,
  hqUpCost,
  inBase,
  isBigRaid,
  isRaidDay,
  nextRaidDay,
  raidLength,
  isHq,
  issue,
  lottery,
  lotteryEV,
  lotteryMax,
  lotteryOdds,
  maxHpOf,
  needsRepair,
  newGame,
  nextDay,
  onTower,
  onHigh,
  HIGH_BONUS,
  needsResupply,
  squadCap,
  squadHpRatio,
  squadSize,
  WEAPONS,
  inCone,
  outward,
  seenByUs,
  boatSeen,
  isRevealed,
  lightSight,
  recruitCost,
  place,
  rankOf,
  raiseHq,
  repair,
  repairAll,
  damagedCount,
  repairAllCost,
  repairCost,
  sell,
  sellValue,
  setPost,
  soldierMaxHp,
  startRaid,
  step,
  stockOf,
  stow,
  stowAll,
  structName,
  sweepFace,
  towerRange,
  cannonRange,
  upgrade,
  upgradeCost,
  whyNot,
  MISSIONS,
  STAR_NEED,
  DEBT_STEP,
  DEBT_OVER_DAYS,
  borrow,
  canBorrow,
  canRepay,
  canSend,
  debtLimit,
  dispatch,
  isOut,
  migrate,
  predict,
  recall,
  repay,
  strengthOf,
  memberCap,
  type Game,
  type Soldier,
  type Struct,
  type StructKind,
} from './sim';

const SAVE_KEY = 'offshore-td-proto-v6';
/** その日の始まり（負けたらここからやり直す） */
const DAY_KEY = 'offshore-td-proto-v6-daystart';

function load(): Game {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const g = JSON.parse(raw) as Game;
      if (g && ((g.version as number) === 6 || g.version === 7) && g.phase === 'build' && Array.isArray(g.grid)) {
        migrate(g);
        // 前の版で土のうに埋まった兵士がいれば、空いたマスへ出す
        fixPosts(g);
        return g;
      }
    }
  } catch {
    /* 読めなければ新しく始める */
  }
  const n = newGame(Math.floor(Math.random() * 100000) + 1);
  markDayStart(n);
  return n;
}
/** その日の始まりを残す（負けたらここからやり直す） */
function markDayStart(game: Game) {
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify({ ...game, raid: null }));
  } catch {
    /* 残せなくても続ける */
  }
}
function retryDay(): boolean {
  try {
    const raw = localStorage.getItem(DAY_KEY);
    if (!raw) return false;
    const d = JSON.parse(raw) as Game;
    if (((d.version as number) !== 6 && d.version !== 7) || !(d.day === g.day || (g.lostWhy === 'debt' && d.day === g.day - 1))) return false;
    g = migrate(d);
    save();
    return true;
  } catch {
    return false;
  }
}
function save() {
  if (g.phase !== 'build') return;
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify({ ...g, raid: null }));
  } catch {
    /* 保存できなくても続ける */
  }
}

let g = load();
const ui = {
  /** 置く物、または 'sell'（売る道具）・'stow'（しまう道具） */
  item: null as StructKind | 'sell' | 'stow' | null,
  /** 開いている小窓：雇う・くじ */
  modal: null as 'hire' | 'lottery' | 'dispatch' | 'bank' | null,
  sel: null as number | null,
  pop: null as { x: number; y: number } | null,
  log: false,
  paused: false,
  speed: 1,
  /** 下の操作欄をしまっているか（覚えておく） */
  folded: localStorage.getItem('offshore-td-folded') === '1',
};
let hint: { text: string; at: number } | null = null;
const say = (text: string) => (hint = { text, at: performance.now() });

/* ───────── 骨組み ───────── */
const app = document.getElementById('app')!;
app.innerHTML = `
  <div class="top" id="top"></div>
  <div class="field" id="field"><canvas id="cv"></canvas><div id="over"></div></div>
  <div class="ctrl" id="ctrl"></div>
  <div class="rotate">端末を横向きにしてください</div>`;
const topEl = document.getElementById('top')!;
const field = document.getElementById('field')!;
const over = document.getElementById('over')!;
const ctrl = document.getElementById('ctrl')!;
const cv = document.getElementById('cv') as HTMLCanvasElement;
const ctx = cv.getContext('2d')!;

const yen = (n: number) => `$${Math.floor(n).toLocaleString()}`;
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

/* ───────── 上の帯 ───────── */
function renderTop() {
  const hp = Math.max(0, g.hqHp / g.hqMax) * 100;
  const today = isRaidDay(g) ? (isBigRaid(g.day) ? '大襲撃の日' : '小襲撃の日') : '襲撃なし';
  const phase =
    g.phase === 'raid'
      ? `<span class="chip raid">${isBigRaid(g.day) ? '大襲撃' : '小襲撃'} 残り${Math.max(0, Math.ceil(raidLength(g.day) - (g.raid?.t ?? 0)))}秒</span>`
      : g.phase === 'build'
        ? `<span class="chip build">建築・${today}</span>`
        : `<span class="chip">結果</span>`;
  const right =
    g.phase === 'raid'
      ? `<button class="tb ${ui.paused ? 'on' : ''}" data-act="pause">${ui.paused ? '▶' : '⏸'}</button>
         <button class="tb ${ui.speed === 2 ? 'on' : ''}" data-act="speed">×2</button>`
      : `<span class="ver">版 ${BUILD}</span><button class="tb" data-act="reset">最初から</button>`;
  topEl.innerHTML = `
    <span class="chip date">${g.day}日目 / ${g.lastDay}</span>${phase}
    <span class="chip">本部Lv${g.hqLv} <span class="hpbar"><b style="width:${hp}%"></b></span></span>
    <span class="chip">${yen(g.money)}</span>
    <span class="chip">弾 ${g.ammo}</span>
    <span class="chip">名声 ${g.fame}</span>${g.debt ? `<span class="chip ${g.debt > debtLimit(g) ? 'bad' : ''}">借金 ${yen(g.debt)}</span>` : ''}
    <span class="sp"></span>${right}`;
}

/* ───────── 兵士の札 ───────── */
function card(s: Soldier) {
  const cls = ['sc'];
  if (ui.sel === s.id) cls.push('sel');
  if (s.state === 'dying') cls.push('dying');
  if (g.phase === 'raid' ? !!onTower(g, s) : at(g, s.post.x, s.post.y)?.kind === 'tower') cls.push('gun');
  if (s.resupply) cls.push('rest');
  const out = g.phase === 'build' && isOut(g, s);
  if (out) cls.push('away');
  const hp = (s.state === 'ok' ? squadHpRatio(s) : s.hp / soldierMaxHp(s)) * 100;
  const n = s.state === 'ok' ? '●'.repeat(squadSize(s)) + '○'.repeat(Math.max(0, memberCap(s) + 1 - squadSize(s))) + '×'.repeat(s.hurtMembers) : '倒れた';
  const drill = `<span class="dr">練${s.drill + 1}</span>`;
  return `<div class="${cls.join(' ')}" data-act="sel" data-id="${s.id}">
    <span class="gr">${gradeOf(s.stats)}</span>${drill}<span class="wp">${WEAPONS[s.weapon].short}${s.weapon === 'grenade' && g.phase === 'raid' ? s.nades : ''}</span><div class="face"></div><span class="nm">${esc(s.name)}隊</span>
    <span class="mm">${out ? awayText(s) : s.resupply ? '補充中' : n}</span>
    <div class="hpb"><b style="width:${hp}%;${s.state === 'dying' ? 'background:var(--bad)' : ''}"></b></div></div>`;
}
function awayText(s: Soldier) {
  if (s.awayWhy === 'hurt') return `けが〜${s.away}日`;
  if (s.away) return `任務〜${s.away}日`;
  return '出発前';
}
function squad() {
  return `<div class="squad">${g.soldiers.filter((s) => s.state !== 'dead').map(card).join('')}</div>`;
}
function resupplyBtn() {
  const s = g.soldiers.find((x) => x.id === ui.sel && x.state === 'ok');
  if (!s) return `<button class="cb" disabled>本部で補充<small>部隊を選ぶ</small></button>`;
  if (s.resupply) return `<button class="cb" disabled>補充中<small>${squadSize(s)}/${s.maxMembers + 1}人</small></button>`;
  return `<button class="cb on" data-act="resupply" ${needsResupply(s) ? '' : 'disabled'}>本部で補充<small>${needsResupply(s) ? `${squadSize(s)}/${s.maxMembers + 1}人・その間は戦えない` : '満員'}</small></button>`;
}
function selectedInfo() {
  const s = g.soldiers.find((x) => x.id === ui.sel);
  if (!s) return '';
  const st = s.stats;
  return `${esc(s.name)}隊（${WEAPONS[s.weapon].name}・等級${gradeOf(st)}・練度${s.drill + 1}/5）射撃${rankOf(st.shoot)} 体力${rankOf(st.hp)} 機動${rankOf(st.move)} 冷静${rankOf(st.calm)}`;
}

/* ───────── 下の操作欄 ───────── */
function foldBtn() {
  return `<button class="foldbtn" data-act="fold">${ui.folded ? '▲ メニュー' : '▼ しまう'}</button>`;
}
function renderCtrl() {
  ctrl.classList.toggle('folded', ui.folded && (g.phase === 'build' || g.phase === 'raid') && !ui.modal);
  if (ui.folded && !ui.modal && (g.phase === 'build' || g.phase === 'raid')) {
    // しまっているときは細い帯だけ：開くボタンと、建築中は次へ進むボタン
    const go =
      g.phase === 'build'
        ? isRaidDay(g)
          ? `<button class="cb go" data-act="raid">襲撃へ ▶</button>`
          : `<button class="cb go" data-act="rest">次の日へ ▶</button>`
        : '';
    const note = g.phase === 'raid' ? '部隊は地図でタップして選べる' : ui.item ? `${ui.item === 'sell' ? '売る' : ui.item === 'stow' ? 'しまう' : ITEMS[ui.item].name}を選んでいる` : '';
    ctrl.innerHTML = `<div class="foldbar">${foldBtn()}<span class="note">${note}</span><span class="sp"></span>${go}</div>`;
    return;
  }
  if (g.phase === 'raid') {
    const raid = g.raid!;
    const fb = pending.fallback ?? raid.fallback;
    const guns = pending.guns ?? raid.gunsOn;
    ctrl.innerHTML = `
      <div class="col" style="flex:1.7">${squad()}
        <div class="note">${ui.sel ? selectedInfo() + ' → 地図の行き先をタップで移す' : '部隊をタップ → 地図の行き先をタップで動かす'}</div></div>
      <div class="col" style="flex:1;border-left:2px solid var(--line)">
        <div class="row">${resupplyBtn()}</div>
        <div class="row">
          <button class="cb red" data-act="fallback">${fb ? '持ち場に<br>戻る' : '下がる'}</button>
          <button class="cb ${guns ? 'on' : 'off'}" data-act="guns">兵器<br>${guns ? '撃つ' : '止める'}</button>
        </div>
        </div>`;
    return;
  }
  // 小窓（雇う・くじ）を開いている間は、下の欄を隠して小窓を広く見せる
  if (g.phase !== 'build' || ui.modal) {
    ctrl.innerHTML = '';
    return;
  }
  const it = (k: StructKind) => {
    const have = stockOf(g, k).length;
    const locked = k === 'cannon' && g.hqLv < CANNON_LV;
    const off = locked || (!have && g.money < ITEMS[k].cost);
    const sub = locked ? `Lv${CANNON_LV}から` : have ? `手持ち${have}` : `${yen(ITEMS[k].cost)}${k === 'wall' ? '/マス' : ''}`;
    return `<button class="cb ${ui.item === k ? 'sel' : ''}" data-act="item" data-k="${k}" ${off ? 'disabled' : ''}>${ITEMS[k].name}<small>${sub}</small></button>`;
  };
  const rc = repairAllCost(g);
  const raidDay = isRaidDay(g);
  const up = canRaiseHq(g);
  const upNote = g.hqLv >= 1 + g.bigWins ? '大襲撃の後' : yen(hqUpCost(g.hqLv));
  ctrl.innerHTML = `
    <div class="col" style="flex:2">
      <div class="row">${it('wall')}${it('spike')}${it('perch')}${it('tower')}${it('cannon')}${it('light')}</div>
      <div class="note">兵器（塔・大砲）${gunCount(g)}/${gunCap(g.hqLv)}基 ／ 要塞 ${baseRange(g).size}×${baseRange(g).size}</div>
      <div class="row">
        <button class="cb ${ui.item === 'stow' ? 'sel' : ''}" data-act="item" data-k="stow">しまう<small>無料・置き直せる</small></button>
        <button class="cb" data-act="stowAll">全部どける<small>手持ちに戻す</small></button>
        <button class="cb ${ui.item === 'sell' ? 'sel' : 'red'}" data-act="item" data-k="sell">売る<small>9割戻る</small></button>
      </div>
      ${squad()}
      <div class="note">${buildNote()}</div>
    </div>
    <div class="col" style="flex:1;border-left:2px solid var(--line)">
      <div class="row">
        <button class="cb" data-act="ammo" ${g.money < AMMO_PACK.cost ? 'disabled' : ''}>弾を買う<small>${AMMO_PACK.count}発 ${yen(AMMO_PACK.cost)}</small></button>
        <button class="cb" data-act="hire" ${canHire(g) ? '' : 'disabled'}>部隊を雇う<small>${g.soldiers.length >= squadCap(g.hqLv) ? `上限${squadCap(g.hqLv)}部隊` : yen(HIRE_COST)}</small></button>
      </div>
      <div class="row">
        <button class="cb" data-act="lottery" ${canLottery(g) ? '' : 'disabled'}>くじ<small>${g.lotteryDay === g.day ? '今日は買った' : '1日1回'}</small></button>
        <button class="cb ${up ? 'on' : ''}" data-act="raiseHq" ${up ? '' : 'disabled'}>本部Lv${g.hqLv + 1}へ<small>${upNote}</small></button>
      </div>
      <div class="row">
        <button class="cb ${g.offers.some((o) => o.squadId === null) ? 'on' : ''}" data-act="dispatch">派遣<small>${g.offers.length ? `依頼${g.offers.length}件・受けた${g.offers.filter((o) => o.squadId !== null).length}` : '今日は依頼なし'}</small></button>
        <button class="cb" data-act="bank">借金<small>${g.debt ? yen(g.debt) : `限度 ${yen(debtLimit(g))}`}</small></button>
      </div>
      <div class="row">
        <button class="cb ${rc > 0 ? 'on' : ''}" data-act="repairAll" ${rc === 0 ? 'disabled' : ''}>${rc === 0 ? '直す物なし' : `まとめて直す（${damagedCount(g)}）`}<small>${rc === 0 ? '' : yen(rc)}</small></button>
        ${raidDay ? `<button class="cb go" data-act="raid">襲撃へ ▶</button>` : `<button class="cb go" data-act="rest">次の日へ ▶<small>襲撃なし</small></button>`}
      </div>
    </div>`;
}
function buildNote() {
  if (ui.sel) return selectedInfo() + ' → 持ち場にするマスをタップ';
  if (ui.item === 'wall') return 'タップで1つ置く。押したまま少し待ってから動かすと続けて置ける（手持ちがあれば先に使う）';
  if (ui.item === 'sell') return '売る物をタップ（払った額の9割が戻る）。押したまま少し待ってから動かすと続けて売れる';
  if (ui.item === 'stow') return 'しまう物をタップ（無料で手持ちに戻る。置き直すときもお金はかからない）。押したまま動かすと続けてしまえる';
  if (ui.item) return 'マスをタップで置く。もう一度ボタンを押すと選ぶのをやめる';
  const n = g.stock.length;
  return `置く物を選ぶ／部隊をタップ → マスで持ち場を決める${n ? `（手持ち ${n}個）` : ''}`;
}

/* ───────── 戦場の上に重ねる物 ───────── */
function renderOver() {
  let h = '';
  if (g.phase === 'build') {
    h += `<div class="fc">${forecastHtml()}</div>`;
    if (ui.pop) h += popHtml(ui.pop.x, ui.pop.y);
  }
  if (hint && performance.now() - hint.at < 2500) h += `<div class="toast">${esc(hint.text)}</div>`;
  if (g.phase === 'raid') {
    const last = g.reports[g.reports.length - 1];
    if (last && g.raid && g.raid.t - last.t < 5 && !(hint && performance.now() - hint.at < 2500))
      h += `<div class="toast ${last.kind}" data-act="look" data-i="${g.reports.length - 1}">${esc(last.text)}</div>`;
    h += `<button class="logbtn" data-act="log">報告 ${g.reports.length}</button>`;
    if (ui.paused) h += `<div class="pausemark">一時停止中</div>`;
    if (ui.log) {
      h += `<div class="drawer"><h3><span>兵士からの報告${ui.paused ? '（一時停止中）' : ''}</span><button class="tb" data-act="log">✕</button></h3>
        <div class="log">${g.reports
          .map((r, i) => `<div class="msg ${r.kind}" data-act="look" data-i="${i}"><div class="h">${Math.floor(r.t)}秒</div>${esc(r.text)}</div>`)
          .reverse()
          .join('')}</div></div>`;
    }
  }
  if (g.phase === 'lost' && g.lostWhy === 'debt') {
    h += `<div class="modal"><div class="box">
      <h2>${g.day}日目、借金で倒れた</h2>
      <div>借金 ${yen(g.debt)} が限度 ${yen(debtLimit(g))} を超えた状態が${DEBT_OVER_DAYS}日続いた</div>
      <button class="cb go" data-act="retry">${g.day - 1}日目の始めからやり直す</button><button class="cb" data-act="reset">最初から</button></div></div>`;
  } else if ((g.phase === 'result' || g.phase === 'won' || g.phase === 'lost') && g.lastResult) {
    const r = g.lastResult;
    const won = g.phase === 'won';
    const lost = g.phase === 'lost';
    const m = r.minus;
    const minus = [
      m.hq && `本部の傷 −${m.hq}`,
      m.struct && `施設の損害 −${m.struct}`,
      m.men && `倒れた兵 −${m.men}`,
      m.ammo && `使った弾 −${m.ammo}`,
      m.left && `時間切れで残った敵 −${m.left}`,
    ].filter(Boolean);
    h += `<div class="modal"><div class="box">
      <h2>${lost ? `${r.day}日目、本部が落ちた` : won ? `${g.lastDay}日をしのぎきった！` : `${r.day}日目の${r.big ? '大襲撃' : '小襲撃'}をしのいだ`}</h2>
      <div class="grade g${r.grade}">${r.grade}${lost ? '' : `<small>${r.score}点</small>`}</div>
      ${lost ? '<div>負け。この日の始まり（発注から）やり直せます</div>' : `<div class="note">${minus.length ? minus.join(' ／ ') : '減点なし'}（S 90・A 75・B 55 点から）</div>
      <div>報酬 ${yen(r.reward)} ／ 名声 +${r.fame}（合計 ${g.fame}）</div>`}
      <div>倒した敵 ${r.kills}${r.drowned ? `（うち溺れた ${r.drowned}）` : ''}${r.sunk ? ` ／ 沈めた船 ${r.sunk}` : ''} ／ 奇襲 ${r.ambushes}回 ／ ${r.time}秒 ／ 弾 −${r.ammoUsed}発</div>
      ${r.repaid ? `<div>借金を報酬から返した ${yen(r.repaid)}（残り ${yen(g.debt)}）</div>` : ''}
      ${r.recruits ? `<div>新兵の補充 ${r.recruits}人（${yen(r.recruitCost)}・練度が下がった）</div>` : ''}
      ${r.saved.length ? `<div>持ちこたえた：${r.saved.map(esc).join('、')}</div>` : ''}
      ${r.dead.length ? `<div style="color:var(--bad)">死んだ：${r.dead.map(esc).join('、')}</div>` : ''}
      ${lost ? `<button class="cb go" data-act="retry">${r.day}日目の始めからやり直す</button><button class="cb" data-act="reset">最初から</button>`
        : won ? `<div class="note">試作はここまで。名声 ${g.fame}</div><button class="cb go" data-act="reset">最初から</button>`
        : `<div class="note">壊れた物の修理は次の建築で（全部で ${yen(repairAllCost(g))}）。本部の体力は毎日満タンに戻ります</div>
      <button class="cb go" data-act="next">${r.day + 1}日目へ ▶</button>`}</div></div>`;
  }
  if (g.phase === 'build' && ui.modal === 'hire') h += hireHtml();
  if (g.phase === 'build' && ui.modal === 'lottery') h += lotteryHtml();
  if (g.phase === 'build' && ui.modal === 'dispatch') h += dispatchHtml();
  if (g.phase === 'build' && ui.modal === 'bank') h += bankHtml();
  // しまうボタンは地図の左下（上の帯は狭い画面だと右端が切れるため）
  if ((g.phase === 'build' || g.phase === 'raid') && !ui.folded && !ui.modal) h += `<button class="foldtab" data-act="fold">▼ メニューをしまう</button>`;
  if (g.phase === 'build' || g.phase === 'raid')
    h += `<div class="nav"><button class="tb" data-act="zoom" data-z="-1">−</button><button class="tb" data-act="zoom" data-z="0">全体</button><button class="tb" data-act="zoom" data-z="1">＋</button></div>`;
  over.innerHTML = h;
}

function morningHtml() {
  if (!g.morning.length) return '';
  return `<div class="morning">${g.morning.map((m) => `<div>${esc(m)}</div>`).join('')}</div>`;
}
function forecastHtml() {
  return morningHtml() + forecastCore();
}
function forecastCore() {
  const tomorrow = g.day + 1 <= g.lastDay ? (isRaidDay(g, g.day + 1) ? (isBigRaid(g.day + 1) ? '大襲撃' : '小襲撃あり') : '襲撃なし') : '—';
  if (!isRaidDay(g)) {
    const nd = nextRaidDay(g);
    return `今日は襲撃なし（収入 ${yen(dailyIncome(g.day + 1))} は明日の朝）<br>明日：<b>${tomorrow}</b>${nd ? `<br>次の襲撃 ${nd}日目` : ''}`;
  }
  const f = forecast(g);
  return `今夜の予報（${f.scouted ? '偵察済み' : '諜報：中'}）<br>${f.big ? '<b>大襲撃・隊長が来る</b>' : '小襲撃'} ／ 規模 <b>${f.size}</b> ／ <b>${f.lean}</b><br>敵 ${f.kinds.join('・')}／船 ${f.boats.join('・')}${f.fresh.length ? `<br><b>新しい敵：${f.fresh.join('・')}</b>` : ''}<br>明日：${tomorrow}`;
}
const fanText = (w: keyof typeof WEAPONS) => {
  const x = WEAPONS[w];
  return `扇 ${x.range}マス・${x.half * 2}°・振り±${x.swing}°`;
};
function hireHtml() {
  const cs = candidates(g);
  return `<div class="modal"><div class="box">
    <h2>部隊を雇う（${yen(HIRE_COST)}・隊長＋部下3人）</h2>
    <div class="note">隊長の武器で小隊の性格が決まる。持ち替えはできない</div>
    <div class="row">${cs
      .map(
        (c, i) => `<button class="cb cand" data-act="hireOne" data-i="${i}">
        <b>${esc(c.name)}隊</b> 等級${gradeOf(c.stats)}<br>${WEAPONS[c.weapon].name}<small>${fanText(c.weapon)}${c.weapon === 'grenade' ? '・1回の襲撃で6発' : ''}<br>射撃${rankOf(c.stats.shoot)} 体力${rankOf(c.stats.hp)} 機動${rankOf(c.stats.move)} 冷静${rankOf(c.stats.calm)}</small></button>`,
      )
      .join('')}</div>
    <button class="cb" data-act="closeModal">やめる</button></div></div>`;
}
const OUTCOME_TEXT = { safe: '無傷', minor: '部下1人けが', bad: '部下2人と隊長けが・報酬半分' };
function dispatchHtml() {
  const home = g.soldiers.filter((s) => s.state !== 'dead');
  const rows = g.offers
    .map((o, i) => {
      const m = MISSIONS[o.kind];
      const head = `<b>${m.name} ${'★'.repeat(o.star)}</b> 報酬 ${yen(o.reward)} ／ 必要な強さ ${STAR_NEED[o.star]}<small>${m.note}</small>`;
      if (o.squadId !== null) {
        const s = g.soldiers.find((x) => x.id === o.squadId);
        const p = s ? predict(strengthOf(s), o.need) : null;
        return `<div class="offer taken">${head}<div class="row"><span class="note">${s ? `${esc(s.name)}隊（強さ${strengthOf(s)}）→ ${OUTCOME_TEXT[p!.outcome]}` : ''}</span>
          <button class="cb" data-act="recall" data-i="${i}">取り消す</button></div></div>`;
      }
      const btns = home
        .map((s) => {
          const ok = canSend(g, s);
          const st = strengthOf(s);
          const p = predict(st, o.need);
          return `<button class="cb pick ${p.outcome}" data-act="send" data-i="${i}" data-id="${s.id}" ${ok ? '' : 'disabled'}>${esc(s.name)}隊 強さ${st}<small>${ok ? OUTCOME_TEXT[p.outcome] : isOut(g, s) ? awayText(s) : '出せない'}</small></button>`;
        })
        .join('');
      return `<div class="offer">${head}<div class="row">${btns}</div></div>`;
    })
    .join('');
  const raidNote = isRaidDay(g) ? '今夜は襲撃。出した部隊は守りにいない' : '今日は襲撃なし';
  return `<div class="modal"><div class="box wide">
    <h2>派遣（${g.day}日目の依頼）</h2>
    <div class="note">${g.offers.length ? `${raidNote}。強さ＝等級＋練度＋人数。けがは2日休み。今日の建築のあいだは取り消せる` : '大襲撃の日は依頼が来ない'}</div>
    ${rows}
    <button class="cb" data-act="closeModal">閉じる</button></div></div>`;
}
function bankHtml() {
  const lim = debtLimit(g);
  return `<div class="modal"><div class="box">
    <h2>借金（今 ${yen(g.debt)} ／ 限度 ${yen(lim)}）</h2>
    <div class="note">利子は毎朝1%。大襲撃の報酬から自動で返す。限度は本部レベルで上がる。限度を超えた状態が${DEBT_OVER_DAYS}日続くと負け${g.overDays ? `（いま${g.overDays}日目）` : ''}</div>
    <div class="row">
      <button class="cb" data-act="borrow" ${canBorrow(g) ? '' : 'disabled'}>${yen(DEBT_STEP)} 借りる</button>
      <button class="cb" data-act="repay" ${canRepay(g) ? '' : 'disabled'}>${yen(Math.min(DEBT_STEP, g.debt || DEBT_STEP))} 返す</button>
    </div>
    <button class="cb" data-act="closeModal">閉じる</button></div></div>`;
}
function lotteryHtml() {
  const o = lotteryOdds(0);
  const max = lotteryMax(g);
  const amounts = [...new Set([Math.floor(max / 3), Math.floor((max * 2) / 3), max])].filter((v) => v > 0);
  return `<div class="modal"><div class="box">
    <h2>くじ（1日1回・手持ちの${LOTTERY_SHARE * 100}%まで）</h2>
    <div class="note">外れ ${Math.round((1 - o.p2 - o.p10) * 100)}% ／ 2倍 ${Math.round(o.p2 * 100)}% ／ 10倍 ${Math.round(o.p10 * 100)}%（平均すると賭けた額の ${lotteryEV(0).toFixed(2)} 倍。運を上げると当たりやすくなる）</div>
    <div class="row">${amounts.map((v) => `<button class="cb" data-act="bet" data-v="${v}">${yen(v)} 賭ける</button>`).join('')}</div>
    <button class="cb" data-act="closeModal">やめる</button></div></div>`;
}

function popHtml(x: number, y: number) {
  const st = at(g, x, y);
  if (!st) return '';
  const uc = upgradeCost(st);
  const rc = repairCost(st);
  const next = st.kind === 'wall' && uc !== null ? `→${['土のう', '木の柵', 'コンクリート', '鉄板'][st.lv]}` : '';
  const info =
    st.kind === 'cannon'
      ? `体力 ${Math.round(st.hp)}/${maxHpOf(st)} ・射程 ${cannonRange(st.lv).toFixed(1)}マス・海の上の船だけを撃って沈める（1発で弾3）・部隊を置くと撃つ`
      : st.kind === 'spike' ? '通る敵を遅くして傷を与える' : st.kind === 'light' ? `体力 ${Math.round(st.hp)}/${maxHpOf(st)} ・まわり${lightSight(st.lv)}マスを照らして見えるようにする` : `体力 ${Math.round(st.hp)}/${maxHpOf(st)}${st.kind === 'tower' ? ` ・射程 ${towerRange(st.lv).toFixed(1)}マス・部隊を置くと登って撃つ` : st.kind === 'perch' ? ` ・部隊を置くと高い所から撃つ（射程＋${HIGH_BONUS}マス・切り合いにならない）` : ''}`;
  // 選んだマスを隠さないよう、マスが上半分なら下に、下半分なら上に出す
  const p = toScreen(x + 0.5, y + 0.5);
  const w = Math.min(300, field.clientWidth - 8);
  const left = Math.max(4, Math.min(field.clientWidth - w - 4, p.x - w / 2));
  const vpos = p.y < view.h / 2 ? 'bottom:4px' : 'top:4px';
  return `<div class="pop" style="left:${left}px;${vpos};width:${w}px">
    <div class="t">${structName(st)}${st.kind === 'spike' ? '' : ` Lv${st.lv}`} <button class="tb" data-act="closepop" style="float:right;min-height:1.6em">✕</button></div>
    <div class="note">${info}</div>
    <div class="row">
      <button class="cb" data-act="up" ${uc === null || g.money < uc || needsRepair(st) ? 'disabled' : ''}>強化${next}<small>${uc === null ? '最大' : needsRepair(st) ? '先に直す' : yen(uc)}</small></button>
      ${st.kind === 'spike' ? '' : `<button class="cb" data-act="fix" ${rc === 0 || g.money < rc ? 'disabled' : ''}>直す<small>${yen(rc)}</small></button>`}
      <button class="cb" data-act="stowOne">しまう<small>無料</small></button>
      <button class="cb" data-act="sell">売る<small>+${yen(sellValue(st))}</small></button>
    </div></div>`;
}

function renderUI() {
  renderTop();
  renderCtrl();
  renderOver();
}

/* ───────── ボタンの操作 ───────── */
/** 届く前でもボタンの見た目を先に変える */
const pending: { fallback?: boolean; guns?: boolean } = {};

let resetArmed = 0;
app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.act!;
  switch (act) {
    case 'pause':
      ui.paused = !ui.paused;
      break;
    case 'speed':
      ui.speed = ui.speed === 1 ? 2 : 1;
      break;
    case 'log':
      ui.log = !ui.log;
      if (ui.log) ui.paused = true;
      break;
    case 'item':
      ui.item = ui.item === el.dataset.k ? null : (el.dataset.k as StructKind | 'sell' | 'stow');
      ui.pop = null;
      ui.sel = null;
      break;
    case 'sel': {
      const id = Number(el.dataset.id);
      ui.sel = ui.sel === id ? null : id;
      if (ui.sel !== null) {
        ui.item = null;
        ui.pop = null;
      }
      break;
    }
    case 'hire':
      ui.modal = 'hire';
      break;
    case 'hireOne': {
      const s = hire(g, Number(el.dataset.i));
      if (s) say(`${s.name}隊（${WEAPONS[s.weapon].name}）を雇いました。本部のそばに立っています`);
      ui.modal = null;
      break;
    }
    case 'lottery':
      ui.modal = 'lottery';
      break;
    case 'bet': {
      const r = lottery(g, Number(el.dataset.v));
      if (r) say(r.mult ? `当たり！ ${r.mult}倍で ${yen(r.win)}` : `外れ（−${yen(r.bet)}）`);
      ui.modal = null;
      break;
    }
    case 'closeModal':
      ui.modal = null;
      break;
    case 'fold':
      ui.folded = !ui.folded;
      try {
        localStorage.setItem('offshore-td-folded', ui.folded ? '1' : '0');
      } catch {
        /* 覚えられなくても続ける */
      }
      break;
    case 'dispatch':
      ui.modal = 'dispatch';
      ui.pop = null;
      break;
    case 'bank':
      ui.modal = 'bank';
      ui.pop = null;
      break;
    case 'send':
      if (dispatch(g, Number(el.dataset.i), Number(el.dataset.id))) ui.sel = null;
      break;
    case 'recall':
      recall(g, Number(el.dataset.i));
      break;
    case 'borrow':
      borrow(g);
      break;
    case 'repay':
      repay(g);
      break;
    case 'stowAll': {
      const n = stowAll(g);
      fixPosts(g);
      say(n ? `${n}個を手持ちに戻した。置き直すときお金はかかりません` : 'しまう物がありません');
      ui.pop = null;
      break;
    }
    case 'stowOne':
      if (ui.pop) stow(g, ui.pop.x, ui.pop.y);
      ui.pop = null;
      break;
    case 'raiseHq':
      if (raiseHq(g)) {
        say(`本部をLv${g.hqLv}に上げた。要塞が${baseRange(g).size}×${baseRange(g).size}に広がった`);
        fitAll();
      }
      break;
    case 'rest':
      ui.pop = null;
      ui.sel = null;
      ui.item = null;
      if (nextDay(g) && g.phase === 'build') {
        markDayStart(g);
        if (g.phase === 'build') say(`${g.day}日目。収入 ${yen(dailyIncome(g.day))}`);
      }
      break;
    case 'retry':
      if (retryDay()) {
        ui.pop = null;
        ui.sel = null;
        say(`${g.day}日目の始めに戻した`);
        fitAll();
      } else say('やり直せるデータがありません');
      break;
    case 'ammo':
      buyAmmo(g);
      break;
    case 'repairAll': {
      const r = repairAll(g);
      say(r.left ? `${r.fixed}個直した（${yen(r.spent)}）。お金が足りず${r.left}個残っている` : `${r.fixed}個直した（${yen(r.spent)}）`);
      break;
    }
      break;
    case 'raid':
      ui.modal = null;
      ui.pop = null;
      ui.sel = null;
      ui.log = false;
      ui.paused = false;
      delete pending.fallback;
      delete pending.guns;
      startRaid(g);
      break;
    case 'next':
      nextDay(g);
      ui.item = null;
      save();
      if (g.phase === 'build') markDayStart(g);
      break;
    case 'reset': {
      if (g.phase === 'build') {
        const now = Date.now();
        if (now - resetArmed > 2500) {
          resetArmed = now;
          el.textContent = 'もう一度押すと最初から';
          return;
        }
      }
      g = newGame(Math.floor(Math.random() * 100000) + 1);
      ui.pop = null;
      ui.sel = null;
      ui.modal = null;
      save();
      markDayStart(g);
      fitAll();
      break;
    }
    case 'up':
      if (ui.pop) upgrade(g, ui.pop.x, ui.pop.y);
      break;
    case 'fix':
      if (ui.pop) repair(g, ui.pop.x, ui.pop.y);
      break;
    case 'sell':
      if (ui.pop) sell(g, ui.pop.x, ui.pop.y);
      ui.pop = null;
      break;
    case 'closepop':
      ui.pop = null;
      break;
    case 'fallback': {
      const want = !(pending.fallback ?? g.raid!.fallback);
      issue(g, { type: 'fallback', on: want });
      pending.fallback = want;
      break;
    }
    case 'resupply': {
      if (ui.sel) issue(g, { type: 'resupply', soldierId: ui.sel });
      break;
    }
    case 'guns': {
      const want = !(pending.guns ?? g.raid!.gunsOn);
      issue(g, { type: 'guns', on: want });
      pending.guns = want;
      break;
    }
    case 'look': {
      const r = g.reports[Number(el.dataset.i)];
      if (r?.at) lookAt(r.at.x, r.at.y);
      if (ui.log && el.classList.contains('msg')) ui.log = false;
      break;
    }
    case 'zoom': {
      const z = Number(el.dataset.z);
      if (z === 0) fitAll();
      else zoomBy(z > 0 ? 1.3 : 1 / 1.3, view.w / 2, view.h / 2);
      break;
    }
  }
  if (g.phase === 'build') save();
  renderUI();
});

/* ───────── 斜めの座標 ───────── */
const view = { w: 0, h: 0, tw: 36 };
/** 画面の真ん中にくるマス目の位置 */
const cam = { x: CENTER, y: CENTER };
let camTarget: { x: number; y: number } | null = null;
let fitTw = 36;

function toScreen(x: number, y: number, z = 0) {
  const th = view.tw / 2;
  return {
    x: view.w / 2 + (x - y - (cam.x - cam.y)) * (view.tw / 2),
    y: view.h / 2 + (x + y - (cam.x + cam.y)) * (th / 2) - z,
  };
}
function toGrid(px: number, py: number) {
  const th = view.tw / 2;
  const a = (px - view.w / 2) / (view.tw / 2) + (cam.x - cam.y);
  const b = (py - view.h / 2) / (th / 2) + (cam.x + cam.y);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}
function clampCam() {
  const { lo, hi } = baseRange(g);
  cam.x = Math.max(lo - 2, Math.min(hi + 2, cam.x));
  cam.y = Math.max(lo - 2, Math.min(hi + 2, cam.y));
}
function fitAll() {
  // 拠点全体（と少しの海）が収まる大きさ
  const n = baseRange(g).size;
  fitTw = Math.min((view.w * 0.92) / (n + 2), (view.h * 0.92 * 2) / (n + 2));
  view.tw = fitTw;
  cam.x = CENTER;
  cam.y = CENTER;
  camTarget = null;
}
function zoomBy(k: number, px: number, py: number) {
  const before = toGrid(px, py);
  view.tw = Math.max(fitTw * 0.8, Math.min(Math.max(fitTw * 6, 110), view.tw * k));
  const after = toGrid(px, py);
  cam.x += before.x - after.x;
  cam.y += before.y - after.y;
  clampCam();
}
function lookAt(x: number, y: number) {
  camTarget = { x, y };
  if (view.tw < fitTw * 1.4) view.tw = fitTw * 1.4;
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = field.clientWidth;
  const h = field.clientHeight;
  if (!w || !h) return;
  const first = view.w === 0;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ratio = view.tw / (fitTw || 1);
  view.w = w;
  view.h = h;
  const prevCam = { ...cam };
  fitAll();
  if (!first) {
    view.tw = fitTw * ratio;
    cam.x = prevCam.x;
    cam.y = prevCam.y;
  }
}
new ResizeObserver(() => resize()).observe(field);

/* ───────── 地図の操作（タップ・なぞる・動かす・つまむ） ───────── */
const pointers = new Map<number, { x: number; y: number }>();
/**
 * 1本指：すぐ動かせば画面を動かす。押したまま少し待ってから動かすと、土のうをなぞって置く（土のうを選んでいるときだけ）
 * 2本指：拡大・縮小と移動。2本目の指が来たら、その操作で置いた土のうは取り消す
 */
type Gesture = {
  kind: 'pan' | 'paint' | 'pinch' | 'none';
  x0: number;
  y0: number;
  cam0: { x: number; y: number };
  d0: number;
  tw0: number;
  moved: boolean;
  placed: { x: number; y: number; paid: number }[];
  sold: { x: number; y: number; st: Struct; value: number }[];
  hold: number;
};
let gesture: Gesture | null = null;
let suppressClickUntil = 0;
let lastPaint = '';
const HOLD_MS = 280;

const rel = (ev: PointerEvent | MouseEvent) => {
  const r = cv.getBoundingClientRect();
  return { x: ev.clientX - r.left, y: ev.clientY - r.top };
};
const cellAt = (px: number, py: number) => {
  const p = toGrid(px, py);
  const x = Math.floor(p.x);
  const y = Math.floor(p.y);
  return inBase(g, x, y) ? { x, y } : null;
};

function paintAt(px: number, py: number) {
  const c = ui.item === 'sell' || ui.item === 'stow' ? (structHit(px, py) ?? cellAt(px, py)) : cellAt(px, py);
  if (!c || !gesture) return;
  const k = `${c.x},${c.y}`;
  if (k === lastPaint) return;
  lastPaint = k;
  if (ui.item === 'sell' || ui.item === 'stow') {
    const st = at(g, c.x, c.y);
    if (st) {
      const value = ui.item === 'sell' ? sellValue(st) : 0;
      if (ui.item === 'sell') sell(g, c.x, c.y);
      else stow(g, c.x, c.y);
      gesture.sold.push({ ...c, st, value });
      save();
      renderCtrl();
      renderTop();
    }
    return;
  }
  const m0 = g.money;
  if (place(g, c.x, c.y, 'wall')) {
    gesture.placed.push({ ...c, paid: m0 - g.money });
    save();
    renderCtrl();
    renderTop();
  }
}
/** なぞって置いた土のうを取り消す（払ったお金は全部戻す） */
function undoPaint(gs: Gesture) {
  for (const c of gs.placed) {
    const st = at(g, c.x, c.y);
    if (st && st.kind === 'wall') {
      g.grid[c.y * W + c.x] = null;
      // 買った分はお金を戻し、手持ちから置いた分は手持ちに戻す
      if (c.paid) g.money += c.paid;
      else g.stock.push(st);
    }
  }
  gs.placed = [];
  // なぞって売った・しまった物は元に戻す
  for (const o of gs.sold) {
    if (!at(g, o.x, o.y)) {
      g.grid[o.y * W + o.x] = o.st;
      g.money -= o.value;
      const i = g.stock.indexOf(o.st);
      if (i >= 0) g.stock.splice(i, 1);
    }
  }
  gs.sold = [];
  save();
  renderUI();
}

cv.addEventListener('pointerdown', (ev) => {
  const p = rel(ev);
  pointers.set(ev.pointerId, p);
  camTarget = null;
  if (pointers.size >= 2) {
    if (gesture) {
      clearTimeout(gesture.hold);
      if (gesture.placed.length || gesture.sold.length) undoPaint(gesture);
    }
    const [a, b] = [...pointers.values()];
    gesture = { kind: 'pinch', x0: (a.x + b.x) / 2, y0: (a.y + b.y) / 2, cam0: { ...cam }, d0: Math.hypot(a.x - b.x, a.y - b.y), tw0: view.tw, moved: true, placed: [], sold: [], hold: 0 };
    return;
  }
  const gs: Gesture = { kind: 'none', x0: p.x, y0: p.y, cam0: { ...cam }, d0: 0, tw0: view.tw, moved: false, placed: [], sold: [], hold: 0 };
  lastPaint = '';
  if (g.phase === 'build' && (ui.item === 'wall' || ui.item === 'sell' || ui.item === 'stow') && !ui.sel) {
    gs.hold = window.setTimeout(() => {
      if (gesture !== gs || gs.kind !== 'none' || gs.moved) return;
      gs.kind = 'paint';
      say(ui.item === 'sell' ? 'そのまま指を動かすと続けて売れます' : ui.item === 'stow' ? 'そのまま指を動かすと続けてしまえます' : 'そのまま指を動かすと土のうを続けて置けます');
      paintAt(gs.x0, gs.y0);
      renderOver();
    }, HOLD_MS);
  }
  gesture = gs;
});
cv.addEventListener('pointermove', (ev) => {
  if (!pointers.has(ev.pointerId) || !gesture) return;
  const p = rel(ev);
  pointers.set(ev.pointerId, p);
  if (gesture.kind === 'pinch') {
    if (pointers.size < 2) return;
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    // つまんで拡大縮小、2本指を動かして移動
    view.tw = gesture.tw0;
    cam.x = gesture.cam0.x;
    cam.y = gesture.cam0.y;
    zoomBy(d / (gesture.d0 || 1), gesture.x0, gesture.y0);
    panBy(mid.x - gesture.x0, mid.y - gesture.y0);
    return;
  }
  if (gesture.kind === 'paint') {
    gesture.moved = true;
    paintAt(p.x, p.y);
    return;
  }
  const dx = p.x - gesture.x0;
  const dy = p.y - gesture.y0;
  if (gesture.kind === 'none' && Math.hypot(dx, dy) > 10) {
    clearTimeout(gesture.hold);
    gesture.moved = true;
    gesture.kind = 'pan';
    gesture.x0 = p.x;
    gesture.y0 = p.y;
    gesture.cam0 = { ...cam };
    if (ui.pop) {
      ui.pop = null;
      renderOver();
    }
  }
  if (gesture.kind === 'pan') {
    cam.x = gesture.cam0.x;
    cam.y = gesture.cam0.y;
    panBy(p.x - gesture.x0, p.y - gesture.y0);
  }
});
function panBy(dx: number, dy: number) {
  // 画面のずれをマス目のずれに直す
  const a = toGrid(view.w / 2 - dx, view.h / 2 - dy);
  cam.x = a.x;
  cam.y = a.y;
  clampCam();
}
const endPointer = (ev: PointerEvent) => {
  pointers.delete(ev.pointerId);
  if (!gesture) return;
  clearTimeout(gesture.hold);
  // なぞって置いたとき・動かしたときは、そのあとの click（タップ）を無視する
  if (gesture.moved || gesture.kind === 'paint' || gesture.kind === 'pinch') suppressClickUntil = performance.now() + 350;
  if (pointers.size === 0) gesture = null;
  else if (gesture.kind === 'pinch') gesture = null;
};
cv.addEventListener('pointerup', endPointer);
cv.addEventListener('pointercancel', endPointer);
cv.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    const p = rel(ev);
    if (ev.ctrlKey || Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) zoomBy(ev.deltaY < 0 ? 1.12 : 1 / 1.12, p.x, p.y);
    else panBy(-ev.deltaX, 0);
  },
  { passive: false },
);
// タップは click で受ける（iPhone の Safari でも確実に届くため）
cv.addEventListener('click', (ev) => {
  if (performance.now() < suppressClickUntil) return;
  const p = rel(ev);
  tapMap(p.x, p.y);
});

function soldierNear(px: number, py: number) {
  let best: Soldier | null = null;
  let bd = view.tw * 0.6;
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const sp = toScreen(s.x, s.y, soldierLift(s));
    const d = Math.hypot(sp.x - px, sp.y - view.tw * 0.25 - py);
    if (d < bd) ((bd = d), (best = s));
  }
  return best;
}

/** 置いた物の高さ（絵の上の端まで） */
function structHeight(st: Struct) {
  const u = unit();
  if (st.kind === 'wall') return st.hp <= 0 ? 3 * u : (4 + 1.5 * st.lv) * u;
  if (st.kind === 'tower') return st.hp <= 0 ? 8 * u : towerH() + 6 * u;
  return 7 * u;
}
function inPoly(px: number, py: number, pts: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
/** 画面のその点に描かれている置いた物（手前の物を優先）。絵のどこをタップしても選べるように */
function structHit(px: number, py: number) {
  let best: { x: number; y: number } | null = null;
  let bestD = -1;
  const { lo, hi } = baseRange(g);
  for (let y = lo; y < hi; y++)
    for (let x = lo; x < hi; x++) {
      const st = at(g, x, y);
      if (!st) continue;
      const h = structHeight(st);
      const a = toScreen(x, y, h);
      const b = toScreen(x + 1, y);
      const bt = toScreen(x + 1, y, h);
      const c = toScreen(x + 1, y + 1);
      const d = toScreen(x, y + 1);
      const dt = toScreen(x, y + 1, h);
      if (inPoly(px, py, [a, bt, b, c, d, dt]) && x + y > bestD) {
        bestD = x + y;
        best = { x, y };
      }
    }
  return best;
}

function tapMap(px: number, py: number) {
  const hitStruct = structHit(px, py);
  const ground = cellAt(px, py);
  // 置いた物の絵に触れていればその物、そうでなければ地面のマス
  const c = hitStruct ?? ground;
  if (g.phase === 'raid') {
    const s = g.soldiers.find((o) => o.id === ui.sel);
    if (s && c) {
      if (canStand(g, c.x, c.y) && s.state === 'ok') {
        issue(g, { type: 'move', soldierId: s.id, x: c.x, y: c.y });
        ui.sel = null;
      } else say('そこには立てません');
    } else {
      const t = soldierNear(px, py);
      if (t) ui.sel = t.id;
    }
    renderUI();
    return;
  }
  if (g.phase !== 'build') return;
  const s = g.soldiers.find((o) => o.id === ui.sel);
  if (s) {
    if (c && setPost(g, s.id, c.x, c.y)) {
      ui.sel = null;
      save();
    } else say(c && isHq(c.x, c.y) ? '本部の上には立てません' : c ? '土のうの上には立てません（崩れていても。塔なら登れます）' : '拠点の上をタップしてください');
    renderUI();
    return;
  }
  if (!c) {
    ui.pop = null;
    say('拠点の上をタップしてください');
    renderUI();
    return;
  }
  const st = at(g, c.x, c.y);
  const tapped = soldierNear(px, py);
  // 何も選んでいないときは、兵士のタップを置いた物より優先する
  if (tapped && !ui.item) {
    ui.sel = tapped.id;
    renderUI();
    return;
  }
  if (ui.item === 'sell' || ui.item === 'stow') {
    if (st) {
      if (ui.item === 'sell') {
        const v = sellValue(st);
        sell(g, c.x, c.y);
        say(`${structName(st)}を売った（+${yen(v)}）`);
      } else {
        stow(g, c.x, c.y);
        say(`${structName(st)}を手持ちに戻した（置き直すときは無料）`);
      }
      ui.pop = null;
      save();
    } else say(ui.item === 'sell' ? '売る物をタップしてください' : 'しまう物をタップしてください');
    renderUI();
    return;
  }
  if (ui.item && !st) {
    const kind = ui.item;
    const why = whyNot(g, c.x, c.y, kind);
    if (!why) {
      const fromStock = stockOf(g, kind).length > 0;
      place(g, c.x, c.y, kind);
      if ((kind === 'tower' || kind === 'perch' || kind === 'cannon') && !g.soldiers.some((o) => o.state !== 'dead' && o.post.x === c.x && o.post.y === c.y))
        say(`${ITEMS[kind].name}は部隊がいないと撃ちません。部隊をタップ → ${ITEMS[kind].name}をタップで登らせる`);
      else if (fromStock) say('手持ちから置いた（無料）');
      ui.pop = null;
      save();
    } else say(why);
  } else if (st) ui.pop = { x: c.x, y: c.y };
  else {
    ui.pop = null;
    say('下で置く物を選ぶか、部隊をタップしてください');
  }
  renderUI();
}

/* ───────── 描画 ───────── */
const WALL_TOP = ['#b8a070', '#a07a4a', '#b4b8bc', '#8a96a4'];
const WALL_SIDE = ['#8a7448', '#6e5230', '#8a8e94', '#5e6a78'];
const unit = () => view.tw / 38;

function diamond(x: number, y: number, fill: string | null, stroke?: string) {
  const a = toScreen(x, y);
  const b = toScreen(x + 1, y);
  const c = toScreen(x + 1, y + 1);
  const d = toScreen(x, y + 1);
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
/** 直方体：(x,y) から w×d マス、高さ hz px */
function box(x: number, y: number, w: number, d: number, hz: number, top: string, left: string, right: string, base = 0) {
  const a = toScreen(x, y, base);
  const b = toScreen(x + w, y, base);
  const c = toScreen(x + w, y + d, base);
  const dd = toScreen(x, y + d, base);
  ctx.fillStyle = left;
  ctx.beginPath();
  ctx.moveTo(dd.x, dd.y);
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(c.x, c.y - hz);
  ctx.lineTo(dd.x, dd.y - hz);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = right;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineTo(b.x, b.y - hz);
  ctx.lineTo(c.x, c.y - hz);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = top;
  ctx.beginPath();
  ctx.moveTo(a.x, a.y - hz);
  ctx.lineTo(b.x, b.y - hz);
  ctx.lineTo(c.x, c.y - hz);
  ctx.lineTo(dd.x, dd.y - hz);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
}
/** 体力のバーは建物に隠れないよう、ためておいて最後に描く */
const barQueue: (() => void)[] = [];
function bar(cx: number, cy: number, w: number, r: number, color: string) {
  barQueue.push(() => drawBar(cx, cy, w, r, color));
}
function drawBar(cx: number, cy: number, w: number, r: number, color: string) {
  ctx.fillStyle = '#2a3b48';
  ctx.fillRect(cx - w / 2, cy, w, 3);
  ctx.fillStyle = color;
  ctx.fillRect(cx - w / 2, cy, w * Math.max(0, Math.min(1, r)), 3);
}
const towerH = () => 16 * unit();
/** 本部の高さ（マスにくらべて低く） */
const HQ_H = 18;
const perchH = () => 10 * unit();
const liftOf = (st: Struct | null | undefined) =>
  !st || st.hp <= 0 ? 0 : st.kind === 'tower' ? towerH() : st.kind === 'perch' ? perchH() : st.kind === 'cannon' ? 6 * unit() : 0;
/** 扇・円を描く（マス目の座標で点を取り、斜めの画面に直す。マスに沿わない滑らかな形） */
function conePath(c: CanvasRenderingContext2D, x: number, y: number, r: number, face: number, half: number) {
  const n = 28;
  c.beginPath();
  if (half >= Math.PI - 0.01) {
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const p = toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r);
      if (i) c.lineTo(p.x, p.y);
      else c.moveTo(p.x, p.y);
    }
  } else {
    const p0 = toScreen(x, y);
    c.moveTo(p0.x, p0.y);
    for (let i = 0; i <= n; i++) {
      const a = face - half + (i / n) * half * 2;
      const p = toScreen(x + Math.cos(a) * r, y + Math.sin(a) * r);
      c.lineTo(p.x, p.y);
    }
  }
  c.closePath();
  c.fill();
}
/** 視界（襲撃中）と射界（建築中）を描くための重ね板 */
const layer = document.createElement('canvas');
const lctx = layer.getContext('2d')!;
function fitLayer() {
  if (layer.width !== cv.width || layer.height !== cv.height) {
    layer.width = cv.width;
    layer.height = cv.height;
  }
  lctx.setTransform(cv.width / view.w, 0, 0, cv.height / view.h, 0, 0);
  lctx.globalCompositeOperation = 'source-over';
  lctx.clearRect(0, 0, view.w, view.h);
}
/** 味方の見える範囲を、塗った板に穴をあける形で描く（raid）／撃てる範囲を塗る（build） */
function drawSight(build: boolean) {
  fitLayer();
  if (!build) {
    lctx.fillStyle = 'rgba(8,12,24,.5)';
    lctx.fillRect(0, 0, view.w, view.h);
    lctx.globalCompositeOperation = 'destination-out';
  }
  lctx.fillStyle = build ? 'rgba(79,209,197,1)' : '#000';
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    // 建築中は持ち場から外を向いたとき
    const v = build ? { ...s, x: s.post.x + 0.5, y: s.post.y + 0.5, face: outward(s.post) } : s;
    const c = coneOf(g, v);
    conePath(lctx, v.x, v.y, c.r, c.face, c.half);
    if (!build) conePath(lctx, v.x, v.y, NEAR_SIGHT, 0, Math.PI);
  }
  if (!build)
    forBaseCells((x, y) => {
      const st = at(g, x, y);
      if (st && st.kind === 'light' && st.hp > 0) conePath(lctx, x + 0.5, y + 0.5, lightSight(st.lv), 0, Math.PI);
    });
  lctx.globalCompositeOperation = 'source-over';
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = build ? 0.14 : 1;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
}
function forBaseCells(f: (x: number, y: number) => void) {
  const { lo, hi } = baseRange(g);
  for (let y = lo; y < hi; y++) for (let x = lo; x < hi; x++) f(x, y);
}
/** 建築中：持ち場から撃てるマス（射程の外の土のうに印を付けるため） */
function fireCells() {
  const out = new Uint8Array(W * W);
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const v = { ...s, x: s.post.x + 0.5, y: s.post.y + 0.5, face: outward(s.post) };
    forBaseCells((x, y) => {
      if (inCone(g, v, x + 0.5, y + 0.5)) out[y * W + x] = 1;
    });
  }
  return out;
}
const ghosts = new Map<number, { x: number; y: number; t: number }>();
const GHOST_TIME = 3;
function soldierLift(s: Soldier) {
  if (g.phase === 'raid') return liftOf(onHigh(g, s));
  return liftOf(at(g, s.post.x, s.post.y));
}
function person(x: number, y: number, lift: number, color: string, edge: string, k = 1, thick = 1) {
  const u = unit();
  const p = toScreen(x, y, lift);
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, 5 * u * k, 2.5 * u * k, 0, 0, 7);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(p.x - 3 * u * k, p.y - 11 * u * k, 6 * u * k, 11 * u * k);
  ctx.strokeStyle = edge;
  ctx.lineWidth = thick;
  ctx.strokeRect(p.x - 3 * u * k, p.y - 11 * u * k, 6 * u * k, 11 * u * k);
  return p;
}

function drawStruct(x: number, y: number, st: Struct) {
  const u = unit();
  if (st.kind === 'wall') {
    if (st.hp <= 0) {
      box(x + 0.15, y + 0.15, 0.7, 0.7, 3 * u, '#6a5a40', '#4a3a28', '#5a4a30');
      return;
    }
    const low = st.hp < maxHpOf(st) * 0.3;
    const hz = (4 + 1.5 * st.lv) * u;
    box(x + 0.06, y + 0.06, 0.88, 0.88, hz, low ? '#b07050' : WALL_TOP[st.lv - 1], low ? '#7a4030' : WALL_SIDE[st.lv - 1], low ? '#94583c' : WALL_SIDE[st.lv - 1]);
    if (st.hp < maxHpOf(st)) {
      const p = toScreen(x + 0.5, y + 0.5, hz + 6 * u);
      bar(p.x, p.y, 14 * u, st.hp / maxHpOf(st), low ? '#e2553f' : '#e8a04a');
    }
  } else if (st.kind === 'spike') {
    const p = toScreen(x + 0.5, y + 0.5);
    ctx.fillStyle = '#c9ced6';
    for (let k = -1; k <= 1; k++) {
      ctx.beginPath();
      ctx.moveTo(p.x + (k * 8 - 4) * u, p.y + 3 * u);
      ctx.lineTo(p.x + k * 8 * u, p.y - (5 + st.lv) * u);
      ctx.lineTo(p.x + (k * 8 + 4) * u, p.y + 3 * u);
      ctx.fill();
    }
  } else if (st.kind === 'light') {
    // 索敵塔：細い柱の上にライト
    const broken = st.hp <= 0;
    if (broken) {
      box(x + 0.35, y + 0.35, 0.3, 0.3, 3 * u, '#5a5a5a', '#3a3a3a', '#4a4a4a');
      return;
    }
    const h = 20 * u;
    box(x + 0.42, y + 0.42, 0.16, 0.16, h, '#9aa0a8', '#5a6068', '#6a7078');
    box(x + 0.3, y + 0.3, 0.4, 0.4, 4 * u, '#ffe9a0', '#a89050', '#c8a860', h);
    const p = toScreen(x + 0.5, y + 0.5, h + 4 * u);
    if (g.phase === 'raid') {
      ctx.fillStyle = 'rgba(255,233,160,.25)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, 9 * u, 0, 7);
      ctx.fill();
    }
    if (st.hp < maxHpOf(st)) bar(p.x, p.y - 8 * u, 16 * u, st.hp / maxHpOf(st), '#e8a04a');
  } else if (st.kind === 'perch') {
    // 見張り台：木の脚の上に板
    const broken = st.hp <= 0;
    if (broken) {
      box(x + 0.2, y + 0.2, 0.6, 0.6, 3 * u, '#5a4a36', '#3a2e22', '#4a3c2c');
      return;
    }
    for (const [lx, ly] of [
      [0.2, 0.2],
      [0.72, 0.2],
      [0.2, 0.72],
      [0.72, 0.72],
    ])
      box(x + lx, y + ly, 0.08, 0.08, perchH(), '#8a6a44', '#5a4228', '#6a5032');
    box(x + 0.14, y + 0.14, 0.72, 0.72, 3 * u, '#b08a5a', '#6a5032', '#7a5c3a', perchH() - 3 * u);
    const p = toScreen(x + 0.5, y + 0.5, perchH());
    if (st.hp < maxHpOf(st)) bar(p.x, p.y - 14 * u, 16 * u, st.hp / maxHpOf(st), '#e8a04a');
  } else if (st.kind === 'cannon') {
    // 大砲：低い台の上に太い砲身
    const broken = st.hp <= 0;
    box(x + 0.1, y + 0.1, 0.8, 0.8, broken ? 3 * u : 6 * u, broken ? '#4a4a4a' : '#5a6a5a', '#334033', '#3e4c3e');
    if (broken) return;
    const p = toScreen(x + 0.5, y + 0.5, 6 * u);
    ctx.fillStyle = '#2a2e2a';
    ctx.beginPath();
    ctx.arc(p.x, p.y - 4 * u, 6 * u, 0, 7);
    ctx.fill();
    ctx.fillRect(p.x, p.y - 7 * u, 14 * u, 5 * u);
    ctx.fillStyle = '#e8a04a';
    ctx.font = `${Math.max(9, 10 * u)}px DotGothic16, monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(String(st.lv), p.x, p.y + 10 * u);
    if (st.hp < maxHpOf(st)) bar(p.x, p.y - 16 * u, 16 * u, st.hp / maxHpOf(st), '#e8a04a');
    const manned = g.soldiers.some((s) => s.state !== 'dead' && (g.phase === 'raid' ? onHigh(g, s) === st : s.post.x === x && s.post.y === y));
    if (!manned)
      barQueue.push(() => {
        ctx.font = `${Math.max(9, 10 * u)}px DotGothic16, monospace`;
        ctx.textAlign = 'center';
        const w = ctx.measureText('無人').width + 6;
        ctx.fillStyle = 'rgba(90,26,20,.9)';
        ctx.fillRect(p.x - w / 2, p.y - 28 * u, w, 13 * u);
        ctx.fillStyle = '#ffd0c8';
        ctx.fillText('無人', p.x, p.y - 18 * u);
      });
  } else {
    const broken = st.hp <= 0;
    box(x + 0.12, y + 0.12, 0.76, 0.76, broken ? 8 * u : towerH(), broken ? '#4a4a4a' : '#6a7a88', '#3c4a56', '#4c5a66');
    if (!broken) {
      const p = toScreen(x + 0.5, y + 0.5, towerH());
      ctx.fillStyle = '#9fb0bf';
      ctx.fillRect(p.x - 2 * u, p.y - 4 * u, 13 * u, 3 * u);
      ctx.fillStyle = '#e8a04a';
      ctx.font = `${Math.max(9, 10 * u)}px DotGothic16, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText(String(st.lv), p.x, p.y + 10 * u);
      if (st.hp < maxHpOf(st)) bar(p.x, p.y - 12 * u, 16 * u, st.hp / maxHpOf(st), '#e8a04a');
      // 兵士がいない塔は撃たないので「無人」と出す
      const manned = g.soldiers.some((s) =>
        s.state !== 'dead' && (g.phase === 'raid' ? onTower(g, s) === st : s.post.x === x && s.post.y === y),
      );
      if (!manned) {
        barQueue.push(() => {
          ctx.font = `${Math.max(9, 10 * u)}px DotGothic16, monospace`;
          ctx.textAlign = 'center';
          const w = ctx.measureText('無人').width + 6;
          ctx.fillStyle = 'rgba(90,26,20,.9)';
          ctx.fillRect(p.x - w / 2, p.y - 26 * u, w, 13 * u);
          ctx.fillStyle = '#ffd0c8';
          ctx.fillText('無人', p.x, p.y - 16 * u);
        });
      }
    }
  }
}

let waveT = 0;
function draw(now: number) {
  const { w, h } = view;
  if (!w) return;
  const u = unit();
  // 海
  ctx.fillStyle = '#103e5c';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(111,195,232,.3)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 46; i++) {
    const x = ((i * 97 + waveT * 6) % (w + 60)) - 30;
    const y = (i * 53) % h;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 14, y - 3);
    ctx.lineTo(x + 28, y);
    ctx.stroke();
  }
  const { lo, hi } = baseRange(g);
  // 要塞の縁と脚
  for (let i = lo; i < hi; i++) {
    for (const [x, y] of [
      [i, hi - 1],
      [hi - 1, i],
    ]) {
      const p = toScreen(x + 1, y + 1);
      ctx.fillStyle = '#4a4a52';
      ctx.fillRect(p.x - 2, p.y, 4, 22 * u);
    }
  }
  const e1 = toScreen(lo, hi);
  const e2 = toScreen(hi, hi);
  const e3 = toScreen(hi, lo);
  ctx.fillStyle = '#5a4a3a';
  ctx.beginPath();
  ctx.moveTo(e1.x, e1.y);
  ctx.lineTo(e2.x, e2.y);
  ctx.lineTo(e2.x, e2.y + 7 * u);
  ctx.lineTo(e1.x, e1.y + 7 * u);
  ctx.fill();
  ctx.fillStyle = '#4a3a2a';
  ctx.beginPath();
  ctx.moveTo(e2.x, e2.y);
  ctx.lineTo(e3.x, e3.y);
  ctx.lineTo(e3.x, e3.y + 7 * u);
  ctx.lineTo(e2.x, e2.y + 7 * u);
  ctx.fill();
  // 床
  const build = g.phase === 'build';
  forBaseCells((x, y) => diamond(x, y, (x + y) % 2 ? '#7a6a56' : '#76664f', build ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.1)'));

  // 襲撃中：味方の視界の外は薄暗く。建築中：部隊が撃てる範囲（射界）。どちらも扇の滑らかな形
  if (g.raid || build) drawSight(build);
  if (build) {
    const fire = fireCells();
    forBaseCells((x, y) => {
      if (fire[y * W + x] || at(g, x, y)?.kind !== 'wall') return;
      // 射程の外の土のう：置いても守れていない
      barQueue.push(() => {
        const p = toScreen(x + 0.5, y + 0.5, 14 * u);
        ctx.fillStyle = '#e8a04a';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.5 * u, 0, 7);
        ctx.fill();
        ctx.fillStyle = '#1a1a1a';
        ctx.font = `bold ${Math.max(8, 9 * u)}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText('!', p.x, p.y + 3.2 * u);
      });
    });
  }

  // 方角の文字
  ctx.fillStyle = 'rgba(255,255,255,.6)';
  ctx.font = `${Math.max(11, 12 * u)}px DotGothic16, monospace`;
  ctx.textAlign = 'center';
  const mid = (lo + hi) / 2;
  const lab = [
    [mid, lo - 1.2],
    [hi + 1.2, mid],
    [mid, hi + 1.2],
    [lo - 1.2, mid],
  ];
  lab.forEach(([x, y], i) => {
    const p = toScreen(x, y);
    ctx.fillText(DIR_NAMES[i], p.x, p.y);
  });

  // 選んだ兵士の持ち場、選んだ塔の射程
  const sel = g.soldiers.find((s) => s.id === ui.sel);
  if (sel) diamond(sel.post.x, sel.post.y, 'rgba(232,160,74,.45)', '#e8a04a');
  if (build) {
    for (const s of g.soldiers) if (s.state !== 'dead' && s !== sel) diamond(s.post.x, s.post.y, 'rgba(79,209,197,.18)');
    if (ui.pop) {
      const st = at(g, ui.pop.x, ui.pop.y);
      diamond(ui.pop.x, ui.pop.y, 'rgba(232,160,74,.4)', '#e8a04a');
      if (st?.kind === 'tower' || st?.kind === 'cannon') {
        const r = st.kind === 'tower' ? towerRange(st.lv) : cannonRange(st.lv);
        ctx.fillStyle = 'rgba(232,160,74,.12)';
        conePath(ctx, ui.pop.x + 0.5, ui.pop.y + 0.5, r, 0, Math.PI);
      }
    }
  }

  // 奥から順に描く
  type It = { d: number; f: () => void };
  const items: It[] = [];
  forBaseCells((x, y) => {
    const st = at(g, x, y);
    if (st) items.push({ d: x + y + (st.kind === 'spike' ? -0.5 : 0), f: () => drawStruct(x, y, st) });
  });
  items.push({
    d: HQ.x + HQ.y + HQ.size,
    f: () => {
      box(HQ.x + 0.1, HQ.y + 0.1, HQ.size - 0.2, HQ.size - 0.2, HQ_H * u, '#3c6a4e', '#24402e', '#2c4a3a');
      const p = toScreen(HQ.x + HQ.size / 2, HQ.y + HQ.size / 2, HQ_H * u);
      ctx.fillStyle = '#f2eee4';
      ctx.font = `${Math.max(10, 12 * u)}px DotGothic16, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('本部', p.x, p.y + 4 * u);
      bar(p.x, p.y - 14 * u, 34 * u, g.hqHp / g.hqMax, '#7fd08a');
    },
  });
  const blink = Math.floor(now / 300) % 2 === 0;
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const x = g.phase === 'raid' ? s.x : s.post.x + 0.5;
    const y = g.phase === 'raid' ? s.y : s.post.y + 0.5;
    items.push({
      d: x + y - 1 + (soldierLift(s) ? 0.2 : 0.1),
      f: () => {
        if (s.state === 'dying') {
          const p = toScreen(x, y);
          ctx.fillStyle = blink ? '#e2553f' : '#7a2a20';
          ctx.fillRect(p.x - 7 * u, p.y - 4 * u, 14 * u, 5 * u);
          return;
        }
        const isSel = s.id === ui.sel;
        const lift = soldierLift(s);
        // 部下は隊長のまわりに小さく並ぶ（奥の者から描く）
        const n = s.members;
        const spots = [
          [-0.26, -0.1],
          [0.1, -0.26],
          [-0.1, 0.24],
          [0.26, 0.08],
          [0, -0.34],
        ].slice(0, n);
        const back = spots.filter(([a, b]) => a + b < 0);
        const front = spots.filter(([a, b]) => a + b >= 0);
        const mc = lift ? '#8cc8c0' : '#3fb5aa';
        for (const [a, b] of back) person(x + a, y + b, lift, mc, '#1f5a54', 0.72);
        const p = person(x, y, lift, lift ? '#9fd8d0' : '#4fd1c5', isSel ? '#e8a04a' : '#c9fff8', 1, isSel ? 3 : 1);
        for (const [a, b] of front) person(x + a, y + b, lift, mc, '#1f5a54', 0.72);
        const r = squadHpRatio(s);
        if (r < 1) bar(p.x, p.y - 16 * u, 16 * u, r, n <= 1 ? '#e2553f' : '#7fd08a');
        if (g.phase === 'raid' && isRevealed(g, s) && !s.resupply)
          barQueue.push(() => {
            ctx.fillStyle = '#e2553f';
            ctx.font = `bold ${Math.max(10, 11 * u)}px DotGothic16, monospace`;
            ctx.textAlign = 'center';
            ctx.fillText('!', p.x + 9 * u, p.y - 18 * u);
          });
        if (s.resupply) {
          barQueue.push(() => {
            ctx.font = `${Math.max(9, 10 * u)}px DotGothic16, monospace`;
            ctx.textAlign = 'center';
            ctx.fillStyle = 'rgba(20,60,40,.9)';
            const w2 = ctx.measureText('補充中').width + 6;
            ctx.fillRect(p.x - w2 / 2, p.y - 30 * u, w2, 13 * u);
            ctx.fillStyle = '#c8ffd8';
            ctx.fillText('補充中', p.x, p.y - 20 * u);
          });
        }
      },
    });
  }
  const raid = g.raid;
  if (raid) {
    // 船：横づけする場所までの進路を点線で出す（暗い所でも）。船そのものは見えているときだけ
    for (const b of raid.boats) {
      // 見つけるまでは、進路も着く場所も出さない
      if (!b.spotted) continue;
      const inX = Math.max(lo + 0.5, Math.min(hi - 0.5, b.tx));
      const inY = Math.max(lo + 0.5, Math.min(hi - 0.5, b.ty));
      if (!b.docked) {
        const a = toScreen(b.x, b.y);
        const t = toScreen(b.tx, b.ty);
        ctx.strokeStyle = 'rgba(255,138,106,.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(t.x, t.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 乗り込んでくる場所の印
      diamond(Math.floor(inX), Math.floor(inY), 'rgba(226,85,63,.28)', '#e2553f');
      if (!boatSeen(g, b.x, b.y)) continue;
      items.push({
        d: b.x + b.y - 1.2,
        f: () => {
          const p = toScreen(b.x, b.y);
          const rot = b.dir % 2 ? 0.46 : -0.46;
          const k = b.kind === 'skiff' ? 0.7 : b.kind === 'craft' ? 1.05 : 1.2;
          const hull = b.kind === 'armored' ? '#5a6470' : '#8a6a44';
          const deck = b.kind === 'armored' ? '#8a96a4' : b.kind === 'skiff' ? '#d8b888' : '#c9a878';
          ctx.fillStyle = hull;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y + 2 * u, 22 * u * k, 9 * u * k, rot, 0, 7);
          ctx.fill();
          ctx.strokeStyle = '#2a2018';
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.fillStyle = deck;
          ctx.beginPath();
          ctx.ellipse(p.x, p.y, 18 * u * k, 6.5 * u * k, rot, 0, 7);
          ctx.fill();
          if (b.kind === 'armored') {
            ctx.fillStyle = '#3c444e';
            ctx.fillRect(p.x - 6 * u, p.y - 7 * u, 12 * u, 6 * u);
          }
          if (b.docked) {
            // はしご
            const q = toScreen(inX, inY);
            ctx.strokeStyle = '#d8c8a0';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y - 6 * u);
            ctx.stroke();
          }
          if (b.hp < b.maxHp) bar(p.x, p.y - 14 * u * k, 26 * u, b.hp / b.maxHp, '#ff8a6a');
        },
      });
    }
    for (const e of raid.enemies) {
      const seen = seenByUs(g, e.x, e.y);
      if (seen) ghosts.set(e.id, { x: e.x, y: e.y, t: raid.t });
      else {
        // 見失った敵：最後に見えた場所に数秒だけ影
        const gh = ghosts.get(e.id);
        if (gh && raid.t - gh.t < GHOST_TIME)
          items.push({
            d: gh.x + gh.y - 1 + 0.15,
            f: () => {
              ctx.globalAlpha = 0.45 * (1 - (raid.t - gh.t) / GHOST_TIME);
              person(gh.x, gh.y, 0, '#9aa0a8', '#40444a', 1);
              ctx.globalAlpha = 1;
            },
          });
        continue;
      }
      items.push({
        d: e.x + e.y - 1 + 0.15,
        f: () => {
          const k = e.captain ? 1.4 : e.kind === 'sniper' ? 0.85 : 1;
          const color = e.captain ? '#e8d070' : e.kind === 'sniper' ? '#8a9a5a' : '#c6d07a';
          const down = (e.pinned ?? 0) > 0;
          const climbing = (e.climb ?? 0) > 0;
          if (climbing) ctx.globalAlpha = 0.55 + 0.45 * (1 - (e.climb ?? 0) / CLIMB_TIME);
          const p = person(e.x, e.y, e.aboard ? 3 * u : climbing ? -6 * u * ((e.climb ?? 0) / CLIMB_TIME) : 0, color, '#4a5020', down ? k * 0.6 : k);
          ctx.globalAlpha = 1;
          if (down) {
            ctx.fillStyle = '#ffe9a0';
            ctx.font = `bold ${Math.max(9, 10 * u)}px monospace`;
            ctx.textAlign = 'center';
            ctx.fillText('↓', p.x, p.y - 12 * u);
          }
          if (e.kind === 'shield') {
            ctx.fillStyle = '#8a929c';
            ctx.fillRect(p.x - 6 * u, p.y - 10 * u, 3 * u, 9 * u);
          }
          if (e.kind === 'sniper') {
            ctx.fillStyle = '#2a2a2a';
            ctx.fillRect(p.x - 11 * u, p.y - 8 * u, 11 * u, 2 * u);
          }
          if (e.hp < e.maxHp) bar(p.x, p.y - 15 * u * k, 14 * u, e.hp / e.maxHp, '#e2553f');
        },
      });
    }
  }
  items.sort((a, b) => a.d - b.d);
  for (const it of items) it.f();

  // 選んだマスの枠は、建物より上に描く
  const outline = (x: number, y: number) => {
    const a = toScreen(x, y);
    const b = toScreen(x + 1, y);
    const c = toScreen(x + 1, y + 1);
    const d = toScreen(x, y + 1);
    ctx.strokeStyle = '#e8a04a';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
    ctx.stroke();
    ctx.setLineDash([]);
  };
  if (sel) outline(sel.post.x, sel.post.y);
  if (build && ui.pop) outline(ui.pop.x, ui.pop.y);

  if (raid) {
    ctx.lineWidth = 1.5;
    for (const sh of raid.shots) {
      const a = toScreen(sh.x1, sh.y1, sh.tower ? towerH() + 4 * u : 8 * u);
      const b = toScreen(sh.x2, sh.y2, 8 * u);
      ctx.strokeStyle = sh.enemy ? '#ff8a6a' : sh.cannon ? '#fff2b0' : sh.nade ? '#c8e070' : '#ffe08a';
      ctx.lineWidth = sh.cannon ? 4 : sh.tower ? 2.5 : 1.5;
      if (sh.nade || sh.cannon) {
        // 山なりの弾と、落ちた所の爆発
        ctx.fillStyle = sh.cannon ? 'rgba(255,200,120,.55)' : 'rgba(255,220,120,.45)';
        conePath(ctx, sh.x2, sh.y2, sh.cannon ? 0.7 : 1.0, 0, Math.PI);
      }
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      if (sh.tower) {
        // 塔の銃口の光
        ctx.fillStyle = '#fff2b0';
        ctx.beginPath();
        ctx.arc(a.x, a.y, 4 * u, 0, 7);
        ctx.fill();
      }
    }
  }
  // 体力のバーを最後にまとめて描く
  for (const f of barQueue) f();
  barQueue.length = 0;
}

/* ───────── ループ ───────── */
let last = performance.now();
let uiTimer = 0;
function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  waveT += dt;
  if (g.phase === 'raid' && !ui.paused) {
    let left = dt * ui.speed;
    while (left > 0 && g.phase === 'raid') {
      const d = Math.min(0.05, left);
      step(g, d);
      left -= d;
    }
    if (g.raid) {
      if (pending.fallback === g.raid.fallback) delete pending.fallback;
      if (pending.guns === g.raid.gunsOn) delete pending.guns;
    }
    uiTimer += dt;
    if (uiTimer > 0.25 || (g.phase as string) !== 'raid') {
      uiTimer = 0;
      renderUI();
    }
  } else if (hint && now - hint.at > 2500 && now - hint.at < 2700) renderOver();
  if (camTarget) {
    cam.x += (camTarget.x - cam.x) * Math.min(1, dt * 6);
    cam.y += (camTarget.y - cam.y) * Math.min(1, dt * 6);
    if (Math.hypot(camTarget.x - cam.x, camTarget.y - cam.y) < 0.02) camTarget = null;
  }
  draw(now);
  requestAnimationFrame(loop);
}

// 画面の確認用（スクショを撮るときにマスの位置を知るため）
(window as unknown as { __td: unknown }).__td = {
  toScreen,
  renderUI,
  lookAt,
  step,
  zoomBy,
  get g() {
    return g;
  },
  get tw() {
    return view.tw;
  },
};

async function boot() {
  try {
    await document.fonts.load('16px "DotGothic16"');
  } catch {
    /* フォントが読めなくても続ける */
  }
  // 操作欄ができてから戦場の大きさを測る
  renderUI();
  resize();
  requestAnimationFrame(loop);
}
boot();

/* 新しい版が出たら、自動で入れ替えて読み直す（ホーム画面から開いたときに古い版が残らないように） */
try {
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      // 開いたままでも1分ごと、また画面に戻ってきたときに新しい版を確かめる
      setInterval(() => reg.update().catch(() => undefined), 60_000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => undefined);
      });
    },
  });
} catch {
  /* Service Worker が使えない環境では無視 */
}
