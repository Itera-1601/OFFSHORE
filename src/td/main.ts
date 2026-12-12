/**
 * TD版の試作：画面と操作
 * 横から見た拠点を canvas に描き、操作は画面下の欄（DOM）で受ける。
 * スマホ横向きでもタップだけで全部操作できるようにしている。
 */
import './td.css';
import {
  CELL0,
  GUN_SHOT_COST,
  HIRE_COST,
  HQ_HALF,
  ITEMS,
  SEA_GAP,
  SIDES,
  ENEMY_NAMES,
  GUN_RANGE,
  LAYER_NAMES,
  canSell,
  cellX,
  col,
  isUp,
  structsOf,
  deckEdge,
  forecast,
  gradeOf,
  hire,
  isBigRaid,
  issue,
  key,
  maxHpOf,
  newGame,
  nextDay,
  place,
  rankOf,
  repair,
  repairAll,
  repairAllCost,
  repairCost,
  sell,
  sellValue,
  setSide,
  sideName,
  soldierMaxHp,
  startRaid,
  step,
  structName,
  upgrade,
  WALL_HP as WALL_MAX,
  upgradeCost,
  type Column,
  type Game,
  type Layer,
  type Side,
  type Soldier,
  type StructKind,
} from './sim';

const SAVE_KEY = 'offshore-td-proto-v2';

function load(): Game {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const g = JSON.parse(raw) as Game;
      if (g && g.version === 2 && g.phase === 'build' && g.cells) return g;
    }
  } catch {
    /* 読めなければ新しく始める */
  }
  return newGame(Math.floor(Math.random() * 100000) + 1);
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
  item: 'wall' as StructKind | null,
  sel: null as number | null,
  pop: null as { side: Side; i: number } | null,
  log: false,
  paused: false,
  speed: 1,
};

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

/* ───────── 画面の上の帯 ───────── */
function renderTop() {
  const hp = Math.max(0, g.hqHp / g.hqMax) * 100;
  const phase =
    g.phase === 'raid'
      ? `<span class="chip raid">${isBigRaid(g.day) ? '大襲撃 ' : '襲撃 '}${Math.floor(g.raid?.t ?? 0)}秒</span>`
      : g.phase === 'build'
        ? `<span class="chip build">建築</span>`
        : `<span class="chip">結果</span>`;
  const raidBtns =
    g.phase === 'raid'
      ? `<span class="chip">指示が届くまで ${g.delay}秒</span>
         <button class="tb ${ui.paused ? 'on' : ''}" data-act="pause">${ui.paused ? '▶' : '⏸'}</button>
         <button class="tb ${ui.speed === 2 ? 'on' : ''}" data-act="speed">×2</button>`
      : `<button class="tb" data-act="reset">最初から</button>`;
  topEl.innerHTML = `
    <span class="chip date">${g.day}日目 / ${g.lastDay}</span>${phase}
    <span class="chip">本部 <span class="hpbar"><b style="width:${hp}%"></b></span></span>
    <span class="chip">${yen(g.money)}</span>
    <span class="sp"></span>${raidBtns}`;
}

/* ───────── 兵士の札 ───────── */
function card(s: Soldier) {
  const cls = ['sc'];
  if (ui.sel === s.id) cls.push('sel');
  if (s.state === 'dying') cls.push('dying');
  if (s.gun) cls.push('gun');
  if (s.goSide !== null) cls.push('moving');
  const hp = (s.hp / soldierMaxHp(s)) * 100;
  const st = s.stats;
  const title = `射撃${rankOf(st.shoot)} 体力${rankOf(st.hp)} 機動${rankOf(st.move)} 冷静${rankOf(st.calm)}`;
  return `<div class="${cls.join(' ')}" data-act="sel" data-id="${s.id}" title="${title}">
    <span class="gr">${gradeOf(st)}</span><div class="face"></div><span class="nm">${esc(s.name)}</span>
    <div class="hpb"><b style="width:${hp}%;${s.state === 'dying' ? 'background:var(--bad)' : ''}"></b></div></div>`;
}
function squad(side: Side) {
  // 移動中の兵士は行き先の欄に出す
  const list = g.soldiers.filter((s) => (s.goSide ?? s.side) === side);
  const selS = g.soldiers.find((s) => s.id === ui.sel);
  const drop = selS && (selS.goSide ?? selS.side) !== side && selS.state === 'ok';
  const hd = `<div class="hd">${side < 0 ? '◀<br>左' : '右<br>▶'}</div>`;
  const cards = list.map(card).join('');
  return `<div class="squad ${drop ? 'drop' : ''}" data-act="drop" data-side="${side}">${side < 0 ? hd + cards : cards + hd}</div>`;
}
function selectedInfo() {
  const s = g.soldiers.find((x) => x.id === ui.sel);
  if (!s) return '';
  const st = s.stats;
  return `${esc(s.name)}（等級${gradeOf(st)}）射撃${rankOf(st.shoot)} 体力${rankOf(st.hp)} 機動${rankOf(st.move)} 冷静${rankOf(st.calm)}`;
}

