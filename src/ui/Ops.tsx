import './ops.css';
import { busyMercs } from '../core/game';
import { trustTier, TRUST_NAME } from '../core/people';
import { BAND_MID, BAND_NEAR, GUNS, GUN_IDS, TRAIT_DESC, TRAIT_NAME, cpPeriodOf, mark, soldierOf } from '../core/ops/gear';
import {
  ALERT_MAX, COND_DESC, COND_NAME, MAP_W, NODE_GLYPH, NODE_NAME, OBJECTIVE_DESC, OBJECTIVE_NAME, OP_MAX_AMMO, OP_MEDKITS,
  movesFrom, objectiveOf, opCandidates, type Operation,
} from '../core/ops/operation';
import {
  ABORT_COST, COVER, CP_MAX, FIELD_W, ORDER_DESC, ORDER_IDS, ORDER_NAME, captainOf, coverFor, hitChance, isActive,
  orderBlocker, seenByCaptain, type Skirmish, type SUnit,
} from '../core/ops/skirmish';
import { store, type Snapshot } from '../store';
import { resName } from './format';

export function OpsScreen({ snap }: { snap: Snapshot }) {
  const { ui, op, sk } = snap;
  return (
    <div className="ops">
      {ui.opPrep ? <Prep snap={snap} /> : sk && op ? <Battle op={op} sk={sk} snap={snap} /> : op ? <OpMap op={op} snap={snap} /> : null}
      {ui.opSummary && <Summary snap={snap} />}
    </div>
  );
}

function Alert({ v }: { v: number }) {
  return (
    <div className="alert" aria-label={`警戒度 ${v}/${ALERT_MAX}`}>
      {Array.from({ length: ALERT_MAX }, (_, i) => (
        <span key={i} className={i < v ? (i >= 6 ? 'hot' : 'lit') : ''} />
      ))}
    </div>
  );
}

const hpColor = (hp: number, max: number) => (hp <= max * 0.35 ? '#ff6b5b' : '#4fd1c5');

// ───────── 出撃準備 ─────────

