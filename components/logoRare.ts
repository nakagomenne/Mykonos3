// ============================================================
// ロゴ(Mykonos / Mikonote)を押したとき、たまに出す「いつもと違うアニメーション」
//   - 出る割合は RARE_LOGO_CHANCE(8回に1回くらい)。出るときは、6種類からばらばらに1つ選ぶ
//   - 動きそのものは index.html の .logo-rare-◯◯ に書いてある。ここでは、どれを出すかと、
//     文字ごとの順番・ずらし方(CSS に渡す値)を決める
//   - 2つのロゴで同じものを使う
// ============================================================
import type React from 'react';

export const RARE_LOGO_ANIMATIONS = ['domino', 'type', 'drop', 'flip', 'rainbow', 'float'] as const;
/**
 * domino  : 左の文字から順にぱたんと倒れて、順に起き上がる
 * type    : 全部消えて、カーソルと一緒に1文字ずつ打ち直される
 * drop    : 上からばらばらに落ちてきて、はずんで収まる
 * flip    : 1文字ずつ、カードを裏返すようにくるっと回る
 * rainbow : 色が左から右へ虹色に流れて、元の色に戻る
 * float   : ふわっと浮いて、ゆらゆら漂ってから元に戻る
 */
export type RareLogoAnimation = typeof RARE_LOGO_ANIMATIONS[number];

/** いつもと違うアニメーションが出る割合 */
export const RARE_LOGO_CHANCE = 1 / 8;
/** Mikonote のロゴで出る割合。ロゴを押す回数が多いので、Mykonos のロゴより低くしてある(20回に1回くらい) */
export const NOTE_RARE_LOGO_CHANCE = 1 / 20;

/**
 * 今回、いつもと違うアニメーションを出すか。出すなら、その種類を返す(出さないときは null)。
 * 動きを確かめるときは、ブラウザのコンソールで window.__logoRare = 'domino' などと入れると、必ずその種類が出る
 * ('none' を入れると、必ずいつものアニメーションになる)
 */
export function pickRareLogoAnimation(chance: number = RARE_LOGO_CHANCE): RareLogoAnimation | null {
  const forced = typeof window !== 'undefined' ? (window as any).__logoRare : undefined;
  if (forced === 'none') return null;
  if ((RARE_LOGO_ANIMATIONS as readonly string[]).includes(forced)) return forced as RareLogoAnimation;
  if (Math.random() >= chance) return null;
  return RARE_LOGO_ANIMATIONS[Math.floor(Math.random() * RARE_LOGO_ANIMATIONS.length)];
}

/** 文字ごとのずらし方(ミリ秒)と、1文字ぶんの動きの長さ(ミリ秒)。index.html の値とそろえる */
const TIMING: Record<RareLogoAnimation, { start: number; step: number; duration: number }> = {
  domino:  { start: 0,   step: 70,  duration: 1900 },
  type:    { start: 250, step: 120, duration: 360 },
  drop:    { start: 0,   step: 70,  duration: 800 },
  flip:    { start: 0,   step: 90,  duration: 700 },
  rainbow: { start: 0,   step: 80,  duration: 1400 },
  float:   { start: 0,   step: 40,  duration: 2600 },
};

/** アニメーションが終わるまでの時間(ミリ秒)。count は文字の数 */
export function rareLogoDurationMs(kind: RareLogoAnimation, count: number): number {
  const t = TIMING[kind];
  return t.start + (count - 1) * t.step + t.duration;
}

// 「無重力」で、文字ごとに浮く向きと傾きを変えるための値(文字の番号で決まる。毎回同じ)
const FLOAT_X = [-14, 10, -6, 16, -10, 8, -16, 12, -8];
const FLOAT_Y = [-26, -18, -30, -14, -24, -32, -16, -28, -20];
const FLOAT_ROT = [-14, 10, -8, 16, -12, 8, -18, 12, -6];

/** 1文字ぶんの class 名 */
export const rareCharClass = (kind: RareLogoAnimation): string => `logo-rare-char logo-rare-${kind}`;

/**
 * 1文字ぶんの、CSS に渡す値。
 *   --lr-i : 左から何番目か(0 から)
 *   --lr-r : ばらばらの順番で何番目か(「落下」で、落ちてくる順に使う)
 *   --lr-fx / --lr-fy / --lr-fr : 「無重力」で浮く向きと傾き
 */
export function rareCharStyle(index: number, count: number): React.CSSProperties {
  // count と割り切れない数を掛けて余りを取ると、0〜count-1 が1回ずつ出る(= ばらばらの順番になる)
  let k = 3;
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  while (gcd(k, count) !== 1) k++;
  return {
    ['--lr-i' as any]: index,
    ['--lr-r' as any]: (index * k + 2) % count,
    ['--lr-fx' as any]: `${FLOAT_X[index % FLOAT_X.length]}px`,
    ['--lr-fy' as any]: `${FLOAT_Y[index % FLOAT_Y.length]}px`,
    ['--lr-fr' as any]: `${FLOAT_ROT[index % FLOAT_ROT.length]}deg`,
  };
}