/* ───────── 下の操作欄 ───────── */
function renderCtrl() {
  if (g.phase === 'raid') {
    const side = (s: Side) => {
      const on = gunsShown(s);
      return `<div class="col lr">${squad(s)}
        <div class="row">
          <button class="cb red" data-act="fallback" data-side="${s}">下がる</button>
          <button class="cb ${on ? 'on' : 'off'}" data-act="guns" data-side="${s}">兵器<br>${on ? '撃つ' : '止める'}</button>
        </div></div>`;
    };
    ctrl.innerHTML = `${side(-1)}
      <div class="col mid">
        <div class="note">${ui.sel ? selectedInfo() + '<br>→ 反対側の欄をタップで移す' : '兵士の札をタップ → 反対側の欄をタップで移す'}</div>
        <div class="note">機関銃は1発 ${yen(GUN_SHOT_COST)}（専用弾）</div>
      </div>${side(1)}`;
    return;
  }
  if (g.phase !== 'build') {
    ctrl.innerHTML = '';
    return;
  }
  // 建築
  const it = (k: StructKind) =>
    `<button class="cb ${ui.item === k ? 'sel' : ''}" data-act="item" data-k="${k}" ${g.money < ITEMS[k].cost ? 'disabled' : ''}>${k === 'wall' ? '壁（土のう）' : ITEMS[k].name}<small>${yen(ITEMS[k].cost)}</small></button>`;
  const rc = repairAllCost(g);
  ctrl.innerHTML = `
    <div class="col lr">
      <div class="row">${it('wall')}${it('spike')}</div>
      <div class="row">${it('gun')}${it('scaffold')}</div>
      <div class="note">選んでマスをタップで置く。足場を置くと、その上にも兵器を置ける（上の方をタップ）。置く物を選ばずにタップで強化・直す・売る</div>
    </div>
    <div class="col mid">
      ${squad(-1)}${squad(1)}
      <div class="row">
        <button class="cb" data-act="hire" data-side="-1" ${g.money < HIRE_COST ? 'disabled' : ''}>左に雇う<small>${yen(HIRE_COST)}</small></button>
        <button class="cb" data-act="hire" data-side="1" ${g.money < HIRE_COST ? 'disabled' : ''}>右に雇う<small>${yen(HIRE_COST)}</small></button>
      </div>
    </div>
    <div class="col lr" style="flex:1">
      <div class="note">${ui.sel ? selectedInfo() : '兵士の札をタップ → 反対側の欄をタップで移す'}</div>
      <button class="cb" data-act="repairAll" ${rc === 0 || g.money < rc ? 'disabled' : ''}>全部直す<small>${yen(rc)}</small></button>
      <button class="cb go" data-act="raid">襲撃へ進む ▶</button>
    </div>`;
}

