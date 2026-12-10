import { intelBonus, levelOf, reconBlocker } from '../core/game';
import { MISSION_KIND_NAME, RECON_FUEL, reconChance } from '../core/missions';
import { OBJECTIVE_DESC, OBJECTIVE_NAME, objectiveOf, placeOf } from '../core/ops/sortie';
import type { Resources } from '../core/types';
import { store, type Snapshot } from '../store';
import { fmtNum, resColor, resName } from './format';
import { REST_PROD_MUL, REST_REPAIR_MUL, weeksLeft } from '../core/clock';
import { salaryOf } from '../core/calendar';
import { raidDue } from '../core/raid';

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

export function MissionsView({ snap }: { snap: Snapshot }) {
  const { game, ui, now } = snap;
  const selected = game.missions.find((m) => m.id === ui.missionId);
  const intel = levelOf(game, 'intel');
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>依頼ボード</h2>
          <small>1回の出撃＝1週・司令部Lv{levelOf(game, 'hq')}で★{Math.min(5, 1 + levelOf(game, 'hq'))}まで</small>
        </div>
        <div className="cards">
          {game.missions.map((m) => (
            <button key={m.id} type="button" className={`mcard${m.id === ui.missionId ? ' on' : ''}`} onClick={() => store.selectMission(m.id)}>
              <div className="row">
                <span className={`badge k-${m.kind}`}>{m.kind === 'recon' ? MISSION_KIND_NAME.recon : OBJECTIVE_NAME[objectiveOf(m)]}</span>
                <span className="stars">{stars(m.stars)}</span>
              </div>
              <b>{m.title}</b>
              <small>依頼主：{m.client}{m.kind !== 'recon' ? `・${placeOf(m)}` : ''}</small>
              <Rewards r={m.rewards} />
              <small className="weeks">{weeksLeft(m.expiresAt - now) <= 1 ? '今週まで' : `あと${weeksLeft(m.expiresAt - now)}週`}</small>
            </button>
          ))}
          {game.missions.length === 0 && <p className="desc">依頼がまだない。1週休むと届く。</p>}
        </div>
      </section>
      <aside className="panel">
        {selected ? (
          <>
            <span className={`badge k-${selected.kind}`}>{selected.kind === 'recon' ? MISSION_KIND_NAME.recon : OBJECTIVE_NAME[objectiveOf(selected)]}</span>
            <h1>{selected.title}</h1>
            <p className="kv">{stars(selected.stars)}・{selected.client}</p>
            <h2>報酬</h2>
            <Rewards r={selected.rewards} />
            {selected.kind === 'recon' ? (
              <>
                <p className="desc">部隊を出さずに情報を集める。</p>
                <p className="kv">成功率 {Math.round(reconChance(selected, intel, intelBonus(game, now)) * 100)}%・燃料 {RECON_FUEL}</p>
                <button type="button" className="primary" disabled={!!reconBlocker(game, selected)} onClick={() => store.recon(selected.id)}>
                  偵察を出す
                </button>
                {reconBlocker(game, selected) && <p className="reason">{reconBlocker(game, selected)}</p>}
              </>
            ) : (
              <>
                <p className="desc">目的：{OBJECTIVE_DESC[objectiveOf(selected)]}</p>
                <p className="kv">場所：{placeOf(selected)}・弾薬と救急キットは出撃前に選ぶ</p>
                <p className="desc">4人までの部隊で上陸し、横に長い戦場を自動で進みながら敵を倒す。隊員に「隠れる」「回復」を指示し、倒れた仲間は救出する。</p>
                <button type="button" className="primary" onClick={() => store.opPrepare(selected.id)}>
                  作戦を立てる
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <h1>任務</h1>
            <p className="desc">依頼を選ぶと詳細が出る</p>
            <h2>最近の結果</h2>
            <ul className="reports">
              {game.notices.filter((n) => /作戦|撤退|偵察/.test(n.text)).slice(-3).reverse().map((n) => (
                <li key={n.id} className="desc">{n.text}</li>
              ))}
            </ul>
            <button type="button" className="rest" disabled={raidDue(game)} onClick={() => store.restWeek()}>
              <b>1週休む</b>
              <small className="good">疲労 大きく回復</small>
              <small className="good">生産 ×{REST_PROD_MUL}・修理 ×{REST_REPAIR_MUL}</small>
              <small className="bad">収入なし・給料 -{fmtNum(salaryOf(game))}</small>
            </button>
          </>
        )}
      </aside>
    </>
  );
}
