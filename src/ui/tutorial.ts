import type { Snapshot } from '../store';

export interface TutorialStep {
  title: string;
  text: string;
  /** ハイライトする要素（CSSセレクタ） */
  target?: string;
  /** 条件を満たすと自動で次へ。なければ「次へ」ボタン */
  done?: (s: Snapshot) => boolean;
  /** 説明カードの位置 */
  pos?: 'bl' | 'tl' | 'br' | 'tr' | 'center';
}

const hq = (s: Snapshot) => s.game.platforms.find((p) => p.q === 0 && p.r === 0);

export const TUTORIAL: TutorialStep[] = [
  {
    title: 'ようこそ、司令官',
    text: '我々の傭兵団が手に入れたのは、錆びついた海上リグ1基だけ。ここを足場に、どの国にも属さない海の上の国家を築く。',
    pos: 'center',
  },
  {
    title: '資源',
    text: '画面の上に並ぶのが資源。資金と鋼材で建設し、燃料と弾薬で戦い、食料で傭兵を養う。施設が時間とともに生み出す。',
    target: '.topbar',
  },
  {
    title: '司令部を選ぶ',
    text: '地図の真ん中、茶色の六角形が司令部。タップしてみよう。',
    done: (s) => s.ui.tab === 'base' && s.ui.selected?.q === 0 && s.ui.selected?.r === 0,
  },
  {
    title: '司令部を強化する',
    text: '司令部のレベルが、他の施設のレベル上限と甲板の枚数を決める。右の「Lv2 に強化」を押そう。',
    target: '.panel .primary',
    done: (s) => (hq(s)?.facility?.level ?? 1) >= 2 || hq(s)?.job?.kind === 'upgrade',
  },
  {
    title: '甲板を増やす',
    text: '「＋」の六角形をタップして「増設する」を押すと、甲板が1枚増える。増えた甲板には施設を1つ建てられる。',
    done: (s) => s.game.platforms.length >= 5,
  },
  {
    title: '工事は時間で進む',
    text: '工事は同時に2件まで。アプリを閉じている間も、最大12時間ぶん進む。待つ間に任務へ出よう。',
  },
  {
    title: '任務を受ける',
    text: '下の「任務」タブを開こう。',
    target: '.tabs .tab:nth-child(2)',
    done: (s) => s.ui.tab === 'missions',
  },
  {
    title: '依頼を選ぶ',
    text: '訓練用の依頼「無人の灯台」を選んで、右の「編成へ」を押そう。',
    target: '.mcard',
    done: (s) => s.ui.tab === 'squads',
  },
  {
    title: '編成と出撃方法',
    text: '出撃する兵器と積む弾を決める。出撃は2通り。「指揮する」は自分で配置と戦術行動、「派遣」は見ずに時間で結果が届く。今回は「出撃して指揮する」。',
    target: '.panel .primary',
    done: (s) => s.ui.mode === 'battle',
  },
  {
    title: '配置',
    text: '下のカードを選んで緑のマスをタップすると、兵器の位置を変えられる。前列は先に敵とぶつかる。準備できたら「作戦開始」。',
    target: '.deploy-start',
    pos: 'tr',
    done: (s) => s.battle?.phase === 'fight',
  },
  {
    title: '戦術行動',
    text: 'カードの紫のゲージが溜まって光ったら、タップで戦術行動を命じる。集中射撃や弾幕射撃など、弾を多く使う代わりに強力。「戦術行動AUTO」で自動にもできる。×2・×4で早送り。',
    pos: 'br',
    done: (s) => !!s.ui.result,
  },
  {
    title: '報酬',
    text: '勝つと報酬が入る。損害が少ない、弾を節約した、早く片付けた、でボーナスも付く。「基地に戻る」を押そう。',
    target: '.modal .primary',
    pos: 'br',
    done: (s) => s.ui.mode === 'base' && !s.ui.result,
  },
  {
    title: '次の目標',
    text: '空いた甲板に兵器工廠を建てると、弾薬と兵器を作れる。研究棟は鹵獲した兵器の解析、諜報室は敵の情報。人材タブで傭兵を部署に配属しよう。健闘を祈る。',
    pos: 'center',
  },
];
