// ============================================================
// Mikopos のパネルの見出し(吹き出しアイコン + 「Mikopos」のロゴ + 件数)と、そのアニメーション
//   - パネルを開くたびに毎回、アニメーションを流す。ふだんは起動時のもの(約3秒)で、
//     ロゴを押したときと同じ割合(8回に1回)でスペシャルになる
//       1. 吹き出しが落ちてきて弾み、「・・・」を打って、ふくらむ
//       2. 吹き出しが弾けて、文字が1つずつ飛び出して着地する
//       3. 文字が左から順に光って波打ち、キラキラが出る
//   - ロゴを押すと、8回に7回は起動時と同じもの、8回に1回はスペシャル(7種類のどれか)
//     「carnival」だけは出にくい(ほかの6つの 1/3 の出やすさ。RARE_WEIGHTS で決める)
//   - 粒やハートは、いちばん近い [data-mikopos-header] の中に出す(その外にははみ出さない)
//     ただし「carnival」だけは別格で、パネル全体([data-mikopos-panel])を使う。押す操作のじゃまはしない
//   - OS の「動きを減らす」がオンの人には流さない
//   - 動きを確かめるときは、ブラウザのコンソールで window.__mikoposRare = 'fire' などと入れると、
//     ロゴを押したときに必ずその種類が出る('none' で必ず起動時のもの)
// ============================================================
import React, { useCallback, useEffect, useRef } from 'react';
import { SpeechBubbleIcon } from './icons';

export const MIKOPOS_RARE_ANIMATIONS = ['fire', 'confetti', 'heart', 'disco', 'coaster', 'star', 'carnival'] as const;
/**
 * fire     : 文字が打ち上がって消え、花火が7発弾けて、文字が色つきで戻る。しめは金色の輪とキラキラ
 * confetti : 左右からクラッカーが鳴って紙ふぶきが降り、文字が跳ねる。しめは全員でジャンプ
 * heart    : 文字が順にピンクに脈打ち、ハートがあふれる。しめは大きなハートがふくらんで、文字がきゅんと脈打つ
 * disco    : ライトが行き交う中、文字が色を変えながら踊る。しめは全員で決めポーズ
 * coaster  : 1文字ずつ宙返り → 全員で大波に乗る。しめは全員そろって1回転
 * star     : 流れ星が3本続けて流れ、通った文字が金色にきらめく。しめは星空のまたたきと大きな星
 * (ここまでの6つは、見出しの帯と、そのすぐ下(パネルの上のほう)までを使う)
 * carnival : ほかよりずっと派手。文字が力をためて四方に飛び散り、パネル全体に花火・紙ふぶき・ハート・流れ星が出て、
 *            文字が大きく色つきで戻ってくる(約4.5秒)
 */
export type MikoposRareAnimation = typeof MIKOPOS_RARE_ANIMATIONS[number];

/** スペシャルが出る割合 */
const RARE_CHANCE = 1 / 8;
/**
 * スペシャルが出るときの、種類ごとの出やすさ(数が大きいほど出やすい)。
 * carnival だけ 1/3 にしてある: スペシャルのうち 19回に1回、全体では 152回に1回くらい
 */
