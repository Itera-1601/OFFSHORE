import { useState } from 'react';
import {
  EFFECT_NAME, FORT, FORT_RESEARCH, STAR_MAX, UPGRADE_COST, deviceSlots, fortResearchBlocker, fortStats, fortTierRates, improveBlocker, improveCost,
  placedAt, slotCost, upgradeBlocker, MAX_DEVICE_SLOTS, type FortResearch, type OwnedFort, type PostId,
} from '../core/fortify';
import { POST, POSTS } from '../core/raid';
import type { GameState } from '../core/types';
import { store } from '../store';
import { fmtNum } from './format';

const star = (n: number) => (n ? `★${n}` : '');

/** 装備タブの「防衛」：持っている兵器と設備 */
export function FortCenter({ game, sel, onSel }: { game: GameState; sel: number | null; onSel: (uid: number) => void }) {
  const groups: { name: string; list: OwnedFort[] }[] = [
    { name: '兵器（隊員が1人付く）', list: game.forts.filter((f) => FORT[f.id].kind === 'weapon') },
    { name: '設備（置くだけ）', list: game.forts.filter((f) => FORT[f.id].kind === 'device') },
  ];
  return (
    <div className="gearlist">
      {groups.map((g) => (
        <div key={g.name}>
          <h3 className="grouphead">{g.name}</h3>
          <div className="cards">
            {g.list.length === 0 && <small className="desc">まだない。研究で手に入る</small>}
            {[...g.list].sort((a, b) => a.id.localeCompare(b.id) || b.star - a.star).map((f) => {
              const d = FORT[f.id];
              const at = placedAt(game, f.uid);
              return (
                <button key={f.uid} type="button" className={`mcard${f.uid === sel ? ' on' : ''}`} onClick={() => onSel(f.uid)}>
                  <div className="row">
                    <b>{d.name}<span className="amber"> {star(f.star)}</span></b>
                    <span className="stars">{'★'.repeat(d.rarity)}</span>
                  </div>
                  <small className="good">{EFFECT_NAME[d.effect]}・{fortStats(f)}</small>
                  <small>{at ? `${POST[at].name}に置いている` : '倉庫'}</small>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

/** 何も選んでいないときの右の欄：研究と持ち場の枠 */
export function FortHome({ game }: { game: GameState }) {
  const [last, setLast] = useState<OwnedFort | null>(null);
  const rates = fortTierRates(game);
  return (
    <>
      <h1>防衛</h1>
      <p className="desc">襲撃で使う。持ち場に置くのは襲撃の前の「持ち場を決める」画面</p>
      <p className="desc">出やすさ：{rates.map((p, i) => (p ? `★${i + 1} ${p}%` : '')).filter(Boolean).join('・')}</p>
      {(Object.keys(FORT_RESEARCH) as FortResearch[]).map((k) => {
        const why = fortResearchBlocker(game, k);
        const c = FORT_RESEARCH[k].cost;
        return (
          <button key={k} type="button" className="small pbig" disabled={!!why} onClick={() => setLast(store.fortResearch(k))}>
            {FORT_RESEARCH[k].name}
            <small>{why ?? `資金${c.funds}・鋼材${c.steel}${c.ammo ? `・弾薬${c.ammo}` : ''}`}</small>
          </button>
        );
      })}
      {last && FORT[last.id] && <p className="good">手に入れた：{FORT[last.id].name}（★{FORT[last.id].rarity}）</p>}
      <h2>持ち場の設備の枠</h2>
      {POSTS.map((p) => {
        const n = deviceSlots(game, p.id);
        const full = n >= MAX_DEVICE_SLOTS;
        return (
          <div key={p.id} className="fh-row">
            <span>{p.name} {n}/{MAX_DEVICE_SLOTS}</span>
            <button type="button" className="small" disabled={full} onClick={() => store.postExpand(p.id)}>
              {full ? '最大' : `増やす 鋼材${fmtNum(slotCost(game.posts[p.id].extra).steel)}`}
            </button>
          </div>
        );
      })}
    </>
  );
}

/** 選んだ兵器・設備の右の欄：改修・更新・解体 */
export function FortPanel({ game, uid }: { game: GameState; uid: number }) {
  const f = game.forts.find((x) => x.uid === uid);
  if (!f) return <FortHome game={game} />;
  const d = FORT[f.id];
  const imp = improveBlocker(game, uid);
  const up = d.upgradeTo ? upgradeBlocker(game, uid) : null;
  const at = placedAt(game, uid);
  return (
    <>
      <h1>{d.name}<span className="amber"> {star(f.star)}</span></h1>
      <p className="kv">{d.kind === 'weapon' ? '兵器' : '設備'}・{EFFECT_NAME[d.effect]}・{'★'.repeat(d.rarity)}</p>
      <p className="desc">{d.desc}</p>
      <p className="kv good">{fortStats(f)}</p>
      <p className="desc">{at ? `${POST[at].name}に置いている` : '倉庫にある（襲撃の前に持ち場へ置く）'}</p>
      <h2>改修（★{f.star} → ★{Math.min(STAR_MAX, f.star + 1)}）</h2>
      <p className="desc">同じものを1つ素材にする・鋼材{improveCost(f).steel}</p>
      <button type="button" className="primary" disabled={!!imp} onClick={() => store.fortImprove(uid)}>改修する</button>
      {imp && <p className="reason">{imp}</p>}
      {d.upgradeTo && (
        <>
          <h2>更新 → {FORT[d.upgradeTo].name}</h2>
          <p className="desc">★{STAR_MAX}で、鋼材{UPGRADE_COST.steel}・改造パーツ{UPGRADE_COST.parts}。★は0に戻る</p>
          <button type="button" className="primary" disabled={!!up} onClick={() => store.fortUpgrade(uid)}>更新する</button>
          {up && <p className="reason">{up}</p>}
        </>
      )}
      <h2>解体</h2>
      <button type="button" className="small" onClick={() => store.fortScrap(uid)}>解体する（鋼材 +{50 * d.rarity + 20 * f.star}）</button>
    </>
  );
}

/** 持ち場を決める画面の、兵器と設備の枠（押すたびに次のものへ） */
export function PostFortSlots({ game, post }: { game: GameState; post: PostId }) {
  const setup = game.posts[post];
  const usable = (kind: 'weapon' | 'device', cur: number | null) =>
    game.forts.filter((f) => FORT[f.id].kind === kind && (f.uid === cur || !placedAt(game, f.uid)));
  const next = (list: OwnedFort[], cur: number | null): number | null => {
    if (list.length === 0) return null;
    const i = list.findIndex((f) => f.uid === cur);
    return i === -1 ? list[0].uid : i + 1 < list.length ? list[i + 1].uid : null;
  };
  const label = (uid: number | null, empty: string) => {
    const f = uid === null ? null : game.forts.find((x) => x.uid === uid);
    return f ? `${FORT[f.id].name}${star(f.star)}` : empty;
  };
  const weapons = usable('weapon', setup.weapon);
  const n = deviceSlots(game, post);
  return (
    <div className="pf">
      <button type="button" className={`rp-wslot${setup.weapon ? ' on' : ''}`} onClick={() => store.postWeapon(post, next(weapons, setup.weapon))}>
        兵器：{label(setup.weapon, weapons.length ? 'なし（押して置く）' : 'なし')}
      </button>
      {Array.from({ length: n }, (_, i) => {
        const cur = setup.devices[i] ?? null;
        const list = usable('device', cur);
        return (
          <button key={i} type="button" className={`rp-dslot${cur ? ' on' : ''}`} onClick={() => store.postDevice(post, i, next(list, cur))}>
            {label(cur, list.length ? '設備なし' : '—')}
          </button>
        );
      })}
    </div>
  );
}
