import {
  deptCap, deptMembers, deptPower, engineeringBonus, headcount, intelBonus, mercCapacity, researchRate,
} from '../core/game';
import { APT_SHORT, DEPT_NAME, TRUST_NAME, isInjured, isRecruited, trustTier, type Aptitude, type Dept } from '../core/people';
import { store, type Snapshot } from '../store';
import { fmtTime } from './format';

const DEPTS: Dept[] = ['combat', 'research', 'engineering', 'intel', 'none'];
const DEPT_SHORT: Record<Dept, string> = { combat: '戦闘', research: '研究', engineering: '整備', intel: '諜報', none: '待機' };
const TRUST_COLOR = { distrust: '#e2553f', normal: '#a9b8c4', loyal: '#8fc1dc', devoted: '#e8c547' };

export function PeopleView({ snap }: { snap: Snapshot }) {
  const { game, now } = snap;
  const order = (d: Dept) => DEPTS.indexOf(d);
  const mercs = [...game.mercs].sort((a, b) => order(a.dept) - order(b.dept) || b.apt.combat - a.apt.combat);
  const fighters = deptMembers(game, 'combat').filter((m) => isRecruited(m, now) && !isInjured(m, now) && trustTier(m.trust) !== 'distrust').length;
  const capText = (d: Dept) => (Number.isFinite(deptCap(game, d)) ? ` / ${deptCap(game, d)}` : '');
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>傭兵 {headcount(game)} / {mercCapacity(game)}</h2>
          <small>部署をタップして配属。信頼度は食料が足りていれば上がる</small>
        </div>
        <ul className="unitlist">
          {mercs.map((m) => {
            const tier = trustTier(m.trust);
            const recruiting = !isRecruited(m, now);
            const injured = isInjured(m, now);
            return (
              <li key={m.id}>
                <div className="merc">
                  <span className="uname">
                    <b>
                      {m.name}
                      {m.fromPrisoner && <small className="tag">元捕虜</small>}
                    </b>
                    <small className="apts">
                      {(Object.keys(APT_SHORT) as (keyof Aptitude)[]).map((k) => (
                        <span key={k} className={m.apt[k] >= 4 ? 'hi' : ''}>
                          {APT_SHORT[k]}
                          {m.apt[k]}
                        </span>
                      ))}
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
                {recruiting ? (
                  <p className="reason">勧誘中 残り {fmtTime(m.recruitUntil - now)}</p>
                ) : (
                  <div className="depts" role="group" aria-label={`${m.name}の部署`}>
                    {DEPTS.map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`small${m.dept === d ? ' on' : ''}`}
                        aria-pressed={m.dept === d}
                        onClick={() => store.assign(m.id, d)}
                      >
                        {DEPT_SHORT[d]}
                      </button>
                    ))}
                    {injured && <small className="low">負傷 残り {fmtTime(m.injuredUntil - now)}</small>}
                    {tier === 'distrust' && m.desertRisk > 0.4 && <small className="low">脱走のおそれ</small>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="panel">
        <h1>部署</h1>
        <dl className="stats">
          <dt>{DEPT_NAME.combat}</dt>
          <dd>{deptMembers(game, 'combat').length}人（出撃可 {fighters}）</dd>
          <dt>{DEPT_NAME.research}</dt>
          <dd>{deptMembers(game, 'research').length}{capText('research')}</dd>
          <dt>{DEPT_NAME.engineering}</dt>
          <dd>{deptMembers(game, 'engineering').length}{capText('engineering')}</dd>
          <dt>{DEPT_NAME.intel}</dt>
          <dd>{deptMembers(game, 'intel').length}{capText('intel')}</dd>
          <dt>{DEPT_NAME.none}</dt>
          <dd>{deptMembers(game, 'none').length}</dd>
        </dl>
        <h2>効果</h2>
        <p className="eff">解析 +{researchRate(game, now).toFixed(2)}/時（研究棟が必要）</p>
        <p className="eff">生産 ×{engineeringBonus(game, now).toFixed(1)}・修理 +{Math.round(5 * deptPower(game, 'engineering', now))}%</p>
        <p className="eff">偵察の成功率 +{Math.round(intelBonus(game, now) * 100)}%</p>
        <p className="desc">定員は研究棟・兵器工廠・諜報室のレベル×2。出撃には戦闘班で信頼度が「普通」以上、負傷していない傭兵が1両に1人必要。</p>
        <h2>信頼度</h2>
        <p className="desc">不信 → 普通 → 忠誠 → 心酔。上がるほど戦闘で強くなる。生還すると上がり、食料が尽きると下がる。不信が続くと脱走する。</p>
      </aside>
    </>
  );
}
