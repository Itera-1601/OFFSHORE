import { WEEK_MS } from './clock';
import { WEAPON, statsOf, powerOf, type Branch } from './military';
import { rng, type Rng } from './rng';
import type { Resources } from './types';

export type MissionKind = 'assault' | 'escort' | 'salvage' | 'recon' | 'capture' | 'defense' | 'special';

export interface Mission {
  id: number;
  kind: MissionKind;
  title: string;
  client: string;
  stars: number;
  enemies: string[]; // 第1波（護衛は第1波）
  wave2: string[]; // 護衛の第2波
  rewards: Partial<Resources>;
  timeLimit: number; // 秒
  expiresAt: number;
  seed: number;
  fragment?: string; // 特殊任務：手に入る設計図の断片
}

export const MISSION_KIND_NAME: Record<MissionKind, string> = {
  assault: '制圧',
  escort: '護衛',
  salvage: '回収',
  recon: '偵察',
  capture: '確保',
  defense: '防衛',
  special: '特殊',
};

export const MISSION_KIND_DESC: Record<MissionKind, string> = {
  assault: '敵を全滅させる。制限時間を過ぎると失敗。',
  escort: '輸送船を守り、制限時間まで耐える。第2波が来る。',
  salvage: '敵を全滅させて残骸を回収する。鋼材と電子部品が多い。',
  recon: '戦闘なし。諜報室のレベルと諜報班で成功率が上がる。',
  capture: '敵の歩兵を倒して連れ帰る。倒した歩兵は全員捕虜になる（兵舎に空きがあれば）。',
  defense: '基地を襲う敵を迎え撃つ。司令部を守り切れば勝ち。負けると資源を奪われる。',
  special: '未知の兵器を持つ敵との戦い。勝つと希少素材とオーバーテク兵器の設計図の断片が手に入る。',
};

const PLACES = ['沿岸レーダー基地', '廃油田プラットフォーム', '密輸港', '前線補給所', '通信中継所', '砂州の砲台', '岩礁の監視所'];
const CARGO = ['タンカー', '医療船', '輸送船団', '漁業調査船'];
const WRECKS = ['撃墜された輸送機', '座礁した貨物船', '放棄された補給線', '沈みかけた揚陸艇'];
const CLIENTS = ['南洋連邦', '東湾共和国', '群島解放戦線', '海運会社カーゴライン', '海上監視機構'];

export const T1_POOL = ['rifle_t1', 'rifle_t1', 'rifle_t1', 'rpg_t1', 'mt55', 'mt55', 'za23', 'uh1x'];
export const T2_POOL = ['mt72', 'if1', 'sg2', 'sa7x', 'ah1x'];
export const T3_POOL = ['rifle_t3', 'lp2', 'if3', 'ah6x', 'pt3'];
export const T4_POOL = ['mt10', 'uv4', 'hm4', 'jv4'];
export const T5_IDS = ['rg0', 'oc1', 'wk1', 'def_laser'];
const T5_BOSSES = ['wk1', 'rg0'];

/** 難易度ごとの世代の割合 [T1, T2, T3, T4] */
export const GEN_MIX: number[][] = [
  [1, 0, 0, 0],
  [0.85, 0.15, 0, 0],
  [0.45, 0.55, 0, 0],
  [0.1, 0.45, 0.45, 0],
  [0, 0.25, 0.5, 0.25],
];

/** 難易度に合わせて敵の兵器を1つ選ぶ */
export function pickEnemy(r: Rng, stars: number): string {
  const mix = GEN_MIX[Math.max(0, Math.min(4, stars - 1))];
  let x = r.next();
  const pools = [T1_POOL, T2_POOL, T3_POOL, T4_POOL];
  for (let i = 0; i < 4; i++) {
    if (x < mix[i]) return r.pick(pools[i]);
    x -= mix[i];
  }
  return r.pick(T1_POOL);
}
const INF_T1 = ['rifle_t1', 'rifle_t1', 'rpg_t1'];
const INF_T2 = ['sa7x'];
export const T2_SHARE = [0, 0, 0, 0.25, 0.5, 0.75];

