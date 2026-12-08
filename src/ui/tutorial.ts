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
    text: '訓練用の依頼「無人の灯台」を選んで、右の「作戦を立てる」を押そう。',
    target: '.mcard',
    done: (s) => s.ui.mode === 'op',
  },
  {
    title: '出撃準備',
    text: '左から4人まで選ぶ。1人目が隊長で、隊長の力で指揮ポイントの貯まる速さが変わる。武器ごとに得意な距離が違う。決まったら「出撃する」。',
    target: '.ops .btn.primary',
    pos: 'tr',
    done: (s) => !!s.op,
  },
  {
    title: '作戦マップ',
    text: '黄色い枠の地点を選んで「この道で進む」。枠の付いた道は条件がある。進むほど警戒度が上がり、弾薬・救急キット・けがは最後まで持ち越す。',
    target: '.ops .map',
    pos: 'br',
    done: (s) => !!s.sk,
  },
  {
    title: '隊員に命令する',
    text: '下で隊員か「全員」を選び、前進・遮蔽へ などを押す。命令は少し遅れて届き、指揮ポイントを使う。敵をタップするとその敵を狙わせる。暗い所は隊長から見えない。',
    pos: 'tl',
    done: (s) => !!s.sk?.outcome,
  },
  {
    title: '目標へ',
    text: '戦闘が終わったら地図へ戻り、「標」の目標地点を目指す。危なくなったら撤退もできる。',
    pos: 'tl',
    done: (s) => !!s.ui.opSummary,
  },
  {
    title: '報酬',
    text: '目標を達成すると報酬が入る。倒れた隊員は、帰還後に死亡することもある。「本部へ戻る」を押そう。',
    target: '.ops .overlay .btn.primary',
    pos: 'br',
    done: (s) => s.ui.mode === 'base' && !s.ui.opSummary,
  },
  {
    title: '次の目標',
    text: '空いた甲板に兵器工廠を建てると、弾薬と兵器を作れる。研究棟は鹵獲した兵器の解析、諜報室は敵の情報。人材タブで傭兵を部署に配属しよう。健闘を祈る。',
    pos: 'center',
  },
];
