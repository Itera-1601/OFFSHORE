import './ui/styles.css';
import * as Phaser from 'phaser';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import { BaseScene } from './game/BaseScene';
import { BattleScene } from './game/BattleScene';
import { startLoop } from './store';
import { App } from './ui/App';

const H = 360;
let game: Phaser.Game | null = null;

/** 横長の画面では内部の幅を広げる（高さ360固定、幅640〜820） */
const gameWidth = () => Math.round(Math.min(820, Math.max(640, (H * window.innerWidth) / window.innerHeight)));

/** UIレイヤーをキャンバスと同じ位置・倍率に合わせる */
function layout() {
  const W = gameWidth();
  const u = Math.min(window.innerWidth / W, window.innerHeight / H);
  const root = document.documentElement;
  root.style.setProperty('--u', String(u));
  root.style.setProperty('--gw', String(W));
  const ui = document.getElementById('ui')!;
  ui.style.left = `${(window.innerWidth - W * u) / 2}px`;
  ui.style.top = `${(window.innerHeight - H * u) / 2}px`;
  if (game && game.scale.width !== W) game.scale.resize(W, H);
}

async function boot() {
  layout();
  window.addEventListener('resize', layout);
  try {
    await document.fonts.load('16px "DotGothic16"');
  } catch {
    /* フォントが読めなくても続行 */
  }

  game = new Phaser.Game({
    type: Phaser.AUTO,
    parent: 'game',
    width: gameWidth(),
    height: H,
    pixelArt: true,
    backgroundColor: '#0E3A52',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    scene: [BaseScene, BattleScene],
  });

  const rotate = document.createElement('div');
  rotate.className = 'rotate';
  rotate.textContent = '端末を横向きにしてください';
  document.body.appendChild(rotate);

  createRoot(document.getElementById('ui')!).render(<App />);
  startLoop();
  try {
    registerSW({ immediate: true });
  } catch {
    /* Service Worker が使えない環境（埋め込み表示など）では無視 */
  }
}

boot();
