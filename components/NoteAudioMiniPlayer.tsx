import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * ノートの音声の、小さなプレーヤー。
 *  - ノートの中で音声を再生している最中に、そのノートを閉じる(ほかのノートに移る・Mikonote を閉じる)と、
 *    再生をここに引き継いで、続きから鳴らし続ける
 *  - 画面の上に浮かんで出て、つかんで好きな場所に動かせる(場所は覚えておく)
 *  - 再生/停止・10秒戻る/10秒送る・再生する場所・再生の速さ・閉じる、を操作できる
 *  - 「元のノートを開く」で、その音声が入っているノートに戻れる(再生は止めずに、そのまま続ける)
 *  - ノートの中で別の音声を再生し始めたら、こちらは止めて閉じる(二重に鳴らさない)
 *  - 自分で一時停止してからノートを閉じたときは、出さない
 */

const POS_KEY = 'mykonos_note_audio_pos';
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];
const WIDTH = 360;
/** だいたいの高さ(まだ画面に出していないときに、はみ出さない場所を決めるのに使う) */
const HEIGHT = 124;

interface Current { src: string; name: string; noteId: string | null }

function fmt(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '0:00';
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

function clampPos(x: number, y: number, w = WIDTH, h = HEIGHT) {
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}

function loadPos(): { x: number; y: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    if (raw && typeof raw.x === 'number' && typeof raw.y === 'number') return clampPos(raw.x, raw.y);
  } catch { /* 覚えていなければ、右下に出す */ }
  return clampPos(window.innerWidth - WIDTH - 24, window.innerHeight - HEIGHT - 24);
}

