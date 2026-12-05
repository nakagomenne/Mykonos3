// ============================================================
// Mikopos のパネルの見出し(吹き出しアイコン + 「Mikopos」のロゴ + 件数)と、そのアニメーション
//   - パネルを開くたびに毎回、起動時のアニメーション(約3秒)を流す
//       1. 吹き出しが落ちてきて弾み、「・・・」を打って、ふくらむ
//       2. 吹き出しが弾けて、文字が1つずつ飛び出して着地する
//       3. 文字が左から順に光って波打ち、キラキラが出る
//   - ロゴを押すと、8回に7回は起動時と同じもの、8回に1回はスペシャル(6種類のどれか)
//   - 粒やハートは、いちばん近い [data-mikopos-header] の中に出す(その外にははみ出さない)
//   - OS の「動きを減らす」がオンの人には流さない
//   - 動きを確かめるときは、ブラウザのコンソールで window.__mikoposRare = 'fire' などと入れると、
//     ロゴを押したときに必ずその種類が出る('none' で必ず起動時のもの)
// ============================================================
import React, { useCallback, useEffect, useRef } from 'react';
import { SpeechBubbleIcon } from './icons';

export const MIKOPOS_RARE_ANIMATIONS = ['fire', 'confetti', 'heart', 'disco', 'coaster', 'star'] as const;
/**
 * fire     : 文字が打ち上がって消え、花火が弾けてから戻ってくる
 * confetti : 紙ふぶきが降って、文字が順番に跳ねる
 * heart    : 文字が順にピンクに脈打ち、ハートが浮かび上がる
 * disco    : 文字が色を変えながら、互い違いに踊る
 * coaster  : 1文字ずつ順番に宙返りして着地する
 * star     : 星が左から右へ流れ、通った文字が金色にきらめく
 */
export type MikoposRareAnimation = typeof MIKOPOS_RARE_ANIMATIONS[number];

/** スペシャルが出る割合 */
const RARE_CHANCE = 1 / 8;
const LETTERS = 'Mikopos'.split('');
const COLORS = ['#fde047', '#f9a8d4', '#a5f3fc', '#bbf7d0', '#fdba74', '#ffffff', '#c4b5fd'];

const rand = (a: number, b: number) => a + Math.random() * (b - a);

