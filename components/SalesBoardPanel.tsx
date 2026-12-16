import React, { useEffect, useState } from 'react';

// 営業実績ボード（通常／LIVE）。ヘッダーの Mykonos ロゴを押すと、ヘッダーとコンテンツの間にアコーディオンで開く。
// 画面そのものは public/sales-board.html に置いてあり、ここでは枠に入れて見せる。
// sales-board.html は「NNE 営業実績ボード」（Apps Script）の画面から作った物で、数字は本番のボードと同じ所から読む。
const CLOSE_MS = 500;   // 閉じるアニメーションの長さ（下の duration-500 と同じ）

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
        <div className={`border-b ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}>
          <iframe
            src="/sales-board.html"
            title="営業実績ボード"
            className="w-full border-0 block"
            style={{ height: 'min(78vh, 900px)' }}
            tabIndex={open ? 0 : -1}
          />
        </div>
      </div>
    </div>
  );
};

export default SalesBoardPanel;