function Prep({ snap }: { snap: Snapshot }) {
  const { game, ui, now } = snap;
  const prep = ui.opPrep!;
  const m = game.missions.find((x) => x.id === prep.missionId);
  const cands = opCandidates(game, now, busyMercs(game));
  if (!m) return <p>任務が見つからない</p>;
  const obj = objectiveOf(m);
  const ammo = Math.min(OP_MAX_AMMO, Math.floor(game.resources.ammo));
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">出撃準備 ／ {OBJECTIVE_NAME[obj]}・{'★'.repeat(m.stars)}</span>
          <h1>{m.title}</h1>
        </div>
        <span className="muted">{OBJECTIVE_DESC[obj]}</span>
      </div>
      <div style={{ flex: 1, display: 'flex', gap: 10, minHeight: 0 }}>
        <div className="box" style={{ width: 300, display: 'flex', flexDirection: 'column', gap: 6, overflowY: 'auto' }}>
          <span>出せる傭兵（{cands.length}人）</span>
          {cands.length === 0 && <span className="muted">けがや勧誘中で、出せる傭兵がいない。</span>}
          {cands.map((c) => {
            const st = soldierOf(c);
            const on = prep.picks.some((p) => p.mercId === c.id);
            return (
              <button key={c.id} type="button" className={`card${on ? ' on' : ''}`} onClick={() => store.opTogglePick(c.id)} aria-pressed={on}>
                <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                  <span>{c.name}</span>
                  <span className="amber">戦闘力 {st.power}</span>
                </span>
                <span className="sub">
                  {st.traits.map((t) => TRAIT_NAME[t]).join('・')}／信頼：{TRUST_NAME[trustTier(c.trust)]}
                </span>
              </button>
            );
          })}
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
            {[0, 1, 2, 3].map((i) => {
              const p = prep.picks[i];
              const merc = p && game.mercs.find((x) => x.id === p.mercId);
              if (!p || !merc) {
                return (
                  <div key={i} className="box muted" style={{ minHeight: 120, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    空き（左から選ぶ）
                  </div>
                );
              }
              const st = soldierOf(merc);
              const g = GUNS[p.gun];
              return (
                <div key={i} className="box" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span>
                      {i === 0 && <span className="amber">【隊長】</span>}
                      {merc.name}
                      <span className="sub">　戦闘力 {st.power}</span>
                    </span>
                    {i !== 0 && (
                      <button type="button" className="gunbtn" onClick={() => store.opCaptain(merc.id)}>隊長にする</button>
                    )}
                  </div>
                  <span className="sub">
                    {st.traits.map((t) => `${TRAIT_NAME[t]}（${TRAIT_DESC[t]}）`).join('・')}
                  </span>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    {GUN_IDS.map((gid) => (
                      <button key={gid} type="button" className={`gunbtn${p.gun === gid ? ' on' : ''}`} onClick={() => store.opSetGun(merc.id, gid)}>
                        {GUNS[gid].short}
                      </button>
                    ))}
                  </div>
                  <span className="sub">
                    {g.name}：近{mark(g.range[0])} 中{mark(g.range[1])} 遠{mark(g.range[2])}　{g.desc}
                  </span>
                </div>
              );
            })}
          </div>
          <div className="box" style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
            <span>持ち物：弾薬 <span className="amber">{ammo}</span>（本部から）</span>
            <span>救急キット {OP_MEDKITS}</span>
            {obj === 'destroy' && <span>爆薬 1</span>}
            {prep.picks[0] && (() => {
              const cap = game.mercs.find((x) => x.id === prep.picks[0].mercId);
              if (!cap) return null;
              const st = soldierOf(cap);
              return <span className="muted">指揮ポイント：{cpPeriodOf(st.power, st.traits)}秒ごとに +1（隊長しだい）</span>;
            })()}
          </div>
          <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
            <button type="button" className="btn" onClick={() => store.opCancel()}>やめる</button>
            <button type="button" className="btn primary grow" disabled={prep.picks.length === 0 || ammo <= 0} onClick={() => store.opStart()}>
              {ammo <= 0 ? '弾薬がない' : `${prep.picks.length}人で出撃する`}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

// ───────── 作戦マップ ─────────

function OpMap({ op, snap }: { op: Operation; snap: Snapshot }) {
  const moves = movesFrom(op);
  const selId = snap.ui.opNode;
  const sel = selId ? op.nodes.find((n) => n.id === selId) : null;
  const selMove = selId ? moves.find((m) => m.to === selId) : undefined;
  const pos = (id: string) => op.nodes.find((n) => n.id === id)!;
  const walked = new Set<string>();
  for (let i = 1; i < op.path.length; i++) walked.add(`${op.path[i - 1]}>${op.path[i]}`);
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">{OBJECTIVE_NAME[op.objective]}・{'★'.repeat(op.stars)} ／ {op.place}</span>
          <h1>{op.title}</h1>
        </div>
        <span className="sub">警戒度</span>
        <Alert v={op.alert} />
      </div>
      <div style={{ flex: 1, display: 'flex', gap: 12, minHeight: 0 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 628 }}>
          <div className="map">
            <svg width={MAP_W} height={300} style={{ position: 'absolute', left: 0, top: 0 }} aria-hidden="true">
              {op.edges.map((e) => {
                const a = pos(e.from), b = pos(e.to);
                const done = walked.has(`${e.from}>${e.to}`) || walked.has(`${e.to}>${e.from}`);
                const next = e.from === op.at && selId === e.to;
                return (
                  <line key={e.from + e.to} x1={a.x} y1={a.y} x2={b.x} y2={b.y}
                    stroke={next ? '#f2b33d' : done ? '#4fd1c5' : '#3d5a78'} strokeWidth={3}
                    strokeDasharray={e.from === op.at ? '6 4' : undefined} />
                );
              })}
            </svg>
            {op.edges.filter((e) => e.cond).map((e) => {
              const a = pos(e.from), b = pos(e.to);
              const ok = e.from === op.at ? moves.find((m) => m.to === e.to)?.ok : true;
              return (
                <span key={'c' + e.from + e.to} className={`cond${ok ? '' : ' ng'}`} style={{ left: (a.x + b.x) / 2, top: (a.y + b.y) / 2 }}>
                  {COND_NAME[e.cond!]}
                </span>
              );
            })}
            {op.nodes.map((n) => {
              const can = moves.some((m) => m.to === n.id);
              const here = n.id === op.at;
              const size = n.kind === 'goal' ? 40 : 34;
              const cls = ['node', n.done && !here ? 'done' : '', n.revealed ? n.kind : 'hidden', can ? 'can' : '', selId === n.id ? 'sel' : '', here ? 'here' : ''].join(' ');
              const glyph = here ? '隊' : n.done && n.kind !== 'start' ? '済' : n.revealed ? NODE_GLYPH[n.kind] : '？';
              return (
                <div key={n.id}>
                  <button type="button" className={cls} disabled={!can} onClick={() => store.opSelectNode(n.id)}
                    style={{ left: n.x - size / 2, top: n.y - size / 2, opacity: 1 }}
                    aria-label={`${n.label}（${n.revealed ? NODE_NAME[n.kind] : '不明'}）`}>
                    {glyph}
                  </button>
                  <span className="nlabel" style={{ left: n.x - 45, top: n.y + size / 2 + 2 }}>
                    {n.label}
                    {n.revealed && !n.done && n.kind !== 'start' && n.kind !== 'goal' && <><br /><span className="muted">{NODE_NAME[n.kind]}</span></>}
                  </span>
                </div>
              );
            })}
            <span className="sub" style={{ position: 'absolute', left: 8, bottom: 4 }}>
              戦＝戦闘　見＝見張り　物＝物資　捕＝捕虜　罠　？＝不明　枠＝通る条件
            </span>
          </div>
          <div className="box" style={{ flex: 1, display: 'flex', gap: 10, alignItems: 'stretch' }}>
            {sel && selMove ? (
              <>
                <div className="grow" style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                  <span style={{ fontSize: 14 }}>{sel.label}{selMove.back ? '（戻る）' : ''}</span>
                  <span className={sel.revealed ? (sel.kind === 'fight' || sel.kind === 'goal' ? 'bad' : '') : 'muted'}>
                    {sel.done ? '片付いている' : sel.revealed ? NODE_NAME[sel.kind] : '中身は不明（未偵察）'}
                  </span>
                  {selMove.cond && (
                    <span className={selMove.ok ? 'amber' : 'bad'}>
                      {selMove.ok ? '条件OK：' : '通れない：'}{COND_DESC[selMove.cond]}
                    </span>
                  )}
                  <span className="sub">進むと警戒度 +1</span>
                </div>
                <button type="button" className="btn primary" style={{ width: 130 }} disabled={!selMove.ok} onClick={() => store.opMove()}>
                  この道で<br />進む
                </button>
              </>
            ) : (
              <span className="muted" style={{ alignSelf: 'center' }}>
                {moves.length > 0 ? '黄色い枠の地点から、次に進む場所を選ぶ。' : 'この先へ進める道がない。撤退しよう。'}
              </span>
            )}
          </div>
        </div>
        <div className="box" style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span style={{ fontSize: 14 }}>部隊</span>
          {op.squad.map((s) => (
            <div key={s.mercId} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
                <span>{s.captain ? '【隊長】' : ''}{s.name}</span>
                <span className="sub">{GUNS[s.gun].name}</span>
              </div>
              <div className="hp"><span style={{ width: `${(s.hp / s.maxHp) * 100}%`, background: hpColor(s.hp, s.maxHp) }} /></div>
              <span className={`sub${s.downed ? ' bad' : ''}`}>
                {s.downed ? '倒れている（帰還後に生死が決まる）' : `戦闘力 ${s.power}・${s.traits.map((t) => TRAIT_NAME[t]).join('・')}`}
              </span>
            </div>
          ))}
          <div style={{ height: 2, background: '#2b4560' }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '3px 10px', fontSize: 12 }}>
            <span>弾薬 <span className="amber">{op.ammo}</span></span>
            <span>救急キット {op.medkits}</span>
            {op.objective === 'destroy' && <span>爆薬 {op.explosives}</span>}
            <span>捕虜 {op.prisoners}</span>
            {Object.entries(op.loot).map(([k, v]) => (
              <span key={k}>{resName(k as never)} +{v}</span>
            ))}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2, fontSize: 11 }}>
            {op.log.slice(-3).map((l) => (
              <span key={l.id} className={l.kind === 'good' ? 'good' : l.kind === 'bad' ? 'bad' : 'muted'}>{l.text}</span>
            ))}
          </div>
          <div className="grow" />
          <button type="button" className="btn" onClick={() => store.opRetreat()}>撤退する（ここまでの戦果で帰還）</button>
        </div>
      </div>
    </>
  );
}

