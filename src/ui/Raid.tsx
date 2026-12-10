import { busyMercs } from '../core/game';
import { GUNS, soldierOf } from '../core/ops/gear';
import { weaponOf } from '../core/ops/equipment';
import { FATIGUE_COLOR, FATIGUE_NAME, fatigueOf, tierOf } from '../core/ops/fatigue';
import { candidates, roundsLeft, type Sortie } from '../core/ops/sortie';
import {
  POSTS, POST_SLOTS, RAID_TRAIT_NAME, facilityName, nextNight, raidDue, raidPlan, raidPrepBlocker, supplyAllCost, supplyNeed, weaponPosition,
  type PostId, type RaidTrait,
} from '../core/raid';
import { POSITION_NAME } from '../core/characters';
import { weeksToRaid, dateOf } from '../core/clock';
import type { GameState } from '../core/types';
import { store, type Snapshot } from '../store';
import { PostFortSlots } from './Forts';
import { fmtNum, resName } from './format';
import { Rank } from './Rank';

// ───────── 本部に出す予告 ─────────

export function RaidNotice({ game }: { game: GameState }) {
  const due = raidDue(game);
  const plan = raidPlan(game, nextNight(game));
  const weeks = due ? 0 : weeksToRaid(game.week);
  return (
    <div className="raid-notice">
      <b className="rn-big">{due ? '今夜' : `${weeks}週`}</b>
      <div className="rn-t">
        <div>第{plan.night}夜の襲撃{plan.big ? '（大襲撃）' : ''}　<small>{dateOf(plan.week).label}</small></div>
        <div>
          <span className="rn-tag">{RAID_TRAIT_NAME[plan.trait as RaidTrait]}</span>
          <span className="rn-tag">ウェーブ {plan.waves}</span>
        </div>
        <div>狙われる：<b className="rn-target">{facilityName(plan.target)}</b>　<small>負けると、直すまで生産が止まる</small></div>
      </div>
      {due && (
        <button type="button" className="primary pbig rn-go" onClick={() => store.raidOpen()}>
          持ち場を決める
        </button>
      )}
    </div>
  );
}

// ───────── 持ち場を決める ─────────

