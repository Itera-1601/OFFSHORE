import { useState } from 'react';
import {
  BUILD_SLOTS, activeJobs, buildBlocker, buildableFacilities, capOf, costFor, countOf,
  expandBlocker, findPlatform, hqLevel, mercCapacity, platformCost, platformLimit, platformTime,
  rates, timeFor, upgradeBlocker,
} from '../core/game';
import type { Hex } from '../core/hex';
import { FACILITY, RESOURCES, type GameState, type Job, type Resources } from '../core/types';
import { store, useStore, type Tab } from '../store';
import { effectText } from './effects';
import { BattleHUD, MissionsView, ResultModal, SquadView, WeaponsView } from './Military';
import { PeopleView } from './People';
import { DefensePanel, RaidBanner, RaidOverview } from './Defense';
import { TitleScreen, TutorialOverlay } from './Intro';
import { OpsScreen } from './Ops';
import { fmtDuration, fmtNum, fmtTime, resColor, resName, signed } from './format';

const TABS: { id: Tab; label: string; note: string }[] = [
  { id: 'base', label: '基地', note: '' },
  { id: 'missions', label: '任務', note: '' },
  { id: 'squads', label: '部隊', note: '' },
  { id: 'weapons', label: '兵器', note: '' },
  { id: 'people', label: '人材', note: '' },
];

