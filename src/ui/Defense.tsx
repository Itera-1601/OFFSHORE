import { DEFENSE_MAX_LEVEL, DEFENSE_SLOTS, defenseCost, defenseScale, warnLead } from '../core/defense';
import { defenseBlocker, defenseUpgradeBlocker, findPlatform, levelOf, raidWarned, raidsEnabled } from '../core/game';
import type { Hex } from '../core/hex';
import { BRANCH_NAME, DEFENSES, DEFENSE, WEAPON, statsOf, type Branch } from '../core/military';
import { allEnemies, enemyBranches, enemyPower } from '../core/missions';
import type { Resources } from '../core/types';
import { store, useStore } from '../store';
import { fmtNum, fmtTime, resColor, resName } from './format';

function CostLine({ cost }: { cost: Partial<Resources> }) {
  const res = useStore((s) => s.game.resources);
  return (
    <div className="cost">
      {Object.entries(cost).map(([k, v]) => (
        <span key={k} className={res[k as keyof Resources] < (v as number) ? 'lack' : ''}>
          <i style={{ background: resColor(k as keyof Resources) }} aria-hidden="true" />
          {resName(k as keyof Resources)} {fmtNum(v as number)}
        </span>
      ))}
    </div>
  );
}

/** 選んだ甲板の砲座（2か所） */
export function DefensePanel({ h }: { h: Hex }) {
  const game = useStore((s) => s.game);
  const p = findPlatform(game, h);
  if (!p || p.job?.kind === 'platform') return null;
  return (
    <div className="next">
      <h2>砲座（防衛設備）</h2>
      {Array.from({ length: DEFENSE_SLOTS }, (_, slot) => {
        const d = p.defenses?.[slot];
        if (d) {
          const def = DEFENSE[d.id];
          const s = statsOf(d.id);
          const why = defenseUpgradeBlocker(game, h, slot);
          return (
            <div key={slot} className="slot">
              <div className="row">
                <b>{def.name}</b>
                <small>Lv{d.level}</small>
              </div>
              <small className="desc">
                {d.id === 'def_radar'
                  ? def.desc
                  : `攻撃${Math.round(s.atk * defenseScale(d.level))}・射程${s.range}・耐久${Math.round(s.hp * defenseScale(d.level))}`}
              </small>
              {d.level < DEFENSE_MAX_LEVEL && <CostLine cost={defenseCost(d.id, d.level + 1)} />}
              <button type="button" className="small" disabled={!!why} onClick={() => store.upgradeDefense(h, slot)}>
                {why ?? `Lv${d.level + 1} に強化`}
              </button>
            </div>
          );
        }
        return (
          <details key={slot} className="slot">
            <summary>砲座{slot + 1}：空き（タップして設置）</summary>
            <ul className="buildlist">
              {DEFENSES.map((def) => {
                const why = defenseBlocker(game, h, slot, def.id);
                return (
                  <li key={def.id}>
                    <div className="row">
                      <b>{def.name}</b>
                    </div>
                    <p className="eff">{def.desc}</p>
                    <CostLine cost={defenseCost(def.id, 1)} />
                    <button type="button" className="small" disabled={!!why} onClick={() => store.buildDefense(h, slot, def.id)}>
                      {why ?? '設置する'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </details>
        );
      })}
      <p className="desc">防衛設備は襲撃のときに自動で戦う。弾は基地の弾薬から使う。</p>
    </div>
  );
}

function branchSummary(list: Branch[]) {
  const c: Partial<Record<Branch, number>> = {};
  for (const b of list) c[b] = (c[b] ?? 0) + 1;
  return (Object.entries(c) as [Branch, number][]).map(([b, n]) => `${BRANCH_NAME[b]}${n}`).join('・');
}

/** 画面左上の襲撃予告 */
export function RaidBanner() {
  const { game, now } = useStore((s) => s);
  if (!game.raid || !raidWarned(game, now)) return null;
  const left = game.raid.expiresAt - now;
  return (
    <button type="button" className="raid-banner" onClick={() => store.select(null)}>
      <b>襲撃予告</b>
      <span>{'★'.repeat(game.raid.stars)}</span>
      <span>到達まで {fmtTime(left)}</span>
    </button>
  );
}

/** 基地概況の中の襲撃セクション */
export function RaidOverview() {
  const { game, now } = useStore((s) => s);
  if (!raidsEnabled(game)) {
    return (
      <>
        <h2>襲撃</h2>
        <p className="desc">司令部がLv2になると、敵が基地を襲いに来るようになる。砲座に防衛設備を置いて備えよう。</p>
      </>
    );
  }
  const raid = game.raid;
  if (!raid || !raidWarned(game, now)) {
    return (
      <>
        <h2>襲撃</h2>
        <p className="desc">
          今のところ予告はない。諜報室があると早く気づける（今は到達の{(warnLead(levelOf(game, 'intel')) / 3_600_000).toFixed(1)}時間前）。
        </p>
        <p className="kv">撃退 {game.raidsSurvived}回</p>
      </>
    );
  }
  const intel = levelOf(game, 'intel');
  return (
    <>
      <h2>襲撃予告</h2>
      <p className="kv reason">{raid.title}</p>
      <p className="kv">
        {'★'.repeat(raid.stars)}・到達まで {fmtTime(raid.expiresAt - now)}
      </p>
      <p className="kv">
        敵 {allEnemies(raid).length}体・戦力 {enemyPower(raid)}
      </p>
      <p className="desc">
        {intel >= 1 ? allEnemies(raid).map((id) => WEAPON[id].short).join('、') : branchSummary(enemyBranches(raid))}
      </p>
      <p className="desc">守備隊は戦える乗員の数まで、強い兵器から自動で出る。負けると資源の25%を奪われる。</p>
      <button type="button" className="primary" onClick={() => store.startDefense()}>
        今すぐ迎え撃つ
      </button>
    </>
  );
}