export function RaidPrep({ snap }: { snap: Snapshot }) {
  const { game, ui, now } = snap;
  /** その持ち場でいちばん戦闘力の低い隊員が兵器に付く */
  const crewName = (here: { mercId: number }[]) => {
    const ms = here.map((p) => game.mercs.find((m) => m.id === p.mercId)).filter((m) => m) as typeof game.mercs;
    if (!ms.length) return '';
    return [...ms].sort((a, b) => soldierOf(a).power - soldierOf(b).power)[0].name;
  };
  const picks = ui.raidPrep!.picks;
  const plan = raidPlan(game, nextNight(game));
  const cands = candidates(game, now, busyMercs(game));
  const reserve = cands.filter((m) => !picks.some((p) => p.mercId === m.id));
  const why = raidPrepBlocker(game, picks);
  const nextPost = (cur: PostId | null): PostId | null => {
    // 押すたびに 桟橋 → 機銃座 → 屋上 → 外す の順に回す（空きのある持ち場だけ）
    const order: (PostId | null)[] = ['pier', 'nest', 'roof', null];
    const start = order.indexOf(cur);
    for (let k = 1; k <= order.length; k++) {
      const p = order[(start + k) % order.length];
      if (p === null || picks.filter((x) => x.post === p).length < POST_SLOTS) return p;
    }
    return null;
  };
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">第{plan.night}夜の襲撃・{RAID_TRAIT_NAME[plan.trait as RaidTrait]}・ウェーブ {plan.waves}</span>
          <h1>持ち場を決める</h1>
        </div>
        <span className="muted">狙われる：<span className="bad">{facilityName(plan.target)}</span></span>
      </div>
      <div className="rp-main">
        <div className="rp-posts">
          {POSTS.map((post) => {
            const here = picks.filter((p) => p.post === post.id);
            return (
              <div key={post.id} className="box rp-post">
                <div className="rp-head"><b>{post.name}</b><span className="sub">{POSITION_NAME[post.position]}・{POST_SLOTS}人</span></div>
                {Array.from({ length: POST_SLOTS }, (_, k) => {
                  const p = here[k];
                  const m = p && game.mercs.find((x) => x.id === p.mercId);
                  if (!m) return <div key={k} className="rp-slot empty">空き</div>;
                  const st = soldierOf(m);
                  const w = weaponOf(m);
                  const fit = weaponPosition(w.type) === post.position;
                  return (
                    <button key={k} type="button" className="rp-slot" onClick={() => store.raidAssign(m.id, nextPost(post.id))}>
                      <b><Rank power={st.power} size={13} />{m.name}</b>
                      <span className={fit ? 'sub' : 'amber'}>{GUNS[w.type].short}・{w.name}{fit ? '' : '（立ち位置が違う）'}</span>
                    </button>
                  );
                })}
                <PostFortSlots game={game} post={post.id} />
                {game.posts[post.id].weapon !== null && (
                  <span className="sub">{crewName(here) ? `兵器には${crewName(here)}が付く（自分の銃は撃たない）` : '兵器に付く隊員がいない'}</span>
                )}
              </div>
            );
          })}
        </div>
        <div className="rp-reserve">
          <span className="sub">控え（押すと持ち場へ）</span>
          {reserve.map((m) => {
            const f = fatigueOf(game, m, now);
            return (
              <button key={m.id} type="button" className="btn" onClick={() => store.raidAssign(m.id, nextPost(null))}>
                <Rank power={soldierOf(m).power} size={12} />{m.name}
                <span className="sub">　{GUNS[weaponOf(m).type].short}</span>
                {f >= 35 && <span style={{ color: FATIGUE_COLOR[tierOf(f)] }}>　{FATIGUE_NAME[tierOf(f)]}</span>}
              </button>
            );
          })}
          {reserve.length === 0 && <span className="muted">控えはいない</span>}
        </div>
      </div>
      <div className="rp-foot">
        <span className="muted">隊員を押すと 桟橋 → 機銃座 → 屋上 → 控え の順に動く。弾とキットは持てるだけ持つ</span>
        {why && <span className="bad">{why}</span>}
        <button type="button" className="btn" onClick={() => store.raidCancel()}>やめる</button>
        <button type="button" className="btn primary rp-go" disabled={!!why} onClick={() => store.raidStart()}>
          迎え撃つ（{picks.length}人）
        </button>
      </div>
    </>
  );
}

// ───────── ウェーブの合間 ─────────