/* ───────── 戦場の上に重ねる物 ───────── */
function renderOver() {
  let h = '';
  if (g.phase === 'build') {
    const f = forecast(g);
    h += `<div class="fc">今夜の予報（諜報：中）<br>規模 <b>${f.size}</b> ／ <b>${f.lean}</b><br>敵 ${f.kinds.join('・')}${f.fresh.length ? `<br><b>新しい敵：${f.fresh.join('・')}</b>` : ''}${f.big ? '<br><b>大襲撃・隊長が来る</b>' : ''}</div>`;
    if (ui.pop) h += popHtml(ui.pop.side, ui.pop.i);
    if (hint && performance.now() - hint.at < 2500) h += `<div class="toast">${esc(hint.text)}</div>`;
  }
  if (g.phase === 'raid') {
    const last = g.reports[g.reports.length - 1];
    if (last && g.raid && g.raid.t - last.t < 5) h += `<div class="toast ${last.kind}" data-act="look" data-side="${last.side ?? 0}">${esc(last.text)}</div>`;
    h += `<button class="logbtn" data-act="log">報告 ${g.reports.length}</button>`;
    if (ui.paused) h += `<div class="pausemark">一時停止中</div>`;
    if (ui.log) {
      h += `<div class="drawer"><h3><span>兵士からの報告${ui.paused ? '（一時停止中）' : ''}</span><button class="tb" data-act="log">✕</button></h3>
        <div class="log">${g.reports
          .map((r) => `<div class="msg ${r.kind}" data-act="look" data-side="${r.side ?? 0}"><div class="h">${r.side ? sideName(r.side) + ' ・ ' : ''}${Math.floor(r.t)}秒</div>${esc(r.text)}</div>`)
          .reverse()
          .join('')}</div></div>`;
    }
  }
  if (g.phase === 'result' && g.lastResult) {
    const r = g.lastResult;
    h += `<div class="modal"><div class="box">
      <h2>${r.day}日目をしのいだ</h2>
      <div>倒した敵 ${r.kills} ／ 襲撃 ${r.time}秒</div>
      <div>敵から ${yen(r.earned)} ／ 日の収入 ${yen(r.income)} ／ 専用弾 −${yen(r.ammoSpent)}</div>
      ${r.saved.length ? `<div>持ちこたえた：${r.saved.map(esc).join('、')}</div>` : ''}
      ${r.dead.length ? `<div style="color:var(--bad)">死んだ：${r.dead.map(esc).join('、')}</div>` : ''}
      <div class="note">壁の修理は次の建築で（全部で ${yen(repairAllCost(g))}）</div>
      <button class="cb go" data-act="next">${r.day + 1}日目へ ▶</button></div></div>`;
  }
  if (g.phase === 'lost' || g.phase === 'won') {
    const won = g.phase === 'won';
    h += `<div class="modal"><div class="box">
      <h2>${won ? `${g.lastDay}日をしのぎきった！` : `${g.day}日目、本部が落ちた`}</h2>
      <div class="note">試作はここまで。${won ? '大襲撃も越えました。' : ''}</div>
      <button class="cb go" data-act="reset">最初から</button></div></div>`;
  }
  if (g.phase === 'build' || g.phase === 'raid')
    h += `<div class="nav"><button class="tb" data-act="look" data-side="-1">◀ 左</button><button class="tb" data-act="look" data-side="0">本部</button><button class="tb" data-act="look" data-side="1">右 ▶</button></div>`;
  over.innerHTML = h;
}

function layerHtml(c: Column, layer: Layer) {
  const st = c[layer]!;
  const uc = upgradeCost(st);
  const rc = repairCost(st);
  const next = st.kind === 'wall' && uc !== null ? `→${['土のう', '木の柵', 'コンクリート', '鉄板'][st.lv]}` : '';
  const info =
    st.kind === 'wall'
      ? `体力 ${Math.round(st.hp)}/${maxHpOf(st)}`
      : st.kind === 'gun'
        ? `射程 ${layer === 'upper' ? GUN_RANGE.upper : GUN_RANGE.ground}`
        : st.kind === 'spike'
          ? '遅くして傷'
          : '上に兵器を置ける';
  const btn = (act: string, label: string, sub: string, off: boolean) =>
    `<button class="cb" data-act="${act}" data-layer="${layer}" ${off ? 'disabled' : ''}>${label}<small>${sub}</small></button>`;
  return `<div class="lrow"><div class="lname">${LAYER_NAMES[layer]}：${structName(st)}${st.kind === 'scaffold' ? '' : ` Lv${st.lv}`}<br><span class="note">${info}</span></div>
    ${st.kind === 'scaffold' ? '' : btn('up', '強化' + next, uc === null ? '最大' : yen(uc), uc === null || g.money < uc)}
    ${st.kind === 'wall' ? btn('fix', '直す', yen(rc), rc === 0 || g.money < rc) : ''}
    ${btn('sell', '売る', '+' + yen(sellValue(st)), !canSell(c, layer))}</div>`;
}

function popHtml(side: Side, i: number) {
  const c = col(g, side, i);
  const list = structsOf(c);
  if (!list.length) return '';
  const pos = cellToScreen(side, i);
  const w = Math.min(330, field.clientWidth - 8);
  const left = Math.max(4, Math.min(field.clientWidth - w - 4, pos.x - w / 2));
  return `<div class="pop" style="left:${left}px;top:4px;width:${w}px">
    <div class="t">${sideName(side)} ${i + 1}列目 <button class="tb" data-act="closepop" style="float:right;min-height:1.6em">✕</button></div>
    ${list.map(({ layer }) => layerHtml(c, layer)).join('')}</div>`;
}

function renderUI() {
  renderTop();
  renderCtrl();
  renderOver();
}

