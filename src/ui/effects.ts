import { PER_WEEK } from '../core/clock';
import { FOOD_PER_MERC_PER_HOUR } from '../core/game';
import { FACILITY, RESOURCES, type FacilityId } from '../core/types';
import { fmtNum } from './format';

/** 1時間あたりの値を1週あたりに直して表示する */
const w = (perHour: number) => {
  const v = perHour * PER_WEEK;
  return v > 0 && v < 1 ? v.toFixed(1) : fmtNum(Math.round(v));
};

/** 施設がそのレベルで何をするか（パネル表示用） */
export function effectText(type: FacilityId, lv: number): string {
  const def = FACILITY[type];
  switch (type) {
    case 'hq':
      return `施設の上限 Lv${lv}・依頼★${Math.min(5, 1 + lv)}まで・資金 +${w(def.produces!.funds! * lv)}/週・鋼材 +${w(def.produces!.steel! * lv)}/週`;
    case 'barracks':
      return `傭兵の上限 ${6 + 4 * lv}人`;
    case 'rig':
      return `鋼材 +${w(def.produces!.steel! * lv)}/週`;
    case 'farm':
      return `食料 +${w(def.produces!.food! * lv)}/週（傭兵1人につき -${w(FOOD_PER_MERC_PER_HOUR)}/週）`;
    case 'warehouse': {
      const steel = RESOURCES.find((r) => r.id === 'steel')!;
      return `保管上限が増える（鋼材なら +${fmtNum(steel.capPerWarehouseLv * lv)}）`;
    }
    case 'arsenal':
      return `弾薬 +${w(def.produces!.ammo! * lv)}発/週（鋼材 -${w(def.consumes!.steel! * lv)}・電子部品 -${w(def.consumes!.electronics! * lv)}）`;
    case 'lab':
      return `解析に必要な鹵獲数 -${Math.floor(lv / 2)}・研究開発班 ${lv * 2}人`;
    case 'helipad':
      return `出撃 ${Math.min(6, 3 + lv)}両まで`;
    case 'intel':
      return `作戦マップの地点が ${2 + lv}か所 前もって分かる・偵察 +${12 * lv}%`;
    case 'medbay':
      return `救急キット +${w(def.produces!.medkit! * lv)}/週・負傷の回復 ×${(1 + 0.5 * lv).toFixed(1)}`;
    default:
      return def.desc;
  }
}
