import { isActive, skillFor, skillReady, unitLabel, type BUnit } from '../core/battle';
import {
  LAB_LV_FOR_FRAGMENTS, MIN_SORTIE_HP, analysisRequired, busyUnits, crewFor, dispatchBlocker, dispatchDuration, dispatchSlots,
  hasBlueprint, intelBonus, levelOf, productionBlocker, productionTime,
  reconBlocker, researchRate, sortieBlocker, sortieCost, squadLimit,
} from '../core/game';
import { TRUST_NAME, trustTier } from '../core/people';
import {
  AMMO, BRANCH_NAME, FRAGMENTS_REQUIRED, GENERATIONS, TYPES, WEAPON, WEAPONS, powerOf, statsOf, totalShots, type AmmoKind, type Branch,
} from '../core/military';
import {
  MISSION_KIND_DESC, MISSION_KIND_NAME, RECON_FUEL, T5_IDS, allEnemies, enemyBranches, enemyPower, reconChance, type Mission,
} from '../core/missions';
import type { GameState, OwnedUnit, Resources } from '../core/types';
import { store, useStore, type Snapshot } from '../store';
import { fmtDuration, fmtNum, fmtTime, resColor, resName } from './format';

const stars = (n: number) => '★'.repeat(n) + '☆'.repeat(Math.max(0, 5 - n));

function Rewards({ r }: { r: Partial<Resources> }) {
  return (
    <div className="cost">
      {Object.entries(r).map(([k, v]) => (
        <span key={k}>
          <i style={{ background: resColor(k as keyof Resources) }} aria-hidden="true" />
          {resName(k as keyof Resources)} +{fmtNum(v as number)}
        </span>
      ))}
    </div>
  );
}

function HpBar({ hp }: { hp: number }) {
  const c = hp > 0.5 ? '#5bc46a' : hp > 0.25 ? '#e8c547' : '#e2553f';
  return (
    <div className="bar hp">
      <div style={{ width: `${Math.round(hp * 100)}%`, background: c }} />
    </div>
  );
}

function branchSummary(list: Branch[]) {
  const c: Partial<Record<Branch, number>> = {};
  for (const b of list) c[b] = (c[b] ?? 0) + 1;
  return (Object.entries(c) as [Branch, number][]).map(([b, n]) => `${BRANCH_NAME[b]}${n}`).join('・');
}

function EnemyList({ m, intel }: { m: Mission; intel: number }) {
  const all = allEnemies(m);
  if (intel < 1) {
    return (
      <>
        <p className="kv">敵 {all.length}体：{branchSummary(enemyBranches(m))}</p>
        <p className="desc">諜報室を建てると、敵の兵器名と世代がわかる。</p>
      </>
    );
  }
  return (
    <ul className="enemies">
      {all.map((id, i) => (
        <li key={i}>
          <span>{WEAPON[id].short}</span>
          <small>
            {WEAPON[id].gen}・{BRANCH_NAME[statsOf(id).branch]}
            {m.wave2.length > 0 && i >= m.enemies.length ? '・第2波' : ''}
          </small>
        </li>
      ))}
    </ul>
  );
}

