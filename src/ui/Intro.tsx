import { useEffect, useState } from 'react';
import { store, useStore } from '../store';
import { TUTORIAL } from './tutorial';

export function TitleScreen() {
  const hasSave = useStore((s) => s.ui.hasSave);
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="title-screen">
      <div className="title-box">
        <div className="logo" aria-hidden="true">
          <span className="hexlogo" />
        </div>
        <h1>OFFSHORE</h1>
        <p className="tagline">錆びたリグ1基から、海の上の国家を築け</p>
        <div className="title-buttons">
          {hasSave && (
            <button type="button" className="primary" onClick={() => store.continueGame()}>
              つづきから
            </button>
          )}
          <button
            type="button"
            className={hasSave ? `small big${confirm ? ' danger' : ''}` : 'primary'}
            onClick={() => {
              if (!hasSave || confirm) store.newGame();
              else setConfirm(true);
            }}
          >
            {confirm ? '今のデータを消して、はじめから' : 'はじめから'}
          </button>
          {confirm && <p className="reason">セーブデータは元に戻せません。</p>}
        </div>
        <p className="ver">ベータ版 M5・自動セーブ</p>
      </div>
    </div>
  );
}

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** ハイライト対象の位置を追いかける */
function useTargetRect(selector: string | undefined): Rect | null {
  const [rect, setRect] = useState<Rect | null>(null);
  useEffect(() => {
    if (!selector) {
      setRect(null);
      return;
    }
    const update = () => {
      const el = document.querySelector(selector);
      const ui = document.getElementById('ui');
      if (!el || !ui) {
        setRect(null);
        return;
      }
      const a = el.getBoundingClientRect();
      const b = ui.getBoundingClientRect();
      setRect((prev) => {
        const next = { left: a.left - b.left, top: a.top - b.top, width: a.width, height: a.height };
        if (prev && Math.abs(prev.left - next.left) < 1 && Math.abs(prev.top - next.top) < 1 && Math.abs(prev.width - next.width) < 1) return prev;
        return next;
      });
    };
    update();
    const id = window.setInterval(update, 200);
    return () => window.clearInterval(id);
  }, [selector]);
  return rect;
}

export function TutorialOverlay() {
  const tut = useStore((s) => s.game.tutorial);
  const step = tut && !tut.done ? TUTORIAL[tut.step] : undefined;
  const rect = useTargetRect(step?.target);
  if (!step) return null;
  const pos = step.pos ?? 'bl';
  return (
    <>
      {rect && (
        <div
          className="tut-ring"
          aria-hidden="true"
          style={{ left: rect.left - 4, top: rect.top - 4, width: rect.width + 8, height: rect.height + 8 }}
        />
      )}
      <div className={`tut-card tut-${pos}`} role="dialog" aria-live="polite" aria-label="チュートリアル">
        <div className="row">
          <b>{step.title}</b>
          <small>
            {tut.step + 1}/{TUTORIAL.length}
          </small>
        </div>
        <p>{step.text}</p>
        <div className="row tut-actions">
          <button type="button" className="link" onClick={() => store.tutorialSkip()}>
            チュートリアルを終える
          </button>
          {!step.done && (
            <button type="button" className="small on" onClick={() => store.tutorialNext()}>
              {tut.step === TUTORIAL.length - 1 ? 'はじめる' : '次へ'}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
