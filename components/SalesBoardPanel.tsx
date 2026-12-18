import React, { useEffect, useRef, useState } from 'react';

// 営業実績ボード（通常／LIVE）。ヘッダーの Mykonos ロゴを押すと、ヘッダーとコンテンツの間にアコーディオンで開く。
// 画面そのものは public/sales-board.html に置いてあり、ここでは枠に入れて見せる。
// sales-board.html は「NNE 営業実績ボード」（Apps Script）の画面から作った物で、数字は本番のボードと同じ所から読む。
const CLOSE_MS = 500;   // 開閉のアニメーションの長さ（下の duration-500 と同じ）
const INITIAL_HEIGHT = 110;   // ボードが高さを知らせてくる前の高さ（読み込み中の見出しだけの高さ）

const SalesBoardPanel: React.FC<{ open: boolean; isDarkMode?: boolean }> = ({ open, isDarkMode }) => {
  // 開いている間だけボードを読み込む。閉じ終わったら外す（閉じている間に、裏で数字を取り続けないため）
  const [mounted, setMounted] = useState(open);
  // 開く時は、まず高さ0で置いてから次の描画で広げる（最初の1回もアニメーションさせるため）
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (open) {
      setMounted(true);
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setExpanded(true)));
      return () => cancelAnimationFrame(id);
    }
    setExpanded(false);
    const t = window.setTimeout(() => setMounted(false), CLOSE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  // ボードの中身の高さ（sales-board.html が知らせてくる）。枠をそれに合わせ、下に余白を作らない
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frameRef.current?.contentWindow) return;
      const d = e.data as { type?: string; height?: number } | null;
      if (d && d.type === 'nne-board-height' && typeof d.height === 'number' && d.height > 0) {
        // 上限は画面の高さの85%（それより長い時は、枠の中で縦に動かす）。px の数字で持つ（高さの変化をなめらかに動かすため）
        setContentHeight(Math.min(Math.ceil(d.height), Math.round(window.innerHeight * 0.85)));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  if (!mounted) return null;
  return (
    <div
      id="sales-board-accordion"
      role="region"
      aria-label="営業実績ボード"
      aria-hidden={!open}
      className={`grid transition-all duration-500 ease-in-out ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
    >
      <div className="overflow-hidden min-h-0">
        {/* 高さは中身に合わせる。読み込み中の低い状態から、数字が出て高くなる時も、開く時と同じ速さ（0.5秒）で広げる。
            動かすのは外側の箱の高さ。中の枠は先に目的の高さにしておく（途中で枠の中に縦スクロールを出さないため） */}
        <div
          className={`overflow-hidden border-b ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}
          style={{ height: `${contentHeight ?? INITIAL_HEIGHT}px`, transition: `height ${CLOSE_MS}ms ease-in-out` }}
        >
          <iframe
            src="/sales-board.html"
            title="営業実績ボード"
            className="w-full border-0 block"
            ref={frameRef}
            style={{ height: `${contentHeight ?? INITIAL_HEIGHT}px` }}
            tabIndex={open ? 0 : -1}
          />
        </div>
      </div>
    </div>
  );
};

export default SalesBoardPanel;
