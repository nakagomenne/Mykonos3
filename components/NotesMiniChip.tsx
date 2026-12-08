import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * 小さくたたんだ Mikonote。
 *  - ノートの画面の右上の「小さくする」を押すと、ノートの画面の代わりにこれが出る
 *  - 押すと、ノートの画面が元のまま(開いていたノート・書きかけ・読んでいた場所もそのまま)戻る
 *  - つかんで好きな場所に動かせる(場所は覚えておく)。動かしたときは、開かない
 */

const POS_KEY = 'mykonos_note_mini_pos';
const WIDTH = 248;
const HEIGHT = 48;

function clampPos(x: number, y: number, w = WIDTH, h = HEIGHT) {
  const maxX = Math.max(8, window.innerWidth - w - 8);
  const maxY = Math.max(8, window.innerHeight - h - 8);
  return { x: Math.min(Math.max(8, x), maxX), y: Math.min(Math.max(8, y), maxY) };
}

function loadPos(): { x: number; y: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
    if (raw && typeof raw.x === 'number' && typeof raw.y === 'number') return clampPos(raw.x, raw.y);
  } catch { /* 覚えていなければ、左下に出す */ }
  return clampPos(24, window.innerHeight - HEIGHT - 24);
}

interface Props {
  /** 開いているノートの題名(ノートを開いていなければ null) */
  title: string | null;
  /** 書きかけ・保存中などの一言(なければ出さない) */
  status?: string | null;
  isDarkMode?: boolean;
  onExpand: () => void;
}

const NotesMiniChip: React.FC<Props> = ({ title, status, isDarkMode, onExpand }) => {
  const d = !!isDarkMode;
  const [pos, setPos] = useState(loadPos);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ dx: number; dy: number; sx: number; sy: number; moved: boolean } | null>(null);
  const lastPosRef = useRef(pos);

  // 画面の大きさが変わったら、はみ出さない場所に戻す
  useEffect(() => {
    const onResize = () => setPos(p => clampPos(p.x, p.y, boxRef.current?.offsetWidth, boxRef.current?.offsetHeight));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragRef.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, sx: e.clientX, sy: e.clientY, moved: false };
    lastPosRef.current = pos;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = dragRef.current;
    if (!g) return;
    // 少し動いただけなら「押した」とみなす(つかんで動かしたときだけ、場所を変える)
    if (!g.moved && Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < 5) return;
    g.moved = true;
    const next = clampPos(e.clientX - g.dx, e.clientY - g.dy, boxRef.current?.offsetWidth, boxRef.current?.offsetHeight);
    lastPosRef.current = next;
    setPos(next);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = dragRef.current;
    if (!g) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* すでに離れている */ }
    if (g.moved) {
      try { localStorage.setItem(POS_KEY, JSON.stringify(lastPosRef.current)); } catch { /* 覚えられなくても動く */ }
    } else {
      onExpand();
    }
  };
  const onPointerCancel = () => { dragRef.current = null; };

  return createPortal(
    <div
      ref={boxRef}
      data-note-mini
      role="button"
      tabIndex={0}
      aria-label="ノートの画面を元の大きさに戻す"
      title="押すと、ノートの画面が元のまま開きます(つかんで動かせます)"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onExpand(); } }}
      style={{ position: 'fixed', left: pos.x, top: pos.y, width: WIDTH, maxWidth: 'calc(100vw - 16px)', zIndex: 50, touchAction: 'none' }}
      className={`select-none cursor-pointer rounded-2xl shadow-2xl border-[3px] border-[#0193be] p-1.5 flex items-center gap-2 ${d ? 'bg-[#1a2234] text-slate-100' : 'bg-slate-200 text-slate-700'}`}
    >
      {/* ノートの形の印 */}
      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-[#0193be] text-white flex-shrink-0" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /><path d="M9 13h6" /><path d="M9 17h4" />
        </svg>
      </span>
      <span className="flex-1 min-w-0 leading-tight">
        <span className="block text-[10px] font-bold text-[#0193be]">Mikonote{status ? <span data-note-mini-status className={`ml-1.5 font-semibold ${d ? 'text-slate-300' : 'text-slate-500'}`}>{status}</span> : null}</span>
        <span data-note-mini-title className="block text-xs font-semibold truncate">{title ?? 'ノートの一覧'}</span>
      </span>
      {/* 元の大きさに戻す印 */}
      <span className="inline-flex items-center justify-center w-6 h-6 rounded-md flex-shrink-0 text-[#0193be]" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 4h6v6" /><path d="M20 4l-7 7" /><path d="M10 20H4v-6" /><path d="M4 20l7-7" />
        </svg>
      </span>
    </div>,
    document.body
  );
};

export default NotesMiniChip;