// ---------- 任務 ----------
export function MissionsView({ snap }: { snap: Snapshot }) {
  const { game, ui, now } = snap;
  const selected = game.missions.find((m) => m.id === ui.missionId);
  const intel = levelOf(game, 'intel');
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>依頼ボード</h2>
          <small>
            {game.missions.length < 4 ? `次の依頼まで ${fmtTime(Math.max(0, game.nextMissionAt - now))}・` : ''}司令部Lv{levelOf(game, 'hq')}で★{Math.min(5, 1 + levelOf(game, 'hq'))}まで
          </small>
        </div>
        <div className="cards">
          {game.missions.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`mcard${m.id === ui.missionId ? ' on' : ''}`}
              onClick={() => store.selectMission(m.id)}
            >
              <div className="row">
                <span className={`badge k-${m.kind}`}>{MISSION_KIND_NAME[m.kind]}</span>
                <span className="stars">{stars(m.stars)}</span>
              </div>
              <b>{m.title}</b>
              <small>依頼主：{m.client}</small>
              <Rewards r={m.rewards} />
              {m.fragment && <small className="good">設計図の断片：{WEAPON[m.fragment].short}</small>}
              <small>
                敵 {allEnemies(m).length}体・戦力 {enemyPower(m)}・残り {fmtTime(m.expiresAt - now)}
              </small>
            </button>
          ))}
          {game.missions.length === 0 && <p className="desc">依頼がまだない。少し待とう。</p>}
        </div>
      </section>
      <aside className="panel">
        {selected ? (
          <>
            <span className={`badge k-${selected.kind}`}>{MISSION_KIND_NAME[selected.kind]}</span>
            <h1>{selected.title}</h1>
            <p className="kv">{stars(selected.stars)}・{selected.client}</p>
            <p className="desc">{MISSION_KIND_DESC[selected.kind]}</p>
            <h2>報酬</h2>
            <Rewards r={selected.rewards} />
            {selected.fragment && (
              <p className="kv good">
                設計図の断片：{WEAPON[selected.fragment].name}（{game.fragments[selected.fragment] ?? 0}/{FRAGMENTS_REQUIRED}）
              </p>
            )}
            {selected.kind !== 'recon' && <p className="desc">条件を満たすとボーナス：損害が少ない +20%、弾薬を節約 +10%、早く制圧 +10%</p>}
            <h2>敵</h2>
            <EnemyList m={selected} intel={intel} />
            {selected.kind === 'recon' ? (
              <>
                <p className="kv">成功率 {Math.round(reconChance(selected, intel, intelBonus(game, now)) * 100)}%・燃料 {RECON_FUEL}</p>
                <button type="button" className="primary" disabled={!!reconBlocker(game, selected)} onClick={() => store.recon(selected.id)}>
                  偵察を出す
                </button>
                {reconBlocker(game, selected) && <p className="reason">{reconBlocker(game, selected)}</p>}
              </>
            ) : (
              <>
                <button type="button" className="primary" onClick={() => store.opPrepare(selected.id)}>
                  作戦を立てる（ルートを選んで指揮）
                </button>
                <p className="desc">4人までの部隊で、地図の道を選びながら目標へ向かう。戦闘では隊員ごとに命令を出す。</p>
                <button type="button" className="small" onClick={() => store.goSquad(selected.id)}>
                  兵器で戦う（旧方式・制限時間 {selected.timeLimit}秒）
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <h1>任務</h1>
            <p className="desc">依頼を選ぶと詳細が出る。勝つと報酬、条件を満たすとボーナス。依頼は時間で入れ替わる。</p>
            <h2>派遣中 {(game.dispatches ?? []).length}/{dispatchSlots(game)}</h2>
            {(game.dispatches ?? []).length === 0 && <p className="desc">派遣している部隊はない。</p>}
            {(game.dispatches ?? []).map((d) => (
              <div key={d.id} className="job">
                <span>{d.mission.title}</span>
                <div className="bar">
                  <div style={{ width: `${Math.min(100, ((now - d.startAt) / (d.returnAt - d.startAt)) * 100)}%` }} />
                </div>
                <span>帰還まで {fmtTime(d.returnAt - now)}</span>
              </div>
            ))}
            <h2>帰還報告</h2>
            {(game.reports ?? []).length === 0 && <p className="desc">まだ報告はない。</p>}
            <ul className="reports">
              {(game.reports ?? []).map((r) => (
                <li key={r.id}>
                  <button type="button" className={`small report${r.read ? '' : ' unread'}`} onClick={() => store.showReport(r.id)}>
                    <span className={r.summary.outcome === 'win' ? 'good' : 'low'}>{r.summary.outcome === 'win' ? '成功' : '失敗'}</span>
                    <span className="rtitle">{r.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </aside>
    </>
  );
}

// ---------- 部隊（編成と弾薬） ----------
function LoadoutEditor({ unit, loadout }: { unit: OwnedUnit; loadout: Partial<Record<AmmoKind, number>> }) {
  const t = TYPES[WEAPON[unit.weaponId].type];
  const used = totalShots(loadout);
  return (
    <div className="loadout">
      {t.kinds.map((k) => (
        <div key={k} className="ammo-row">
          <span>{AMMO[k].name}</span>
          <button type="button" className="step" aria-label={`${AMMO[k].name}を減らす`} onClick={() => store.changeAmmo(unit.uid, k, -1)}>−</button>
          <b>{loadout[k] ?? 0}</b>
          <button type="button" className="step" aria-label={`${AMMO[k].name}を増やす`} onClick={() => store.changeAmmo(unit.uid, k, 1)}>＋</button>
        </div>
      ))}
      <small>
        {used}/{t.load}発
      </small>
    </div>
  );
}

export function SquadView({ snap }: { snap: Snapshot }) {
  const { game, ui } = snap;
  const m = game.missions.find((x) => x.id === ui.missionId);
  const picked = new Map(ui.squad.map((p) => [p.uid, p]));
  const cost = sortieCost(game, ui.squad);
  const blocker = sortieBlocker(game, m, ui.squad, snap.now);
  const dBlocker = dispatchBlocker(game, m, ui.squad, snap.now);
  const crew = crewFor(game, ui.squad.length, snap.now);
  const busy = busyUnits(game);
  const power = ui.squad.reduce((s, p) => {
    const u = game.units.find((x) => x.uid === p.uid);
    return s + (u ? powerOf(u.weaponId, u.hp) : 0);
  }, 0);
  const units = [...game.units].sort((a, b) => Number(picked.has(b.uid)) - Number(picked.has(a.uid)) || powerOf(b.weaponId) - powerOf(a.weaponId));
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>
            編成 {ui.squad.length}/{squadLimit(game)}
          </h2>
          <div className="dev">
            <button type="button" className="small" onClick={() => store.autoAll()}>弾薬おまかせ</button>
            <button type="button" className="small" onClick={() => store.sameAsLast()}>前回と同じ</button>
          </div>
        </div>
        <ul className="unitlist">
          {units.map((u) => {
            const p = picked.get(u.uid);
            const s = statsOf(u.weaponId);
            const away = busy.has(u.uid);
            const broken = u.hp < MIN_SORTIE_HP || away;
            return (
              <li key={u.uid} className={p ? 'on' : ''}>
                <label className="pick">
                  <input type="checkbox" checked={!!p} disabled={broken && !p} onChange={() => store.toggleUnit(u.uid)} />
                  <span className="uname">
                    <b>{WEAPON[u.weaponId].short}</b>
                    <small>
                      {WEAPON[u.weaponId].gen} {BRANCH_NAME[s.branch]}・戦力{powerOf(u.weaponId, u.hp)}
                      {s.fuel ? `・燃料${s.fuel}` : ''}
                    </small>
                  </span>
                  <span className="uhp">
                    <HpBar hp={u.hp} />
                    <small>{away ? '派遣中' : u.hp < MIN_SORTIE_HP ? '修理中' : `${Math.round(u.hp * 100)}%`}</small>
                  </span>
                </label>
                {p && <LoadoutEditor unit={u} loadout={p.loadout} />}
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="panel">
        {m ? (
          <>
            <span className={`badge k-${m.kind}`}>{MISSION_KIND_NAME[m.kind]}</span>
            <h1>{m.title}</h1>
            <p className="kv">{stars(m.stars)}・敵 {allEnemies(m).length}体</p>
          </>
        ) : (
          <>
            <h1>出撃準備</h1>
            <p className="desc">任務タブで依頼を選んでから出撃する。</p>
          </>
        )}
        <dl className="stats">
          <dt>自軍の戦力</dt>
          <dd>{power}</dd>
          {m && (
            <>
              <dt>敵の戦力</dt>
              <dd>{enemyPower(m)}</dd>
            </>
          )}
          <dt>弾薬</dt>
          <dd className={game.resources.ammo < cost.ammo ? 'neg' : ''}>
            {cost.ammo} / {fmtNum(game.resources.ammo)}
          </dd>
          <dt>燃料</dt>
          <dd className={game.resources.fuel < cost.fuel ? 'neg' : ''}>
            {cost.fuel} / {fmtNum(game.resources.fuel)}
          </dd>
          {cost.rare > 0 && (
            <>
              <dt>希少素材</dt>
              <dd className={game.resources.rare < cost.rare ? 'neg' : ''}>
                {cost.rare} / {fmtNum(game.resources.rare)}
              </dd>
            </>
          )}
        </dl>
        <button type="button" className="primary" disabled={!!blocker} onClick={() => store.sortie()}>
          出撃して指揮する
        </button>
        <button type="button" className="small big" disabled={!!dBlocker} onClick={() => store.dispatch()}>
          {m ? `派遣する（${Math.round(dispatchDuration(m) / 60_000)}分で帰還）` : '派遣する'}
        </button>
        {(blocker ?? dBlocker) && <p className="reason">{blocker ?? dBlocker}</p>}
        <p className="desc">指揮：配置と戦術行動を自分で決める。派遣：戦闘を見ずに、時間がたつと結果が届く（戦術行動は使わない）。派遣枠 {(game.dispatches ?? []).length}/{dispatchSlots(game)}</p>
        {crew.length > 0 && (
          <>
            <h2>乗員（戦闘適性の高い順）</h2>
            <p className="eff">
              {crew.map((c) => `${c.name}（戦${c.apt.combat}・${TRUST_NAME[trustTier(c.trust)]}）`).join('、')}
            </p>
          </>
        )}
        <p className="desc">使わなかった弾薬は戻ってくる。弾が尽きた兵器は攻撃力が大きく落ちる。</p>
      </aside>
    </>
  );
}

// ---------- 兵器 ----------
export function WeaponsView({ snap }: { snap: Snapshot }) {
  const { game, now } = snap;
  const groups = new Map<string, OwnedUnit[]>();
  for (const u of game.units) groups.set(u.weaponId, [...(groups.get(u.weaponId) ?? []), u]);
  const arsenal = levelOf(game, 'arsenal');
  const lab = levelOf(game, 'lab');
  const analyzing = Object.keys(game.analysis).filter((id) => !hasBlueprint(game, id));
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>所有兵器 {game.units.length}</h2>
          <small>修理は時間で進む（工廠があると速い）</small>
        </div>
        <ul className="unitlist">
          {[...groups.entries()].map(([wid, list]) => {
            const w = WEAPON[wid];
            const s = statsOf(wid);
            return (
              <li key={wid}>
                <div className="pick">
                  <span className="uname">
                    <b>{w.name} ×{list.length}</b>
                    <small>
                      {w.gen} {GENERATIONS[w.gen].label}・{BRANCH_NAME[s.branch]}・モデル：{w.model}
                    </small>
                    <small>
                      耐久{s.hp}・攻撃{Math.round(s.atk)}・射程{s.range}・弾{s.load}発（{s.kinds.map((k) => AMMO[k].name).join('／')}）
                    </small>
                  </span>
                  <span className="uhp stack">
                    {list.map((u) => (
                      <HpBar key={u.uid} hp={u.hp} />
                    ))}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      </section>
      <aside className="panel">
        <h1>解析</h1>
        {lab < 1 ? (
          <p className="reason">研究棟を建てると、鹵獲した兵器を解析して設計図にできる。</p>
        ) : (
          <p className="desc">研究棟 Lv{lab}・研究開発班 +{researchRate(game, now).toFixed(2)}/時。鹵獲すると1つ進む。</p>
        )}
        {analyzing.length === 0 && <p className="desc">鹵獲したT2兵器がここに並ぶ。回収任務だと鹵獲しやすい。</p>}
        <ul className="buildlist">
          {analyzing.map((id) => {
            const need = analysisRequired(game, id);
            const p = Math.min(need, game.analysis[id] ?? 0);
            const on = game.analysisTarget === id;
            return (
              <li key={id}>
                <div className="row">
                  <b>{WEAPON[id].name}</b>
                  <small>
                    {p.toFixed(1)} / {need}
                  </small>
                </div>
                <div className="bar">
                  <div style={{ width: `${(p / need) * 100}%` }} />
                </div>
                <button type="button" className={`small${on ? ' on' : ''}`} aria-pressed={on} onClick={() => store.analyze(on ? null : id)}>
                  {on ? '研究開発班が解析中' : '研究開発班に解析させる'}
                </button>
              </li>
            );
          })}
        </ul>
        <h1>オーバーテク</h1>
        <p className="desc">
          特殊任務で設計図の断片を{FRAGMENTS_REQUIRED}つ集め、研究棟Lv{LAB_LV_FOR_FRAGMENTS}以上で解読すると設計図になる。弾は希少素材で作る。
        </p>
        <ul className="buildlist">
          {T5_IDS.map((id) => {
            const n = game.fragments[id] ?? 0;
            const done = game.blueprints.includes(id);
            return (
              <li key={id}>
                <div className="row">
                  <b>{done || n > 0 ? WEAPON[id].name : '？？？'}</b>
                  <small>{done ? '設計図あり' : `断片 ${n}/${FRAGMENTS_REQUIRED}`}</small>
                </div>
                {!done && (
                  <div className="bar">
                    <div style={{ width: `${(Math.min(n, FRAGMENTS_REQUIRED) / FRAGMENTS_REQUIRED) * 100}%` }} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <h1>兵器工廠</h1>
        {arsenal < 1 ? (
          <p className="reason">兵器工廠を建てると、兵器を量産できる。基地タブで空き甲板に建てよう。</p>
        ) : (
          <p className="desc">工廠 Lv{arsenal}。一度に1両ずつ生産する。</p>
        )}
        {game.production && (
          <div className="job">
            <span>{WEAPON[game.production.weaponId].name} を生産中</span>
            <div className="bar">
              <div style={{ width: `${Math.min(100, ((now - game.production.startAt) / (game.production.endAt - game.production.startAt)) * 100)}%` }} />
            </div>
            <span>残り {fmtTime(game.production.endAt - now)}</span>
          </div>
        )}
        <ul className="buildlist">
          {WEAPONS.filter((w) => hasBlueprint(game, w.id)).map((w) => {
            const blocker = productionBlocker(game, w.id);
            return (
              <li key={w.id}>
                <div className="row">
                  <b>{w.name}</b>
                  <small>{w.gen}・{fmtDuration(productionTime(w.id, game, now))}</small>
                </div>
                {w.cost && (
                  <div className="cost">
                    {Object.entries(w.cost).map(([k, v]) => (
                      <span key={k} className={game.resources[k as keyof Resources] < (v as number) ? 'lack' : ''}>
                        <i style={{ background: resColor(k as keyof Resources) }} aria-hidden="true" />
                        {resName(k as keyof Resources)} {fmtNum(v as number)}
                      </span>
                    ))}
                  </div>
                )}
                <button type="button" className="small" disabled={!!blocker} onClick={() => store.produce(w.id)}>
                  {blocker ?? '生産する'}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
    </>
  );
}

// ---------- 戦闘中の画面 ----------
function ammoText(u: BUnit) {
  const kinds = Object.keys(u.loaded) as AmmoKind[];
  if (kinds.length === 0 || totalShots(u.loaded) === 0) return [{ k: 'none', text: '弾なし', low: true }];
  const rows = kinds.map((k) => {
    const left = u.ammo[k] ?? 0;
    const max = u.loaded[k] ?? 0;
    return { k, text: `${AMMO[k].name} ${left}/${max}`, short: `${AMMO[k].name.slice(0, 1)}${left}`, low: max > 0 && left / max <= 0.2 };
  });
  // 弾種が多いときは1行にまとめる
  if (rows.length > 2) return [{ k: 'all', text: rows.map((r) => r.short).join(' '), low: rows.every((r) => r.low) }];
  return rows;
}

export function BattleHUD() {
  const snap = useStore((s) => s);
  const b = snap.battle;
  if (!b) return null;
  const m = b.mission;
  const remain = Math.max(0, m.timeLimit - b.t);
  const allies = b.units.filter((u) => u.side === 'ally');
  const enemies = b.units.filter((u) => u.side === 'enemy' && isActive(b, u));
  return (
    <>
      <header className="topbar battle-top">
        <span className={`badge k-${m.kind}`}>{MISSION_KIND_NAME[m.kind]}</span>
        <b className="btitle">{m.title}</b>
        <span className="stars">{stars(m.stars)}</span>
        <span className="spacer" />
        <span className="timer">{m.kind === 'escort' || m.kind === 'defense' ? `耐える ${Math.ceil(remain)}秒` : `残り ${Math.ceil(remain)}秒`}</span>
        <span className="muted">敵 {enemies.length}</span>
        {b.phase === 'fight' && (
          <button type="button" className={`small${b.autoSkill ? ' on' : ''}`} aria-pressed={b.autoSkill} onClick={() => store.toggleAutoSkill()}>
            戦術行動AUTO
          </button>
        )}
        {[1, 2, 4].map((s) => (
          <button key={s} type="button" className={`small speed${snap.ui.speed === s ? ' on' : ''}`} onClick={() => store.setSpeed(s)}>
            ×{s}
          </button>
        ))}
        <button type="button" className="small" disabled={!!b.outcome || b.phase === 'deploy'} onClick={() => store.skip()}>スキップ</button>
        {!b.defense && (
          <button type="button" className="small danger" disabled={!!b.outcome} onClick={() => store.retreat()}>撤退</button>
        )}
      </header>
      {b.phase === 'deploy' && (
        <div className="deploy-bar">
          <span>配置：下のカードを選び、緑のマスをタップ。前列は先に接敵し、後列は射程の長い兵器向き。</span>
          <button type="button" className="primary deploy-start" onClick={() => store.startFight()}>
            作戦開始
          </button>
        </div>
      )}
      <div className="battle-cards">
        {allies.filter((u) => !u.structure).map((u) => {
          const sk = u.weaponId ? skillFor(u.weaponId) : null;
          const ready = skillReady(b, u);
          const selected = snap.ui.deploySel === u.id;
          const onClick = () => {
            if (u.convoy) return;
            if (b.phase === 'deploy') store.deploySelect(u.id);
            else if (ready) store.skill(u.id);
          };
          return (
            <button
              type="button"
              key={u.id}
              className={`bcard${u.hp <= 0 ? ' dead' : ''}${ready ? ' ready' : ''}${selected ? ' sel' : ''}`}
              onClick={onClick}
              disabled={u.convoy || u.hp <= 0}
              aria-label={sk ? `${unitLabel(u)}：${sk.name}` : unitLabel(u)}
            >
              <div className="row">
                <b>{unitLabel(u, !!b.defense)}</b>
                <small>{u.hp <= 0 ? '撃破' : `${Math.round((u.hp / u.hpMax) * 100)}%`}</small>
              </div>
              <HpBar hp={u.hp / u.hpMax} />
              {!u.convoy &&
                ammoText(u).map((a) => (
                  <small key={a.k} className={a.low ? 'low' : ''}>
                    {a.text}
                  </small>
                ))}
              {u.convoy && <small>守る対象</small>}
              {sk && b.phase === 'fight' && u.hp > 0 && (
                <span className="skill">
                  <span className="skill-bar">
                    <span style={{ width: `${Math.round(u.charge * 100)}%` }} />
                  </span>
                  <small>{ready ? `${sk.name}（準備完了）` : sk.name}</small>
                </span>
              )}
              {b.phase === 'deploy' && <small className="skill-desc">{selected ? 'マスをタップ' : sk ? `${sk.name}：${sk.desc}` : ''}</small>}
            </button>
          );
        })}
        {allies.some((u) => u.structure) && (
          <div className="bcard">
            <div className="row">
              <b>防衛設備</b>
              <small>
                {allies.filter((u) => u.structure && u.hp > 0).length}/{allies.filter((u) => u.structure).length}
              </small>
            </div>
            {allies
              .filter((u) => u.structure && u.weaponId !== 'def_radar')
              .slice(0, 4)
              .map((u) => (
                <small key={u.id} className={u.hp <= 0 ? 'low' : ''}>
                  {unitLabel(u)} {u.hp <= 0 ? '破壊' : ammoText(u).map((a) => a.text.replace(/^.*? /, '')).join(' ')}
                </small>
              ))}
          </div>
        )}
      </div>
    </>
  );
}

// ---------- 結果 ----------
export function ResultModal({ game }: { game: GameState }) {
  const r = useStore((s) => s.ui.result);
  if (!r) return null;
  const def = r.title.startsWith('拠点防衛');
  const title = r.outcome === 'win' ? (def ? '防衛成功' : '任務成功') : r.outcome === 'lose' ? (def ? '防衛失敗' : '任務失敗') : '撤退';
  return (
    <div className="modal-back">
      <div className={`modal ${r.outcome}`} role="dialog" aria-modal="true" aria-labelledby="result-title">
        <h2 id="result-title">{title}</h2>
        <p className="kv">{r.title}</p>
        {r.looted && Object.keys(r.looted).length > 0 && (
          <p className="reason">
            略奪された：
            {Object.entries(r.looted)
              .map(([k, v]) => `${resName(k as keyof Resources)} ${fmtNum(v as number)}`)
              .join('、')}
          </p>
        )}
        <p className="desc">{r.reason}</p>
        {Object.keys(r.rewards).length > 0 && (
          <>
            <h3>報酬</h3>
            <Rewards r={r.rewards} />
          </>
        )}
        {r.bonuses.length > 0 && <p className="kv">ボーナス：{r.bonuses.map((b) => `${b.label} +${Math.round(b.rate * 100)}%`).join('、')}</p>}
        <h3>消費</h3>
        <p className="kv">
          弾薬 -{r.ammoUsed}・燃料 -{r.fuel}（残り 弾薬 {fmtNum(game.resources.ammo)}・燃料 {fmtNum(game.resources.fuel)}）
        </p>
        {r.fragments && r.fragments.length > 0 && <p className="kv good">設計図の断片：{r.fragments.join('、')}</p>}
        {r.captured.length > 0 && <p className="kv good">鹵獲：{r.captured.join('、')}</p>}
        {r.prisoners.length > 0 && <p className="kv good">捕虜：{r.prisoners.join('、')}（1時間で仲間になる）</p>}
        {r.wrecked.length > 0 && <p className="kv">大破（修理で戻る）：{r.wrecked.join('、')}</p>}
        {r.injured.length > 0 && <p className="kv">負傷：{r.injured.join('、')}</p>}
        {r.lost.length > 0 && <p className="reason">全損：{r.lost.join('、')}</p>}
        <button type="button" className="primary" onClick={() => store.closeResult()}>
          基地に戻る
        </button>
      </div>
    </div>
  );
}
