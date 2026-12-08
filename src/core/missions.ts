import { WEAPON, statsOf, powerOf, type Branch } from './military';
import { rng } from './rng';
import type { Resources } from './types';

export type MissionKind = 'assault' | 'escort' | 'salvage' | 'recon' | 'capture' | 'defense';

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
}

export const MISSION_KIND_NAME: Record<MissionKind, string> = {
  assault: '制圧',
  escort: '護衛',
  salvage: '回収',
  recon: '偵察',
  capture: '確保',
  defense: '防衛',
};

export const MISSION_KIND_DESC: Record<MissionKind, string> = {
  assault: '敵を全滅させる。制限時間を過ぎると失敗。',
  escort: '輸送船を守り、制限時間まで耐える。第2波が来る。',
  salvage: '敵を全滅させて残骸を回収する。鋼材と電子部品が多い。',
  recon: '戦闘なし。諜報室のレベルと諜報班で成功率が上がる。',
  capture: '敵の歩兵を倒して連れ帰る。倒した歩兵は全員捕虜になる（兵舎に空きがあれば）。',
  defense: '基地を襲う敵を迎え撃つ。司令部を守り切れば勝ち。負けると資源を奪われる。',
};

const PLACES = ['沿岸レーダー基地', '廃油田プラットフォーム', '密輸港', '前線補給所', '通信中継所', '砂州の砲台', '岩礁の監視所'];
const CARGO = ['タンカー', '医療船', '輸送船団', '漁業調査船'];
const WRECKS = ['撃墜された輸送機', '座礁した貨物船', '放棄された補給線', '沈みかけた揚陸艇'];
const CLIENTS = ['南洋連邦', '東湾共和国', '群島解放戦線', '海運会社カーゴライン', '海上監視機構'];

export const T1_POOL = ['rifle_t1', 'rifle_t1', 'rifle_t1', 'rpg_t1', 'mt55', 'mt55', 'za23', 'uh1x'];
export const T2_POOL = ['mt72', 'if1', 'sg2', 'sa7x', 'ah1x'];
const INF_T1 = ['rifle_t1', 'rifle_t1', 'rpg_t1'];
const INF_T2 = ['sa7x'];
export const T2_SHARE = [0, 0, 0, 0.25, 0.5, 0.75];

export const BOARD_SIZE = 4;
export const MISSION_LIFETIME = 3 * 3_600_000;
export const MISSION_REFILL_MS = 5 * 60_000;

export function generateMission(id: number, seed: number, now: number, maxStars: number): Mission {
  const r = rng(seed);
  const kind = r.pick<MissionKind>(['assault', 'assault', 'escort', 'salvage', 'recon', 'capture']);
  const stars = r.int(1, Math.max(1, Math.min(5, maxStars)));
  const count = 1 + stars;
  const units: string[] = [];
  for (let i = 0; i < count; i++) {
    const t2 = r.next() < T2_SHARE[stars];
    if (kind === 'capture') units.push(t2 ? r.pick(INF_T2) : r.pick(INF_T1));
    else units.push(t2 ? r.pick(T2_POOL) : r.pick(T1_POOL));
  }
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
  };
}

/** 難易度ごとの敵の質（耐久と攻撃に掛かる） */
export const ENEMY_SCALE = [0.7, 0.8, 0.9, 1.0, 1.1];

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
