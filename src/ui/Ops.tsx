import type { Merc } from '../core/people';
import { RaidBreak, RaidPrep, RaidResult } from './Raid';
import { fmtTime } from './format';
import './ops.css';
import { useEffect, useRef, useState } from 'react';
import { busyMercs, levelOf } from '../core/game';
import { TRUST_NAME, trustTier } from '../core/people';
import { GUNS, ROLE_OF, aptOf, soldierOf, type GunId } from '../core/ops/gear';
import { FATIGUE_COLOR, FATIGUE_NAME, fatigueOf, freshIn, tierOf } from '../core/ops/fatigue';
import { ITEM, SLOT_NAME, armorOf, attachOf, magSpecOf, packOf, weaponOf } from '../core/ops/equipment';
import {
  AREAS, AREA_NAME, AREA_W, RAID_BASE_X, RAID_SHORE_X, FIRE_MODE, FIRE_MODES, MEDKIT_WEIGHT, OBJECTIVE_DESC, OBJECTIVE_NAME, STATE_NAME, WORLD_H, WORLD_W,
  PISTOL_WEIGHT, sortieFee, candidates, gunOf, loadBlocker, loadRounds, loadWeight, pistolRoundsLeft, roundsLeft, switchBlocker, healBlocker, hideBlocker, objectiveOf, rescueBlocker, type Fighter, type Sortie,
} from '../core/ops/sortie';
import { store, type Snapshot } from '../store';
import { resName } from './format';
import { isMuted, setMuted } from './sound';
import { Rank } from './Rank';
import { rankOf } from '../core/ops/gear';

export function OpsScreen({ snap }: { snap: Snapshot }) {
  const { ui, so } = snap;
  return (
    <div className="ops">
      {ui.raidPrep ? <RaidPrep snap={snap} /> : ui.opPrep ? <Prep snap={snap} /> : so?.raid?.phase === 'break' && !so.outcome ? <RaidBreak so={so} snap={snap} /> : so ? <Battle so={so} snap={snap} /> : null}
      {ui.opSummary && <Summary snap={snap} />}
      {ui.raidSummary && <RaidResult snap={snap} />}
    </div>
  );
}

const hpColor = (hp: number, max: number) => (hp <= max * 0.35 ? '#ff6b5b' : '#4fd1c5');

// ───────── 出撃準備 ─────────

const TYPE_ORDER: GunId[] = ['sr', 'gl', 'mg', 'dmr', 'ar', 'smg', 'sg', 'hg'];

