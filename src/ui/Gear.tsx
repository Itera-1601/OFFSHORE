import { originOf } from '../core/people';
import { useState } from 'react';
import { levelOf } from '../core/game';
import { GUNS, ROLE_OF, aptOf, mark, soldierOf } from '../core/ops/gear';
import {
  ARMOR_ITEMS, ATTACH_ITEMS, ITEM, ITEMS, PACK_ITEMS, SLOT_NAME, WEAPON_ITEMS, armorOf, attachOf, craftBlocker, craftCost, craftLevel, scrapValue, fitsWeapon, packOf, weaponOf,
  type AttachDef,
  type ItemDef, type Slot,
} from '../core/ops/equipment';
import type { GameState, Resources } from '../core/types';
import { store, type Snapshot } from '../store';
import { fmtNum, resColor, resName } from './format';
import { Rank } from './Rank';

type Mode = 'equip' | 'craft' | 'codex';

const stars = (n: number) => '★'.repeat(n);

/** 装備の性能を一行で */
export function itemStats(i: ItemDef): string {
  if (i.slot === 'weapon') {
    const g = GUNS[i.type];
    return `${g.name}【${ROLE_OF[i.type]}】 近${mark(g.range[0])}中${mark(g.range[1])}遠${mark(g.range[2])}・威力×${i.dmg.toFixed(2)}・命中×${i.acc.toFixed(2)}・連射×${i.rof.toFixed(2)}・弾倉${g.mag}発 重${g.magWeight}`;
  }
  if (i.slot === 'attach') return `${i.effect}（付けられる：${i.fits.map((t) => GUNS[t].short).join('・')}）`;
  if (i.slot === 'armor') return `受けるダメージ ×${i.taken.toFixed(2)}・足の速さ ×${i.speed.toFixed(2)}${i.rare ? '（レア：硬くて軽い）' : ''}`;
  return `持てる量 ${i.capacity}・足の速さ ×${i.speed.toFixed(2)}`;
}

function Cost({ game, cost, gain = false }: { game: GameState; cost: Partial<Resources>; gain?: boolean }) {
  return (
    <div className="cost">
      {Object.entries(cost).filter(([, v]) => (v as number) > 0).map(([k, v]) => {
        const id = k as keyof Resources;
        return (
          <span key={k} className={!gain && game.resources[id] < (v as number) ? 'lack' : ''}>
            <i style={{ background: resColor(id) }} aria-hidden="true" />
            {resName(id)} {fmtNum(v as number)}
          </span>
        );
      })}
    </div>
  );
}

