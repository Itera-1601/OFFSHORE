import { useState, type ReactNode } from 'react';
import { salaryOf, salaryOfMerc } from '../core/calendar';
import { CHAR, CHARS, ENHANCE_MAX, ENHANCE_POWER, POSITION_NAME, SALARY, SCOUT, SCOUT_COST, SKILL_DESC, SKILL_NAME, SORTIE_FEE, UNIT, UNITS, rarityOf, unitRate, type ScoutKind } from '../core/characters';
import { headcount, mercCapacity } from '../core/game';
import { TRUST_NAME, isInjured, trustTier, type Merc } from '../core/people';
import { GUNS, TRAIT_DESC, TRAIT_NAME, aptOf, growthOf, soldierOf } from '../core/ops/gear';
import { FATIGUE_COLOR, FATIGUE_NAME, fatigueOf, tierOf } from '../core/ops/fatigue';
import { canEnhance, scoutBlocker, type ScoutOutcome } from '../core/scout';
import { FAVORED } from '../core/research';
import type { GameState } from '../core/types';
import { store, type Snapshot } from '../store';
import { fmtNum, fmtTime } from './format';
import { Rank } from './Rank';

const TRUST_COLOR = { distrust: '#e2553f', normal: '#a9b8c4', loyal: '#8fc1dc', devoted: '#e8c547' };

type View = { kind: 'list' } | { kind: 'detail'; id: number } | { kind: 'scout' };

/** 立ち絵。今は部隊の色の仮の絵（Gemini の絵ができたら差し替える） */
export function Portrait({ charId, className = '' }: { charId?: string; className?: string }) {
  const ch = charId ? CHAR[charId] : undefined;
  const [a, b] = ch ? UNIT[ch.unit].color : ['#5a6470', '#2b323a'];
  return (
    <div className={`portrait ${className}`} style={{ background: `linear-gradient(160deg, ${a}, ${b})` }}>
      <svg viewBox="0 0 100 120" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
        <circle cx="50" cy="44" r="19" fill="rgba(0,0,0,.45)" />
        <path d="M14 120 C16 86 32 72 50 72 C68 72 84 86 86 120 Z" fill="rgba(0,0,0,.45)" />
      </svg>
      <span className="pt-tmp">仮の絵</span>
    </div>
  );
}

const Stars = ({ n }: { n: number }) => <span className="stars">{'★'.repeat(n)}</span>;

const Pips = ({ n }: { n: number }) => (
  <span className="pips" aria-label={`強化 ${n}回`}>
    {'◆'.repeat(n)}
    <i>{'◆'.repeat(ENHANCE_MAX - n)}</i>
  </span>
);

/** 同じキャラが2人以上いるとき、2人目以降に付ける札 */
function copyLabel(game: GameState, m: Merc): string {
  if (!m.charId) return '';
  const same = game.mercs.filter((x) => x.charId === m.charId).sort((a, b) => a.id - b.id);
  const i = same.findIndex((x) => x.id === m.id);
  return i > 0 ? `${i + 1}人目` : '';
}

export function PeopleView({ snap }: { snap: Snapshot }) {
  const { game } = snap;
  const [view, setView] = useState<View>({ kind: 'list' });
  const [reveal, setReveal] = useState<ScoutOutcome | null>(null);
  const detail = view.kind === 'detail' ? game.mercs.find((m) => m.id === view.id) : undefined;

  const doScout = (kind: ScoutKind) => {
    const out = store.scout(kind);
    if (out?.kind === 'new') setReveal(out);
  };

  return (
    <>
      {view.kind === 'scout' ? (
        <ScoutCenter />
      ) : detail ? (
        <DetailCenter game={game} now={snap.now} m={detail} />
      ) : (
        <ListCenter game={game} now={snap.now} onPick={(id) => setView({ kind: 'detail', id })} />
      )}
      <aside className="panel">
        {view.kind === 'scout' ? (
          <ScoutPanel game={game} onScout={doScout} onBack={() => setView({ kind: 'list' })} />
        ) : detail ? (
          <DetailPanel game={game} m={detail} onBack={() => setView({ kind: 'list' })} />
        ) : (
          <ListPanel game={game} now={snap.now} onScout={() => setView({ kind: 'scout' })} />
        )}
      </aside>
      {game.scoutResult && <DupModal game={game} />}
      {!game.scoutResult && reveal && <NewModal charId={reveal.charId} onClose={() => setReveal(null)} />}
    </>
  );
}

// ───────── 一覧 ─────────