// ───────── 戦闘 ─────────

const COVER_COLOR: Record<string, [string, string]> = {
  crate: ['#4a3b2e', '#6b5640'],
  sandbag: ['#4a4632', '#6b6546'],
  container: ['#2e3e4a', '#46606e'],
  wall: ['#3a3f46', '#5a6068'],
};

function shadowPolys(sk: Skirmish, cap: SUnit | null) {
  if (!cap) return [];
  return sk.covers
    .filter((c) => c.hp > 0 && COVER[c.kind].tall)
    .map((c) => {
      const pts = [[c.x, c.y], [c.x + c.w, c.y], [c.x + c.w, c.y + c.h], [c.x, c.y + c.h]];
      const ang = pts.map(([x, y]) => Math.atan2(y - cap.y, x - cap.x));
      const iMin = ang.indexOf(Math.min(...ang));
      const iMax = ang.indexOf(Math.max(...ang));
      const far = (i: number) => [cap.x + Math.cos(ang[i]) * 2000, cap.y + Math.sin(ang[i]) * 2000];
      const poly = [pts[iMin], far(iMin), far(iMax), pts[iMax]];
      return { id: c.id, clip: `polygon(${poly.map(([x, y]) => `${x}px ${y}px`).join(', ')})` };
    });
}

function Battle({ op, sk, snap }: { op: Operation; sk: Skirmish; snap: Snapshot }) {
  const ui = snap.ui;
  const node = op.nodes.find((n) => n.id === op.fightNode);
  const cap = captainOf(sk);
  const al = sk.units.filter((u) => u.side === 'ally');
  const foes = sk.units.filter((u) => u.side === 'enemy');
  const selUnit = typeof ui.opSel === 'number' ? sk.units.find((u) => u.id === ui.opSel) ?? null : null;
  const isAll = ui.opSel === 'all';
  const shooters = isAll ? al.filter(isActive) : selUnit && isActive(selUnit) ? [selUnit] : [];
  const ids = isAll ? al.filter(isActive).map((u) => u.id) : selUnit ? [selUnit.id] : [];
  const cost = ids.length > 1 ? 2 : 1;
  const aimedIds = new Set(al.filter((u) => isActive(u) && u.aim && u.aimUntil > sk.t && u.aim.kind === 'unit').map((u) => (u.aim as { id: number }).id));
  const fogR = cap ? cap.sight : 0;
  const bandsFor = selUnit && isActive(selUnit) ? selUnit : null;
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">{op.title} ／ {sk.night ? '夜間（命中・視界↓）' : '昼'}</span>
          <h1>{node?.label ?? '戦闘'}：戦闘中　{Math.floor(sk.t / 60)}:{String(Math.floor(sk.t % 60)).padStart(2, '0')}</h1>
        </div>
        <span className="sub">警戒度</span>
        <Alert v={op.alert} />
        {[0.5, 1, 2].map((v) => (
          <button key={v} type="button" className={`btn${ui.speed === v ? ' on' : ''}`} style={{ minHeight: 32, padding: '0 8px' }} onClick={() => store.setSpeed(v)}>
            ×{v}
          </button>
        ))}
        <button type="button" className="btn" style={{ minHeight: 32 }} disabled={sk.cp < ABORT_COST || !!sk.outcome} onClick={() => store.skAbort()}>
          離脱（●{ABORT_COST}）
        </button>
      </div>

      <div className="field">
        {bandsFor && [0, 1, 2].map((i) => {
          const x0 = bandsFor.x + [0, BAND_NEAR, BAND_MID][i];
          const x1 = i < 2 ? bandsFor.x + [BAND_NEAR, BAND_MID][i] : FIELD_W;
          if (x0 >= FIELD_W) return null;
          return (
            <div key={i} style={{ position: 'absolute', top: 0, height: 250, left: x0, width: Math.max(0, Math.min(x1, FIELD_W) - x0),
              background: ['rgba(79,209,197,.07)', 'rgba(242,179,61,.06)', 'rgba(255,107,91,.05)'][i], borderLeft: '1px dashed #3d5a78' }}>
              <span className="sub" style={{ position: 'absolute', left: 4, bottom: 3 }}>
                {['近', '中', '遠'][i]} {mark(GUNS[bandsFor.gun].range[i])}
              </span>
            </div>
          );
        })}
        {sk.covers.map((c) => {
          const [bg, bd] = COVER_COLOR[c.kind];
          const broken = c.hp <= 0;
          const pct = Math.round((c.hp / c.maxHp) * 100);
          const hc = pct <= 25 ? '#ff6b5b' : pct <= 50 ? '#f2b33d' : '#8aa0b5';
          return (
            <div key={c.id} className="cover" style={{ left: c.x, top: c.y, width: c.w }}>
              <div className="cb" style={{ height: c.h, background: broken ? 'transparent' : bg, borderColor: broken ? '#3d4a56' : bd, borderStyle: broken ? 'dashed' : 'solid' }} />
              <div className="hp" style={{ height: 3 }}><span style={{ height: 3, width: `${pct}%`, background: hc }} /></div>
              <span className="cl" style={{ color: broken ? '#5a6672' : hc }}>{COVER[c.kind].name} {broken ? '破壊' : `${pct}%`}</span>
            </div>
          );
        })}
        {cap && (
          <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none',
            background: `radial-gradient(circle at ${cap.x}px ${cap.y}px, transparent 0, transparent ${fogR - 30}px, rgba(4,9,16,.8) ${fogR}px)` }} />
        )}
        {shadowPolys(sk, cap).map((p) => (
          <div key={p.id} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: 'rgba(4,9,16,.7)', clipPath: p.clip }} />
        ))}
        {al.filter((u) => isActive(u) && u.aim && u.aimUntil > sk.t).map((u) => {
          const a = u.aim!;
          const t = a.kind === 'unit' ? sk.units.find((x) => x.id === a.id) : sk.markers.find((x) => x.id === a.id);
          if (!t) return null;
          const dx = t.x - u.x, dy = t.y - u.y;
          return (
            <div key={'aim' + u.id} style={{ position: 'absolute', left: u.x, top: u.y, width: Math.hypot(dx, dy), height: 0, borderTop: '1px dashed #f2b33d',
              transformOrigin: '0 0', transform: `rotate(${Math.atan2(dy, dx)}rad)`, opacity: 0.8, pointerEvents: 'none' }} />
          );
        })}
        {al.map((u) => {
          const on = isAll || ui.opSel === u.id;
          const pend = u.pending ? (u.pending.kind === 'aim' ? '狙え' : ORDER_NAME[u.pending.kind]) : '';
          const low = u.hp <= u.maxHp * 0.35;
          if (u.withdrawn) return null;
          return (
            <button key={u.id} type="button" className="unit" style={{ left: u.x, top: u.y }} onClick={() => store.skSelect(u.id)} aria-label={`${u.name}を選ぶ`}>
              <span className="utag" style={{ color: '#0b1622', background: pend ? '#f2b33d' : 'transparent', padding: pend ? '0 3px' : 0 }}>{pend && `→${pend}`}</span>
              <span className="nm" style={{ color: u.downed ? '#5a6672' : low ? '#ff8a7a' : undefined }}>{u.captain ? '★' : ''}{u.name}</span>
              <span className="bd" style={{ borderColor: on ? '#f2b33d' : u.downed ? '#5a6672' : '#4fd1c5', color: u.downed ? '#5a6672' : '#4fd1c5' }}>
                {u.downed ? '×' : GUNS[u.gun].short.slice(0, 1)}
              </span>
              <span className="hp"><span style={{ width: `${(u.hp / u.maxHp) * 100}%`, background: hpColor(u.hp, u.maxHp) }} /></span>
            </button>
          );
        })}
        {foes.filter((e) => e.downed || seenByCaptain(sk, e)).map((e) => {
          if (e.downed && !(cap && Math.hypot(cap.x - e.x, cap.y - e.y) < fogR)) return null;
          const aimed = aimedIds.has(e.id);
          let tag = '';
          if (!e.downed && shooters.length > 0) {
            const p = isAll ? 1 - shooters.reduce((acc, s) => acc * (1 - hitChance(sk, s, e)), 1) : hitChance(sk, shooters[0], e);
            tag = `${isAll ? '全員で ' : '命中 '}${Math.round(p * 100)}%`;
          }
          const col = e.downed ? '#5a6672' : aimed ? '#f2b33d' : '#ff6b5b';
          const inCov = !e.downed && cap && coverFor(sk, e, cap);
          return (
            <button key={e.id} type="button" className="unit" style={{ left: e.x, top: e.y }} disabled={e.downed}
              onClick={() => store.skAim({ kind: 'unit', id: e.id })} aria-label={`${e.name}を狙わせる`}>
              <span className="utag amber">{tag}</span>
              <span className="nm" style={{ color: e.downed ? '#5a6672' : undefined }}>{e.name}{inCov ? '（遮蔽）' : ''}</span>
              <span className="bd" style={{ borderColor: col, color: col, boxShadow: aimed ? '0 0 0 3px rgba(242,179,61,.35)' : undefined }}>
                {e.downed ? '×' : aimed ? '◎' : '敵'}
              </span>
              <span className="hp"><span style={{ width: `${(e.hp / e.maxHp) * 100}%`, background: col }} /></span>
            </button>
          );
        })}
        {sk.markers.map((k) => (
          <button key={'m' + k.id} type="button" className="marker" style={{ left: k.x, top: k.y }} onClick={() => store.skAim({ kind: 'marker', id: k.id })}
            aria-label={`${k.from}の報告した敵のあたりを撃たせる`}>
            <span className="ring">？</span>
            <span className="sub amber">敵？</span>
            <span className="sub" style={{ fontSize: 9 }}>{k.from}の報告</span>
          </button>
        ))}
        <div className="log">
          {sk.reports.slice(-3).map((r) => {
            const who = sk.units.find((u) => u.id === r.unitId);
            return (
              <button key={r.id} type="button" className={r.kind} onClick={() => who && store.skSelect(who.id)}>
                {who?.name}：{r.text}
              </button>
            );
          })}
        </div>
        {sk.outcome && (
          <div className="overlay">
            <div className="box">
              <span style={{ fontSize: 18 }} className={sk.outcome === 'win' ? 'good' : 'bad'}>
                {sk.outcome === 'win' ? '敵を排除した' : sk.outcome === 'lose' ? '部隊が倒れた……' : '戦闘から離脱した'}
              </span>
              <span className="muted">
                倒した敵 {foes.filter((e) => e.downed).length}人・倒れた味方 {al.filter((u) => u.downed).length}人・残りの弾薬 {Math.floor(sk.ammo)}
              </span>
              <button type="button" className="btn primary" onClick={() => store.skContinue()}>作戦マップへ</button>
            </div>
          </div>
        )}
      </div>

      <div style={{ flex: 1, display: 'flex', gap: 10, minHeight: 0 }}>
        <div className="box" style={{ width: 200, display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <span>指揮ポイント</span>
            <span className="amber" style={{ fontSize: 17 }}>{sk.cp}<span className="sub"> / {CP_MAX}</span></span>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            {Array.from({ length: CP_MAX }, (_, i) => <span key={i} className={`pip${i < sk.cp ? ' on' : ''}`} />)}
          </div>
          <span className="sub">次の +1 まで（{sk.cpPeriod}秒ごと）</span>
          <div className="hp"><span style={{ width: `${sk.cp >= CP_MAX ? 100 : sk.cpProgress * 100}%`, background: '#8aa0b5' }} /></div>
          <span className="sub" style={{ marginTop: 4 }}>命令がない隊員は、その場から一番当てやすい敵を撃つ。</span>
          <span className="sub">弾薬 <span className="amber">{Math.floor(sk.ammo)}</span>・救急キット {sk.medkits}</span>
        </div>
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'grid', gridTemplateColumns: `58px repeat(${al.length}, minmax(0, 1fr))`, gap: 6 }}>
            <button type="button" className={`member${isAll ? ' on' : ''}`} style={{ alignItems: 'center', justifyContent: 'center' }} onClick={() => store.skSelect('all')}>
              <span style={{ fontSize: 14 }}>全員</span>
              <span className="amber" style={{ fontSize: 10 }}>費用×2</span>
            </button>
            {al.map((u) => {
              const aimT = u.aim && u.aimUntil > sk.t ? (u.aim.kind === 'unit' ? `${sk.units.find((x) => x.id === (u.aim as { id: number }).id)?.name}を狙う` : '「？」を撃つ') + ` 残り${Math.ceil(u.aimUntil - sk.t)}秒` : '';
              const status = u.withdrawn ? '戦場から離れた' : u.downed ? '倒れている' : u.pending ? `伝達中：${u.pending.kind === 'aim' ? '狙え' : ORDER_NAME[u.pending.kind]}` : u.dest ? '移動中' : aimT || (u.supportUntil > sk.t ? '援護中' : '射撃中');
              return (
                <button key={u.id} type="button" className={`member${isAll || ui.opSel === u.id ? ' on' : ''}`} onClick={() => store.skSelect(u.id)}>
                  <span style={{ display: 'flex', justifyContent: 'space-between', width: '100%', gap: 4 }}>
                    <span>{u.captain ? '★' : ''}{u.name}</span>
                    <span className="sub">戦闘力 {u.power}</span>
                  </span>
                  <span className="good" style={{ fontSize: 10 }}>{GUNS[u.gun].name}・{u.traits.map((t) => TRAIT_NAME[t]).join('・')}</span>
                  <span style={{ fontSize: 11 }} className={u.downed ? 'bad' : u.pending || aimT ? 'amber' : ''}>{status}</span>
                  <span className="hp"><span style={{ width: `${(u.hp / u.maxHp) * 100}%`, background: hpColor(u.hp, u.maxHp) }} /></span>
                </button>
              );
            })}
          </div>
          <div className="sub">
            {isAll ? '全員への命令（費用は2倍）' : selUnit ? `${selUnit.name}への命令（届くまで約 ${selUnit.lag}秒・${GUNS[selUnit.gun].name} 近${mark(GUNS[selUnit.gun].range[0])} 中${mark(GUNS[selUnit.gun].range[1])} 遠${mark(GUNS[selUnit.gun].range[2])}）` : '隊員か「全員」を選んで命令する'}
            <span className="amber">　敵をタップ＝その敵を狙わせる（{6}秒）</span>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 6 }}>
            {ORDER_IDS.map((k) => {
              const why = ids.length ? orderBlocker(sk, ids, k) : '隊員を選ぶ';
              return (
                <button key={k} type="button" className="order" disabled={!!why} title={why ?? ORDER_DESC[k]} onClick={() => store.skOrder(k)}>
                  <span style={{ fontSize: 12 }}>{ORDER_NAME[k]}</span>
                  <span className="amber" style={{ fontSize: 10 }}>{k === 'medkit' && isAll ? '1人ずつ' : '●'.repeat(cost)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

// ───────── 結果 ─────────

function Summary({ snap }: { snap: Snapshot }) {
  const s = snap.ui.opSummary!;
  const head = s.result === 'success' ? '作戦成功' : s.result === 'fail' ? '作戦失敗' : '撤退';
  return (
    <div className="overlay">
      <div className="box">
        <span style={{ fontSize: 20 }} className={s.result === 'success' ? 'good' : s.result === 'fail' ? 'bad' : 'amber'}>{head}</span>
        <span>{s.title}</span>
        <span className="muted">
          手に入れたもの：
          {Object.entries(s.gained).filter(([k]) => k !== 'ammo').map(([k, v]) => `${resName(k as never)} +${v}`).join('・') || 'なし'}
        </span>
        <span className="muted">使った弾薬 {s.ammoUsed}</span>
        {s.recruits > 0 && <span className="good">捕虜 {s.recruits}人を連れ帰った（人材タブで勧誘中）</span>}
        {s.injured.length > 0 && <span className="amber">負傷：{s.injured.join('・')}</span>}
        {s.dead.length > 0 && <span className="bad">戦死：{s.dead.join('・')}</span>}
        <button type="button" className="btn primary" onClick={() => store.opClose()}>本部へ戻る</button>
      </div>
    </div>
  );
}

