import React, { useCallback, useEffect, useRef, useState } from 'react';
import { DailyCommit, DailyTargets } from '../services/commitService';

// 営業実績ボード（通常／LIVE）。ヘッダーの Mykonos ロゴを押すと、ヘッダーとコンテンツの間にアコーディオンで開く。
// 画面そのものは public/sales-board.html に置いてあり、ここでは枠に入れて見せる。
// sales-board.html は「NNE 営業実績ボード」（Apps Script）の画面から作った物で、数字は本番のボードと同じ所から読む。
const MOVE_MS = 500;   // 開く・閉じる・高さが変わる時のアニメーションの長さ
// 読み込み中（見出しだけ）の高さの見込み。ロゴを押したら、ボードの知らせを待たずに、この高さへ向けてすぐ開き始める。
// 前に開いた時の実際の高さを覚えておいて使う。初めての時は、少し低めの見込みにする（低めなら、行き過ぎて戻ることがない）
const LOADING_H_KEY = 'mykonos.salesBoard.loadingHeight';
const readLoadingHeight = (): number => {
  try { const n = Number(window.localStorage.getItem(LOADING_H_KEY)); if (n >= 40 && n <= 240) return n; } catch { /* 使えない時は見込みで */ }
  return 90;
};

/** そのメンバーが今日、非稼働か(Mykonos の非稼働日の予定から) */
export interface BoardDayOff { name: string; off: boolean }

const SalesBoardPanel: React.FC<{ open: boolean; isDarkMode?: boolean; dayCommits?: DailyCommit[]; dayOff?: BoardDayOff[]; dayTargets?: DailyTargets; dayTargetFirsts?: DailyTargets }> = ({ open, isDarkMode, dayCommits, dayOff, dayTargets, dayTargetFirsts }) => {
  // 今日の当日コミットを、ボードに知らせる（ボードは名前で突き合わせて、必達の枠と数字に出す）
  const dayCommitsRef = useRef(dayCommits);
  dayCommitsRef.current = dayCommits;
  // 今日の稼働・非稼働も、一緒に知らせる（ボードは、名前が合うメンバーの稼働・非稼働をこれで決める）
  const dayOffRef = useRef(dayOff);
  dayOffRef.current = dayOff;
  // 商材ごとの当日目標も、一緒に知らせる（未設定の商材は、ボードで「–」になる）
  const dayTargetsRef = useRef(dayTargets);
  dayTargetsRef.current = dayTargets;
  // その日に最初に入れた当日目標（ボードは、今の目標と比べて上方・下方の色を付ける）
  const dayTargetFirstsRef = useRef(dayTargetFirsts);
  dayTargetFirstsRef.current = dayTargetFirsts;
  const sendDayCommits = useCallback(() => {
    const target = frameRef.current?.contentWindow;
    if (!target) return;
    const commits = (dayCommitsRef.current ?? []).map(c => ({ name: c.userName, main: c.main, sub: c.sub, firstMain: c.firstMain, firstSub: c.firstSub }));
    const off = dayOffRef.current ? dayOffRef.current.map(o => ({ name: o.name, off: o.off })) : undefined;
    target.postMessage({ type: 'nne-day-commits', commits, off, targets: dayTargetsRef.current ?? {}, targetFirsts: dayTargetFirstsRef.current ?? {} }, window.location.origin);
  }, []);
  // 開いている間だけボードを読み込む。閉じ終わったら外す（閉じている間に、裏で数字を取り続けないため）
  const [mounted, setMounted] = useState(open);
  // ボードの中身の高さ（sales-board.html が知らせてくる）。箱の高さは、いつもこの数字へ向かって動かす。
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const gotFirstRef = useRef(false);   // 開いてから、最初の知らせ（読み込み中の高さ）を受け取ったか

  useEffect(() => {
    if (open) {
      setMounted(true);
      gotFirstRef.current = false;
      // まず高さ0で置き、次の描画で見込みの高さへ動かし始める（知らせを待たない）
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setContentHeight(h => h || readLoadingHeight())));
      return () => cancelAnimationFrame(id);
    }
    // 閉じ始めたら、すぐボードに知らせる（ふり返りの再生中なら、そこでやめる）
    try { frameRef.current?.contentWindow?.postMessage({ type: 'nne-board-close' }, window.location.origin); } catch { /* 枠がまだ無い時は何もしない */ }
    const t = window.setTimeout(() => { setMounted(false); setContentHeight(0); }, MOVE_MS);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== window.location.origin || e.source !== frameRef.current?.contentWindow) return;
      const d = e.data as { type?: string; height?: number } | null;
      // ボードの準備ができたら、今日の当日コミットを渡す
      if (d && d.type === 'nne-board-ready') { sendDayCommits(); return; }
      if (d && d.type === 'nne-board-height' && typeof d.height === 'number' && d.height > 0) {
        // 上限は画面の高さの85%（それより長い時は、枠の中で縦に動かす）
        const h = Math.min(Math.ceil(d.height), Math.round(window.innerHeight * 0.85));
        if (!gotFirstRef.current) {
          gotFirstRef.current = true;
          try { if (h <= 240) window.localStorage.setItem(LOADING_H_KEY, String(h)); } catch { /* 覚えられなくても動く */ }
        }
        setContentHeight(h);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [sendDayCommits]);

  // 当日コミットが入った・直された時も、開いているボードに渡す
  useEffect(() => { if (mounted) sendDayCommits(); }, [dayCommits, dayOff, dayTargets, dayTargetFirsts, mounted, sendDayCommits]);

  if (!mounted) return null;
  const shown = open && contentHeight > 0;
  return (
    <div
      id="sales-board-accordion"
      role="region"
      aria-label="営業実績ボード"
      aria-hidden={!open}
      className={`overflow-hidden border-b ${isDarkMode ? 'border-white/10' : 'border-slate-200'}`}
      style={{
        height: `${shown ? contentHeight : 0}px`,
        opacity: shown ? 1 : 0,
        transition: `height ${MOVE_MS}ms cubic-bezier(0.4, 0, 0.2, 1), opacity ${MOVE_MS}ms ease`,
        willChange: 'height',
      }}
    >
      {/* 動かすのは外側の箱の高さだけ。中の枠は、いつも上限の高さ（画面の85%）のままにしておく。
          枠の高さを途中で変えると、枠の中に縦スクロールが出たり消えたりして幅が変わり、中身が組み直されて動きが引っかかる */}
      <iframe
        src="/sales-board.html"
        title="営業実績ボード"
        className="w-full border-0 block"
        ref={frameRef}
        style={{ height: '85vh' }}
        tabIndex={open ? 0 : -1}
      />
    </div>
  );
};

export default SalesBoardPanel;