const RARE_WEIGHTS: Record<MikoposRareAnimation, number> = { fire: 3, confetti: 3, heart: 3, disco: 3, coaster: 3, star: 3, carnival: 1 };
const LETTERS = 'Mikopos'.split('');
const COLORS = ['#fde047', '#f9a8d4', '#a5f3fc', '#bbf7d0', '#fdba74', '#ffffff', '#c4b5fd'];
const RAINBOW = ['#f87171', '#fb923c', '#fde047', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6'];

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function pickRare(): MikoposRareAnimation | null {
  const forced = typeof window !== 'undefined' ? (window as any).__mikoposRare : undefined;
  if (forced === 'none') return null;
  if ((MIKOPOS_RARE_ANIMATIONS as readonly string[]).includes(forced)) return forced as MikoposRareAnimation;
  if (Math.random() >= RARE_CHANCE) return null;
  const total = MIKOPOS_RARE_ANIMATIONS.reduce((sum, k) => sum + RARE_WEIGHTS[k], 0);
  let r = Math.random() * total;
  for (const k of MIKOPOS_RARE_ANIMATIONS) {
    r -= RARE_WEIGHTS[k];
    if (r < 0) return k;
  }
  return MIKOPOS_RARE_ANIMATIONS[0];
}

interface ParticleOptions {
  /** 文字で出す粒(♥ ★ ✦ など)。なければ丸や四角 */
  char?: string;
  /** 輪っか */
  ring?: boolean;
  /** 四角(紙ふぶき) */
  square?: boolean;
  size?: number;
  height?: number;
  color?: string;
  dx?: number;
  dy?: number;
  rot?: number;
  s0?: number;
  s1?: number;
  dur?: number;
  delay?: number;
  ease?: string;
  /** 粒を出す場所(なければ見出しの帯) */
  host?: HTMLElement | null;
}

interface MikoposLogoProps {
  /** 「○件のポスト」の数 */
  count: number;
}

const MikoposLogo: React.FC<MikoposLogoProps> = ({ count }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const iconRef = useRef<HTMLDivElement>(null);
  const logoRef = useRef<HTMLHeadingElement>(null);
  const subRef = useRef<HTMLParagraphElement>(null);
  const timersRef = useRef<number[]>([]);

  /** 粒を出す場所(見出しの帯)。見つからなければ自分自身 */
  const stage = useCallback((): HTMLElement | null => {
    const root = rootRef.current;
    if (!root) return null;
    return (root.closest('[data-mikopos-header]') as HTMLElement | null) ?? root;
  }, []);

  /** パネル全体(carnival 用)。見つからなければ見出しの帯 */
  const panel = useCallback((): HTMLElement | null => {
    const root = rootRef.current;
    if (!root) return null;
    return (root.closest('[data-mikopos-panel]') as HTMLElement | null) ?? stage();
  }, [stage]);

  const letters = useCallback((): HTMLElement[] => (
    logoRef.current ? Array.from(logoRef.current.querySelectorAll<HTMLElement>('[data-mikopos-char]')) : []
  ), []);

  /** el の中心が、帯の左上から見てどこにあるか */
  const center = useCallback((el: HTMLElement, host?: HTMLElement | null) => {
    const st = host ?? stage();
    const a = el.getBoundingClientRect();
    const h = st ? st.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: a.left - h.left + a.width / 2, y: a.top - h.top + a.height / 2 };
  }, [stage]);

  const later = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms));
  }, []);

  /** 粒を1つ出す。(x, y) から (x+dx, y+dy) へ動いて消える */
  const particle = useCallback((x: number, y: number, o: ParticleOptions = {}) => {
    const st = o.host ?? stage();
    if (!st) return;
    const d = document.createElement('span');
    d.setAttribute('data-mikopos-particle', '');
    d.setAttribute('aria-hidden', 'true');
    const size = o.size ?? 6;
    const s = d.style;
    s.position = 'absolute';
    s.left = '0';
    s.top = '0';
    s.pointerEvents = 'none';
    s.zIndex = '3';
    if (o.char) {
      d.textContent = o.char;
      s.fontSize = `${size}px`;
      s.lineHeight = '1';
      s.color = o.color ?? '#fff';
      s.marginLeft = `${-size / 2}px`;
      s.marginTop = `${-size / 2}px`;
    } else if (o.ring) {
      s.width = `${size}px`;
      s.height = `${size}px`;
      s.border = `2px solid ${o.color ?? '#fff'}`;
      s.borderRadius = '50%';
      s.marginLeft = `${-size / 2}px`;
      s.marginTop = `${-size / 2}px`;
    } else {
      s.width = `${size}px`;
      s.height = `${o.height ?? size}px`;
      s.background = o.color ?? '#fff';
      s.borderRadius = o.square ? '1px' : '50%';
    }
    st.appendChild(d);
    const an = d.animate([
      { transform: `translate(${x}px,${y}px) rotate(0deg) scale(${o.s0 ?? 1})`, opacity: 1 },
      { transform: `translate(${x + (o.dx ?? 0)}px,${y + (o.dy ?? 0)}px) rotate(${o.rot ?? 0}deg) scale(${o.s1 ?? 1})`, opacity: 0 },
    ], { duration: o.dur ?? 800, delay: o.delay ?? 0, easing: o.ease ?? 'cubic-bezier(.2,.7,.3,1)', fill: 'both' });
    an.onfinish = () => d.remove();
  }, [stage]);

  /** (x, y) から、まわりに n 個の粒を散らす */
  const burst = useCallback((x: number, y: number, n: number, r: number, o: ParticleOptions = {}) => {
    for (let i = 0; i < n; i++) {
      const a = Math.PI * 2 * i / n + rand(-0.25, 0.25);
      const q = rand(r * 0.5, r);
      particle(x, y, { dx: Math.cos(a) * q, dy: Math.sin(a) * q, color: COLORS[i % COLORS.length], size: rand(4, 7), ...o });
    }
  }, [particle]);

  /** 流れているものを全部止めて、元の見た目に戻す */
  const stopAll = useCallback(() => {
    timersRef.current.forEach(t => window.clearTimeout(t));
    timersRef.current = [];
    const els: (HTMLElement | null)[] = [...letters(), iconRef.current, subRef.current];
    els.forEach(el => el?.getAnimations?.().forEach(a => a.cancel()));
    stage()?.querySelectorAll('[data-mikopos-particle]').forEach(p => p.remove());
    panel()?.querySelectorAll('[data-mikopos-particle]').forEach(p => p.remove());
  }, [letters, panel, stage]);

  // ── 起動時(約3秒) ──
  const playOpening = useCallback(() => {
    const icon = iconRef.current;
    const sub = subRef.current;
    const chars = letters();
    if (!icon || chars.length === 0) return;
    const ic = center(icon);

    // 1. 吹き出しが落ちてきて弾み、ふくらんで、弾ける
    icon.animate([
      { transform: 'translateY(-70px) scale(.6) rotate(-20deg)', opacity: 0, offset: 0 },
      { transform: 'translateY(0) scale(1.1,.85) rotate(0deg)', opacity: 1, offset: 0.14 },
      { transform: 'translateY(-12px) scale(.95,1.08)', offset: 0.2 },
      { transform: 'translateY(0) scale(1)', offset: 0.26 },
      { transform: 'scale(1.12) rotate(-6deg)', offset: 0.32 },
      { transform: 'scale(1.2) rotate(6deg)', offset: 0.38 },
      { transform: 'scale(1.3) rotate(-7deg)', offset: 0.44 },
      { transform: 'scale(1.42) rotate(7deg)', offset: 0.5 },
      { transform: 'scale(.82) rotate(0deg)', offset: 0.56 },
      { transform: 'scale(1.08)', offset: 0.64 },
      { transform: 'none', offset: 0.72 },
      { transform: 'none', offset: 1 },
    ], { duration: 1900, easing: 'ease-out' });
    // 「・・・」
    for (let q = 0; q < 3; q++) {
      particle(ic.x - 9 + q * 9, ic.y + 24, { size: 5, color: '#fff', dy: -6, s0: 0.4, s1: 1.3, dur: 260, delay: 520 + q * 110 });
    }
    later(() => {
      particle(ic.x, ic.y, { ring: true, size: 40, s0: 0.5, s1: 3, dur: 600 });
      particle(ic.x, ic.y, { ring: true, size: 40, color: '#fde047', s0: 0.3, s1: 2.2, dur: 700, delay: 90 });
      burst(ic.x, ic.y, 10, 46, { dur: 600 });
    }, 1040);

    // 2. 文字が吹き出しから1つずつ飛び出して、着地する
    chars.forEach((el, i) => {
      const p = center(el);
      const dx = ic.x - p.x;
      const dy = ic.y - p.y;
      const start = 1060 + i * 95;
      const up = -34 - (i % 3) * 10;
      const spin = (i % 2 ? 1 : -1) * (200 + i * 30);
      el.animate([
        { transform: `translate(${dx}px,${dy}px) scale(.15) rotate(${spin}deg)`, opacity: 0, offset: 0 },
        { transform: `translate(${dx * 0.55}px,${dy * 0.55 + up}px) scale(.8) rotate(${spin * 0.45}deg)`, opacity: 1, offset: 0.42 },
        { transform: 'translate(0,6px) scale(1.25,.72) rotate(0deg)', opacity: 1, offset: 0.72 },
        { transform: 'translate(0,-7px) scale(.92,1.12)', offset: 0.86 },
        { transform: 'none', opacity: 1, offset: 1 },
      ], { duration: 620, delay: start, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'backwards' });
      later(() => {
        const c = center(el);
        burst(c.x, c.y + 10, 5, 20, { dur: 420, size: 4, color: COLORS[i % COLORS.length] });
      }, start + 450);
    });

    // 件数は、文字がそろってから出す
    sub?.animate([
      { opacity: 0, transform: 'translateY(6px)' },
      { opacity: 0, transform: 'translateY(6px)', offset: 0.75 },
      { opacity: 1, transform: 'none' },
    ], { duration: 2500, fill: 'backwards' });

    // 3. 文字が左から順に光って波打ち、キラキラが出る
    later(() => {
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          { transform: `translateY(-9px) scale(1.2) rotate(${i % 2 ? 6 : -6}deg)`, color: '#fef08a', textShadow: '0 0 14px rgba(255,255,255,.9)' },
          { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
        ], { duration: 420, delay: i * 55, easing: 'ease-in-out' });
      });
    }, 2250);
    later(() => {
      const a = center(chars[0]);
      const b = center(chars[chars.length - 1]);
      for (let j = 0; j < 7; j++) {
        particle(rand(a.x - 10, b.x + 10), rand(a.y - 18, a.y + 16), { char: '✦', size: rand(10, 16), color: '#fde047', s0: 0, s1: 1.5, rot: 90, dur: 650, delay: j * 80 });
      }
    }, 2600);
  }, [burst, center, later, letters, particle]);

  // ── スペシャル(6種類) ──
  const playRare = useCallback((kind: MikoposRareAnimation) => {
    const chars = letters();
    const st = stage();
    if (chars.length === 0 || !st) return;
    const width = st.clientWidth;
    const height = st.clientHeight;
    const first = center(chars[0]);
    const last = center(chars[chars.length - 1]);

    // 6つのスペシャルが使う場所: パネルの上のほう(見出しの帯と、そのすぐ下)
    const top = panel() ?? st;
    const topW = top.clientWidth;
    const topH = Math.min(top.clientHeight, 170);
    const mid = center(chars[Math.floor(chars.length / 2)]);
    const midTop = center(chars[Math.floor(chars.length / 2)], top);
    /** しめ: 文字が左から順に光って波打ち、キラキラが出る */
    const shimmer = (delay: number, color = '#fde047', glyph = '✦') => later(() => {
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          { transform: `translateY(-9px) scale(1.22) rotate(${i % 2 ? 6 : -6}deg)`, color, textShadow: '0 0 14px rgba(255,255,255,.9)' },
          { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
        ], { duration: 420, delay: i * 55, easing: 'ease-in-out' });
      });
      for (let j = 0; j < 8; j++) {
        particle(rand(first.x - 12, last.x + 12), rand(first.y - 18, first.y + 16), { char: glyph, size: rand(10, 17), color, s0: 0, s1: 1.5, rot: 90, dur: 650, delay: j * 70 });
      }
    }, delay);

    if (kind === 'fire') {
      // 打ち上げ(火の粉を引きながら上へ) → 花火7発 → 色つきで戻る → しめ
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', opacity: 1, color: '#fff' },
          { transform: 'translateY(-40px) scale(.3)', opacity: 0, color: '#fde047', offset: 0.2 },
          { transform: 'translateY(-40px) scale(.3)', opacity: 0, offset: 0.68 },
          { transform: 'translateY(5px) scale(1.5)', opacity: 1, color: RAINBOW[i % RAINBOW.length], offset: 0.82 },
          { transform: 'translateY(-4px) scale(1.1)', color: RAINBOW[i % RAINBOW.length], offset: 0.91 },
          { transform: 'none', opacity: 1, color: '#fff' },
        ], { duration: 2300, delay: i * 45, easing: 'ease-in-out' });
        const p = center(el);
        for (let k = 0; k < 4; k++) {
          particle(p.x + rand(-3, 3), p.y, { size: 3, color: k % 2 ? '#fde047' : '#fb923c', dy: -rand(18, 40), s1: 0, dur: 380, delay: i * 45 + k * 45 });
        }
      });
      for (let j = 0; j < 7; j++) {
        later(() => {
          const x = rand(24, topW - 24);
          const y = rand(18, topH - 20);
          particle(x, y, { host: top, ring: true, size: 20, color: RAINBOW[j % RAINBOW.length], s0: 0.3, s1: 4.5, dur: 650 });
          for (let n = 0; n < 18; n++) {
            const a = Math.PI * 2 * n / 18 + rand(-0.2, 0.2);
            const q = rand(30, 68);
            particle(x, y, { host: top, dx: Math.cos(a) * q, dy: Math.sin(a) * q + 10, color: n % 3 ? RAINBOW[(j + n) % RAINBOW.length] : '#fff', size: rand(4, 7), s1: 0.3, dur: rand(750, 1100) });
          }
        }, 420 + j * 200);
      }
      later(() => {
        particle(mid.x, mid.y, { ring: true, size: 40, color: '#fde047', s0: 0.3, s1: 5, dur: 700 });
        burst(mid.x, mid.y, 14, 80, { dur: 700 });
      }, 2500);
      shimmer(2650);
    } else if (kind === 'confetti') {
      // 左右からクラッカー → 紙ふぶきが降る中で跳ねる → しめは全員でジャンプ
      [0, 1].forEach(side => {
        const ox = side ? topW - 6 : 6;
        const oy = Math.min(topH - 10, 78);
        particle(ox, oy, { host: top, ring: true, size: 18, s0: 0.4, s1: 4, dur: 500, delay: side * 180 });
        for (let n = 0; n < 26; n++) {
          particle(ox, oy, { host: top, dx: (side ? -1 : 1) * rand(30, topW * 0.6), dy: rand(-70, 60), rot: rand(-720, 720), square: true, size: rand(5, 8), height: rand(8, 13), color: RAINBOW[n % RAINBOW.length], dur: rand(900, 1500), delay: side * 180 + rand(0, 120) });
        }
      });
      const n = Math.round(Math.min(56, width / 6.5));
      for (let i = 0; i < n; i++) {
        particle(rand(0, topW), -10, { host: top, dy: topH + rand(10, 40), dx: rand(-40, 40), rot: rand(-540, 540), square: true, size: rand(5, 8), height: rand(8, 13), color: COLORS[i % COLORS.length], dur: rand(1200, 2000), delay: rand(300, 1300), ease: 'linear' });
      }
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none' },
          { transform: `translateY(-13px) rotate(${i % 2 ? 11 : -11}deg)`, color: RAINBOW[i % RAINBOW.length] },
          { transform: 'none', color: '#fff' },
          { transform: `translateY(-8px) rotate(${i % 2 ? -8 : 8}deg)`, color: RAINBOW[(i + 3) % RAINBOW.length] },
          { transform: 'none', color: '#fff' },
          { transform: `translateY(-5px) rotate(${i % 2 ? 5 : -5}deg)` },
          { transform: 'none' },
        ], { duration: 1500, delay: 200 + i * 70, easing: 'ease-in-out' });
      });
      later(() => {
        chars.forEach((el, i) => {
          el.animate([
            { transform: 'none', color: '#fff' },
            { transform: 'translateY(4px) scale(1.12,.8)', offset: 0.2 },
            { transform: `translateY(-18px) scale(1.2) rotate(${i % 2 ? 8 : -8}deg)`, color: '#fde047', offset: 0.55 },
            { transform: 'translateY(3px) scale(1.1,.86)', offset: 0.85 },
            { transform: 'none', color: '#fff' },
          ], { duration: 620, easing: 'ease-out' });
        });
        later(() => {
          burst(first.x - 6, first.y, 10, 44, { dur: 650 });
          burst(last.x + 6, last.y, 10, 44, { dur: 650 });
        }, 330);
      }, 2200);
    } else if (kind === 'heart') {
      // 順にピンクに脈打つ → ハートがあふれる → しめは大きなハートと「きゅん」
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: '#fff' },
          { transform: 'scale(1.4)', color: '#fecdd3' },
          { transform: 'none', color: '#fff' },
          { transform: 'scale(1.22)', color: '#fecdd3' },
          { transform: 'none', color: '#fff' },
        ], { duration: 900, delay: i * 90, easing: 'ease-in-out' });
        const p = center(el, top);
        for (let k = 0; k < 4; k++) {
          particle(p.x + rand(-8, 8), p.y, { host: top, char: '♥', size: rand(12, 22), color: k % 2 ? '#fff' : (k === 0 ? '#f472b6' : '#fecdd3'), dy: rand(-34, 105), dx: rand(-46, 60), rot: rand(-30, 30), s0: 0.3, s1: 1.25, dur: rand(1100, 1600), delay: i * 90 + k * 190, ease: 'ease-out' });
        }
      });
      later(() => {
        particle(midTop.x, midTop.y, { host: top, char: '♥', size: 76, color: '#fecdd3', s0: 0.15, s1: 1.5, dur: 950, ease: 'ease-out' });
        particle(mid.x, mid.y, { ring: true, size: 40, color: '#fecdd3', s0: 0.3, s1: 5, dur: 750 });
        for (let k = 0; k < 10; k++) {
          const a = Math.PI * 2 * k / 10;
          particle(midTop.x, midTop.y, { host: top, char: '♥', size: rand(10, 15), color: k % 2 ? '#fff' : '#f472b6', dx: Math.cos(a) * rand(50, 85), dy: Math.sin(a) * rand(34, 60), s0: 0.4, s1: 1.1, dur: 800 });
        }
        chars.forEach(el => {
          el.animate([
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
            { transform: 'scale(1.3)', color: '#fecdd3', textShadow: '0 0 14px rgba(255,255,255,.9)' },
            { transform: 'scale(1.02)', color: '#fff' },
            { transform: 'scale(1.22)', color: '#fecdd3', textShadow: '0 0 10px rgba(255,255,255,.8)' },
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          ], { duration: 760, easing: 'ease-in-out' });
        });
      }, 1750);
    } else if (kind === 'disco') {
      // ライトが行き交う中で踊る → しめは全員で決めポーズ
      chars.forEach((el, i) => {
        const up = i % 2 ? 1 : -1;
        const frames: Keyframe[] = [{ transform: 'none', color: '#fff' }];
        for (let k = 1; k <= 12; k++) {
          frames.push({
            transform: `translateY(${k % 2 ? up * 7 : -up * 7}px) rotate(${k % 2 ? up * 15 : -up * 15}deg) scale(${k % 2 ? 1.15 : 1})`,
            color: RAINBOW[(i + k) % RAINBOW.length],
            textShadow: k % 2 ? '0 0 10px rgba(255,255,255,.8)' : '0 0 0 rgba(255,255,255,0)',
          });
        }
        frames.push({ transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' });
        el.animate(frames, { duration: 2600, easing: 'ease-in-out' });
      });
      const LIGHTS = ['rgba(253,224,71,.4)', 'rgba(56,189,248,.4)', 'rgba(244,114,182,.45)', 'rgba(74,222,128,.4)', 'rgba(255,255,255,.35)', 'rgba(251,146,60,.4)'];
      LIGHTS.forEach((c, j) => {
        const fromLeft = j % 2 === 0;
        particle(fromLeft ? -40 : width - 30, rand(-20, height - 50), { size: 70, color: c, dx: (fromLeft ? 1 : -1) * (width + 20), dy: rand(-12, 12), s0: 0.8, s1: 1.2, dur: 1100, delay: j * 330, ease: 'ease-in-out' });
      });
      for (let j = 0; j < 30; j++) {
        particle(rand(0, topW), rand(0, topH), { host: top, size: rand(3, 7), color: RAINBOW[j % RAINBOW.length], s0: 0, s1: 2.6, dur: 520, delay: j * 85 });
      }
      later(() => {
        chars.forEach((el, i) => {
          const tilt = i % 2 ? 14 : -14;
          el.animate([
            { transform: 'none', color: '#fff' },
            { transform: `translateY(-10px) rotate(${tilt}deg) scale(1.25)`, color: RAINBOW[i % RAINBOW.length], textShadow: '0 0 14px rgba(255,255,255,.95)', offset: 0.25 },
            { transform: `translateY(-10px) rotate(${tilt}deg) scale(1.25)`, color: RAINBOW[i % RAINBOW.length], textShadow: '0 0 14px rgba(255,255,255,.95)', offset: 0.75 },
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          ], { duration: 900, easing: 'ease-out' });
        });
        [first, last].forEach((pt, k) => {
          particle(pt.x + (k ? 12 : -12), pt.y - 4, { char: '★', size: 22, color: '#fde047', s0: 0.2, s1: 1.6, rot: k ? 180 : -180, dur: 800 });
          burst(pt.x + (k ? 8 : -8), pt.y, 9, 40, { dur: 650 });
        });
      }, 2650);
    } else if (kind === 'coaster') {
      // 1文字ずつ宙返り → 全員で大波に乗る → しめは全員そろって1回転
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none' },
          { transform: 'translate(6px,-22px) rotate(180deg) scale(1.15)', color: RAINBOW[i % RAINBOW.length], offset: 0.45 },
          { transform: 'translate(0,4px) rotate(360deg) scale(.95)', offset: 0.8 },
          { transform: 'rotate(360deg)', color: '#fff' },
        ], { duration: 800, delay: i * 110, easing: 'cubic-bezier(.4,0,.2,1)' });
        later(() => {
          const p = center(el);
          burst(p.x, p.y + 9, 5, 22, { dur: 500, size: 4 });
        }, i * 110 + 640);
      });
      later(() => {
        chars.forEach((el, i) => {
          el.animate([
            { transform: 'none' },
            { transform: 'translateY(-20px) rotate(-10deg) scale(1.15)', color: '#a5f3fc' },
            { transform: 'translateY(8px) rotate(8deg)', color: '#fff' },
            { transform: 'translateY(-12px) rotate(-6deg) scale(1.08)', color: '#a5f3fc' },
            { transform: 'translateY(4px) rotate(3deg)' },
            { transform: 'none', color: '#fff' },
          ], { duration: 900, delay: i * 75, easing: 'ease-in-out' });
          const p = center(el);
          particle(p.x, p.y + 12, { size: 4, color: '#a5f3fc', dx: -rand(14, 30), dy: rand(-4, 6), s1: 0, dur: 500, delay: i * 75 + 150 });
          particle(p.x, p.y + 12, { size: 3, color: '#fff', dx: -rand(10, 24), dy: rand(-6, 4), s1: 0, dur: 450, delay: i * 75 + 480 });
        });
      }, 1500);
      later(() => {
        chars.forEach((el, i) => {
          el.animate([
            { transform: 'none', color: '#fff' },
            { transform: 'translateY(-12px) rotate(180deg) scale(1.3)', color: RAINBOW[i % RAINBOW.length], textShadow: '0 0 12px rgba(255,255,255,.9)' },
            { transform: 'translateY(3px) rotate(360deg) scale(1.1,.88)', color: '#fff' },
            { transform: 'rotate(360deg)', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          ], { duration: 640, easing: 'cubic-bezier(.4,0,.2,1)' });
        });
        later(() => {
          particle(mid.x, mid.y, { ring: true, size: 40, s0: 0.3, s1: 5, dur: 650 });
          burst(mid.x, mid.y, 16, 90, { dur: 750 });
        }, 420);
      }, 2950);
    } else if (kind === 'carnival') {
      const host = panel() ?? st;
      const W = host.clientWidth;
      const H = host.clientHeight;
      const mid = center(chars[Math.floor(chars.length / 2)], host);

      // 1. 力をためる(ぷるぷる震えながら大きく、金色に)
      chars.forEach((el, i) => {
        const frames: Keyframe[] = [{ transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' }];
        for (let k = 1; k <= 7; k++) {
          const sc = 1 + k * 0.05;
          frames.push({ transform: `translate(${k % 2 ? 2 : -2}px,${k % 2 ? -1 : 1}px) rotate(${(k % 2 ? 1 : -1) * (i % 2 ? 7 : -7)}deg) scale(${sc})`, color: k > 3 ? '#fde047' : '#fff', textShadow: `0 0 ${k * 3}px rgba(255,255,255,.9)` });
        }
        el.animate(frames, { duration: 620, easing: 'ease-in' });
      });
      [0, 200, 400].forEach(d => particle(mid.x, mid.y, { host, ring: true, size: 30, color: '#fde047', s0: 3.2, s1: 0.3, dur: 420, delay: d, ease: 'ease-in' }));

      // 2. 四方に飛び散る → 大きく色つきで戻ってくる
      chars.forEach((el, i) => {
        const ang = Math.PI * 2 * i / chars.length - Math.PI / 2;
        const ax = Math.cos(ang) * 170;
        const ay = Math.sin(ang) * 120 + 60;
        const spin = (i % 2 ? 1 : -1) * 720;
        const col = RAINBOW[i % RAINBOW.length];
        el.animate([
          { transform: 'scale(1.35)', opacity: 1, color: '#fde047', offset: 0 },
          { transform: `translate(${ax}px,${ay}px) rotate(${spin}deg) scale(.5)`, opacity: 0, color: col, offset: 0.28 },
          { transform: `translate(${ax}px,${ay}px) rotate(${spin}deg) scale(.5)`, opacity: 0, color: col, offset: 0.62 },
          { transform: 'translateY(-26px) scale(2.3) rotate(-14deg)', opacity: 1, color: col, textShadow: '0 0 16px rgba(255,255,255,.95)', offset: 0.76 },
          { transform: 'translateY(8px) scale(1.5,1.05) rotate(8deg)', opacity: 1, color: col, offset: 0.86 },
          { transform: 'translateY(-6px) scale(1.15)', color: col, offset: 0.93 },
          { transform: 'none', opacity: 1, color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)', offset: 1 },
        ], { duration: 2900, delay: 620 + i * 70, easing: 'ease-out' });
      });
      later(() => {
        particle(mid.x, mid.y, { host, ring: true, size: 60, s0: 0.3, s1: 9, dur: 800 });
        particle(mid.x, mid.y, { host, ring: true, size: 60, color: '#fde047', s0: 0.2, s1: 6, dur: 900, delay: 80 });
        burst(mid.x, mid.y, 28, 170, { host, dur: 1000, size: 7 });
      }, 620);

      // 3. パネル全体に、花火・紙ふぶき・ハート・流れ星
      for (let j = 0; j < 9; j++) {
        later(() => {
          const x = rand(30, W - 30);
          const y = rand(40, Math.max(80, H * 0.7));
          particle(x, y, { host, ring: true, size: 24, color: RAINBOW[j % RAINBOW.length], s0: 0.3, s1: 5, dur: 700 });
          for (let n = 0; n < 20; n++) {
            const a = Math.PI * 2 * n / 20 + rand(-0.2, 0.2);
            const q = rand(40, 95);
            particle(x, y, { host, dx: Math.cos(a) * q, dy: Math.sin(a) * q + 14, color: n % 3 ? RAINBOW[(j + n) % RAINBOW.length] : '#fff', size: rand(4, 8), s1: 0.3, dur: rand(800, 1200) });
          }
        }, 760 + j * 260);
      }
      const pieces = Math.round(Math.min(90, W / 4.5));
      for (let i = 0; i < pieces; i++) {
        particle(rand(0, W), -14, { host, dy: H + rand(20, 60), dx: rand(-60, 60), rot: rand(-720, 720), square: true, size: rand(5, 9), height: rand(8, 14), color: RAINBOW[i % RAINBOW.length], dur: rand(1700, 2700), delay: rand(650, 2500), ease: 'linear' });
      }
      for (let k = 0; k < 16; k++) {
        particle(rand(10, W - 10), H + 10, { host, char: '♥', size: rand(14, 26), color: k % 2 ? '#fecdd3' : '#f472b6', dy: -rand(H * 0.45, H * 0.85), dx: rand(-30, 30), rot: rand(-30, 30), s0: 0.5, s1: 1.3, dur: rand(1600, 2400), delay: rand(900, 2600), ease: 'ease-out' });
      }
      [900, 1700, 2500].forEach((d, n) => {
        const y0 = rand(30, Math.max(60, H * 0.35));
        const dur = 900;
        particle(-20, y0, { host, char: '★', size: 22, color: '#fde047', dx: W + 60, dy: 90, rot: 540, dur, delay: d, ease: 'linear', s1: 1 });
        for (let k = 0; k < 18; k++) {
          const t = k / 18;
          particle(-20 + (W + 60) * t, y0 + 90 * t + rand(-4, 4), { host, size: rand(3, 6), color: (k + n) % 2 ? '#fde047' : '#fff', dy: rand(10, 28), s1: 0, dur: 700, delay: d + dur * t });
        }
      });

      // 4. しめ: 文字が金色に波打って、キラキラ
      later(() => {
        chars.forEach((el, i) => {
          el.animate([
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
            { transform: `translateY(-10px) scale(1.25) rotate(${i % 2 ? 7 : -7}deg)`, color: '#fde047', textShadow: '0 0 16px rgba(255,255,255,.95)' },
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          ], { duration: 460, delay: i * 55, easing: 'ease-in-out' });
        });
        for (let j = 0; j < 10; j++) {
          particle(rand(first.x - 14, last.x + 14), rand(first.y - 18, first.y + 16), { char: '✦', size: rand(10, 18), color: '#fde047', s0: 0, s1: 1.6, rot: 90, dur: 650, delay: j * 60 });
        }
      }, 620 + 2900 + 6 * 70 + 60);
    } else {
      // star: 流れ星が3本 → 通った文字が金色にきらめく → しめは星空のまたたきと大きな星
      const dur = 1000;
      const span = last.x - first.x + 90;
      [{ at: 0, y: -20, size: 20 }, { at: 520, y: -8, size: 15 }, { at: 1040, y: -26, size: 24 }].forEach((sh, n) => {
        particle(first.x - 45, first.y + sh.y, { char: '★', size: sh.size, color: '#fde047', dx: span, dy: 24, rot: 360, dur, delay: sh.at, ease: 'linear', s1: 1 });
        for (let k = 0; k < 20; k++) {
          const t = k / 20;
          particle(first.x - 45 + span * t, first.y + sh.y + 24 * t + rand(-4, 4), { size: rand(3, 5), color: (k + n) % 2 ? '#fde047' : '#fff', dy: rand(8, 22), s1: 0, dur: 700, delay: sh.at + dur * t });
        }
        chars.forEach((el, i) => {
          el.animate([
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
            { transform: 'translateY(-7px) scale(1.28)', color: '#fde047', textShadow: '0 0 12px rgba(255,255,255,.9)' },
            { transform: 'none', color: '#fef9c3', offset: 0.7 },
            { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          ], { duration: 700, delay: sh.at + 110 + i * (dur / 9), easing: 'ease-out' });
        });
      });
      later(() => {
        for (let j = 0; j < 16; j++) {
          particle(rand(10, topW - 10), rand(8, topH - 10), { host: top, char: j % 3 ? '✦' : '★', size: rand(9, 17), color: j % 2 ? '#fde047' : '#fff', s0: 0, s1: 1.5, rot: 120, dur: rand(600, 900), delay: j * 55 });
        }
        particle(last.x + 14, last.y - 6, { char: '★', size: 46, color: '#fde047', s0: 0.15, s1: 1.5, rot: 200, dur: 900 });
        particle(last.x + 14, last.y - 6, { ring: true, size: 30, color: '#fde047', s0: 0.3, s1: 4, dur: 700 });
      }, 2250);
      shimmer(2350);
    }
  }, [burst, center, later, letters, panel, particle, stage]);

  /** 流してよい状態か(「動きを減らす」がオフで、ブラウザがこの動かし方に対応している) */
  const canAnimate = useCallback((): boolean => {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
    return typeof document.createElement('span').animate === 'function';
  }, []);

  const run = useCallback((kind: MikoposRareAnimation | null) => {
    if (!canAnimate()) return;
    stopAll();
    rootRef.current?.setAttribute('data-mikopos-anim', kind ?? 'opening');
    if (kind) playRare(kind);
    else playOpening();
  }, [canAnimate, playOpening, playRare, stopAll]);

  // パネルを開くたびに(= この部品が出るたびに)流す。ロゴを押したときと同じ割合で、スペシャルになる
  useEffect(() => {
    // 書体が読み込まれて文字の位置が決まってから始める(待ちすぎないよう、少しだけ)
    const t = window.setTimeout(() => run(pickRare()), 60);
    return () => {
      window.clearTimeout(t);
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={rootRef} data-mikopos-logo className="flex items-center gap-3">
      <div
        ref={iconRef}
        className="flex items-center justify-center rounded-xl flex-shrink-0"
        style={{ width: 40, height: 40, background: 'rgba(255,255,255,0.2)', backdropFilter: 'blur(4px)', position: 'relative', zIndex: 2 }}
      >
        <SpeechBubbleIcon className="w-5 h-5 text-white" />
      </div>
      <div>
        <h3
          ref={logoRef}
          data-mikopos-logo-text
          role="button"
          tabIndex={0}
          aria-label="Mikopos"
          title="Mikopos"
          onClick={() => run(pickRare())}
          onKeyDown={e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              run(pickRare());
            }
          }}
          className="font-ribeye text-xl text-white tracking-wide drop-shadow leading-tight"
          style={{ cursor: 'pointer', userSelect: 'none', WebkitTapHighlightColor: 'transparent', whiteSpace: 'nowrap', outline: 'none' }}
        >
          {LETTERS.map((ch, i) => (
            <span key={i} data-mikopos-char aria-hidden="true" style={{ display: 'inline-block', willChange: 'transform' }}>{ch}</span>
          ))}
        </h3>
        <p ref={subRef} style={{ color: 'rgba(255,255,255,0.65)', fontSize: 11, marginTop: 2 }}>{count}件のポスト</p>
      </div>
    </div>
  );
};

export default MikoposLogo;
