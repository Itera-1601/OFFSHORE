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

const hq = (s: Snapshot) => s.game.platforms.find((p) => p.facility?.type === 'hq' || (p.q === 0 && p.r === 0));

export const TUTORIAL: TutorialStep[] = [
  {
    title: 'ようこそ、司令官',
    text: '我々は海の上に本部を置く小さな傭兵団だ。傭兵を育て、装備を整え、依頼をこなして名を上げよう。',
    pos: 'center',
  },
  {
    title: '資源',
    text: '画面の上に並ぶのが資源。資金と鋼材で施設を強化し、弾薬を持って任務に出て、食料で傭兵を養う。',
    target: '.topbar',
  },
  {
    title: '本部の施設',
    text: '「司令部」のカードを選び、右の「Lv2 に強化」を押そう。司令部のレベルが、ほかの施設のレベル上限と受けられる依頼の難しさを決める。',
    target: '.cards',
    pos: 'bl',
    done: (s) => (hq(s)?.facility?.level ?? 1) >= 2 || hq(s)?.job?.kind === 'upgrade',
  },
  {
    title: '工事は時間で進む',
    text: '工事は同時に2件まで。アプリを閉じている間も、最大12時間ぶん進む。待つ間に傭兵を確かめよう。',
    pos: 'center',
  },
  {
    title: '人材',
    text: '下の「人材」を押そう。傭兵ごとに戦闘力と特性が違い、任務での強さに大きく効く。',
    target: '.tabs',
    done: (s) => s.ui.tab === 'people',
  },
  {
    title: '任務へ',
    text: '下の「任務」を押そう。依頼をこなすと資金や資材が手に入る。',
    target: '.tabs',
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
    text: '兵器工廠で弾薬を、養殖プラントで食料を増やそう。諜報室を強化すると、作戦マップの中身が前もって分かる。医務室はけがの回復を早める。健闘を祈る。',
    pos: 'center',
  },
];
