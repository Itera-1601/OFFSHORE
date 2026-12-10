import { emptyPosts, startForts } from './fortify';
import { CHAR } from './characters';
import { dedupeNames, type Merc } from './people';
import { addItem, equipDefaults } from './ops/equipment';
import { expansionSlots } from './game';
import { createInitialState, dispatchDefaults, m2Defaults, m3Defaults, m4Defaults } from './game';
import type { GameState } from './types';

const KEY = 'offshore-save-v1';

/** 古いセーブを消して最初からにしたとき true（画面で一度知らせる） */
export let resetNotice = false;

export function loadGame(now: number): GameState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw);
      if (s && Array.isArray(s.platforms)) {
        if (s.version === 1) {
          // M1 → M2：兵器・任務まわりを追加
          Object.assign(s, m2Defaults(now), { version: 2 });
        }
        if (s.version === 2) {
          // M2 → M3：傭兵を1人ずつのデータにする
          const count = typeof s.mercs === 'number' ? s.mercs : 6;
          Object.assign(s, m3Defaults(now, count), { version: 3 });
        }
        if (s.version === 3) {
          // チュートリアル導入前のセーブは「済み」として扱う
          if (!s.tutorial) s.tutorial = { step: 0, done: true };
          if (s.raid === undefined) Object.assign(s, m4Defaults());
          if (!s.fragments) s.fragments = {};
          if (!s.dispatches) Object.assign(s, dispatchDefaults());
          if (s.resources.medkit === undefined) s.resources.medkit = 6;
          if (!s.armory) equipDefaults(s as GameState);
          // 持ち物の重さを見直したとき、古いセーブの弾薬が少なすぎないように一度だけ補充
          if (!s.econ) {
            s.econ = 1;
            s.resources.ammo = Math.max(s.resources.ammo, 150);
            s.resources.medkit = Math.max(s.resources.medkit ?? 0, 6);
          }
          // 弾薬を作るのは兵器工廠だけにしたので、ない場合は Lv1 を建てておく
          if (s.econ < 2) {
            s.econ = 2;
            if (!s.platforms.some((p: { facility?: { type: string } }) => p.facility?.type === 'arsenal')) {
              const free = s.platforms.find((p: { facility?: unknown; job?: unknown }) => !p.facility && !p.job);
              if (free) free.facility = { type: 'arsenal', level: 1 };
              else {
                const h = expansionSlots(s as GameState)[0];
                s.platforms.push({ q: h.q, r: h.r, facility: { type: 'arsenal', level: 1 } });
              }
            }
          }
          // 弾薬を「発」で数えるようにしたので、古いセーブの在庫を発に直す
          if (s.econ < 3) {
            s.econ = 3;
            s.resources.ammo = Math.max(Math.round(s.resources.ammo * 20), 3000);
          }
          // 新しい武器の種類とアタッチメントを追加したので、試せる分を倉庫に入れる
          // 名前がかぶっている傭兵を見分けられるようにする
          // （スカウトで来たキャラは2人目も同じ名前のままにする）
          if (Array.isArray(s.mercs)) dedupeNames((s.mercs as Merc[]).filter((m) => !m.charId));
          if (s.econ < 4) {
            s.econ = 4;
            for (const id of ['m14', 'm79', 'reddot', 'bipod']) if (!s.codex.includes(id)) addItem(s as GameState, id, 1);
          }
          // 救急キットを増やし、弾薬の補給をやめたので、手元のキットを最低10個にする
          if (s.econ < 5) {
            s.econ = 5;
            s.resources.medkit = Math.max(s.resources.medkit ?? 0, 10);
          }
          // 暦（任務1回＝1週）に切り替える前のセーブは引き継がない。最初から始める
          // スカウトの仕組み（固有のキャラ）に切り替える前のセーブも同じく最初から
          // 隊員の一覧を作り直した（1部隊1人・★5まで）ので、今のキャラにいない子がいるセーブも最初から
          const oldMercs = Array.isArray(s.mercs) && (s.mercs as Merc[]).some((m) => !m.charId || !CHAR[m.charId]);
          if (typeof s.week !== 'number' || oldMercs) {
            const fresh = createInitialState(now);
            fresh.notices = [{ id: 1, at: now, text: '新しい仕組み（暦とスカウト）に切り替えたため、最初から始めます' }];
            fresh.noticeSeq = 1;
            resetNotice = true;
            return fresh;
          }
          // 襲撃の項目（なければ足す）
          s.raidDoneWeek = s.raidDoneWeek ?? null;
          s.raidNight = s.raidNight ?? 0;
          // 壊れた施設：古い形（時刻）を、修理の残りに直す
          for (const p of (s.platforms ?? []) as GameState['platforms']) {
            if (p.facility?.brokenUntil) {
              if (p.facility.brokenUntil > now) p.facility.repairLeft = 8;
              delete p.facility.brokenUntil;
            }
          }
          // 防衛兵器と設備（なければ、始めの分を入れる）
          if (!Array.isArray(s.forts)) {
            s.forts = [];
            s.fortSeq = 0;
            s.posts = emptyPosts();
            startForts(s as GameState);
          }
          return s as GameState;
        }
      }
    }
  } catch {
    // 壊れたセーブは無視して新規開始
  }
  return createInitialState(now);
}

export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(KEY);
  } catch {
    return false;
  }
}

export function saveGame(s: GameState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 保存できない環境（プライベートモード等）では諦める
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* noop */
  }
}