function Prep({ snap }: { snap: Snapshot }) {
  const { game, ui, now } = snap;
  const prep = ui.opPrep!;
  const m = game.missions.find((x) => x.id === prep.missionId);
  const cands = candidates(game, now, busyMercs(game));
  if (!m) return <p>任務が見つからない</p>;
  const obj = objectiveOf(m);
  const why = prep.picks.length === 0 ? '隊員を選ぶ' : loadBlocker(game, prep.picks);
  const usedAmmo = prep.picks.reduce((a, p) => {
    const mm = game.mercs.find((x) => x.id === p.mercId);
    return a + (mm ? loadRounds(magSpecOf(mm), p.load) : 0);
  }, 0);
  const usedKits = prep.picks.reduce((a, p) => a + p.load.medkits, 0);
  // 武器の種類ごとにまとめる
  // 出せない傭兵も、理由と一緒に下に並べる
  const busy = busyMercs(game);
  const unavailable = game.mercs.filter((x) => !cands.includes(x)).map((x) => ({ m: x, why: unavailableReason(x, now, busy) }));
  const groups = TYPE_ORDER.map((t) => ({ t, list: cands.filter((c) => weaponOf(c).type === t) })).filter((g) => g.list.length > 0);
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">部隊編成 ／ {OBJECTIVE_NAME[obj]}・{'★'.repeat(m.stars)}</span>
          <h1>{m.title}</h1>
        </div>
        <span className="muted">{OBJECTIVE_DESC[obj]}</span>
      </div>
      <div style={{ flex: 1, display: 'flex', gap: 10, minHeight: 0 }}>
        <div className="box" style={{ width: 230, display: 'flex', flexDirection: 'column', gap: 4, overflowY: 'auto' }}>
          {cands.length === 0 && <span className="muted">けがや疲れで、出せる隊員がいない。</span>}
          <span className="sub">出せる {cands.length}人／全員 {game.mercs.length}人</span>
          {groups.map((g) => (
            <div key={g.t} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="grouphead">{GUNS[g.t].name}（{ROLE_OF[g.t]}）</span>
              {g.list.map((c) => {
                const st = soldierOf(c);
                const on = prep.picks.some((p) => p.mercId === c.id);
                return (
                  <button key={c.id} type="button" className={`card${on ? ' on' : ''}`} onClick={() => store.opTogglePick(c.id)} aria-pressed={on}>
                    <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 15 }}>
                      <span><Rank power={st.power} />{c.name}</span>
                      <span className="amber">{st.power}</span>
                    </span>
                    <span className="sub clip" style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                      <span className="clip">{weaponOf(c).name}</span>
                      <FatigueTag game={game} m={c} now={now} />
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
          {unavailable.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span className="grouphead">出せない</span>
              {unavailable.map(({ m: x, why: w }) => (
                <div key={x.id} className="card" style={{ opacity: 0.55 }}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', fontSize: 15 }}>
                    <span><Rank power={soldierOf(x).power} />{x.name}</span>
                    <span className="amber">{soldierOf(x).power}</span>
                  </span>
                  <span className="sub clip bad">{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="pcols">
            {[0, 1, 2, 3].map((i) => {
              const p = prep.picks[i];
              const merc = p && game.mercs.find((x) => x.id === p.mercId);
              if (!p || !merc) {
                return <div key={i} className="pcol empty">空き<br />左から選ぶ</div>;
              }
              const st = soldierOf(merc);
              const w = weaponOf(merc);
              const cap = packOf(merc).capacity;
              const gm = magSpecOf(merc);
              const wt = loadWeight(gm, p.load.ammo, p.load.medkits, p.load.pistol);
              const att = attachOf(merc);
              const apt = aptOf(merc) === w.type;
              return (
                <div key={i} className={`pcol role-${ROLE_OF[w.type]}`}>
                  <span className="clip" style={{ fontSize: 18 }}><Rank power={st.power} />{merc.name}<span className="amber" style={{ fontSize: 14 }}> {st.power}</span></span>
                  <span className="good clip" style={{ fontSize: 14 }}>{ROLE_OF[w.type]}・{w.name}{apt && <span className="aptag">得意</span>}</span>
                  <span className="sub" style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                    <span className="clip">{att ? `＋${att.name}` : '付属品なし'}</span>
                    <FatigueBar game={game} m={merc} now={now} />
                  </span>
                  <Stepper label="弾倉" note={`${gm.mag}発`} value={p.load.ammo} onStep={(d) => store.opLoad(merc.id, 'ammo', d)} />
                  {w.type !== 'hg' && <Stepper label="拳銃" value={p.load.pistol} onStep={(d) => store.opLoad(merc.id, 'pistol', d)} />}
                  <Stepper label="キット" value={p.load.medkits} onStep={(d) => store.opLoad(merc.id, 'medkits', d)} />
                  <span className="wt">
                    <span className="hpbig" style={{ height: 10 }}><span style={{ height: 10, width: `${Math.min(100, (wt / cap) * 100)}%`, background: wt > cap ? '#ff6b5b' : '#f2b33d' }} /></span>
                    <span><span className="sub">重さ </span><span className={wt > cap ? 'bad' : 'amber'}>{wt}/{cap}</span></span>
                  </span>
                </div>
              );
            })}
          </div>
          <span className="sub clip">
            在庫 弾{Math.floor(game.resources.ammo) - usedAmmo}発・キット{Math.floor(game.resources.medkit ?? 0) - usedKits}・出撃費 資金{sortieFee(game, prep.picks)}（拳銃12発 重{PISTOL_WEIGHT}／キット重{MEDKIT_WEIGHT}）
          </span>
          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            <button type="button" className="btn big" onClick={() => store.opCancel()}>やめる</button>
            <button type="button" className="btn primary big grow" disabled={!!why} onClick={() => store.opStart()}>
              {why ?? `${prep.picks.length}人で出撃する`}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function unavailableReason(m: Merc, now: number, busy: Set<number>): string {
  if (m.recruitUntil > now) return `勧誘中 あと${fmtTime(m.recruitUntil - now)}`;
  if (m.injuredUntil > now) return `けが あと${fmtTime(m.injuredUntil - now)}`;
  if (busy.has(m.id)) return '派遣中';
  if (trustTier(m.trust) === 'distrust') return '信頼が低く出撃を拒む';
  return '出せない';
}

function FatigueTag({ game, m, now }: { game: Snapshot['game']; m: Merc; now: number }) {
  const t = tierOf(fatigueOf(game, m, now));
  if (t === 'fresh') return null;
  return <span style={{ color: FATIGUE_COLOR[t], flex: 'none' }}>{FATIGUE_NAME[t]}</span>;
}

function FatigueBar({ game, m, now }: { game: Snapshot['game']; m: Merc; now: number }) {
  const t = tierOf(fatigueOf(game, m, now));
  const left = freshIn(game, m, now);
  return (
    <span style={{ color: FATIGUE_COLOR[t], flex: 'none' }}>
      {FATIGUE_NAME[t]}{left > 0 ? ` ${fmtTime(left)}` : ''}
    </span>
  );
}

function Stepper({ label, note, value, onStep }: { label: string; note?: string; value: number; onStep: (d: number) => void }) {
  return (
    <div className="stepper">
      <span className="sl">{label}{note && <small>{note}</small>}</span>
      <HoldButton label={`${label}を減らす`} onStep={() => onStep(-1)}>−</HoldButton>
      <span className="sv">{value}</span>
      <HoldButton label={`${label}を増やす`} onStep={() => onStep(1)}>＋</HoldButton>
    </div>
  );
}

/** 押しっぱなしで連続して増減するボタン */
function HoldButton({ label, onStep, children }: { label: string; onStep: () => void; children: React.ReactNode }) {
  const timer = useRef<number | null>(null);
  const stop = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  const start = (e: React.PointerEvent) => {
    e.preventDefault();
    stop();
    onStep();
    const repeat = (delay: number) => {
      timer.current = window.setTimeout(() => {
        onStep();
        repeat(Math.max(60, delay * 0.8));
      }, delay);
    };
    repeat(400);
  };
  useEffect(() => stop, []);
  return (
    <button type="button" className="btn step" aria-label={label}
      onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { if (e.detail === 0) onStep(); }}>
      {children}
    </button>
  );
}

// ───────── 戦闘（横スクロール） ─────────

/** 武器ごとの弾の見た目 */
const FX: Record<GunId, { color: string; width: number; life: number; dash?: boolean; pellets?: number; boom?: boolean }> = {
  dmr: { color: '#fff6c0', width: 2, life: 0.45 },
  gl: { color: '#ff8c3a', width: 2, life: 0.6, dash: true, boom: true },
  hg: { color: '#ffe9a8', width: 1.5, life: 0.3 },
  smg: { color: '#ffd84a', width: 1.5, life: 0.25, dash: true },
  sg: { color: '#ffb36b', width: 2, life: 0.35, pellets: 4 },
  ar: { color: '#ffe066', width: 2, life: 0.3 },
  mg: { color: '#ff9a3c', width: 3, life: 0.25, dash: true },
  sr: { color: '#ffffff', width: 2.5, life: 0.6 },
};

const AREA_BG = [
  'linear-gradient(180deg, #1d3b52 0 18%, #c8b48a 18% 22%, #a99671 22% 100%)',
  'linear-gradient(180deg, #1d3b52 0 14%, #3c4650 14% 100%)',
  'linear-gradient(180deg, #1d3b52 0 14%, #4c4f55 14% 100%)',
];
const PROP_COLOR: Record<string, [string, string]> = {
  crate: ['#6b5640', '#8a7156'],
  barrel: ['#4d5d48', '#6e8466'],
  sandbag: ['#776f4d', '#958b61'],
  container: ['#3d5f72', '#5c8296'],
  wall: ['#6a6e74', '#8a8f96'],
};

function viewWidth() {
  const gw = Number(getComputedStyle(document.documentElement).getPropertyValue('--gw')) || 640;
  return gw * 1.5 - 36;
}

function Line({ x1, y1, x2, y2, style }: { x1: number; y1: number; x2: number; y2: number; style: React.CSSProperties }) {
  const dx = x2 - x1, dy = y2 - y1;
  return (
    <div style={{ position: 'absolute', left: x1, top: y1, width: Math.hypot(dx, dy), height: 0, transformOrigin: '0 0',
      transform: `rotate(${Math.atan2(dy, dx)}rad)`, pointerEvents: 'none', ...style }} />
  );
}

function Shots({ so }: { so: Sortie }) {
  return (
    <>
      {so.fx.map((f) => {
        const st = FX[f.gun];
        const age = so.t - f.t;
        if (age > st.life) return null;
        const op = 1 - age / st.life;
        const n = st.pellets ?? 1;
        const color = f.side === 'ally' ? st.color : '#ff7a6b';
        return (
          <div key={f.id}>
            {Array.from({ length: n }, (_, i) => {
              const spread = n > 1 ? (i - (n - 1) / 2) * 12 : 0;
              return <Line key={i} x1={f.x1} y1={f.y1} x2={f.x2} y2={f.y2 + spread}
                style={{ borderTop: `${st.width}px ${st.dash ? 'dashed' : 'solid'} ${color}`, opacity: op }} />;
            })}
            <div className="flash" style={{ left: f.x1 - 5, top: f.y1 - 5, background: st.color, opacity: op }} />
            {f.hit && !st.boom && <div className="spark" style={{ left: f.x2 - 7, top: f.y2 - 7, opacity: op }} />}
            {st.boom && <div className="boom" style={{ left: f.x2 - 45, top: f.y2 - 45, opacity: op }} />}
          </div>
        );
      })}
    </>
  );
}

function Unit({ f, so, selected }: { f: Fighter; so: Sortie; selected?: boolean }) {
  if (f.side === 'enemy') {
    if (!f.alive) return <div className="corpse" style={{ left: f.x - 9, top: f.y - 4 }} />;
    const size = f.kind === 'boss' ? 38 : f.kind === 'elite' ? 28 : 22;
    return (
      <div className={`foe ${f.kind}`} style={{ left: f.x, top: f.y }}>
        {f.kind !== 'grunt' && <span className="fname">{f.name}</span>}
        <span className="fbody" style={{ width: size, height: size, opacity: f.suppressedUntil > so.t ? 0.5 : 1 }}>{GUNS[f.gun].short.slice(0, 1)}</span>
        {f.suppressedUntil > so.t && <span className="supp">制圧</span>}
        <span className="hp" style={{ width: size + 6 }}><span style={{ width: `${(f.hp / f.maxHp) * 100}%`, background: '#ff6b5b' }} /></span>
      </div>
    );
  }
  if (f.state === 'out') return null;
  const down = f.state === 'down' || f.state === 'dead';
  return (
    <div className={`ally st-${f.state}${selected ? ' sel' : ''}`} style={{ left: f.x, top: f.y }}>
      {f.state === 'down' && !f.carriedBy && <span className="sos">救出！ {Math.ceil(f.downUntil - so.t)}</span>}
      <span className="fname">{f.name}</span>
      <span className="fbody">{f.state === 'dead' ? '×' : down ? '…' : GUNS[f.gun].short.slice(0, 1)}</span>
      {!down && <span className="hp"><span style={{ width: `${(f.hp / f.maxHp) * 100}%`, background: hpColor(f.hp, f.maxHp) }} /></span>}
      {f.state === 'hide' && <span className="shield" aria-hidden="true" />}
      {f.reloadUntil > so.t && !down && <span className="reload">装填</span>}
    </div>
  );
}

function Battle({ so, snap }: { so: Sortie; snap: Snapshot }) {
  const ui = snap.ui;
  const [muted, setMutedState] = useState(isMuted());
  const vw = viewWidth();
  const rd = so.raid;
  const camX = rd ? 0 : Math.max(0, Math.min(WORLD_W - vw, so.squadX - vw * 0.32));
  const sel = so.allies.find((a) => a.id === ui.opSel) ?? null;
  const hideWhy = sel ? hideBlocker(so, sel.id) : '隊員を選ぶ';
  const healWhy = sel ? healBlocker(so, sel.id) : '隊員を選ぶ';
  const visible = (x: number) => x > camX - 80 && x < camX + vw + 80;
  const progress = Math.min(1, so.squadX / WORLD_W);
  const left = so.enemies.filter((e) => e.alive).length;
  const totalHp = so.enemies.reduce((a, e) => a + e.maxHp, 0);
  const enemyPct = totalHp ? so.enemies.reduce((a, e) => a + (e.alive ? e.hp : 0), 0) / totalHp : 0;
  const selSwitchWhy = sel ? switchBlocker(so, sel.id) : '隊員を選ぶ';
  return (
    <>
      <div className="opbar">
        {rd ? (
          <div className="grow raidhead">
            <b className="amber">ウェーブ {rd.wave} / {rd.waves}</b>
            <span className="gauge" aria-label={`${rd.targetName} ${Math.round((rd.baseHp / rd.baseMax) * 100)}%`}>
              <span className="gl">{rd.targetName}</span>
              <span className="gb"><span style={{ width: `${(rd.baseHp / rd.baseMax) * 100}%`, background: '#e2553f' }} /></span>
            </span>
          </div>
        ) : (
          <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <span className="sub">{so.title}／{so.place}</span>
            <div className="prog" aria-label={`進み具合 ${Math.round(progress * 100)}%`}>
              {AREA_NAME.map((n, i) => <span key={i} className={so.area >= i ? 'on' : ''}>{n}</span>)}
              <i style={{ left: `${progress * 100}%` }} />
            </div>
          </div>
        )}
        <span className="stat">撃破 <b className="amber">{so.kills}</b></span>
        {!rd && so.enemies.some((e) => e.kind === 'boss' && e.alive) && (
          <span className="stat" style={{ color: so.reinfWaves > 0 || so.nextReinf - so.t < 20 ? '#ff6b5b' : undefined }}>
            増援 <b>{Math.max(0, Math.ceil(so.nextReinf - so.t))}</b>秒
          </span>
        )}
        <div className="gauge" aria-label={`敵の残り体力 ${Math.round(enemyPct * 100)}%（残り${left}人）`}>
          <span className="gl">敵 残り{left}</span>
          <span className="gb"><span style={{ width: `${enemyPct * 100}%`, background: '#ff6b5b' }} /></span>
        </div>
        {[1, 2].map((v) => (
          <button key={v} type="button" className={`btn${ui.speed === v ? ' on' : ''}`} onClick={() => store.setSpeed(v)}>×{v}</button>
        ))}
        <button type="button" className="btn" onClick={() => { setMuted(!muted); setMutedState(!muted); }}>音{muted ? '×' : '○'}</button>
        <button type="button" className="btn" onClick={() => store.soRetreat()}>撤退</button>
      </div>

      <div className="world" style={{ height: WORLD_H }}>
        <div className="layer" style={{ width: WORLD_W, height: WORLD_H, transform: `translateX(${-camX}px)` }}>
          {rd ? (
            <>
              <div className="area" style={{ left: 0, width: RAID_SHORE_X, background: '#4a5058' }}><span className="aname">本部</span></div>
              <div className="area raidsea" style={{ left: RAID_SHORE_X, width: AREA_W - RAID_SHORE_X }}><span className="aname">海</span></div>
              <div className="raidbase" style={{ left: 4, width: RAID_BASE_X - 8 }}>{rd.targetName}</div>
            </>
          ) : Array.from({ length: AREAS }, (_, i) => (
            <div key={i} className="area" style={{ left: i * AREA_W, width: AREA_W, background: AREA_BG[i] }}>
              <span className="aname">{AREA_NAME[i]}</span>
            </div>
          ))}
          {so.props.filter((p) => visible(p.x)).map((p, i) => (
            <div key={i} className="prop" style={{ left: p.x - p.w / 2, top: p.y - p.h / 2, width: p.w, height: p.h,
              background: PROP_COLOR[p.kind][0], borderColor: PROP_COLOR[p.kind][1] }} />
          ))}
          {so.enemies.filter((e) => visible(e.x)).map((e) => <Unit key={e.id} f={e} so={so} />)}
          {so.allies.map((a) => <Unit key={a.id} f={a} so={so} selected={a.id === ui.opSel} />)}
          <Shots so={so} />
          {so.pops.map((p) => (
            <span key={p.id} className="pop" style={{ left: p.x, top: p.y - (so.t - p.t) * 30, opacity: 1 - (so.t - p.t) / 1.2 }}>{p.text}</span>
          ))}
        </div>
        {(() => {
          const boss = so.enemies.find((e) => e.kind === 'boss' && e.awake && e.alive);
          return boss ? (
            <div className="bossbar">
              <span>{boss.name}</span>
              <span className="gb"><span style={{ width: `${(boss.hp / boss.maxHp) * 100}%`, background: '#ff3b2b' }} /></span>
            </div>
          ) : null;
        })()}
        <div className="lines">
          {so.lines.slice(-2).map((l) => {
            const who = so.allies.find((a) => a.id === l.unitId);
            return <span key={l.id} className={l.danger ? 'danger' : ''}>{who?.name}：{l.text}</span>;
          })}
        </div>
      </div>

      <div className="controls">
        {so.allies.map((a) => {
          const down = a.state === 'down';
          const why = down ? rescueBlocker(so, a.id) : null;
          const crit = !!rd?.critical.includes(a.id);
          const going = so.allies.some((x) => x.rescueOf === a.id);
          return (
            <button key={a.id} type="button" className={`mcard2 st-${a.state}${ui.opSel === a.id ? ' on' : ''}${crit ? ' crit' : ''}`}
              onClick={() => store.soSelect(a.id)} disabled={a.state === 'dead' || a.state === 'out'}>
              <span className="row">
                <b className="clip"><Rank power={a.power} size={14} />{a.name}{crit && <span className="bad"> 瀕死</span>}</b>
              </span>
              {down ? (
                <span className="rescue">
                  {rd ? '伏せている（合間に下げる）' : going ? '救出中…' : why ? why : `救出 あと${Math.ceil(a.downUntil - so.t)}秒`}
                </span>
              ) : (
                <>
                  <span className="hpbig"><span style={{ width: `${(a.hp / a.maxHp) * 100}%`, background: hpColor(a.hp, a.maxHp) }} /></span>
                  <span className="magbar" aria-label={`弾倉 ${a.sidearm ? a.roundsPistol : a.roundsMain}/${a.sidearm ? GUNS.hg.mag : a.magSize}`}>
                    <span style={{ width: `${a.reloadUntil > so.t ? 0 : ((a.sidearm ? a.roundsPistol : a.roundsMain) / (a.sidearm ? GUNS.hg.mag : a.magSize)) * 100}%` }} />
                  </span>
                  <span className="row">
                    <span className={a.ammo < 1 && a.gun !== 'hg' ? 'bad' : ''}>
                      {a.gun === 'hg' ? '拳銃' : GUNS[a.gun].short} {a.gun === 'hg' ? pistolRoundsLeft(a) : roundsLeft(a)}<small className="sub">発</small>
                    </span>
                    {a.gun !== 'hg' && <span className={pistolRoundsLeft(a) < 1 ? 'bad' : ''}>拳銃 {pistolRoundsLeft(a)}<small className="sub">発</small></span>}
                  </span>
                  <span className="row">
                    <span className={a.medkits < 1 ? 'bad' : 'good'}>キット{a.medkits}</span>
                    <span className="kills">撃破<b>{a.kills}</b></span>
                    <span className="badges">
                      {a.state === 'hide' && <span className="bdg">隠れ</span>}
                      {a.sidearm && <span className="bdg">拳銃</span>}
                      {a.reloadUntil > so.t && <span className="bdg">装填</span>}
                      {a.rescueOf && <span className="bdg">救出</span>}
                      {a.fatigue !== 'fresh' && <span className="bdg" style={{ background: FATIGUE_COLOR[a.fatigue] }}>{FATIGUE_NAME[a.fatigue]}</span>}
                    </span>
                  </span>
                </>
              )}
            </button>
          );
        })}
        <div className="acts">
          <div className="firemode" role="group" aria-label="射撃方針">
            {FIRE_MODES.map((k) => (
              <button key={k} type="button" className={so.fireMode === k ? `on ${k}` : ''} aria-pressed={so.fireMode === k}
                onClick={() => store.soFireMode(k)} title={FIRE_MODE[k].desc}>
                {FIRE_MODE[k].name}
              </button>
            ))}
          </div>
          <div className="actrow">
            <button type="button" className="act" disabled={!!hideWhy} onClick={() => store.soHide()}>
              {sel?.state === 'hide' ? '戻る' : '隠れる'}
              {hideWhy && <small>{hideWhy}</small>}
            </button>
            <button type="button" className="act" disabled={!!healWhy} onClick={() => store.soHeal()}>
              回復
              <small>{healWhy ?? `キット${sel?.medkits ?? 0}`}</small>
            </button>
            <button type="button" className="act" disabled={!!selSwitchWhy} onClick={() => store.soSwitch()}>
              {sel?.sidearm ? '主武器' : '拳銃'}
              {selSwitchWhy && <small>{selSwitchWhy}</small>}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ───────── 結果 ─────────

function Summary({ snap }: { snap: Snapshot }) {
  const s = snap.ui.opSummary!;
  const head = s.result === 'success' ? '任務成功' : s.result === 'fail' ? '任務失敗' : '撤退';
  return (
    <div className="overlay">
      <div className="box" style={{ minWidth: 640 }}>
        <span style={{ fontSize: 22 }} className={s.result === 'success' ? 'good' : s.result === 'fail' ? 'bad' : 'amber'}>{head}　<span style={{ fontSize: 15, color: '#e6edf3' }}>{s.title}</span></span>
        <span>撃破 <b className="amber">{s.kills}</b>・使った弾薬 {s.ammoUsed}・使った救急キット {s.medkitsUsed}／
          <span className="muted">
            {Object.entries(s.gained).filter(([k]) => k !== 'medkit').map(([k, v]) => `${resName(k as never)} +${v}`).join('・') || ''}
          </span>
        </span>
        <table className="res">
          <thead>
            <tr><th>隊員</th><th>武器</th><th>撃破</th><th>命中率</th><th>与えた</th><th>受けた</th><th>使った弾</th><th>キット</th><th>戦闘力</th></tr>
          </thead>
          <tbody>
            {s.members.map((m) => (
              <tr key={m.name} className={m.state === 'dead' ? 'dead' : ''}>
                <td>{m.mvp && <span className="mvp">MVP</span>}{m.name}{m.state === 'dead' ? '（戦死）' : m.state === 'out' || m.state === 'down' ? '（負傷）' : ''}</td>
                <td>{m.weaponName}</td>
                <td className="amber">{m.kills}</td>
                <td>{Math.round(m.hitRate * 100)}%</td>
                <td>{m.dmgDealt}</td>
                <td>{m.dmgTaken}</td>
                <td>{m.roundsUsed}発</td>
                <td>{m.kitsUsed}</td>
                <td>
                  {m.state === 'dead' ? '—' : (
                    <>
                      <Rank power={m.powerAfter} size={12} />
                      {m.powerAfter > m.powerBefore ? <span className="good">{m.powerBefore}→{m.powerAfter}</span> : m.powerBefore}
                      {rankOf(m.powerAfter).rank !== rankOf(m.powerBefore).rank && <span className="amber">　ランクアップ！</span>}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {s.item && <span className="good">戦利品：{ITEM[s.item].name}（{SLOT_NAME[ITEM[s.item].slot]}）を手に入れた{ITEM[s.item].rare ? '　レア！' : ''}</span>}
        {s.recruits > 0 && <span className="good">捕虜を1人連れ帰った（人材タブで勧誘中）</span>}
        {s.dead.length > 0 && <span className="bad">戦死：{s.dead.join('・')}</span>}
        <button type="button" className="btn primary big" onClick={() => store.opClose()}>本部へ戻る</button>
      </div>
    </div>
  );
}