export function RaidBreak({ so }: { so: Sortie; snap: Snapshot }) {
  const rd = so.raid!;
  const inBattle = so.allies.filter((a) => a.state === 'fight' || a.state === 'hide');
  const cost = supplyAllCost(so);
  return (
    <>
      <div className="opbar">
        <div className="grow">
          <span className="sub">{so.title}</span>
          <h1>ウェーブ {rd.wave} を撃退　<span className="sub">次はウェーブ {rd.wave + 1}{rd.wave + 1 === rd.waves ? '（最後）' : ''}</span></h1>
        </div>
        <span>倉庫の弾 <b className="amber">{fmtNum(rd.stockAmmo)}</b>発・キット <b className="amber">{rd.stockKits}</b></span>
        <span>{rd.targetName} <b className={rd.baseHp < rd.baseMax * 0.5 ? 'bad' : 'good'}>{Math.round((rd.baseHp / rd.baseMax) * 100)}%</b></span>
      </div>
      <div className="rb-main">
        <div className="rb-list">
          {so.allies.filter((a) => a.state !== 'dead').map((a) => {
            const crit = rd.critical.includes(a.id);
            const out = a.state === 'out';
            const need = supplyNeed(a);
            return (
              <div key={a.id} className={`box rb-row${crit && !out ? ' crit' : ''}${out ? ' out' : ''}`}>
                <b className="rb-name">{a.name}</b>
                <span className="rb-hp">
                  {out ? <span className="muted">下げた（重傷）</span> : (
                    <>
                      <span className={crit ? 'bad' : ''}>{crit ? '瀕死' : 'HP'} {Math.round((a.hp / a.maxHp) * 100)}%</span>
                      <span className="hpbig"><span style={{ width: `${(a.hp / a.maxHp) * 100}%`, background: crit ? '#ff4a3a' : '#4fd1c5' }} /></span>
                    </>
                  )}
                </span>
                {!out && <span className="rb-ammo sub">{GUNS[a.gun].short} {roundsLeft(a)}発{need > 0 ? `（あと${need}本入る）` : ''}</span>}
                {!out && crit && <span className="bad rb-warn">このまま出して倒れると戦死</span>}
                {!out && (
                  <span className="rb-acts">
                    <button type="button" className={`btn${crit ? ' danger' : ''}`} onClick={() => store.raidAct('pull', a.id)}>下げる</button>
                    <button type="button" className="btn" disabled={rd.stockKits < 1 || a.hp >= a.maxHp * 0.5} onClick={() => store.raidAct('heal', a.id)}>救護所</button>
                    <button type="button" className="btn" disabled={need < 1} onClick={() => store.raidAct('supply', a.id)}>補給</button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <div className="box rb-side">
          <button type="button" className="btn" disabled={cost <= 0} onClick={() => store.raidSupplyAll()}>
            全員に補給<br /><span className="sub">弾 -{fmtNum(cost)}発</span>
          </button>
          <span className="muted">救護所：キット1つで HP を半分まで戻す（瀕死は消えない）</span>
          <span className="grow" />
          <button type="button" className="btn primary" disabled={inBattle.length === 0} onClick={() => store.raidNext()}>次のウェーブへ</button>
          <button type="button" className="btn danger" onClick={() => store.soRetreat()}>
            撤退する<br /><span className="sub">{rd.targetName}は壊れるが、人は守れる</span>
          </button>
        </div>
      </div>
    </>
  );
}

// ───────── 結果 ─────────

export function RaidResult({ snap }: { snap: Snapshot }) {
  const s = snap.ui.raidSummary!;
  const head = s.result === 'win' ? '撃退' : s.result === 'retreat' ? '撤退' : '突破された';
  return (
    <div className="overlay">
      <div className="box rr">
        <span className="rr-head">
          <span className={s.result === 'win' ? 'good' : s.result === 'retreat' ? 'amber' : 'bad'}>第{s.night}夜　{head}</span>
          <span className="sub">{s.broken ? `${s.target}が壊れた（本部で人を回して直す）` : `${s.target}は無事`}</span>
        </span>
        <div className="rr-waves">
          {Array.from({ length: s.waves }, (_, i) => (
            <span key={i} className={i < s.wavesCleared ? 'ok' : 'ng'}>ウェーブ{i + 1}</span>
          ))}
        </div>
        <div className="rr-grid">
          <div><b>報酬</b>
            <span className="amber">{Object.entries(s.gained).map(([k, v]) => `${resName(k as never)} +${v}`).join('・') || 'なし'}</span>
          </div>
          <div><b>使ったもの</b><span>弾 -{fmtNum(s.ammoUsed)}発・キット -{s.kitsUsed}</span></div>
          <div><b>隊員</b>
            <span className={s.dead.length ? 'bad' : ''}>戦死 {s.dead.length ? s.dead.join('・') : 'なし'}</span>
            <span>重傷 {s.injured.length ? s.injured.join('・') : 'なし'}</span>
          </div>
        </div>
        <button type="button" className="btn primary" onClick={() => store.raidClose()}>本部へ戻る</button>
      </div>
    </div>
  );
}