/* ───────── 操作 ───────── */
app.addEventListener('click', (ev) => {
  const el = (ev.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
  if (!el) return;
  const act = el.dataset.act!;
  const side = Number(el.dataset.side) as Side;
  switch (act) {
    case 'pause':
      ui.paused = !ui.paused;
      break;
    case 'speed':
      ui.speed = ui.speed === 1 ? 2 : 1;
      break;
    case 'log':
      ui.log = !ui.log;
      ui.paused = ui.log ? true : ui.paused;
      break;
    case 'item':
      ui.item = ui.item === el.dataset.k ? null : (el.dataset.k as StructKind);
      ui.pop = null;
      break;
    case 'sel': {
      const id = Number(el.dataset.id);
      const cur = g.soldiers.find((x) => x.id === ui.sel);
      const tgt = g.soldiers.find((x) => x.id === id);
      // 選んでいる兵士がいて、反対側の札をタップしたら、そちらへ移す
      if (cur && tgt && (cur.goSide ?? cur.side) !== (tgt.goSide ?? tgt.side)) {
        const to = (tgt.goSide ?? tgt.side) as Side;
        if (g.phase === 'raid' && cur.state === 'ok') issue(g, { type: 'move', soldierId: cur.id, to });
        if (g.phase === 'build') setSide(g, cur.id, to);
        ui.sel = null;
        break;
      }
      ui.sel = ui.sel === id ? null : id;
      break;
    }
    case 'drop': {
      const s = g.soldiers.find((x) => x.id === ui.sel);
      if (s && (s.goSide ?? s.side) !== side) {
        if (g.phase === 'raid' && s.state === 'ok') issue(g, { type: 'move', soldierId: s.id, to: side });
        if (g.phase === 'build') setSide(g, s.id, side);
        ui.sel = null;
      }
      break;
    }
    case 'hire':
      hire(g, side);
      break;
    case 'fallback':
      issue(g, { type: 'fallback', side });
      break;
    case 'guns': {
      const want = !gunsShown(side);
      issue(g, { type: 'guns', side, on: want });
      pendingGuns[key(side)] = want;
      break;
    }
    case 'repairAll':
      repairAll(g);
      break;
    case 'raid':
      ui.pop = null;
      ui.sel = null;
      ui.log = false;
      ui.paused = false;
      pendingGuns = {};
      startRaid(g);
      break;
    case 'next':
      nextDay(g);
      save();
      break;
    case 'reset':
      if (g.phase === 'build' && !confirmReset()) return;
      g = newGame(Math.floor(Math.random() * 100000) + 1);
      ui.pop = null;
      ui.sel = null;
      save();
      break;
    case 'up':
      if (ui.pop) upgrade(g, ui.pop.side, ui.pop.i, el.dataset.layer as Layer);
      break;
    case 'fix':
      if (ui.pop) repair(g, ui.pop.side, ui.pop.i, el.dataset.layer as Layer);
      break;
    case 'sell':
      if (ui.pop) sell(g, ui.pop.side, ui.pop.i, el.dataset.layer as Layer);
      if (ui.pop && !structsOf(col(g, ui.pop.side, ui.pop.i)).length) ui.pop = null;
      break;
    case 'look':
      lookAt(Number(el.dataset.side) as Side | 0);
      if (ui.log && el.classList.contains('msg')) ui.log = false;
      break;
    case 'closepop':
      ui.pop = null;
      break;
  }
  if (g.phase === 'build') save();
  renderUI();
});

/** 兵器の撃つ・止めるは、届く前でもボタンの見た目を先に変える */
let pendingGuns: Record<string, boolean> = {};
function gunsShown(s: Side) {
  return pendingGuns[key(s)] ?? g.raid?.gunsOn[key(s)] ?? true;
}

let resetArmed = 0;
function confirmReset() {
  // ダイアログは使わず、2回押しで確かめる
  const now = Date.now();
  if (now - resetArmed < 2500) return true;
  resetArmed = now;
  const b = topEl.querySelector('[data-act="reset"]');
  if (b) b.textContent = 'もう一度押すと最初から';
  return false;
}

let hint: { text: string; at: number } | null = null;

/** 甲板のマスをタップしたとき（建築中だけ） */
function tapField(px: number, py: number) {
  if (g.phase !== 'build') return;
  const hit = screenToCell(px, py);
  if (!hit) {
    ui.pop = null;
    hint = { text: '甲板の上のマスをタップしてください', at: performance.now() };
    renderUI();
    return;
  }
  const c = col(g, hit.side, hit.i);
  const has = structsOf(c).length > 0;
  if (ui.item) {
    // 上の方をタップしたら上の段を優先
    const prefer: Layer | undefined = py < view.deckY - view.scale * SCAFFOLD_H * 0.8 ? 'upper' : undefined;
    if (g.money < ITEMS[ui.item].cost) {
      hint = { text: 'お金が足りません', at: performance.now() };
      if (has) ui.pop = { side: hit.side, i: hit.i };
    } else if (place(g, hit.side, hit.i, ui.item, prefer)) {
      ui.pop = null;
      save();
    } else if (has) {
      ui.pop = { side: hit.side, i: hit.i };
      if (ui.item === 'gun' && !c.scaffold) hint = { text: '甲板がふさがっています。足場を置けば上に置けます', at: performance.now() };
    }
  } else if (has) ui.pop = { side: hit.side, i: hit.i };
  else {
    ui.pop = null;
    hint = { text: '下で置く物を選んでください', at: performance.now() };
  }
  renderUI();
}

// ドラッグ（スワイプ）で左右に動かす。少ししか動かなければタップ
// タップは click で受ける（iPhone の Safari でも確実に届くため）。ドラッグした直後の click は無視する
let drag: { id: number; x0: number; cam0: number; moved: boolean } | null = null;
let draggedAt = 0;
const DRAG_PX = 14;
cv.addEventListener('pointerdown', (ev) => {
  drag = { id: ev.pointerId, x0: ev.clientX, cam0: cam, moved: false };
});
cv.addEventListener('pointermove', (ev) => {
  if (!drag || drag.id !== ev.pointerId) return;
  const dx = ev.clientX - drag.x0;
  if (!drag.moved && Math.abs(dx) > DRAG_PX) {
    drag.moved = true;
    drag.x0 = ev.clientX;
    drag.cam0 = cam;
  }
  if (drag.moved) {
    setCam(drag.cam0 - (ev.clientX - drag.x0) / view.scale);
    if (ui.pop) {
      ui.pop = null;
      renderUI();
    }
  }
});
const endDrag = (ev: PointerEvent) => {
  if (!drag || drag.id !== ev.pointerId) return;
  if (drag.moved) draggedAt = performance.now();
  drag = null;
};
cv.addEventListener('pointerup', endDrag);
cv.addEventListener('click', (ev) => {
  if (performance.now() - draggedAt < 300) return;
  const r = cv.getBoundingClientRect();
  tapField(ev.clientX - r.left, ev.clientY - r.top);
});
cv.addEventListener('pointercancel', () => (drag = null));
// PC：ホイールでも左右に動かす
cv.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    const d = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
    setCam(cam + d / view.scale);
    if (ui.pop) {
      ui.pop = null;
      renderUI();
    }
  },
  { passive: false },
);