export function GearView({ snap }: { snap: Snapshot }) {
  const { game } = snap;
  const [mode, setMode] = useState<Mode>('equip');
  const [mercId, setMercId] = useState<number | null>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const merc = game.mercs.find((m) => m.id === mercId) ?? null;
  const item = itemId ? ITEM[itemId] : null;
  return (
    <>
      <section className="center">
        <div className="center-head">
          <div className="modes" role="group" aria-label="装備の画面">
            {(['equip', 'craft', 'codex'] as Mode[]).map((k) => (
              <button key={k} type="button" className={`small${mode === k ? ' on' : ''}`} aria-pressed={mode === k} onClick={() => { setMode(k); setItemId(null); }}>
                {{ equip: '装備編成', craft: '製造', codex: '図鑑' }[k]}
              </button>
            ))}
          </div>
          <small>
            {mode === 'equip' && '傭兵を選んで、倉庫の装備と付け替える'}
            {mode === 'craft' && `兵器工廠 Lv${levelOf(game, 'arsenal')}・強い装備ほど高いレベルが必要`}
            {mode === 'codex' && `図鑑 ${game.codex.length} / ${ITEMS.length}`}
          </small>
        </div>
        {mode === 'equip' && (
          <div className="cards">
            {[...game.mercs].sort((a, b) => weaponOf(a).type.localeCompare(weaponOf(b).type)).map((m) => {
              const st = soldierOf(m);
              return (
                <button key={m.id} type="button" className={`mcard${m.id === mercId ? ' on' : ''}`} onClick={() => setMercId(m.id)}>
                  <div className="row">
                    <b><Rank power={st.power} />{m.name}</b>
                    <span className="stars">{ROLE_OF[weaponOf(m).type]}</span>
                  </div>
                  <small>
                    武器：{m.gear?.weapon ? weaponOf(m).name : 'なし'}{attachOf(m) ? `＋${attachOf(m)!.name}` : ''}
                    {aptOf(m) === weaponOf(m).type ? <span className="good">（得意）</span> : null}
                  </small>
                  <small>得意：{GUNS[aptOf(m)].name}</small>
                  <small>防具：{armorOf(m).name}・{packOf(m).name}（{packOf(m).capacity}）</small>
                </button>
              );
            })}
          </div>
        )}
        {(mode === 'craft' || mode === 'codex') && (
          <div className="gearlist">
            {([['weapon', WEAPON_ITEMS], ['attach', ATTACH_ITEMS], ['armor', ARMOR_ITEMS], ['pack', PACK_ITEMS]] as [Slot, ItemDef[]][]).map(([slot, list]) => (
              <div key={slot}>
                <h3 className="grouphead">{SLOT_NAME[slot]}</h3>
                <div className="cards">
                  {list.filter((i) => mode === 'codex' || !i.rare).map((i) => {
                    const known = game.codex.includes(i.id);
                    const count = game.armory[i.id] ?? 0;
                    return (
                      <button key={i.id} type="button" className={`mcard${i.id === itemId ? ' on' : ''}`} onClick={() => setItemId(i.id)}>
                        <div className="row">
                          <b>{mode === 'codex' && !known ? '？？？' : i.name}</b>
                          <span className="stars">{i.rare ? 'レア ' : ''}{stars(i.tier)}</span>
                        </div>
                        <small className="good">{kindOf(i)}</small>
                        <small>
                          {mode === 'craft' ? `在庫 ${count}・工廠Lv${craftLevel(i)}` : known ? `${i.year}・${i.origin}` : '手に入れると載る'}
                        </small>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <aside className="panel">
        {mode === 'equip' && (merc ? <EquipPanel game={game} mercId={merc.id} /> : (
          <>
            <h1>装備編成</h1>
            <p className="desc">傭兵ごとに武器・防具・バックパックを付ける。付けた装備はその傭兵が持ち続ける。戦死すると、付けていた装備は失われる。</p>
            <p className="desc">武器で立ち位置（前衛・中衛・後衛）が決まる。傭兵にはそれぞれ得意な武器があり、持たせると命中・威力・リロードが上がる。</p>
            <p className="desc">アタッチメントは武器に1つ付けられる。武器の種類によって付けられるものが違う。</p>
          </>
        ))}
        {mode !== 'equip' && (item ? <ItemPanel game={game} item={item} mode={mode} /> : (
          <>
            <h1>{mode === 'craft' ? '製造' : '図鑑'}</h1>
            <p className="desc">
              {mode === 'craft'
                ? '兵器工廠で資金・鋼材・電子部品から装備を作る。新しく有名な兵器ほど強く、高い工廠のレベルが必要。レアな防具は作れず、任務の報酬でだけ手に入る。'
                : '一度でも手に入れた装備は、開発の経緯や使われた歴史を読める。'}
            </p>
          </>
        ))}
      </aside>
    </>
  );
}

function EquipPanel({ game, mercId }: { game: GameState; mercId: number }) {
  const m = game.mercs.find((x) => x.id === mercId)!;
  const st = soldierOf(m);
  const wt = weaponOf(m).type;
  const apt = aptOf(m);
  const slots: { slot: Slot; cur: ItemDef | null; list: ItemDef[] }[] = [
    { slot: 'weapon', cur: m.gear?.weapon ? ITEM[m.gear.weapon] : null, list: WEAPON_ITEMS },
    { slot: 'attach', cur: m.gear?.attach ? ITEM[m.gear.attach] : null, list: ATTACH_ITEMS.filter((a: AttachDef) => fitsWeapon(a, wt)) },
    { slot: 'armor', cur: m.gear?.armor ? ITEM[m.gear.armor] : null, list: ARMOR_ITEMS },
    { slot: 'pack', cur: m.gear?.pack ? ITEM[m.gear.pack] : null, list: PACK_ITEMS },
  ];
  return (
    <>
      <h1><Rank power={st.power} size={18} />{m.name}</h1>
      <p className="kv">{originOf(m) ? `${originOf(m)}出身・` : ''}戦闘力 {st.power}・得意 <span className={apt === wt ? 'good' : 'amber'}>{GUNS[apt].name}</span>{apt === wt ? '（持っている）' : ''}</p>
      {slots.map(({ slot, cur, list }) => {
        const options = list.filter((i) => (game.armory[i.id] ?? 0) > 0 && i.id !== cur?.id);
        return (
          <div key={slot} className="slot">
            <h2>{SLOT_NAME[slot]}：{cur ? cur.name : 'なし'}</h2>
            {cur && <p className="desc">{itemStats(cur)}</p>}
            <div className="dev">
              {options.map((i) => (
                <button key={i.id} type="button" className="small" onClick={() => store.equipItem(m.id, slot, i.id)}>
                  {i.name}{i.slot === 'weapon' ? `［${GUNS[i.type].short}］` : ''}{i.slot === 'weapon' && i.type === apt ? '★' : ''}（{game.armory[i.id]}）
                </button>
              ))}
              {cur && slot !== 'weapon' && (
                <button type="button" className="small" onClick={() => store.equipItem(m.id, slot, null)}>外す</button>
              )}
              {options.length === 0 && <small className="desc">{slot === 'attach' ? 'この武器に付けられるものが倉庫にない' : '倉庫に替えられる装備がない'}</small>}
            </div>
          </div>
        );
      })}
    </>
  );
}

function ItemPanel({ game, item, mode }: { game: GameState; item: ItemDef; mode: Mode }) {
  const known = game.codex.includes(item.id);
  if (mode === 'codex' && !known) {
    return (
      <>
        <h1>？？？</h1>
        <p className="desc">まだ手に入れていない{SLOT_NAME[item.slot]}。{item.rare ? '任務の報酬でまれに手に入る。' : '製造するか、任務の報酬で手に入る。'}</p>
      </>
    );
  }
  const why = craftBlocker(game, item.id);
  return (
    <>
      <h1>{item.name}</h1>
      <p className="kv">{kindOf(item)}・{stars(item.tier)}{item.rare ? '・レア' : ''}・倉庫 {game.armory[item.id] ?? 0}</p>
      <p className="desc">{itemStats(item)}</p>
      {mode === 'craft' && (
        <>
          <h2>製造</h2>
          <Cost game={game} cost={craftCost(item)} />
          <button type="button" className="primary" disabled={!!why} onClick={() => store.craftItem(item.id)}>作る</button>
          {why && <p className="reason">{why}</p>}
          <h2>解体</h2>
          <p className="desc">倉庫の1つを解体して、材料の半分を取り戻す（資金は戻らない）。</p>
          <Cost game={game} cost={scrapValue(item)} gain />
          <button type="button" disabled={(game.armory[item.id] ?? 0) <= 0} onClick={() => store.scrapItem(item.id)}>
            解体する（倉庫 {game.armory[item.id] ?? 0}）
          </button>
        </>
      )}
      {known && (
        <>
          <h2>歴史（{item.year}・{item.origin}）</h2>
          <p className="desc history">{item.history}</p>
        </>
      )}
    </>
  );
}

/** 種類の表示（武器は銃の種類と立ち位置） */
function kindOf(i: ItemDef): string {
  if (i.slot === 'weapon') return `${GUNS[i.type].name}（${ROLE_OF[i.type]}）`;
  return SLOT_NAME[i.slot];
}
