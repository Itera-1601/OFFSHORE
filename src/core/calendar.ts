import { REST_FATIGUE, REST_PROD_MUL, REST_REPAIR_MUL, SALARY_PER_MERC, WEEK_MS, dateOf, weeksToRaid } from './clock';
import { tick } from './game';
import { advanceRepair } from './repair';
import { fatigueOf } from './ops/fatigue';
import { CHAR, SALARY, rarityOf } from './characters';
import { isRecruited, type Merc } from './people';
import { RESOURCE_IDS, type GameState, type Resources } from './types';

export interface WeekReport {
  from: string;
  to: string;
  rested: boolean;
  /** この週の資源の増減（任務の報酬・生産・給料をすべて含む） */
  delta: Partial<Resources>;
  /** 資金の内わけ */
  reward: number;
  salary: number;
  events: string[];
}

/** 給料の合計（1週） */
export const salaryOfMerc = (m: Merc) => (m.charId && CHAR[m.charId] ? SALARY[rarityOf(m.charId)] : SALARY_PER_MERC);
export const salaryOf = (s: GameState) =>
  s.mercs.filter((m) => isRecruited(m, s.lastTick)).reduce((a, m) => a + salaryOfMerc(m), 0);

/**
 * 1週を終える。任務から帰ったとき（base はその任務に出る前の資源）か、「1週休む」で呼ぶ。
 * 生産・工事・疲労の回復を1週ぶん進め、給料を払い、報告を作る。
 */
export function endWeek(prev: GameState, opts: { rest?: boolean; base?: Resources } = {}): GameState {
  const base = opts.base ?? prev.resources;
  const reward = Math.round(prev.resources.funds - base.funds);
  const seq0 = prev.noticeSeq;
  const from = dateOf(prev.week).label;

  const before = structuredClone(prev);
  if (opts.rest) {
    before.boost = REST_PROD_MUL;
    before.repairBoost = REST_REPAIR_MUL;
  }
  const s = tick(before, prev.lastTick + WEEK_MS);
  delete s.boost;
  delete s.repairBoost;

  const events: string[] = s.notices.filter((n) => n.id > seq0).map((n) => n.text);

  // 給料：払えなければ払える分だけ払い、信頼度が下がる
  const salary = salaryOf(s);
  if (s.resources.funds >= salary) {
    s.resources.funds -= salary;
  } else {
    s.resources.funds = 0;
    for (const m of s.mercs) m.trust = Math.max(0, m.trust - 5);
    events.push('給料が払えなかった（全員の信頼度 −5）');
  }

  // 修理（休んだ週は2倍進む）
  events.push(...advanceRepair(s, !!opts.rest));

  // 休んだ週は全員の疲労が大きく抜ける
  if (opts.rest) {
    for (const m of s.mercs) {
      const f = fatigueOf(s, m, s.lastTick);
      m.fatigue = Math.max(0, f - REST_FATIGUE);
      m.fatigueAt = s.lastTick;
    }
  }

  s.week += 1;
  const toRaid = weeksToRaid(s.week);
  if (toRaid === 8) events.push('襲撃の夜。本部から持ち場を決めて迎え撃つ');
  else events.push(`襲撃まで あと${toRaid}週`);

  const delta: Partial<Resources> = {};
  for (const k of RESOURCE_IDS) {
    const d = Math.round(s.resources[k]) - Math.round(base[k]);
    if (d) delta[k] = d;
  }
  s.weekReport = { from, to: dateOf(s.week).label, rested: !!opts.rest, delta, reward, salary, events };
  return s;
}

export function closeWeekReport(prev: GameState): GameState {
  return { ...prev, weekReport: null };
}