/** 左・本部・右へ画面を動かす（報告を押したときも） */
function lookAt(side: Side | 0) {
  camTarget = side === 0 ? 0 : side * (CELL0 + g.cellCount * 0.55);
}

/* ───────── 描画 ───────── */
let view = { scale: 20, ox: 0, deckY: 0, w: 0, h: 0 };
/** 画面の真ん中にくる世界の x（マス） */
let cam = 0;
let camTarget: number | null = null;
const worldHalf = () => deckEdge(g) + SEA_GAP + 1.5;
function setCam(x: number) {
  const half = view.w / 2 / view.scale;
  const lim = Math.max(0, worldHalf() - half);
  cam = Math.max(-lim, Math.min(lim, x));
  camTarget = null;
}

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = field.clientWidth;
  const h = field.clientHeight;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // 高さに合わせて大きく描く。世界全体が収まるなら、それより大きくはしない
  const scale = Math.max(w / (2 * worldHalf()), Math.min(h / 5, w / 12));
  view = { scale, ox: w / 2, deckY: h * 0.68, w, h };
  setCam(cam);
}
window.addEventListener('resize', () => {
  resize();
  renderUI();
});

const sx = (x: number) => view.ox + (x - cam) * view.scale;
function cellToScreen(side: Side, i: number) {
  return { x: sx(cellX(side, i)), y: view.deckY };
}
function screenToCell(px: number, py: number): { side: Side; i: number } | null {
  if (py < view.deckY - view.scale * 3 || py > view.deckY + view.scale * 1.5) return null;
  const x = (px - view.ox) / view.scale + cam;
  const side: Side = x < 0 ? -1 : 1;
  const i = Math.round(Math.abs(x) - CELL0);
  if (i < 0 || i >= g.cellCount) return null;
  return { side, i };
}

