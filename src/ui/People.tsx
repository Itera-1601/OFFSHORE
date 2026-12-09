import { PER_WEEK } from '../core/clock';
import { headcount, mercCapacity } from '../core/game';
import { TRUST_NAME, isInjured, isRecruited, originOf, trustTier } from '../core/people';
import { GUNS, TRAIT_DESC, TRAIT_NAME, aptOf, battleStats, growthOf, soldierOf } from '../core/ops/gear';
import type { Snapshot } from '../store';
import { fmtTime } from './format';
import { FATIGUE_COLOR, FATIGUE_NAME, fatigueOf, freshIn, recoveryPerHour, tierOf } from '../core/ops/fatigue';
import { Rank } from './Rank';

const TRUST_COLOR = { distrust: '#e2553f', normal: '#a9b8c4', loyal: '#8fc1dc', devoted: '#e8c547' };

export function PeopleView({ snap }: { snap: Snapshot }) {
  const { game, now } = snap;
  const mercs = [...game.mercs]
    .map((m) => ({ m, st: soldierOf(m) }))
    .sort((a, b) => b.st.power - a.st.power);
  const ready = mercs.filter(({ m }) => isRecruited(m, now) && !isInjured(m, now) && trustTier(m.trust) !== 'distrust').length;
  const injured = mercs.filter(({ m }) => isInjured(m, now)).length;
  const recruiting = mercs.filter(({ m }) => !isRecruited(m, now)).length;
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>傭兵 {headcount(game)} / {mercCapacity(game)}</h2>
          <small>戦闘力の高い順。兵舎を強化すると上限が増える</small>
        </div>
        <ul className="unitlist">
          {mercs.map(({ m, st }) => {
            const tier = trustTier(m.trust);
            const rec = !isRecruited(m, now);
            const inj = isInjured(m, now);
            const bs = battleStats(st.power, st.traits, 'ar');
            return (
              <li key={m.id}>
                <div className="merc">
                  <span className="uname">
                    <b>
                      <Rank power={st.power} />
                      {m.name}
                      {originOf(m) && <small className="sub">　{originOf(m)}</small>}
                      {m.fromPrisoner && <small className="tag">元捕虜</small>}
                    </b>
                    <small className="apts">
                      <span className="hi">戦闘力 {st.power}</span>
                      {growthOf(m) > 0 && <span className="good">（経験で +{growthOf(m)}）</span>}
                      <span>{st.traits.map((t) => TRAIT_NAME[t]).join('・')}</span>
                      <span>得意 {GUNS[aptOf(m)].name}</span>
                    </small>
                  </span>
                  <span className="uhp">
                    <div className="bar hp">
                      <div style={{ width: `${m.trust}%`, background: TRUST_COLOR[tier] }} />
                    </div>
                    <small style={{ color: TRUST_COLOR[tier] }}>
                      {TRUST_NAME[tier]} {Math.floor(m.trust)}
                    </small>
                  </span>
                </div>
                <p className="desc">
                  HP {bs.hp}・命中×{bs.acc.toFixed(2)}・足 {bs.speed}
                  {st.traits.length > 0 && `　${st.traits.map((t) => TRAIT_DESC[t]).join('／')}`}
                </p>
                {(() => {
                  const f = fatigueOf(game, m, now);
                  const t = tierOf(f);
                  if (f <= 0) return null;
                  const left = freshIn(game, m, now);
                  return (
                    <p className="desc">
                      疲労 <span style={{ color: FATIGUE_COLOR[t] }}>{FATIGUE_NAME[t]} {Math.round(f)}</span>
                      {left > 0 ? `・元気まで ${fmtTime(left)}` : ''}
                    </p>
                  );
                })()}
                {rec && <p className="reason">勧誘中 残り {fmtTime(m.recruitUntil - now)}</p>}
                {inj && <p className="reason">負傷 残り {fmtTime(m.injuredUntil - now)}</p>}
                {!rec && tier === 'distrust' && <p className="reason">信頼が低く、任務に出せない{m.desertRisk > 0.4 ? '（脱走のおそれ）' : ''}</p>}
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="panel">
        <h1>人材</h1>
        <dl className="stats">
          <dt>出撃できる</dt><dd>{ready}人</dd>
          <dt>負傷中</dt><dd>{injured}人</dd>
          <dt>勧誘中</dt><dd>{recruiting}人</dd>
        </dl>
        <h2>戦闘力とランク</h2>
        <p className="desc">ランクは戦闘力で決まる（D：〜29、C：30〜、B：45〜、A：60〜、S：75〜）。戦闘力が高いほど、HP・命中・一発の威力・足の速さがまとめて上がる。任務で敵を倒すほど経験がたまり、少しずつ伸びる（最大 +30）。数字は小銃を持ったときのもの。</p>
        <h2>疲労</h2>
        <p className="desc">出撃するたびに疲労がたまる（戦いが長いほど・傷を負うほど多い）。疲れ（35〜）で命中・足・威力が少し、限界（70〜）で大きく下がる。限界のまま出撃させると信頼度も下がる。1週に {Math.round(recoveryPerHour(game) * PER_WEEK)} ずつ抜け、「1週休む」と全員から大きく抜ける（医務室のレベルで早くなる）。</p>
        <h2>得意な武器</h2>
        <p className="desc">傭兵ごとに1つ。得意な武器を持たせると、命中 ×1.15・威力 ×1.1・リロードが速くなる。装備のタブで付け替える。</p>
        <h2>特性</h2>
        <p className="desc">1人に1〜2個。俊足・精密・即応・頑丈・隠密上手・目がいい・指揮。それぞれの効果は一覧に書いてある。</p>
        <h2>信頼度</h2>
        <p className="desc">不信 → 普通 → 忠誠 → 心酔。任務に成功すると上がり、食料が尽きると下がる。不信だと任務に出せず、続くと脱走する。</p>
        <h2>捕虜</h2>
        <p className="desc">任務に成功すると、捕虜を連れ帰ることがある。勧誘中の傭兵として加わる。</p>
      </aside>
    </>
  );
}