const NoteAudioMiniPlayer: React.FC<{ isDarkMode?: boolean; onOpenNote?: (noteId: string) => void }> = ({ isDarkMode, onOpenNote }) => {
  const d = !!isDarkMode;
  const [current, setCurrent] = useState<Current | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [pos, setPos] = useState(loadPos);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  /** いま、ノートの中で鳴っている音声 */
  const trackedRef = useRef<HTMLAudioElement | null>(null);
  /** その音声が入っているノート(画面から外されたあとは調べられないので、再生し始めたときに控えておく) */
  const trackedNoteIdRef = useRef<string | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number } | null>(null);
  /** つかんで動かしている最中の、いちばん新しい場所(離したときに覚える) */
  const lastPosRef = useRef(pos);

  const stop = useCallback(() => {
    const a = audioRef.current;
    audioRef.current = null;
    if (a) { a.pause(); a.removeAttribute('src'); a.load(); }
    setCurrent(null);
    setPlaying(false);
  }, []);

  /** ノートの中の音声から、再生を引き継ぐ */
  const takeOver = useCallback((from: HTMLAudioElement) => {
    const src = from.currentSrc || from.getAttribute('src') || '';
    if (!src) return;
    const wrap = from.closest('.note-audio');
    const name = wrap?.getAttribute('data-name') || wrap?.querySelector('.note-audio-name')?.textContent || '音声';
    const startAt = from.currentTime || 0;
    const startRate = from.playbackRate || 1;

    const old = audioRef.current;
    if (old) { old.pause(); old.removeAttribute('src'); old.load(); }

    const a = new Audio();
    a.preload = 'auto';
    audioRef.current = a;
    const mine = () => audioRef.current === a;
    let seeked = false;
    a.addEventListener('loadedmetadata', () => {
      if (!mine()) return;
      setDuration(isFinite(a.duration) ? a.duration : 0);
      if (!seeked) { seeked = true; try { a.currentTime = startAt; } catch { /* 頭から再生する */ } }
      a.playbackRate = startRate;
    });
    a.addEventListener('durationchange', () => { if (mine()) setDuration(isFinite(a.duration) ? a.duration : 0); });
    a.addEventListener('timeupdate', () => { if (mine()) setTime(a.currentTime); });
    a.addEventListener('play', () => { if (mine()) setPlaying(true); });
    a.addEventListener('pause', () => { if (mine()) setPlaying(false); });
    a.addEventListener('ended', () => { if (mine()) setPlaying(false); });
    a.src = src;
    a.playbackRate = startRate;
    setCurrent({ src, name, noteId: trackedNoteIdRef.current });
    setTime(startAt);
    setDuration(isFinite(from.duration) ? from.duration : 0);
    setRate(startRate);
    setPos(p => clampPos(p.x, p.y));
    a.play().catch(() => { if (mine()) setPlaying(false); });
  }, []);

  // ノートの中の音声を見張る(再生・停止は document まで上がってこないので、capture で受ける)
  useEffect(() => {
    const isNoteAudio = (t: EventTarget | null): t is HTMLAudioElement =>
      t instanceof HTMLAudioElement && !!t.closest('.note-audio');
    const onPlay = (e: Event) => {
      if (!isNoteAudio(e.target)) return;
      trackedRef.current = e.target;
      trackedNoteIdRef.current = e.target.closest('[data-note-body-id]')?.getAttribute('data-note-body-id') || null;
      // ノートの中で再生し始めたら、小さなプレーヤーは止める
      if (audioRef.current) stop();
    };
    const onPause = (e: Event) => {
      const t = e.target;
      if (t !== trackedRef.current || !(t instanceof HTMLAudioElement)) return;
      trackedRef.current = null;
      // 画面から外されて止まった(= ノートを閉じた)ときだけ、引き継ぐ。自分で止めたとき・最後まで再生したときは何もしない
      if (!t.isConnected && !t.ended) takeOver(t);
    };
    const onEnded = (e: Event) => { if (e.target === trackedRef.current) trackedRef.current = null; };
    document.addEventListener('play', onPlay, true);
    document.addEventListener('pause', onPause, true);
    document.addEventListener('ended', onEnded, true);

    // 画面から外された音声の「止まった」知らせは document まで届かないので、外れたこと自体を見張る。
    // (自分で止めたときは、その時点で trackedRef を空にしてある。ここに残っている = 外される直前まで再生していた)
    const mo = new MutationObserver(() => {
      const t = trackedRef.current;
      if (!t || t.isConnected) return;
      trackedRef.current = null;
      if (t.ended) return;
      takeOver(t);
      t.pause();
    });
    mo.observe(document.body, { childList: true, subtree: true });

    return () => {
      document.removeEventListener('play', onPlay, true);
      document.removeEventListener('pause', onPause, true);
      document.removeEventListener('ended', onEnded, true);
      mo.disconnect();
    };
  }, [stop, takeOver]);

  // 画面を離れるとき(ログアウトなど)は止める
  useEffect(() => () => {
    const a = audioRef.current;
    audioRef.current = null;
    if (a) { a.pause(); a.removeAttribute('src'); }
  }, []);

  // 画面の大きさが変わったら、はみ出さない場所に戻す
  useEffect(() => {
    if (!current) return;
    const onResize = () => setPos(p => clampPos(p.x, p.y, WIDTH, boxRef.current?.offsetHeight));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [current]);

  if (!current) return null;

  const toggle = () => {
    const a = audioRef.current;
    if (!a) return;
    if (a.paused) {
      if (a.ended) a.currentTime = 0;
      a.play().catch(() => setPlaying(false));
    } else a.pause();
  };
  const seek = (v: number) => {
    const a = audioRef.current;
    if (!a) return;
    try { a.currentTime = v; } catch { /* まだ読み込み中 */ }
    setTime(v);
  };
  /** 10秒戻る・10秒送る(頭より前・終わりより後ろには行かない) */
  const skip = (delta: number) => {
    const a = audioRef.current;
    if (!a) return;
    const end = isFinite(a.duration) && a.duration > 0 ? a.duration : (duration || Infinity);
    seek(Math.min(Math.max(0, a.currentTime + delta), end));
  };
  const changeRate = (v: number) => {
    setRate(v);
    if (audioRef.current) audioRef.current.playbackRate = v;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // ボタン・つまみ・速さの選択は、そのまま操作する(つかんで動かさない)
    if ((e.target as HTMLElement).closest('button, input')) return;
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    lastPosRef.current = pos;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = dragRef.current;
    if (!g) return;
    const next = clampPos(e.clientX - g.dx, e.clientY - g.dy, WIDTH, boxRef.current?.offsetHeight);
    lastPosRef.current = next;
    setPos(next);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* すでに離れている */ }
    try { localStorage.setItem(POS_KEY, JSON.stringify(lastPosRef.current)); } catch { /* 覚えられなくても動く */ }
  };

  /** 再生の速さ: 押すたびに、次の速さへ(2倍の次は 0.5倍に戻る) */
  const nextRate = () => {
    const at = RATES.findIndex(r => r >= rate - 0.001);
    changeRate(RATES[at < 0 || at >= RATES.length - 1 ? 0 : (Math.abs(RATES[at] - rate) < 0.001 ? at + 1 : at)]);
  };
  const pct = duration ? Math.min(100, (time / duration) * 100) : 0;
  const track = d ? 'rgba(255,255,255,0.25)' : '#94a3b8';
  /** 再生/停止のボタン(丸) */
  const round = 'inline-flex items-center justify-center w-9 h-9 rounded-full flex-shrink-0 cursor-pointer transition';
  /** 10秒戻る・送るのボタン(少し小さい丸。ぐるっと回る矢印の中に 10) */
  const skipCls = `inline-flex items-center justify-center w-7 h-7 rounded-full flex-shrink-0 cursor-pointer transition text-[#0193be] ${d ? 'hover:bg-[#0193be]/20' : 'hover:bg-[#0193be]/10'}`;
  const skipIcon = (forward: boolean) => (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <g transform={forward ? 'translate(24 0) scale(-1 1)' : undefined}>
        <path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5" />
        <path d="M4 3.5v4h4" />
      </g>
      <text x="12" y="15.2" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="currentColor" stroke="none">10</text>
    </svg>
  );

  return createPortal(
    <div
      ref={boxRef}
      data-note-audio-mini
      role="region"
      aria-label="音声のプレーヤー"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      style={{ position: 'fixed', left: pos.x, top: pos.y, width: WIDTH, maxWidth: 'calc(100vw - 16px)', zIndex: 2147483000, touchAction: 'none' }}
      className={`select-none cursor-grab active:cursor-grabbing rounded-2xl shadow-2xl border-[3px] border-[#0193be] p-2 ${d ? 'bg-[#1a2234] text-slate-100' : 'bg-slate-200 text-slate-700'}`}
    >
      <style>{`
        .note-audio-mini-seek { -webkit-appearance: none; appearance: none; height: 4px; border-radius: 9999px; outline: none; cursor: pointer; }
        .note-audio-mini-seek::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 12px; height: 12px; border-radius: 9999px; background: #0193be; box-shadow: 0 1px 3px rgba(0,0,0,0.3); }
        .note-audio-mini-seek::-moz-range-thumb { width: 12px; height: 12px; border: none; border-radius: 9999px; background: #0193be; box-shadow: 0 1px 3px rgba(0,0,0,0.3); }
        .note-audio-mini-seek:focus-visible { box-shadow: 0 0 0 2px rgba(1,147,190,0.4); }
      `}</style>
      {/* 1列目: 名前(青い地に白い文字。長いときは後ろを省く)と、閉じる */}
      <div className="flex items-center gap-1.5">
        <span
          data-note-audio-mini-name
          title={current.name}
          className="flex-1 min-w-0 truncate text-xs font-semibold rounded-md bg-[#0193be] text-white px-2.5 py-1"
        >{current.name}</span>
        {current.noteId && onOpenNote && (
          <button
            data-note-audio-mini-open
            onClick={() => onOpenNote(current.noteId!)}
            aria-label="元のノートを開く"
            title="元のノートを開く(音声はそのまま続きます)"
            className={`inline-flex items-center justify-center w-6 h-6 rounded-md cursor-pointer transition flex-shrink-0 ${d ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-300'}`}
          >
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6" /><path d="M9 17h4" />
            </svg>
          </button>
        )}
        <button
          data-note-audio-mini-close
          onClick={stop}
          aria-label="音声を止めて閉じる"
          title="音声を止めて閉じる"
          className={`inline-flex items-center justify-center w-6 h-6 rounded-md text-lg leading-none cursor-pointer transition flex-shrink-0 ${d ? 'text-slate-300 hover:bg-white/10' : 'text-slate-600 hover:bg-slate-300'}`}
        >×</button>
      </div>
      {/* 2列目: 再生する場所と、時間 */}
      <div className="mt-2 flex items-center gap-2 px-0.5">
        <input
          type="range"
          data-note-audio-mini-seek
          min={0}
          max={duration || 0}
          step={0.1}
          value={Math.min(time, duration || time)}
          disabled={!duration}
          onChange={e => seek(Number(e.target.value))}
          aria-label="再生する場所"
          className="note-audio-mini-seek flex-1 min-w-0"
          style={{ background: `linear-gradient(to right, #0193be ${pct}%, ${track} ${pct}%)` }}
        />
        <span data-note-audio-mini-time className={`text-[11px] tabular-nums whitespace-nowrap flex-shrink-0 ${d ? 'text-slate-300' : 'text-slate-600'}`}>
          {fmt(time)} / {fmt(duration)}
        </span>
      </div>
      {/* 3列目: 10秒戻る・再生/停止・10秒送る(再生/停止が真ん中)。右の端に、再生の速さ(再生/停止より一回り小さい丸) */}
      <div data-note-audio-mini-controls className="mt-1.5 grid grid-cols-[1fr_auto_1fr] items-center">
        <span />
        <div className="flex items-center gap-2">
          <button
            data-note-audio-mini-skip="-10"
            onClick={() => skip(-10)}
            aria-label="10秒戻る"
            title="10秒戻る"
            className={skipCls}
          >{skipIcon(false)}</button>
          <button
            data-note-audio-mini-toggle={playing ? 'playing' : 'paused'}
            onClick={toggle}
            aria-label={playing ? '一時停止' : '再生'}
            title={playing ? '一時停止' : '再生'}
            className={`${round} text-white bg-[#0193be] hover:bg-[#017a9c]`}
          >
            {playing ? (
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
            ) : (
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>
            )}
          </button>
          <button
            data-note-audio-mini-skip="10"
            onClick={() => skip(10)}
            aria-label="10秒送る"
            title="10秒送る"
            className={skipCls}
          >{skipIcon(true)}</button>
        </div>
        <button
          data-note-audio-mini-rate={rate}
          onClick={nextRate}
          aria-label={`再生の速さ ${rate}倍(押すと変わります)`}
          title="再生の速さ(押すたびに 0.5 → 0.75 → 1 → 1.25 → 1.5 → 2倍 と変わります)"
          className={`justify-self-end inline-flex items-center justify-center w-7 h-7 rounded-full flex-shrink-0 cursor-pointer transition border-2 border-[#0193be] text-[#0193be] text-[9px] font-bold tabular-nums ${d ? 'hover:bg-[#0193be]/20' : 'hover:bg-[#0193be]/10'}`}
        >{rate}x</button>
      </div>
    </div>,
    document.body
  );
};

export default NoteAudioMiniPlayer;
