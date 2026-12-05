// ============================================================
// Mikopos のパネルの見出し(吹き出しアイコン + 「Mikopos」のロゴ + 件数)と、そのアニメーション
//   - パネルを開くたびに毎回、アニメーションを流す。ふだんは起動時のもの(約3秒)で、
//     ロゴを押したときと同じ割合でスペシャルになる
//       1. 吹き出しが落ちてきて弾み、「・・・」を打って、ふくらむ
//       2. 吹き出しが弾けて、文字が1つずつ飛び出して着地する
//       3. 文字が左から順に光って波打ち、キラキラが出る
//   - ロゴを押すと、ふだんは起動時と同じもの。12回に1回は通常のスペシャル(6種類のどれか)、
//     777回に1回は「carnival」(RARE_CHANCE と CARNIVAL_CHANCE で決める)
//   - 粒やハートは、いちばん近い [data-mikopos-header] の中に出す(その外にははみ出さない)
//     ただし「carnival」だけは別格で、画面全体を使う(花火などは画面にかぶせた透明な板の上に出す)。
//     Mykonos 側のヘッダー・フッターも Mikopos の色(ピンク〜紫〜藍)に変わって、その中を光や星が流れ、
//     ヘッダーのボタンやステータスの丸も同じ色で踊る。押す操作のじゃまはしない。
//     終わったとき・途中でパネルを閉じたときは、足したものを全部消して元に戻す
//   - OS の「動きを減らす」がオンの人には流さない
//   - 動きを確かめるときは、ブラウザのコンソールで window.__mikoposRare = 'fire' などと入れると、
//     ロゴを押したときに必ずその種類が出る('none' で必ず起動時のもの)。
//     アドレスの末尾に ?mikoposRare=carnival のように付けても同じ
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
 * carnival : ほかよりずっと派手で長い(約10秒)。文字が力をためて四方に飛び散り、画面全体に打ち上げ花火・紙ふぶき・
 *            クラッカー・ハート・流れ星が出る。ヘッダーとフッターは Mikopos の色に変わり、その中を光・星・ハートが流れる。
 *            ヘッダーのボタンとステータスの丸も踊る。
 *            文字は大きく色つきで戻ってきて踊り、最後は全員でジャンプして花火の一斉打ち上げ
 */
export type MikoposRareAnimation = typeof MIKOPOS_RARE_ANIMATIONS[number];