function pickRare(): MikoposRareAnimation | null {
  const forced = typeof window !== 'undefined' ? (window as any).__mikoposRare : undefined;
  if (forced === 'none') return null;
  if ((MIKOPOS_RARE_ANIMATIONS as readonly string[]).includes(forced)) return forced as MikoposRareAnimation;
  if (Math.random() >= RARE_CHANCE) return null;
  return MIKOPOS_RARE_ANIMATIONS[Math.floor(Math.random() * MIKOPOS_RARE_ANIMATIONS.length)];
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

  const letters = useCallback((): HTMLElement[] => (
    logoRef.current ? Array.from(logoRef.current.querySelectorAll<HTMLElement>('[data-mikopos-char]')) : []
  ), []);

  /** el の中心が、帯の左上から見てどこにあるか */
  const center = useCallback((el: HTMLElement) => {
    const st = stage();
    const a = el.getBoundingClientRect();
    const h = st ? st.getBoundingClientRect() : { left: 0, top: 0 };
    return { x: a.left - h.left + a.width / 2, y: a.top - h.top + a.height / 2 };
  }, [stage]);

  const later = useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms));
  }, []);

  /** 粒を1つ出す。(x, y) から (x+dx, y+dy) へ動いて消える */
  const particle = useCallback((x: number, y: number, o: ParticleOptions = {}) => {
    const st = stage();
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
  }, [letters, stage]);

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

    if (kind === 'fire') {
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', opacity: 1 },
          { transform: 'translateY(-34px) scale(.3)', opacity: 0, offset: 0.25 },
          { transform: 'translateY(-34px) scale(.3)', opacity: 0, offset: 0.7 },
          { transform: 'scale(1.3)', opacity: 1, offset: 0.88 },
          { transform: 'none', opacity: 1 },
        ], { duration: 1900, delay: i * 40, easing: 'ease-in-out' });
      });
      [0, 3, 6, 2, 5].forEach((n, j) => {
        later(() => {
          const p = center(chars[n % chars.length]);
          burst(p.x, p.y - rand(2, 14), 16, rand(34, 54), { dur: 900, s1: 0.3 });
        }, 380 + j * 190);
      });
    } else if (kind === 'confetti') {
      const n = Math.round(Math.min(46, width / 8));
      for (let i = 0; i < n; i++) {
        particle(rand(0, width), -10, { dy: height + rand(20, 50), dx: rand(-40, 40), rot: rand(-540, 540), square: true, size: rand(5, 8), height: rand(8, 13), color: COLORS[i % COLORS.length], dur: rand(1100, 1900), delay: rand(0, 500), ease: 'linear' });
      }
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none' },
          { transform: `translateY(-12px) rotate(${i % 2 ? 10 : -10}deg)` },
          { transform: 'none' },
          { transform: `translateY(-6px) rotate(${i % 2 ? -6 : 6}deg)` },
          { transform: 'none' },
        ], { duration: 900, delay: 200 + i * 70, easing: 'ease-in-out' });
      });
    } else if (kind === 'heart') {
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: '#fff' },
          { transform: 'scale(1.35)', color: '#fecdd3' },
          { transform: 'none', color: '#fff' },
          { transform: 'scale(1.2)', color: '#fecdd3' },
          { transform: 'none', color: '#fff' },
        ], { duration: 900, delay: i * 90, easing: 'ease-in-out' });
        const p = center(el);
        for (let k = 0; k < 3; k++) {
          particle(p.x + rand(-8, 8), p.y, { char: '♥', size: rand(12, 19), color: k % 2 ? '#fff' : '#fecdd3', dy: rand(-60, -40), dx: rand(-16, 16), rot: rand(-25, 25), s0: 0.4, s1: 1.2, dur: rand(1100, 1500), delay: i * 90 + k * 220, ease: 'ease-out' });
        }
      });
    } else if (kind === 'disco') {
      chars.forEach((el, i) => {
        const up = i % 2 ? 1 : -1;
        const frames: Keyframe[] = [{ transform: 'none', color: '#fff' }];
        for (let k = 1; k <= 8; k++) {
          frames.push({
            transform: `translateY(${k % 2 ? up * 6 : -up * 6}px) rotate(${k % 2 ? up * 14 : -up * 14}deg) scale(${k % 2 ? 1.12 : 1})`,
            color: COLORS[(i + k) % COLORS.length],
          });
        }
        frames.push({ transform: 'none', color: '#fff' });
        el.animate(frames, { duration: 2000, easing: 'ease-in-out' });
      });
      for (let j = 0; j < 18; j++) {
        particle(rand(0, width), rand(0, height), { size: rand(3, 6), color: COLORS[j % COLORS.length], s0: 0, s1: 2.4, dur: 500, delay: j * 100 });
      }
    } else if (kind === 'coaster') {
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none' },
          { transform: 'translate(6px,-22px) rotate(180deg) scale(1.15)', offset: 0.45 },
          { transform: 'translate(0,4px) rotate(360deg) scale(.95)', offset: 0.8 },
          { transform: 'rotate(360deg)' },
        ], { duration: 800, delay: i * 110, easing: 'cubic-bezier(.4,0,.2,1)' });
        later(() => {
          const p = center(el);
          burst(p.x, p.y + 9, 5, 22, { dur: 500, size: 4 });
        }, i * 110 + 640);
      });
    } else {
      // star
      const dur = 1100;
      const span = last.x - first.x + 90;
      particle(first.x - 45, first.y - 20, { char: '★', size: 20, color: '#fde047', dx: span, dy: 24, rot: 360, dur, ease: 'linear', s1: 1 });
      for (let k = 0; k < 22; k++) {
        const t = k / 22;
        particle(first.x - 45 + span * t, first.y - 20 + 24 * t + rand(-4, 4), { size: rand(3, 5), color: k % 2 ? '#fde047' : '#fff', dy: rand(8, 20), s1: 0, dur: 700, delay: dur * t });
      }
      chars.forEach((el, i) => {
        el.animate([
          { transform: 'none', color: '#fff' },
          { transform: 'translateY(-6px) scale(1.25)', color: '#fde047' },
          { transform: 'none', color: '#fef9c3', offset: 0.7 },
          { transform: 'none', color: '#fff' },
        ], { duration: 900, delay: 120 + i * (dur / 9), easing: 'ease-out' });
      });
    }
  }, [burst, center, later, letters, particle, stage]);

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

  // パネルを開くたびに(= この部品が出るたびに)、起動時のアニメーションを流す
  useEffect(() => {
    // 書体が読み込まれて文字の位置が決まってから始める(待ちすぎないよう、少しだけ)
    const t = window.setTimeout(() => run(null), 60);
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
