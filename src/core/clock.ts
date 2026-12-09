/**
 * ゲームの中の暦。時計は実時間では進まず、任務か「1週休む」で1週ずつ進む。
 * 中のしくみ（生産・工事・疲労など）は今までどおり時間で動かし、1週＝WEEK_MS ぶん進める。
 */

/** 1週の長さ。今までの「1時間に3回くらい出撃」の釣り合いを保つため 20分 にしている */
export const WEEK_MS = 20 * 60_000;
/** 1時間あたりの値を1週あたりに直す倍率 */
export const PER_WEEK = WEEK_MS / 3_600_000;
export const WEEKS_PER_MONTH = 4;
/** 襲撃は8週ごと */
export const RAID_EVERY = 8;
/** 給料（1人・1週） */
export const SALARY_PER_MERC = 15;
/** 1週休んだときの生産と修理の倍率、抜ける疲労 */
export const REST_PROD_MUL = 1.5;
export const REST_REPAIR_MUL = 2;
export const REST_FATIGUE = 40;

/** 0 が 1月 第1週 */
export function dateOf(week: number) {
  const month = (Math.floor(week / WEEKS_PER_MONTH) % 12) + 1;
  const w = (week % WEEKS_PER_MONTH) + 1;
  return { month, w, label: `${month}月 第${w}週` };
}

/** 次の襲撃まであと何週か（1〜8） */
export const weeksToRaid = (week: number) => RAID_EVERY - (week % RAID_EVERY);

/** 残りの時間を週で数える（切り上げ） */
export const weeksLeft = (ms: number) => Math.max(0, Math.ceil(ms / WEEK_MS - 1e-9));
