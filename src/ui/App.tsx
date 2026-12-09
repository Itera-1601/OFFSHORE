import { useState } from 'react';
import {
  BUILD_SLOTS, HQ_FACILITIES, activeJobs, capOf, costFor, countOf, hqBuildBlocker, hqLevel, hqUpgradeTarget, instancesOf,
  levelCap, mercCapacity, rates, timeFor, upgradeBlocker,
} from '../core/game';
import { FACILITY, RESOURCES, type FacilityId, type GameState, type Job, type Resources } from '../core/types';
import { store, useStore, type Tab } from '../store';
import { effectText } from './effects';
import { TitleScreen, TutorialOverlay } from './Intro';
import { MissionsView } from './Missions';
import { OpsScreen } from './Ops';
import { PeopleView } from './People';
import { GearView } from './Gear';
import { fmtDuration, fmtNum, fmtTime, resColor, resName, signed } from './format';

const TABS: { id: Tab; label: string }[] = [
  { id: 'base', label: '本部' },
  { id: 'missions', label: '任務' },
  { id: 'people', label: '人材' },
  { id: 'gear', label: '装備' },
];

/** 上の帯に出す資源（今のゲームで使うものだけ） */
const SHOWN: (keyof Resources)[] = ['funds', 'steel', 'electronics', 'food', 'ammo', 'medkit'];

export function App() {
  const snap = useStore((s) => s);
  const { game, ui } = snap;
  if (ui.screen === 'title') return <TitleScreen />;
  const toast = ui.toast && (
    <div key={ui.toast.id} className={`toast${ui.toast.bad ? ' bad' : ''}`} role="status">
      {ui.toast.text}
    </div>
  );
  if (ui.mode === 'op') {
    return (
      <>
        <OpsScreen snap={snap} />
        <TutorialOverlay />
        {toast}
      </>
    );
  }
  const tab = TABS.some((t) => t.id === ui.tab) ? ui.tab : 'base';
  return (
    <>
      <TopBar game={game} />
      {tab === 'base' && <HqView game={game} now={snap.now} />}
      {tab === 'missions' && <MissionsView snap={snap} />}
      {tab === 'people' && <PeopleView snap={snap} />}
      {tab === 'gear' && <GearView snap={snap} />}
      <TutorialOverlay />
      {toast}
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" className={`tab${tab === t.id ? ' on' : ''}`} onClick={() => store.setTab(t.id)}>
            {t.label}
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
      {RESOURCES.filter((r) => SHOWN.includes(r.id)).map((r) => {
        const v = game.resources[r.id];
        const full = v >= capOf(game, r.id);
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

// ───────── 本部：施設の一覧 ─────────

function HqView({ game, now }: { game: GameState; now: number }) {
  const [sel, setSel] = useState<FacilityId | null>(null);
  return (
    <>
      <section className="center">
        <div className="center-head">
          <h2>本部の施設</h2>
          <small>工事 {activeJobs(game)} / {BUILD_SLOTS} 件・司令部 Lv{hqLevel(game)}（ほかの施設のレベル上限）</small>
        </div>
        <div className="cards">
          {HQ_FACILITIES.map((id) => {
            const def = FACILITY[id];
            const list = instancesOf(game, id);
            const built = list.filter((p) => p.facility);
            const lv = Math.max(0, ...built.map((p) => p.facility!.level));
            const job = list.find((p) => p.job)?.job;
            return (
              <button key={id} type="button" className={`mcard hq-${id}${sel === id ? ' on' : ''}`} onClick={() => setSel(id)}>
                <div className="row">
                  <b>{def.name}</b>
                  <span className="stars">{built.length === 0 ? (job ? '建設中' : '未建設') : `Lv${lv}${def.maxCount > 1 ? ` ×${built.length}` : ''}`}</span>
                </div>
                <small>{built.length ? effectText(id, lv) : def.desc}</small>
                {job && <JobProgress job={job} now={now} />}
              </button>
            );
          })}
        </div>
      </section>
      <aside className="panel">{sel ? <FacilityPanel game={game} id={sel} now={now} /> : <Overview game={game} />}</aside>
    </>
  );
}

function FacilityPanel({ game, id, now }: { game: GameState; id: FacilityId; now: number }) {
  const def = FACILITY[id];
  const built = instancesOf(game, id).filter((p) => p.facility);
  const jobs = instancesOf(game, id).filter((p) => p.job);
  const target = hqUpgradeTarget(game, id);
  const next = target ? target.facility!.level + 1 : 1;
  const canMore = countOf(game, id) < def.maxCount;
  return (
    <>
      <h1>{def.name}</h1>
      <p className="desc">{def.desc}</p>
      {built.map((p, i) => (
        <p key={i} className="kv">
          {built.length > 1 ? `${i + 1}つ目：` : ''}Lv{p.facility!.level}・{effectText(id, p.facility!.level)}
        </p>
      ))}
      {jobs.map((p, i) => (
        <div key={'j' + i}>
          <p className="kv">{p.job!.kind === 'build' ? '建設中' : `Lv${(p.job as { targetLevel?: number }).targetLevel} に強化中`}</p>
          <JobProgress job={p.job!} now={now} />
        </div>
      ))}
      {target && (
        <>
          <h2>Lv{next} に強化</h2>
          <p className="kv">{effectText(id, next)}</p>
          <Cost game={game} cost={costFor(def, next)} />
          <p className="kv">工期 {fmtDuration(timeFor(def, next))}{id !== 'hq' && next > levelCap(game, id) ? '（司令部のレベルが足りない）' : ''}</p>
          <ActionButton label={`Lv${next} に強化`} blocker={upgradeBlocker(game, target)} onClick={() => store.hqUpgrade(id)} />
        </>
      )}
      {canMore && (
        <>
          <h2>{built.length ? 'もう1つ建てる' : '建設する'}</h2>
          <Cost game={game} cost={costFor(def, 1)} />
          <p className="kv">工期 {fmtDuration(timeFor(def, 1))}</p>
          <ActionButton label={built.length ? '増設する' : '建設する'} blocker={hqBuildBlocker(game, id)} onClick={() => store.hqBuild(id)} />
        </>
      )}
    </>
  );
}

function Overview({ game }: { game: GameState }) {
  const [confirmReset, setConfirmReset] = useState(false);
  const r = rates(game).perHour;
  const hungry = r.food < 0 && game.resources.food < 50;
  return (
    <>
      <h1>本部</h1>
      <p className="desc">施設を選ぶと、強化や建設ができる。工事は時間で進み、アプリを閉じている間も進む。</p>
      <dl className="stats">
        <dt>司令部</dt><dd>Lv{hqLevel(game)}</dd>
        <dt>工事</dt><dd>{activeJobs(game)} / {BUILD_SLOTS} 件</dd>
        <dt>傭兵</dt><dd>{game.mercs.length} / {mercCapacity(game)} 人</dd>
      </dl>
      <h2>毎時の収支</h2>
      <dl className="stats">
        {RESOURCES.filter((x) => SHOWN.includes(x.id) && r[x.id] !== 0).map((x) => (
          <span key={x.id} className="pair">
            <dt>{x.name}</dt>
            <dd className={r[x.id] < 0 ? 'neg' : ''}>{signed(r[x.id])}</dd>
          </span>
        ))}
      </dl>
      {hungry && <p className="reason">食料が尽きそう。養殖プラントを強化しよう。</p>}
      <h2>最近の出来事</h2>
      <ul className="reports">
        {game.notices.slice(-4).reverse().map((n) => (
          <li key={n.id} className="desc">{n.text}</li>
        ))}
      </ul>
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
