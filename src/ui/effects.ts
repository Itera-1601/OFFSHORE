import { FOOD_PER_MERC_PER_HOUR } from '../core/game';
import { FACILITY, RESOURCES, type FacilityId } from '../core/types';
import { fmtNum } from './format';

/** 施設がそのレベルで何をするか（パネル表示用） */
export function effectText(type: FacilityId, lv: number): string {
  const def = FACILITY[type];
  switch (type) {
    case 'hq':
      return `施設の上限 Lv${lv}・甲板 ${4 + 2 * lv}枚・資金 +${fmtNum(def.produces!.funds! * lv)}/時・鋼材 +${fmtNum(def.produces!.steel! * lv)}/時`;
    case 'barracks':
      return `傭兵の上限 ${6 + 4 * lv}人`;
    case 'rig':
      return `燃料 +${fmtNum(def.produces!.fuel! * lv)}/時`;
    case 'farm':
      return `食料 +${fmtNum(def.produces!.food! * lv)}/時（傭兵1人につき -${FOOD_PER_MERC_PER_HOUR}/時）`;
    case 'warehouse': {
      const steel = RESOURCES.find((r) => r.id === 'steel')!;
      return `保管上限が増える（鋼材なら +${fmtNum(steel.capPerWarehouseLv * lv)}）`;
    }
    case 'arsenal':
      return `弾薬 +${def.produces!.ammo! * lv}/時（鋼材 -${def.consumes!.steel! * lv}・電子部品 -${def.consumes!.electronics! * lv}）`;
    default:
      return `${def.milestone}で有効になる`;
  }
}