function ListCenter({ game, now, onPick }: { game: GameState; now: number; onPick: (id: number) => void }) {
  const mercs = [...game.mercs].map((m) => ({ m, st: soldierOf(m) })).sort((a, b) => b.st.power - a.st.power);
  return (
    <section className="center">
      <div className="center-head">
        <h2>隊員 {headcount(game)} / {mercCapacity(game)}</h2>
        <small>タップで詳しく</small>
      </div>
      <ul className="roster">
        {mercs.map(({ m, st }) => {
          const ch = m.charId ? CHAR[m.charId] : undefined;
          const f = fatigueOf(game, m, now);
          const inj = isInjured(m, now);
          const distrust = trustTier(m.trust) === 'distrust';
          const copy = copyLabel(game, m);
          return (
            <li key={m.id}>
              <button type="button" className={`rcard${game.adjutant === m.id ? ' adj' : ''}`} onClick={() => onPick(m.id)}>
                <Portrait charId={m.charId} />
                <span className="rc-rank"><Rank power={st.power} /></span>
                {ch && <span className="rc-pos">{POSITION_NAME[ch.position]}</span>}
                {(inj || distrust || copy) && (
                  <span className="rc-note">{inj ? `けが ${fmtTime(m.injuredUntil - now)}` : distrust ? '不信' : copy}</span>
                )}
                <span className="rc-name">{m.name}</span>
                <span className="rc-unit">{ch ? UNIT[ch.unit].name : '傭兵'}</span>
                <span className="rc-fat" aria-label={`疲労 ${Math.round(f)}`}>
                  <b style={{ width: `${Math.max(0, 100 - f)}%`, background: FATIGUE_COLOR[tierOf(f)] }} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function ListPanel({ game, now, onScout }: { game: GameState; now: number; onScout: () => void }) {
  const ready = game.mercs.filter((m) => !isInjured(m, now) && trustTier(m.trust) !== 'distrust').length;
  const injured = game.mercs.filter((m) => isInjured(m, now)).length;
  const adj = game.mercs.find((m) => m.id === game.adjutant);
  return (
    <>
      <h1>人材</h1>
      <dl className="stats">
        <dt>出撃できる</dt><dd>{ready}人</dd>
        <dt>けが</dt><dd>{injured}人</dd>
        <dt>給料</dt><dd className="neg">-{fmtNum(salaryOf(game))}/週</dd>
        <dt>副官</dt><dd>{adj ? adj.name : 'なし'}</dd>
      </dl>
      <button type="button" className="primary pbig scout-btn" onClick={onScout}>
        スカウト
        <small>資金 {SCOUT_COST.funds}・名声 {SCOUT_COST.fame}</small>
      </button>
    </>
  );
}

// ───────── 詳細 ─────────

function DetailCenter({ game, now, m }: { game: GameState; now: number; m: Merc }) {
  const ch = m.charId ? CHAR[m.charId] : undefined;
  const st = soldierOf(m);
  const f = fatigueOf(game, m, now);
  const tier = trustTier(m.trust);
  return (
    <section className="center">
      <div className="pdetail">
        <Portrait charId={m.charId} className="big" />
        <div className="pd-info">
          {ch && (
            <div className="pd-unit">
              <span className="unit-tag" style={{ background: UNIT[ch.unit].color[0] }}>{UNIT[ch.unit].name}</span>
              <Stars n={rarityOf(ch.id)} />
            </div>
          )}
          <div className="pd-name">{m.name}<small>{copyLabel(game, m)}</small></div>
          <dl className="stats">
            {ch && (<><dt>立ち位置</dt><dd>{POSITION_NAME[ch.position]}</dd></>)}
            <dt>戦闘力</dt>
            <dd><Rank power={st.power} /> {st.power}{growthOf(m) > 0 && <small className="good"> 経験 +{growthOf(m)}</small>}</dd>
            <dt>得意</dt><dd>{GUNS[aptOf(m)].name}</dd>
            <dt>強化</dt><dd><Pips n={m.enhance ?? 0} /></dd>
            <dt>給料</dt><dd>{salaryOfMerc(m)}/週</dd>
            {ch && (<><dt>出撃費</dt><dd>{SORTIE_FEE[rarityOf(ch.id)] || 'なし'}</dd></>)}
            <dt>疲労</dt><dd style={{ color: FATIGUE_COLOR[tierOf(f)] }}>{FATIGUE_NAME[tierOf(f)]} {Math.round(f)}</dd>
            <dt>信頼</dt><dd style={{ color: TRUST_COLOR[tier] }}>{TRUST_NAME[tier]} {Math.floor(m.trust)}</dd>
          </dl>
          <div className="pd-traits">
            {st.traits.map((t) => (
              <span key={t} className="trait" title={TRAIT_DESC[t]}>{TRAIT_NAME[t]}</span>
            ))}
          </div>
          {ch?.skill && (
            <p className="pd-skill"><b>技：{SKILL_NAME[ch.skill]}</b> {SKILL_DESC[ch.skill]}</p>
          )}
          {isInjured(m, now) && <p className="reason">けが あと{fmtTime(m.injuredUntil - now)}</p>}
        </div>
      </div>
    </section>
  );
}

const ADJ_HINT = (p: keyof typeof FAVORED) => FAVORED[p].map((g) => GUNS[g].name).join('・');

function DetailPanel({ game, m, onBack }: { game: GameState; m: Merc; onBack: () => void }) {
  const ch = m.charId ? CHAR[m.charId] : undefined;
  const isAdj = game.adjutant === m.id;
  return (
    <>
      <h1>操作</h1>
      <button type="button" className="small pbig" disabled={isAdj} onClick={() => store.setAdjutant(m.id)}>
        {isAdj ? '副官' : '副官にする'}
      </button>
      {ch && <p className="desc">研究で出やすい：{ADJ_HINT(ch.position)}</p>}
      <button type="button" className="small pbig back-btn to-bottom" onClick={onBack}>一覧へ戻る</button>
    </>
  );
}

// ───────── スカウト ─────────

function ScoutCenter() {
  const units = [...UNITS].sort((a, b) => b.rarity - a.rarity);
  return (
    <section className="center">
      <div className="center-head">
        <h2>スカウト</h2>
        <small>1部隊に1人。誰が来るかは運</small>
      </div>
      <ul className="unit-rates">
        {units.map((u) => {
          const ch = CHARS.find((c) => c.unit === u.id)!;
          return (
            <li key={u.id}>
              <span className="sw" style={{ background: u.color[0] }} />
              <span className="ur-t">
                <b>{u.name}</b>
                <small>{u.country}・{POSITION_NAME[ch.position]}・{u.style}</small>
              </span>
              <span className="ur-r">
                <span className="stars">{'★'.repeat(u.rarity)}</span>
                <small>{pct(unitRate(u, 'normal'))}・大型 {pct(unitRate(u, 'large'))}</small>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const pct = (x: number) => (x >= 0.1 ? `${Math.round(x * 100)}%` : `${Math.round(x * 1000) / 10}%`);

function ScoutPanel({ game, onScout, onBack }: { game: GameState; onScout: (k: ScoutKind) => void; onBack: () => void }) {
  return (
    <>
      <h1>スカウト</h1>
      <dl className="stats">
        <dt>隊員</dt><dd>{headcount(game)} / {mercCapacity(game)}</dd>
        <dt>名声</dt><dd>{fmtNum(game.resources.fame)}</dd>
      </dl>
      <p className="desc">名声は任務で上がる。大型は高いが、★3以上しか来ない</p>
      {(['normal', 'large'] as ScoutKind[]).map((k) => {
        const why = scoutBlocker(game, k);
        return (
          <button key={k} type="button" className={`${k === 'normal' ? 'primary' : 'small'} pbig${k === 'normal' ? ' scout-btn' : ''}`} disabled={!!why} onClick={() => onScout(k)}>
            {SCOUT[k].name}
            <small>{why ?? `資金 ${fmtNum(SCOUT[k].cost.funds)}・名声 ${SCOUT[k].cost.fame}`}</small>
          </button>
        );
      })}
      <button type="button" className="small pbig back-btn" onClick={onBack}>一覧へ戻る</button>
    </>
  );
}

// ───────── 結果 ─────────

function RevealBody({ charId, children }: { charId: string; children: ReactNode }) {
  const ch = CHAR[charId];
  return (
    <div className="reveal">
      <Portrait charId={charId} className="rv" />
      <div className="rv-info">
        <div className="pd-unit">
          <span className="unit-tag" style={{ background: UNIT[ch.unit].color[0] }}>{UNIT[ch.unit].name}</span>
          <Stars n={rarityOf(charId)} />
        </div>
        <div className="pd-name">{ch.name}</div>
        <p className="desc">{POSITION_NAME[ch.position]}・{GUNS[ch.gun].name}・{ch.traits.map((t) => TRAIT_NAME[t]).join('・')}</p>
        {children}
      </div>
    </div>
  );
}

function NewModal({ charId, onClose }: { charId: string; onClose: () => void }) {
  return (
    <div className="week-dim" role="dialog" aria-label="スカウトの結果">
      <RevealBody charId={charId}>
        <p className="new-tag">仲間になった</p>
        <button type="button" className="primary pbig" onClick={onClose}>OK</button>
      </RevealBody>
    </div>
  );
}

function DupModal({ game }: { game: GameState }) {
  const r = game.scoutResult!;
  const m = game.mercs.find((x) => x.id === r.dupOf);
  const n = m?.enhance ?? 0;
  const ch = CHAR[r.charId];
  const okEnh = canEnhance(game);
  return (
    <div className="week-dim" role="dialog" aria-label="スカウトの結果（被り）">
      <RevealBody charId={r.charId}>
        <p className="dup-tag">もう1人いる（強化 <Pips n={n} />）</p>
        <div className="choice">
          <button type="button" className="primary pbig" disabled={!okEnh} onClick={() => store.resolveScout('enhance')}>
            強化の素材にする
            <small>{okEnh ? `戦闘力 +${ENHANCE_POWER}・強化 ${n + 1}回目` : '強化は上限'}</small>
          </button>
          <button type="button" className="small pbig" onClick={() => store.resolveScout('hire')}>
            2人目として雇う
            <small>給料 {SALARY[rarityOf(ch.id)]}/週・枠 {headcount(game) + 1}/{mercCapacity(game)}</small>
          </button>
        </div>
      </RevealBody>
    </div>
  );
}