/** 足場の高さ（マス） */
const SCAFFOLD_H = 2.1;
const WALL_COLORS = ['#a8905a', '#8a6a40', '#9aa0a6', '#6f7a86'];

function draw(now: number) {
  const { w, h, scale: u, deckY } = view;
  ctx.clearRect(0, 0, w, h);
  const sky = ctx.createLinearGradient(0, 0, 0, deckY);
  sky.addColorStop(0, '#1a2f4a');
  sky.addColorStop(1, '#3a5f80');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  const seaY = deckY + u * 0.45;
  ctx.fillStyle = '#124566';
  ctx.fillRect(0, seaY, w, h - seaY);
  ctx.fillStyle = '#6fc3e8';
  ctx.fillRect(0, seaY, w, 2);

  // 足場と脚
  const edge = deckEdge(g);
  ctx.fillStyle = '#4a4a52';
  for (let x = -edge + 0.5; x <= edge; x += 3.5) ctx.fillRect(sx(x) - u * 0.12, deckY, u * 0.24, h - deckY);
  ctx.fillStyle = '#6a5a48';
  ctx.fillRect(sx(-edge), deckY, edge * 2 * u, u * 0.35);
  ctx.fillStyle = '#9a8468';
  ctx.fillRect(sx(-edge), deckY, edge * 2 * u, Math.max(2, u * 0.1));

  // 本部
  const hqW = HQ_HALF * 2 * u;
  ctx.fillStyle = '#2c4a3a';
  ctx.fillRect(sx(-HQ_HALF), deckY - u * 2.6, hqW, u * 2.6);
  ctx.strokeStyle = '#7fd08a';
  ctx.lineWidth = 2;
  ctx.strokeRect(sx(-HQ_HALF), deckY - u * 2.6, hqW, u * 2.6);
  ctx.fillStyle = '#f2eee4';
  ctx.font = `${Math.max(10, u * 0.55)}px DotGothic16, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('本部', sx(0), deckY - u * 1.2);
  bar(sx(-HQ_HALF), deckY - u * 2.85, hqW, g.hqHp / g.hqMax, '#7fd08a');

  // マス（列ごとに 床・甲板・足場・上の段）
  const upY = deckY - u * SCAFFOLD_H;
  for (const s of SIDES) {
    for (let i = 0; i < g.cellCount; i++) {
      const cx = sx(cellX(s, i));
      if (cx < -u * 2 || cx > w + u * 2) continue;
      const c = col(g, s, i);
      const selected = g.phase === 'build' && ui.pop && ui.pop.side === s && ui.pop.i === i;
      if (g.phase === 'build') {
        ctx.strokeStyle = selected ? '#e8a04a' : 'rgba(255,255,255,.12)';
        ctx.lineWidth = selected ? 2 : 1;
        ctx.strokeRect(cx - u * 0.48, deckY - u * 3, u * 0.96, u * 3);
        if (!selected && c.scaffold) {
          ctx.strokeStyle = 'rgba(255,255,255,.08)';
          ctx.beginPath();
          ctx.moveTo(cx - u * 0.48, upY);
          ctx.lineTo(cx + u * 0.48, upY);
          ctx.stroke();
        }
      }
      if (c.floor) drawSpike(cx, deckY, u, c.floor.lv);
      if (c.scaffold) {
        ctx.fillStyle = '#5a5048';
        ctx.fillRect(cx - u * 0.42, upY + u * 0.15, u * 0.08, deckY - upY - u * 0.15);
        ctx.fillRect(cx + u * 0.34, upY + u * 0.15, u * 0.08, deckY - upY - u * 0.15);
        ctx.fillStyle = '#7a6a58';
        ctx.fillRect(cx - u * 0.48, upY, u * 0.96, u * 0.18);
      }
      if (c.ground?.kind === 'wall') drawWall(cx, deckY, u, c.ground);
      if (c.ground?.kind === 'gun') drawGun(cx, deckY, u, s, c.ground.lv);
      if (c.upper?.kind === 'gun') drawGun(cx, upY, u, s, c.upper.lv);
      if (selected) {
        // 選んだ列の兵器の射程
        for (const [st, up] of [[c.ground, false], [c.upper, true]] as const) {
          if (st?.kind !== 'gun') continue;
          const r = up ? GUN_RANGE.upper : GUN_RANGE.ground;
          const x1 = sx(cellX(s, i));
          const x2 = sx(cellX(s, i) + s * r);
          ctx.fillStyle = up ? 'rgba(127,208,138,.12)' : 'rgba(232,160,74,.12)';
          ctx.fillRect(Math.min(x1, x2), up ? upY - u * 0.9 : deckY - u * 0.9, Math.abs(x2 - x1), u * 0.9);
        }
      }
    }
  }

  // 兵士
  const blink = Math.floor(now / 300) % 2 === 0;
  const order: Record<string, number> = { '-1': 0, '1': 0 };
  for (const s of g.soldiers) {
    if (s.state === 'dead') continue;
    const x = g.phase === 'raid' ? sx(s.x) : sx(s.side * (HQ_HALF + 0.5 + 0.5 * order[key(s.side)]++));
    const base = g.phase === 'raid' && isUp(s) ? upY : deckY;
    const sel = ui.sel === s.id;
    if (s.state === 'dying') {
      ctx.fillStyle = blink ? '#e2553f' : '#7a2a20';
      ctx.fillRect(x - u * 0.35, deckY - u * 0.3, u * 0.7, u * 0.3);
      continue;
    }
    ctx.fillStyle = s.gun ? '#9fd8d0' : '#4fd1c5';
    ctx.fillRect(x - u * 0.18, base - u * 0.85, u * 0.36, u * 0.85);
    ctx.strokeStyle = sel ? '#e8a04a' : '#c9fff8';
    ctx.lineWidth = sel ? 3 : 1.5;
    ctx.strokeRect(x - u * 0.18, base - u * 0.85, u * 0.36, u * 0.85);
  }

  // 敵
  const raid = g.raid;
  if (raid) {
    for (const e of raid.enemies) {
      const x = sx(e.x);
      const k = e.captain ? 1.35 : 1;
      const base = e.onDeck ? deckY : seaY - u * 0.1;
      if (!e.onDeck) {
        ctx.fillStyle = '#c9c2b0';
        ctx.fillRect(x - u * 0.6, seaY - u * 0.15, u * 1.2, u * 0.25);
      }
      const bw = u * (e.kind === 'sniper' ? 0.28 : 0.36) * k;
      ctx.fillStyle = e.captain ? '#e8d070' : e.kind === 'sniper' ? '#8a9a5a' : '#c6d07a';
      ctx.fillRect(x - bw / 2, base - u * 0.85 * k, bw, u * 0.85 * k);
      if (e.kind === 'shield') {
        // 盾（本部の方に向けて持つ）
        ctx.fillStyle = '#8a929c';
        ctx.fillRect(x - e.side * u * 0.28 - u * 0.07, base - u * 0.8, u * 0.14, u * 0.7);
      }
      if (e.kind === 'sniper') {
        ctx.fillStyle = '#2a2a2a';
        ctx.fillRect(e.side > 0 ? x - u * 0.75 : x, base - u * 0.62, u * 0.75, u * 0.07);
      }
      if (e.hp < e.maxHp) bar(x - u * 0.3, base - u * 1.05 * k, u * 0.6, e.hp / e.maxHp, '#e2553f');
    }
    ctx.lineWidth = 1.5;
    for (const sh of raid.shots) {
      ctx.strokeStyle = sh.enemy ? '#ff8a6a' : '#ffe08a';
      const yUp = upY - u * 0.5;
      const yLow = deckY - u * 0.55;
      const y1 = sh.enemy ? yLow : sh.up ? yUp : yLow;
      const y2 = sh.enemy ? (sh.up ? yUp : yLow) : yLow;
      ctx.beginPath();
      ctx.moveTo(sx(sh.x1), y1);
      ctx.lineTo(sx(sh.x2), y2);
      ctx.stroke();
    }
  }

  // 全体の小さな地図（どこを見ているか、敵がどちらにいるか）
  const mmW = Math.min(260, w * 0.36);
  const mmX = (w - mmW) / 2;
  const mmY = h - 12;
  const half = worldHalf();
  const mx = (x: number) => mmX + ((x + half) / (2 * half)) * mmW;
  ctx.fillStyle = 'rgba(10,24,36,.85)';
  ctx.fillRect(mmX - 4, mmY - 6, mmW + 8, 14);
  ctx.fillStyle = '#8a7a68';
  ctx.fillRect(mx(-edge), mmY - 1, mx(edge) - mx(-edge), 3);
  ctx.fillStyle = '#7fd08a';
  ctx.fillRect(mx(-HQ_HALF), mmY - 4, mx(HQ_HALF) - mx(-HQ_HALF), 6);
  if (raid) {
    ctx.fillStyle = '#e2553f';
    for (const e of raid.enemies) ctx.fillRect(mx(e.x) - 1, mmY - 4, 2, 4);
  }
  const vh = view.w / 2 / u;
  ctx.strokeStyle = '#e8a04a';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(mx(cam - vh), mmY - 6, mx(cam + vh) - mx(cam - vh), 14);
}

function drawWall(cx: number, deckY: number, u: number, st: { lv: number; hp: number }) {
  const mh = (0.9 + 0.25 * st.lv) * u;
  if (st.hp <= 0) {
    ctx.fillStyle = '#5a4a40';
    ctx.fillRect(cx - u * 0.35, deckY - u * 0.3, u * 0.7, u * 0.3);
    return;
  }
  ctx.fillStyle = WALL_COLORS[st.lv - 1];
  ctx.fillRect(cx - u * 0.3, deckY - mh, u * 0.6, mh);
  ctx.strokeStyle = 'rgba(0,0,0,.35)';
  ctx.lineWidth = 1;
  for (let y = deckY - mh + u * 0.3; y < deckY; y += u * 0.3) {
    ctx.beginPath();
    ctx.moveTo(cx - u * 0.3, y);
    ctx.lineTo(cx + u * 0.3, y);
    ctx.stroke();
  }
  const max = WALL_MAX[st.lv - 1];
  if (st.hp < max) bar(cx - u * 0.4, deckY - mh - u * 0.25, u * 0.8, st.hp / max, st.hp < max * 0.3 ? '#e2553f' : '#e8a04a');
}
function drawSpike(cx: number, deckY: number, u: number, lv: number) {
  ctx.fillStyle = '#c9ced6';
  const n = 2 + lv;
  for (let k = 0; k < n; k++) {
    const x0 = cx - u * 0.45 + (k * u * 0.9) / n;
    ctx.beginPath();
    ctx.moveTo(x0, deckY);
    ctx.lineTo(x0 + (u * 0.45) / n, deckY - u * 0.35);
    ctx.lineTo(x0 + (u * 0.9) / n, deckY);
    ctx.fill();
  }
}
function drawGun(cx: number, baseY: number, u: number, s: Side, lv: number) {
  ctx.fillStyle = '#3c4a56';
  ctx.fillRect(cx - u * 0.35, baseY - u * 0.7, u * 0.7, u * 0.7);
  ctx.fillStyle = '#9fb0bf';
  ctx.fillRect(s > 0 ? cx : cx - u * 0.75, baseY - u * 0.55, u * 0.75, u * 0.14);
  ctx.fillStyle = '#e8a04a';
  ctx.font = `${Math.max(9, u * 0.4)}px DotGothic16, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(String(lv), cx, baseY - u * 0.15);
}