export function App() {
  const snap = useStore((s) => s);
  const { game, ui } = snap;
  const unread = (game.reports ?? []).filter((r) => !r.read).length;
  if (ui.screen === 'title') return <TitleScreen />;
  if (ui.mode === 'op') {
    return (
      <>
        <OpsScreen snap={snap} />
        <TutorialOverlay />
        {ui.toast && (
          <div key={ui.toast.id} className={`toast${ui.toast.bad ? ' bad' : ''}`} role="status">
            {ui.toast.text}
          </div>
        )}
      </>
    );
  }
  if (ui.mode === 'battle') {
    return (
      <>
        <BattleHUD />
        <ResultModal game={game} />
      <TutorialOverlay />
        <TutorialOverlay />
      </>
    );
  }
  return (
    <>
      <TopBar game={game} />
      {ui.tab === 'base' && <RaidBanner />}
      {ui.tab === 'base' && (
        <aside className="panel">
          <Panel game={game} sel={ui.selected} now={snap.now} />
        </aside>
      )}
      {ui.tab === 'missions' && <MissionsView snap={snap} />}
      {ui.tab === 'squads' && <SquadView snap={snap} />}
      {ui.tab === 'weapons' && <WeaponsView snap={snap} />}
      {ui.tab === 'people' && <PeopleView snap={snap} />}
      <ResultModal game={game} />
      <TutorialOverlay />
      {ui.toast && (
        <div key={ui.toast.id} className={`toast${ui.toast.bad ? ' bad' : ''}`} role="status">
          {ui.toast.text}
        </div>
      )}
      <nav className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab${ui.tab === t.id ? ' on' : ''}`}
            onClick={() => store.setTab(t.id)}
          >
            {t.label}
            {t.id === 'missions' && unread > 0 && <span className="dot">{unread}</span>}
          </button>
        ))}
      </nav>
    </>
  );
}

function TopBar({ game }: { game: GameState }) {
  return (
    <header className="topbar">
      <span className="brand">OFFSHORE</span>
      {RESOURCES.map((r) => {
        const v = game.resources[r.id];
        const full = v >= capOf(game, r.id) && r.id !== 'rare';
        return (
          <span key={r.id} className="chip" title={`${r.name} ${fmtNum(v)} / ${fmtNum(capOf(game, r.id))}`}>
            <i style={{ background: r.color }} aria-hidden="true" />
            <small>{r.short}</small>
            <b className={full ? 'full' : ''}>{fmtNum(v)}</b>
          </span>
        );
      })}
    </header>
  );
}

function Cost({ game, cost }: { game: GameState; cost: Partial<Resources> }) {
  return (
    <div className="cost">
      {Object.entries(cost).map(([k, v]) => {
        const id = k as keyof Resources;
        const lack = game.resources[id] < (v as number);
        return (
          <span key={k} className={lack ? 'lack' : ''}>
            <i style={{ background: resColor(id) }} aria-hidden="true" />
            {resName(id)} {fmtNum(v as number)}
          </span>
        );
      })}
    </div>
  );
}

function JobProgress({ job, now }: { job: Job; now: number }) {
  const f = Math.min(1, Math.max(0, (now - job.startAt) / (job.endAt - job.startAt)));
  return (
    <div className="job">
      <div className="bar">
        <div style={{ width: `${f * 100}%` }} />
      </div>
      <span>残り {fmtTime(job.endAt - now)}</span>
    </div>
  );
}

function ActionButton({ label, blocker, onClick }: { label: string; blocker: string | null; onClick: () => void }) {
  return (
    <>
      <button type="button" className="primary" disabled={!!blocker} onClick={onClick}>
        {label}
      </button>
      {blocker && <p className="reason">{blocker}</p>}
    </>
  );
}

function Panel({ game, sel, now }: { game: GameState; sel: Hex | null; now: number }) {
  if (!sel) return <Overview game={game} />;
  const p = findPlatform(game, sel);

  // 増設できる空きマス
  if (!p) {
    return (
      <>
        <h1>甲板の増設</h1>
        <p className="desc">六角形の甲板を1枚増やす。増やした甲板に施設を1つ建てられる。</p>
        <p className="kv">甲板 {game.platforms.length} / {platformLimit(game)} 枚</p>
        <Cost game={game} cost={platformCost(game)} />
        <p className="kv">工期 {fmtDuration(platformTime(game))}</p>
        <ActionButton label="増設する" blocker={expandBlocker(game, sel)} onClick={() => store.expand(sel)} />
      </>
    );
  }

  if (p.job && p.job.kind !== 'upgrade') {
    const name = p.job.kind === 'build' ? FACILITY[p.job.facility].name : '甲板';
    return (
      <>
        <h1>{name}</h1>
        <p className="desc">建設中</p>
        <JobProgress job={p.job} now={now} />
      </>
    );
  }

  // 空き甲板：建設メニュー
  if (!p.facility) {
    return (
      <>
        <h1>空き甲板</h1>
        <p className="desc">建てる施設を選ぶ。工事は同時に{BUILD_SLOTS}件まで。</p>
        <DefensePanel h={sel} />
        <ul className="buildlist">
          {buildableFacilities().map((def) => {
            const blocker = buildBlocker(game, p, def.id);
            return (
              <li key={def.id}>
                <div className="row">
                  <i style={{ background: def.color }} aria-hidden="true" />
                  <b>{def.name}</b>
                  <small>
                    {countOf(game, def.id)}/{def.maxCount}・{fmtDuration(timeFor(def, 1))}
                  </small>
                </div>
                <p className="eff">{effectText(def.id, 1)}</p>
                <Cost game={game} cost={costFor(def, 1)} />
                <button type="button" className="small" disabled={!!blocker} onClick={() => store.build(sel, def.id)}>
                  {blocker ?? '建設する'}
                </button>
              </li>
            );
          })}
        </ul>
      </>
    );
  }

  const def = FACILITY[p.facility.type];
  const lv = p.facility.level;
  return (
    <>
      <div className="head">
        <i style={{ background: def.color }} aria-hidden="true" />
        <div>
          <h1>{def.name}</h1>
          <span className="lv">Lv{lv}</span>
        </div>
      </div>
      <p className="desc">{def.desc}</p>
      <p className="eff">今：{effectText(def.id, lv)}</p>
      {p.job?.kind === 'upgrade' ? (
        <>
          <p className="kv">Lv{p.job.targetLevel} に強化中</p>
          <JobProgress job={p.job} now={now} />
        </>
      ) : lv < 10 ? (
        <div className="next">
          <p className="eff">Lv{lv + 1}：{effectText(def.id, lv + 1)}</p>
          <Cost game={game} cost={costFor(def, lv + 1)} />
          <p className="kv">工期 {fmtDuration(timeFor(def, lv + 1))}</p>
          <ActionButton label={`Lv${lv + 1} に強化`} blocker={upgradeBlocker(game, p)} onClick={() => store.upgrade(sel)} />
        </div>
      ) : (
        <p className="kv">最大レベル</p>
      )}
      <DefensePanel h={sel} />
    </>
  );
}

function Overview({ game }: { game: GameState }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const r = rates(game).perHour;
  const hungry = r.food < 0 && game.resources.food < 50;
  return (
    <>
      <h1>基地概況</h1>
      <p className="desc">六角形をタップして施設を選ぶ。「＋」で甲板を増設。ドラッグで地図を動かせる。</p>
      <dl className="stats">
        <dt>司令部</dt><dd>Lv{hqLevel(game)}</dd>
        <dt>甲板</dt><dd>{game.platforms.length} / {platformLimit(game)} 枚</dd>
        <dt>工事</dt><dd>{activeJobs(game)} / {BUILD_SLOTS} 件</dd>
        <dt>傭兵</dt><dd>{game.mercs.length} / {mercCapacity(game)} 人</dd>
      </dl>
      <h2>毎時の収支</h2>
      <dl className="stats">
        {RESOURCES.filter((x) => r[x.id] !== 0).map((x) => (
          <span key={x.id} className="pair">
            <dt>{x.name}</dt>
            <dd className={r[x.id] < 0 ? 'neg' : ''}>{signed(r[x.id])}</dd>
          </span>
        ))}
      </dl>
      {hungry && <p className="reason">食料が尽きそう。養殖プラントを増やそう。</p>}
      <RaidOverview />
      <h2>メニュー</h2>
      <div className="dev">
        <button type="button" className="small" onClick={() => store.toTitle()}>タイトルへ</button>
      </div>
      <h2>テスト用</h2>
      <div className="dev">
        <button type="button" className="small" onClick={() => store.fastForward(10 * 60_000)}>+10分</button>
        <button type="button" className="small" onClick={() => store.fastForward(60 * 60_000)}>+1時間</button>
        <button
          type="button"
          className={`small${confirmReset ? ' danger' : ''}`}
          onClick={() => {
            if (confirmReset) {
              store.reset();
              setConfirmReset(false);
            } else setConfirmReset(true);
          }}
        >
          {confirmReset ? '本当に初期化' : '初期化'}
        </button>
      </div>
    </>
  );
}