export const BOARD_SIZE = 4;
/** 依頼は4週で消える */
export const MISSION_LIFETIME = 4 * WEEK_MS;
export const MISSION_REFILL_MS = 5 * 60_000;

export function generateMission(id: number, seed: number, now: number, maxStars: number): Mission {
  const r = rng(seed);
  const special = maxStars >= 4 && r.next() < 0.2;
  const kind: MissionKind = special ? 'special' : r.pick<MissionKind>(['assault', 'assault', 'escort', 'salvage', 'recon', 'capture']);
  const stars = special ? r.int(4, Math.min(5, maxStars)) : r.int(1, Math.max(1, Math.min(5, maxStars)));
  const count = 1 + stars;
  const units: string[] = [];
  for (let i = 0; i < count; i++) {
    const t2 = r.next() < T2_SHARE[stars];
    if (kind === 'capture') units.push(t2 ? r.pick(INF_T2) : r.pick(INF_T1));
    else units.push(pickEnemy(r, stars));
  }
  if (special) units[0] = r.pick(T5_BOSSES);
  // 強い順に並べる（表示が見やすい）
  units.sort((a, b) => powerOf(b) - powerOf(a));

  let enemies = units;
  let wave2: string[] = [];
  if (kind === 'escort') {
    enemies = units.filter((_, i) => i % 2 === 0);
    wave2 = units.filter((_, i) => i % 2 === 1);
  }

  const base = Math.round((250 * Math.pow(stars, 1.4)) / 10) * 10;
  const rewards: Partial<Resources> = {};
  let title = '';
  switch (kind) {
    case 'assault':
      title = `制圧：${r.pick(PLACES)}`;
      rewards.funds = base;
      rewards.steel = 80 * stars;
      break;
    case 'escort':
      title = `護衛：${r.pick(CARGO)}`;
      rewards.funds = Math.round(base * 1.2);
      rewards.fuel = 120 * stars;
      break;
    case 'salvage':
      title = `回収：${r.pick(WRECKS)}`;
      rewards.funds = Math.round(base * 0.6);
      rewards.steel = 150 * stars;
      rewards.electronics = 6 * stars;
      break;
    case 'special':
      title = `特殊：${r.pick(['海底遺跡の研究施設', '消えた試験艦', '無人の兵器工場', '謎の信号源'])}`;
      rewards.funds = Math.round(base * 1.2);
      rewards.rare = 15 * stars;
      break;
    case 'capture':
      title = `確保：${r.pick(PLACES)}の守備兵`;
      rewards.funds = Math.round(base * 0.7);
      break;
    case 'recon':
      title = `偵察：${r.pick(PLACES)}`;
      rewards.funds = Math.round(base * 0.5);
      rewards.electronics = 4 * stars;
      break;
  }
  return {
    id,
    kind,
    title,
    client: r.pick(CLIENTS),
    stars,
    enemies,
    wave2,
    rewards,
    timeLimit: kind === 'escort' ? 75 : 120 + 15 * stars,
    expiresAt: now + MISSION_LIFETIME,
    seed,
    fragment: special ? r.pick(T5_IDS) : undefined,
  };
}

/** 難易度ごとの敵の質（耐久と攻撃に掛かる） */
export const ENEMY_SCALE = [0.7, 0.8, 0.9, 1.1, 1.3];

export const allEnemies = (m: Mission) => [...m.enemies, ...m.wave2];

export const enemyPower = (m: Mission) => allEnemies(m).reduce((s, id) => s + powerOf(id), 0);

export const enemyBranches = (m: Mission): Branch[] => allEnemies(m).map((id) => statsOf(id).branch);

export function reconChance(m: Mission, intelLv: number, bonus = 0): number {
  return Math.max(0.1, Math.min(0.95, 0.5 + 0.12 * intelLv + bonus - 0.08 * (m.stars - 1)));
}

export const RECON_FUEL = 20;

export function describeEnemy(id: string): string {
  return WEAPON[id].short;
}