/** 通常のスペシャル(carnival 以外の6種類)が出る割合。6種類は同じ出やすさ */
const RARE_CHANCE = 1 / 12;
/** carnival が出る割合(通常のスペシャルとは別わく) */
const CARNIVAL_CHANCE = 1 / 777;
const LETTERS = 'Mikopos'.split('');
const COLORS = ['#fde047', '#f9a8d4', '#a5f3fc', '#bbf7d0', '#fdba74', '#ffffff', '#c4b5fd'];
const RAINBOW = ['#f87171', '#fb923c', '#fde047', '#4ade80', '#38bdf8', '#a78bfa', '#f472b6'];

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function pickRare(): MikoposRareAnimation | null {
  let forced = typeof window !== 'undefined' ? (window as any).__mikoposRare : undefined;
  if (forced == null && typeof window !== 'undefined') {
    try { forced = new URLSearchParams(window.location.search).get('mikoposRare') ?? undefined; } catch { /* 読めなければ、ふつうに決める */ }
  }
  if (forced === 'none') return null;
  if ((MIKOPOS_RARE_ANIMATIONS as readonly string[]).includes(forced)) return forced as MikoposRareAnimation;
  const r = Math.random();
  if (r < CARNIVAL_CHANCE) return 'carnival';
  if (r >= CARNIVAL_CHANCE + RARE_CHANCE) return null;
  const normal = MIKOPOS_RARE_ANIMATIONS.filter(k => k !== 'carnival');
  return normal[Math.floor(Math.random() * normal.length)];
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
  /** carnival がパネルの外に足したもの・動かしたもの。終わったら必ず片づける */
  const extRef = useRef<{ anims: Animation[]; els: HTMLElement[] }>({ anims: [], els: [] });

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
    s.opacity = '0'; // 動いている間だけ見える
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
    ], { duration: o.dur ?? 800, delay: o.delay ?? 0, easing: o.ease ?? 'cubic-bezier(.2,.7,.3,1)' });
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

  /** carnival がパネルの外に足したもの・動かしたものを片づける */
  const clearExt = useCallback(() => {
    extRef.current.anims.forEach(a => { try { a.cancel(); } catch { /* もう無い */ } });
    extRef.current.els.forEach(el => el.remove());
    extRef.current = { anims: [], els: [] };
  }, []);

  /** 流れているものを全部止めて、元の見た目に戻す */
  const stopAll = useCallback(() => {
    timersRef.current.forEach(t => window.clearTimeout(t));
    timersRef.current = [];
    clearExt();
    const els: (HTMLElement | null)[] = [...letters(), iconRef.current, subRef.current];
    els.forEach(el => el?.getAnimations?.().forEach(a => a.cancel()));
    stage()?.querySelectorAll('[data-mikopos-particle]').forEach(p => p.remove());
    panel()?.querySelectorAll('[data-mikopos-particle]').forEach(p => p.remove());
  }, [clearExt, letters, panel, stage]);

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

    // 3. 文字は動かさず、光だけが左から右へ流れる(文字が順に金色に光る)。あわせてキラキラが出る
    later(() => {
      chars.forEach((el, i) => {
        el.animate([
          { color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
          { color: '#fef08a', textShadow: '0 0 16px rgba(255,255,255,1), 0 0 6px rgba(253,224,71,.9)', offset: 0.4 },
          { color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' },
        ], { duration: 520, delay: i * 70, easing: 'ease-in-out' });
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
      // 画面全体にかぶせる透明な板。花火などはこの上に出す(押す操作は素通しする)
      const host = document.createElement('div');
      host.setAttribute('data-mikopos-carnival', 'screen');
      host.setAttribute('aria-hidden', 'true');
      Object.assign(host.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', overflow: 'hidden', pointerEvents: 'none', zIndex: '9000' });
      document.body.appendChild(host);
      extRef.current.els.push(host);
      const keep = (a: Animation) => { extRef.current.anims.push(a); return a; };

      const W = window.innerWidth;
      const H = window.innerHeight;
      const small = W < 640;
      const mid = center(chars[Math.floor(chars.length / 2)], host);
      // 進行表(ミリ秒): ため → 爆発 → 文字が戻る → 踊る → 大フィナーレ → 余韻
      const T = { blast: 800, dance: 5000, finale: 7900, shimmer: 9100, end: 10000 };
      const NONE = { transform: 'none', color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)' };

      /** 画面が一瞬ぱっと光る */
      const flash = (at: number, strength: number, color = '#fff') => {
        const f = document.createElement('div');
        Object.assign(f.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', background: color, opacity: '0' });
        host.appendChild(f);
        f.animate([{ opacity: strength }, { opacity: 0 }], { duration: 500, delay: at, easing: 'ease-out' }).onfinish = () => f.remove();
      };
      /** 花火を1発。下から打ち上がって (x, y) で弾ける */
      const firework = (at: number, x: number, y: number, n: number, r: number, c: number) => {
        later(() => {
          particle(x, H + 6, { host, dy: y - H - 6, size: 4, color: '#fff', s1: 0.6, dur: 420, ease: 'ease-out' });
          for (let k = 0; k < 5; k++) particle(x + rand(-2, 2), H - (H - y) * (k / 5), { host, dy: rand(14, 30), size: 3, color: '#fde047', s1: 0, dur: 420, delay: 60 + k * 70 });
        }, at);
        later(() => {
          particle(x, y, { host, ring: true, size: 26, color: RAINBOW[c % RAINBOW.length], s0: 0.3, s1: r / 18, dur: 750 });
          for (let k = 0; k < n; k++) {
            const a = Math.PI * 2 * k / n + rand(-0.2, 0.2);
            const q = rand(r * 0.45, r);
            particle(x, y, { host, dx: Math.cos(a) * q, dy: Math.sin(a) * q + 22, color: k % 3 ? RAINBOW[(c + k) % RAINBOW.length] : '#fff', size: rand(4, 8), s1: 0.3, dur: rand(900, 1400) });
          }
        }, at + 400);
      };

      // 1. 力をためる(ぷるぷる震えながら大きく、金色に)
      chars.forEach((el, i) => {
        const frames: Keyframe[] = [NONE];
        for (let k = 1; k <= 9; k++) {
          frames.push({ transform: `translate(${k % 2 ? 2 : -2}px,${k % 2 ? -1 : 1}px) rotate(${(k % 2 ? 1 : -1) * (i % 2 ? 8 : -8)}deg) scale(${1 + k * 0.045})`, color: k > 4 ? '#fde047' : '#fff', textShadow: `0 0 ${k * 3}px rgba(255,255,255,.9)` });
        }
        el.animate(frames, { duration: T.blast, easing: 'ease-in' });
      });
      [0, 190, 380, 570].forEach(d => later(() => particle(mid.x, mid.y, { host, ring: true, size: 34, color: '#fde047', s0: 3.6, s1: 0.3, dur: 400, ease: 'ease-in' }), d));

      // 2. 四方に飛び散る → 大きく色つきで戻ってくる
      chars.forEach((el, i) => {
        const ang = Math.PI * 2 * i / chars.length - Math.PI / 2;
        const ax = Math.cos(ang) * 200;
        const ay = Math.sin(ang) * 140 + 70;
        const spin = (i % 2 ? 1 : -1) * 720;
        const col = RAINBOW[i % RAINBOW.length];
        el.animate([
          { transform: 'scale(1.4)', opacity: 1, color: '#fde047', offset: 0 },
          { transform: `translate(${ax}px,${ay}px) rotate(${spin}deg) scale(.5)`, opacity: 0, color: col, offset: 0.2 },
          { transform: `translate(${ax}px,${ay}px) rotate(${spin}deg) scale(.5)`, opacity: 0, color: col, offset: 0.64 },
          { transform: 'translateY(-28px) scale(2.4) rotate(-14deg)', opacity: 1, color: col, textShadow: '0 0 16px rgba(255,255,255,.95)', offset: 0.77 },
          { transform: 'translateY(8px) scale(1.5,1.05) rotate(8deg)', opacity: 1, color: col, offset: 0.87 },
          { transform: 'translateY(-6px) scale(1.15)', color: col, offset: 0.94 },
          { transform: 'none', opacity: 1, color: '#fff', textShadow: '0 0 0 rgba(255,255,255,0)', offset: 1 },
        ], { duration: 3700, delay: T.blast + i * 70, easing: 'ease-out' });
      });
      flash(T.blast, 0.4);
      later(() => {
        particle(mid.x, mid.y, { host, ring: true, size: 60, s0: 0.3, s1: 14, dur: 900 });
        particle(mid.x, mid.y, { host, ring: true, size: 60, color: '#fde047', s0: 0.2, s1: 9, dur: 1000 });
        later(() => particle(mid.x, mid.y, { host, ring: true, size: 60, color: '#f472b6', s0: 0.2, s1: 6, dur: 1000 }), 120);
        burst(mid.x, mid.y, small ? 28 : 44, small ? 200 : 300, { host, dur: 1100, size: 7 });
      }, T.blast);

      // 3. 文字が戻ったら、色を変えながら踊る
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: RAINBOW[i % RAINBOW.length], textShadow: '0 0 0 rgba(255,255,255,0)' },
          { transform: `translateY(-14px) rotate(${i % 2 ? 10 : -10}deg) scale(1.3)`, color: RAINBOW[(i + 2) % RAINBOW.length], textShadow: '0 0 12px rgba(255,255,255,.9)' },
          { transform: 'translateY(3px) scale(1.12,.9)', color: RAINBOW[(i + 4) % RAINBOW.length], textShadow: '0 0 0 rgba(255,255,255,0)' },
          { transform: 'none', color: RAINBOW[(i + 6) % RAINBOW.length], textShadow: '0 0 0 rgba(255,255,255,0)' },
        ], { duration: 600, delay: T.dance + i * 60, iterations: 4, easing: 'ease-in-out' });
      });

      // 4. 画面全体に、打ち上げ花火・紙ふぶき・クラッカー・ハート・流れ星
      const shots = small ? 12 : 20;
      const sparks = small ? 14 : 22;
      for (let j = 0; j < shots; j++) {
        firework(T.blast + 150 + j * ((T.finale - T.blast - 900) / shots) + rand(-80, 80), rand(40, W - 40), rand(H * 0.1, H * 0.6), sparks, rand(70, small ? 110 : 150), j);
      }
      const pieces = Math.round(Math.min(200, W / 5));
      for (let i = 0; i < pieces; i++) {
        particle(rand(0, W), -16, { host, dy: H + rand(30, 80), dx: rand(-90, 90), rot: rand(-900, 900), square: true, size: rand(5, 10), height: rand(8, 15), color: RAINBOW[i % RAINBOW.length], dur: rand(2200, 3600), delay: rand(T.blast, T.finale - 800), ease: 'linear' });
      }
      [2000, 4100, 6100].forEach(at => later(() => {
        [0, W].forEach(x0 => {
          const dir = x0 === 0 ? 1 : -1;
          for (let k = 0; k < (small ? 14 : 26); k++) {
            particle(x0, H, { host, dx: dir * rand(60, Math.min(W * 0.55, 620)), dy: -rand(H * 0.25, H * 0.8), rot: rand(-720, 720), square: true, size: rand(6, 10), height: rand(9, 15), color: RAINBOW[k % RAINBOW.length], dur: rand(1200, 1900) });
          }
          particle(x0 + dir * 20, H - 20, { host, ring: true, size: 30, color: '#fde047', s0: 0.3, s1: 5, dur: 600 });
        });
      }, at));
      for (let k = 0; k < (small ? 16 : 28); k++) {
        particle(rand(10, W - 10), H + 16, { host, char: '♥', size: rand(16, 34), color: k % 2 ? '#fecdd3' : '#f472b6', dy: -rand(H * 0.45, H * 0.95), dx: rand(-50, 50), rot: rand(-30, 30), s0: 0.5, s1: 1.3, dur: rand(2000, 3000), delay: rand(1200, 7000), ease: 'ease-out' });
      }
      [1200, 2500, 3800, 5100, 6400].forEach((d, n) => {
        const y0 = rand(20, H * 0.35);
        const dur = 1000;
        const fall = H * 0.22;
        particle(-24, y0, { host, char: '★', size: 28, color: '#fde047', dx: W + 70, dy: fall, rot: 540, dur, delay: d, ease: 'linear', s1: 1 });
        for (let k = 0; k < 24; k++) {
          const t = k / 24;
          particle(-24 + (W + 70) * t, y0 + fall * t + rand(-5, 5), { host, size: rand(3, 7), color: (k + n) % 2 ? '#fde047' : '#fff', dy: rand(12, 34), s1: 0, dur: 800, delay: d + dur * t });
        }
      });

      // 5. Mykonos 側: ヘッダーとフッターが Mikopos の色に変わり、その中を光・星・ハートが流れる。ボタンとステータスの丸も踊る
      const span = T.end - T.blast;
      const appHeader = document.querySelector<HTMLElement>('[data-app-header]');
      const paint = (bar: HTMLElement | null | undefined) => {
        if (!bar) return;
        const ov = document.createElement('div');
        ov.setAttribute('data-mikopos-carnival', 'bar');
        ov.setAttribute('aria-hidden', 'true');
        // Mikopos のテーマカラー(ピンク → 紫 → 藍)。横に流れながら、明るさと色合いがゆっくり移り変わる
        Object.assign(ov.style, { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', overflow: 'hidden', pointerEvents: 'none', opacity: '0', backgroundImage: 'linear-gradient(90deg, #f472b6, #a855f7, #6366f1, #a855f7, #f472b6, #a855f7, #6366f1, #a855f7, #f472b6)', backgroundSize: '200% 100%' });
        // 背景の層のすぐ上・中身の下に差し込む(文字やボタンは隠さない)
        bar.insertBefore(ov, bar.children[1] ?? null);
        extRef.current.els.push(ov);
        keep(ov.animate([{ opacity: 0, offset: 0 }, { opacity: 1, offset: 0.05 }, { opacity: 1, offset: 0.88 }, { opacity: 0, offset: 1 }], { duration: span, delay: T.blast, easing: 'linear' }));
        keep(ov.animate([{ backgroundPosition: '100% 0' }, { backgroundPosition: '0% 0' }], { duration: 2600, delay: T.blast, iterations: Math.ceil(span / 2600), easing: 'linear' }));
        keep(ov.animate([
          { filter: 'brightness(1) saturate(1) hue-rotate(0deg)' },
          { filter: 'brightness(1.28) saturate(1.25) hue-rotate(-22deg)' },
          { filter: 'brightness(.78) saturate(1.1) hue-rotate(18deg)' },
          { filter: 'brightness(1.15) saturate(1.3) hue-rotate(-10deg)' },
          { filter: 'brightness(1) saturate(1) hue-rotate(0deg)' },
        ], { duration: 3000, delay: T.blast, iterations: Math.ceil(span / 3000), easing: 'ease-in-out' }));

        // 帯の中を流れるもの
        const bw = bar.clientWidth;
        const bh = bar.clientHeight;
        const stopAt = T.end - 2600; // これより後には新しく出さない(消える前に流れ終わるように)
        // 光のすじが、斜めにさっと横切る
        for (let t = T.blast + 150, n = 0; t < stopAt + 1200; t += 1050, n++) {
          const beam = document.createElement('div');
          const wide = n % 3 === 0 ? 120 : 60;
          Object.assign(beam.style, { position: 'absolute', left: '0', top: '-20%', width: `${wide}px`, height: '140%', opacity: '0', background: 'linear-gradient(90deg, rgba(255,255,255,0), rgba(255,255,255,.75), rgba(255,255,255,0))' });
          ov.appendChild(beam);
          const back = n % 2 === 1;
          beam.animate([
            { transform: `translateX(${back ? bw + 60 : -wide - 60}px) skewX(-22deg)`, opacity: 0.9 },
            { transform: `translateX(${back ? -wide - 60 : bw + 60}px) skewX(-22deg)`, opacity: 0.9 },
          ], { duration: 950, delay: t, easing: 'ease-in-out' });
        }
        // 星・キラキラ・ハート・光の粒が、左右から流れていく
        const glyphs = ['✦', '★', '♥', '✦', ''];
        const tints = ['#ffffff', '#fde047', '#fecdd3', '#a5f3fc', '#fef9c3'];
        const flow = Math.round(Math.min(110, bw / 11));
        for (let k = 0; k < flow; k++) {
          const back = k % 3 === 0;
          const g = glyphs[k % glyphs.length];
          const y = rand(6, Math.max(8, bh - 6));
          particle(back ? bw + 20 : -20, y, { host: ov, char: g || undefined, size: g ? rand(10, Math.min(22, bh * 0.5)) : rand(3, 6), color: tints[k % tints.length], dx: (back ? -1 : 1) * (bw + 40), dy: rand(-6, 6), rot: g ? rand(-360, 360) : 0, s0: 0.8, s1: 1.2, dur: rand(1700, 2600), delay: rand(T.blast, stopAt), ease: 'linear' });
        }
        // ところどころで、小さく弾ける
        for (let t = T.blast + 300, n = 0; t < stopAt + 1500; t += 420, n++) {
          later(() => {
            const x = rand(20, bw - 20);
            const y = rand(bh * 0.3, bh * 0.7);
            particle(x, y, { host: ov, ring: true, size: 14, color: '#fff', s0: 0.3, s1: 3, dur: 520 });
            burst(x, y, 9, Math.max(22, bh * 0.6), { host: ov, dur: 620, size: 4, color: tints[n % tints.length] });
          }, t);
        }
      };
      paint(appHeader?.closest('header') as HTMLElement | null | undefined);
      paint(document.querySelector<HTMLElement>('footer'));

      // ボタンは、Mikopos の色(明るめのピンク・紫・藍)の光をまとって跳ねる
      const THEME = ['#f472b6', '#a855f7', '#6366f1'];
      const THEME_LIGHT = ['#fbcfe8', '#e9d5ff', '#c7d2fe'];
      const glowOff = 'drop-shadow(0 0 0 rgba(255,255,255,0)) brightness(1)';
      const glowOn = (c: string, r = 8, b = 1.2) => `drop-shadow(0 0 ${r}px ${c}) brightness(${b})`;
      const all = appHeader ? Array.from(appHeader.querySelectorAll<HTMLElement>('button, a')) : [];
      const icons = all.filter(b => b.offsetParent !== null && !b.querySelector('[data-mikopos-panel]') && !all.some(o => o !== b && o.contains(b))).slice(0, 30);
      icons.forEach((el, i) => {
        const start = T.blast + 100 + i * 70;
        keep(el.animate([
          { transform: 'none', filter: glowOff },
          { transform: `translateY(-9px) rotate(${i % 2 ? 12 : -12}deg) scale(1.18)`, filter: glowOn(THEME_LIGHT[i % 3]), offset: 0.3 },
          { transform: 'translateY(2px) scale(1.06,.92)', filter: glowOn(THEME_LIGHT[(i + 1) % 3]), offset: 0.6 },
          { transform: 'none', filter: glowOff },
        ], { duration: 620, delay: start, iterations: Math.max(1, Math.floor((T.finale - start) / 620)), easing: 'ease-in-out' }));
        // 大フィナーレ: 全員そろってジャンプして1回転
        keep(el.animate([
          { transform: 'none', filter: glowOff },
          { transform: 'translateY(-16px) scale(1.35) rotate(360deg)', filter: glowOn('#ffffff', 14, 1.35), offset: 0.4 },
          { transform: 'translateY(3px) scale(1.1,.88) rotate(360deg)', filter: glowOn(THEME_LIGHT[i % 3], 10), offset: 0.75 },
          { transform: 'rotate(360deg)', filter: glowOff },
        ], { duration: 950, delay: T.finale, easing: 'ease-out' }));
      });
      appHeader?.querySelectorAll<HTMLElement>('[title^="稼働ステータス"]').forEach(dot => {
        keep(dot.animate(
          [0, 1, 2, 1, 0, 1, 2, 1, 0].map((c, k) => ({ backgroundColor: THEME[c], boxShadow: k % 2 ? `0 0 10px 3px ${THEME_LIGHT[c]}` : '0 0 0 0 rgba(255,255,255,0)', transform: k % 2 ? 'scale(1.9)' : 'scale(1)' })),
          { duration: 900, delay: T.blast, iterations: Math.floor(span / 900), easing: 'linear' },
        ));
      });
      // Mikopos のパネル自体も、ふちが色を変えながら光る
      const pn = panel();
      if (pn) {
        const glow = (c: string) => `0 0 36px 8px ${c}`;
        keep(pn.animate([
          { boxShadow: '0 0 0 0 rgba(253,224,71,0)', offset: 0 },
          { boxShadow: glow('rgba(253,224,71,.9)'), offset: 0.06 },
          { boxShadow: glow('rgba(244,114,182,.9)'), offset: 0.28 },
          { boxShadow: glow('rgba(56,189,248,.9)'), offset: 0.5 },
          { boxShadow: glow('rgba(74,222,128,.9)'), offset: 0.7 },
          { boxShadow: glow('rgba(253,224,71,.95)'), offset: 0.88 },
          { boxShadow: '0 0 0 0 rgba(253,224,71,0)', offset: 1 },
        ], { duration: span, delay: T.blast, easing: 'linear' }));
      }

      // 6. 大フィナーレ: 文字が全員でジャンプ、花火の一斉打ち上げ、大きな星
      chars.forEach((el, i) => {
        el.animate([
          NONE,
          { transform: `translateY(-24px) scale(1.9) rotate(${i % 2 ? 12 : -12}deg)`, color: '#fde047', textShadow: '0 0 20px rgba(255,255,255,1)', offset: 0.3 },
          { transform: 'translateY(-24px) scale(1.9) rotate(0deg)', color: RAINBOW[i % RAINBOW.length], textShadow: '0 0 20px rgba(255,255,255,1)', offset: 0.6 },
          { transform: 'translateY(6px) scale(1.3,.85)', color: '#fde047', offset: 0.82 },
          NONE,
        ], { duration: 1100, delay: T.finale, easing: 'ease-out' });
      });
      flash(T.finale + 400, 0.35, '#fef9c3');
      const volley = small ? 5 : 8;
      for (let j = 0; j < volley; j++) {
        firework(T.finale + j * 35, W * (j + 0.5) / volley, H * (j % 2 ? 0.22 : 0.36), small ? 22 : 34, small ? 140 : 210, j);
      }
      for (let j = 0; j < (small ? 3 : 5); j++) {
        firework(T.finale + 650 + j * 60, rand(60, W - 60), rand(H * 0.15, H * 0.55), small ? 18 : 28, small ? 120 : 180, j + 3);
      }
      later(() => {
        particle(mid.x, mid.y, { host, ring: true, size: 70, color: '#fde047', s0: 0.2, s1: 16, dur: 1100 });
        particle(mid.x, mid.y, { host, ring: true, size: 70, s0: 0.2, s1: 10, dur: 1100 });
        for (let j = 0; j < (small ? 10 : 18); j++) {
          later(() => particle(rand(20, W - 20), rand(20, H - 20), { host, char: j % 3 ? '★' : '✦', size: rand(20, 44), color: j % 2 ? '#fde047' : '#fff', s0: 0, s1: 1.6, rot: 160, dur: rand(800, 1200) }), j * 45);
        }
      }, T.finale + 400);

      // 7. 余韻: 文字が金色に波打って、キラキラ。そのあと、足したものを片づける
      shimmer(T.shimmer);
      later(clearExt, T.end + 700);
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
  }, [burst, center, clearExt, later, letters, panel, particle, stage]);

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
