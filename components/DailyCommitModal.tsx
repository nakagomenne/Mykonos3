import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FlagIcon, XMarkIcon } from './icons';
import { COMMIT_MAIN_MAX, COMMIT_SUB_MAX, DailyCommit, commitRevision } from '../services/commitService';

interface DailyCommitModalProps {
  isOpen: boolean;
  /**
   * prompt … その日に初めて開いた時に出す画面(ほかの画面より手前。「後で入力」で閉じる)
   * menu   … マイメニューの「コミット」から開く画面(未設定なら入れられる。設定済みなら見るだけ)
   */
  mode: 'prompt' | 'menu';
  /** 今日のコミット(まだ入れていなければ null) */
  commit: DailyCommit | null;
  /** "YYYY-MM-DD" */
  date: string;
  /** sub は、選んでいなければ null(主商材だけで保存できる) */
  onSubmit: (main: number, sub: number | null) => Promise<void>;
  /** 「後で入力」・キャンセル・閉じる */
  onClose: () => void;
}

const range = (max: number): number[] => Array.from({ length: max }, (_, i) => i + 1);

const REVISION_LABEL = { up: '上方修正', down: '下方修正' } as const;
const REVISION_CLASS = { up: 'text-[#a8893c]', down: 'text-[#e60012]', '': 'text-slate-800' } as const;

const dateLabel = (date: string): string => {
  const [y, m, d] = date.split('-').map(Number);
  if (!y || !m || !d) return date;
  const dow = ['日', '月', '火', '水', '木', '金', '土'][new Date(y, m - 1, d).getDay()];
  return `${m}月${d}日（${dow}）`;
};

const DailyCommitModal: React.FC<DailyCommitModalProps> = ({ isOpen, mode, commit, date, onSubmit, onClose }) => {
  const [main, setMain] = useState('');
  const [sub, setSub] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) { setMain(''); setSub(''); setError(''); setSaving(false); }
  }, [isOpen, date]);

  if (!isOpen) return null;

  const handleSubmit = async () => {
    if (!main) { setError('主商材を選んでください。'); return; }
    setSaving(true);
    setError('');
    try {
      await onSubmit(Number(main), sub ? Number(sub) : null);
    } catch (err: any) {
      setError(err?.message ?? '保存に失敗しました。');
      setSaving(false);
    }
  };

  const selectClass = 'w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm text-lg font-bold text-slate-800 bg-white focus:ring-[#0193be] focus:border-[#0193be] transition';
  const isPrompt = mode === 'prompt';

  const valueRow = (label: string, current: number | null, first: number | null) => {
    const rev = commitRevision(first, current);
    if (current == null) {
      return (
        <div className="flex items-baseline justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
          <span className="text-sm font-medium text-slate-600">{label}</span>
          <span className="text-sm text-slate-400" data-commit-empty>未設定</span>
        </div>
      );
    }
    return (
      <div className="flex items-baseline justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
        <span className="text-sm font-medium text-slate-600">{label}</span>
        <span className="flex items-baseline gap-2">
          {rev && (
            <span className={`text-xs font-bold ${REVISION_CLASS[rev]}`} data-commit-revision={rev}>
              {REVISION_LABEL[rev]}（最初は {first} 件）
            </span>
          )}
          <span className={`text-2xl font-black tabular-nums ${REVISION_CLASS[rev]}`}>{current}</span>
          <span className="text-sm text-slate-500">件</span>
        </span>
      </div>
    );
  };

  return createPortal(
    <div
      className={`fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 animate-fade-in ${isPrompt ? 'z-[10000]' : 'z-[300]'}`}
      data-daily-commit-modal={mode}
      // 最初に出す画面は、外側を押しても閉じない(「後で入力」か保存で閉じる)
      onClick={isPrompt ? undefined : onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col animate-fade-in-up"
        role="dialog"
        aria-modal="true"
        aria-labelledby="daily-commit-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="p-5 border-b border-slate-200 flex justify-between items-center">
          <h2 id="daily-commit-title" className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <FlagIcon className="w-5 h-5 text-[#0193be]" />
            {commit ? '当日コミット' : '当日コミットを入力'}
            <span className="text-sm font-normal text-slate-500">{dateLabel(date)}</span>
          </h2>
          {!isPrompt && (
            <button onClick={onClose} className="text-slate-500 hover:text-slate-800 transition" aria-label="閉じる">
              <XMarkIcon className="w-6 h-6" />
            </button>
          )}
        </div>

        {commit ? (
          <div className="p-6 space-y-3">
            {valueRow('主商材（回線・水）', commit.main, commit.firstMain)}
            {valueRow('副商材（電気・ガス）', commit.sub, commit.firstSub)}
            <p className="text-xs text-slate-500">設定した当日コミットは、自分では変更できません。変更が必要な時は管理者に依頼してください。</p>
          </div>
        ) : (
          <div className="p-6 space-y-4">
            <p className="text-sm text-slate-600">今日のコミット（獲得する件数）を選んでください。</p>
            <div>
              <label htmlFor="daily-commit-main" className="block text-sm font-medium text-slate-700 mb-1">主商材（回線・水）</label>
              <select id="daily-commit-main" value={main} onChange={e => setMain(e.target.value)} className={selectClass}>
                <option value="">選択してください</option>
                {range(COMMIT_MAIN_MAX).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="daily-commit-sub" className="block text-sm font-medium text-slate-700 mb-1">副商材（電気・ガス）<span className="ml-2 text-xs font-normal text-slate-500">入れなくても保存できます</span></label>
              <select id="daily-commit-sub" value={sub} onChange={e => setSub(e.target.value)} className={selectClass}>
                <option value="">選択しない</option>
                {range(COMMIT_SUB_MAX).map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <p className="text-xs text-slate-500">保存した後は、自分では変更できません。</p>
            {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
          </div>
        )}

        <div className="p-4 bg-slate-100 border-t border-slate-200 flex justify-end items-center gap-3 rounded-b-xl">
          {commit ? (
            <button onClick={onClose} className="bg-[#0193be] text-white font-bold py-2 px-4 rounded-lg hover:bg-[#017a9a] transition">
              閉じる
            </button>
          ) : (
            <>
              <button
                onClick={onClose}
                disabled={saving}
                data-daily-commit-later
                className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-4 rounded-lg hover:bg-slate-50 transition disabled:opacity-50"
              >
                {isPrompt ? '後で入力' : 'キャンセル'}
              </button>
              <button
                onClick={handleSubmit}
                disabled={saving || !main}
                data-daily-commit-save
                className="bg-[#0193be] text-white font-bold py-2 px-4 rounded-lg hover:bg-[#017a9a] transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {saving ? '保存中…' : '保存'}
              </button>
            </>
          )}
        </div>
      </div>
      <style>{`
        @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
        .animate-fade-in { animation: fade-in 0.2s ease-out forwards; }
      `}</style>
    </div>,
    document.body
  );
};

export default DailyCommitModal;