function bar(x: number, y: number, w: number, r: number, color: string) {
  ctx.fillStyle = '#2a3b48';
  ctx.fillRect(x, y, w, 4);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, r)), 4);
}

/* ───────── ループ ───────── */
let last = performance.now();
let uiTimer = 0;
function loop(now: number) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (g.phase === 'raid' && !ui.paused) {
    let left = dt * ui.speed;
    while (left > 0 && g.phase === 'raid') {
      const d = Math.min(0.05, left);
      step(g, d);
      left -= d;
    }
    // 届いた兵器の指示に合わせてボタンの見た目を戻す
    if (g.raid) for (const s of SIDES) if (pendingGuns[key(s)] === g.raid.gunsOn[key(s)]) delete pendingGuns[key(s)];
    uiTimer += dt;
    if (uiTimer > 0.25 || (g.phase as string) !== 'raid') {
      uiTimer = 0;
      renderUI();
    }
  }
  if (camTarget !== null) {
    const tgt = camTarget;
    const before = cam;
    setCam(cam + (tgt - cam) * Math.min(1, dt * 8));
    // まだ着いておらず、端で止まってもいなければ続ける
    if (Math.abs(tgt - cam) > 0.05 && Math.abs(cam - before) > 0.0005) camTarget = tgt;
  }
  draw(now);
  requestAnimationFrame(loop);
}

// 画面の確認用（スクショを撮るときにマスの位置を知るため）
(window as unknown as { __td: unknown }).__td = {
  cellToScreen,
  lookAt,
  renderUI,
  get cam() {
    return cam;
  },
  get scale() {
    return view.scale;
  },
  get g() {
    return g;
  },
};

async function boot() {
  try {
    await document.fonts.load('16px "DotGothic16"');
  } catch {
    /* フォントが読めなくても続ける */
  }
  renderUI();
  resize();
  // 下の操作欄の高さが変わる（建築と襲撃で違う）たびに、戦場の大きさを測り直す
  new ResizeObserver(() => resize()).observe(field);
  requestAnimationFrame(loop);
}
boot();
