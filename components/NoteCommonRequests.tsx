import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Note, NoteFolder } from '../types';
import { NoteCommonRequest, COMMON_REQUEST_KIND_LABELS } from '../services/notesService';
import NoteEditor from './NoteEditor';
import { highlightNoteChanges, NOTE_DIFF_COLOR } from './noteDiff';
import { NoteIcon } from './NoteIcons';
import { XMarkIcon } from './icons';

interface NoteCommonRequestsProps {
  /** 管理者か(管理者は、全員の確認待ちの申請を見て 反映・修正・却下 を選ぶ。ほかの人は、自分の申請とその結果を見る) */
  isAdmin: boolean;
  /** 並べる申請(管理者: 確認待ち / ほかの人: 自分の申請) */
  requests: NoteCommonRequest[];
  folders: NoteFolder[];
  notes: Note[];
  isDarkMode?: boolean;
  onApprove: (req: NoteCommonRequest, edited?: { title: string; body: string }) => Promise<void>;
  onReject: (req: NoteCommonRequest, reason: string) => Promise<void>;
  onWithdraw: (req: NoteCommonRequest) => Promise<void>;
  onFinish: (req: NoteCommonRequest) => Promise<void>;
  /** 却下された内容を、自分のノートとして残す */
  onKeep: (req: NoteCommonRequest) => Promise<void>;
  onUploadImage?: (file: File) => Promise<string>;
  onUploadFile?: (file: File) => Promise<{ url: string; name: string; kind?: 'audio' | 'file' }>;
  onClose: () => void;
}

const fmt = (iso: string) => {
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const STATUS_LABELS = { pending: '確認待ち', approved: '反映されました', rejected: '却下されました' } as const;

/** 共有フォルダへの申請の一覧と、その確認(管理者は 反映・修正・却下、申請した人は 結果の確認) */
const NoteCommonRequests: React.FC<NoteCommonRequestsProps> = ({
  isAdmin, requests, folders, notes, isDarkMode = false,
  onApprove, onReject, onWithdraw, onFinish, onKeep, onUploadImage, onUploadFile, onClose,
}) => {
  const d = isDarkMode;
  const [selectedId, setSelectedId] = useState<string | null>(requests[0]?.id ?? null);
  /** view = 見ている / edit = 直してから反映する / reject = 却下の理由を書いている */
  const [mode, setMode] = useState<'view' | 'edit' | 'reject'>('view');
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [reason, setReason] = useState('');
  const [showDiff, setShowDiff] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = requests.find(r => r.id === selectedId) ?? null;
  // 見ていた申請が一覧から無くなったら(対応が済んだ・取り下げられた)、次の申請に移る
  useEffect(() => {
    if (!selected) { setSelectedId(requests[0]?.id ?? null); setMode('view'); }
  }, [selected, requests]);

  const folderPath = (id: string | null): string => {
    const names: string[] = [];
    let cur = id ? folders.find(f => f.id === id) : undefined;
    for (let i = 0; cur && i < 10; i += 1) { names.unshift(cur.name); cur = cur.parentId ? folders.find(f => f.id === cur!.parentId) : undefined; }
    return names.length > 0 ? names.join(' / ') : '(見つからないフォルダ)';
  };
  /** 「直す」申請の、今のノート(見比べる相手) */
  const target = selected?.kind === 'edit' && selected.noteId ? notes.find(n => n.id === selected.noteId) ?? null : null;
  const placeOf = (r: NoteCommonRequest) => (r.kind === 'edit'
    ? (() => { const n = r.noteId ? notes.find(x => x.id === r.noteId) : undefined; return n ? folderPath(n.folderId) : '共有フォルダ'; })()
    : folderPath(r.folderId));
  const diff = useMemo(
    () => (selected && target && showDiff && mode === 'view' ? highlightNoteChanges(target.body, selected.body) : null),
    [selected, target, showDiff, mode]);
  const titleChanged = !!selected && !!target && selected.title !== target.title;

  const border = d ? 'border-slate-700' : 'border-slate-200';
  const muted = d ? 'text-slate-400' : 'text-slate-500';
  const hoverRow = d ? 'hover:bg-slate-700/60' : 'hover:bg-slate-100';
  const btn = `px-4 py-2 rounded-md text-sm border ${border} ${hoverRow} disabled:opacity-50`;

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await fn(); setMode('view'); setReason(''); } catch (e: any) { setError(e?.message ?? '操作に失敗しました'); } finally { setBusy(false); }
  };
  const pick = (id: string) => { if (busy) return; setSelectedId(id); setMode('view'); setReason(''); setError(null); };
  const startEdit = () => { if (!selected) return; setEditTitle(selected.title); setEditBody(selected.body); setMode('edit'); };

  const chip = (r: NoteCommonRequest) => {
    const cls = r.status === 'pending' ? (d ? 'bg-slate-700 text-slate-200' : 'bg-slate-200 text-slate-700')
      : r.status === 'approved' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-700';
    return <span data-request-status={r.status} className={`inline-block px-1.5 py-0.5 rounded text-[11px] font-bold ${cls}`}>{STATUS_LABELS[r.status]}</span>;
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/60 flex items-center justify-center p-4 z-[90]" onClick={() => { if (!busy && mode === 'view') onClose(); }}>
      <div
        data-common-requests
        className={`${d ? 'bg-[#1a2234] text-slate-200' : 'bg-white text-slate-700'} rounded-xl shadow-2xl w-full max-w-4xl h-[85vh] flex flex-col`}
        onClick={e => e.stopPropagation()}
      >
        <div className={`p-4 border-b ${border} flex items-center justify-between gap-2`}>
          <h2 className="text-lg font-bold truncate">
            <NoteIcon name="inbox" /> 共有フォルダへの申請
            <span className={`ml-2 text-sm font-normal ${muted}`}>{isAdmin ? `確認待ち ${requests.length}件` : '自分の申請'}</span>
          </h2>
          <button onClick={onClose} aria-label="閉じる" disabled={busy}><XMarkIcon className="w-6 h-6" /></button>
        </div>

        {error && (
          <div data-request-error className="px-4 py-2 text-sm bg-red-50 text-red-700 border-b border-red-200"><NoteIcon name="warning" /> {error}</div>
        )}

        <div className="flex-1 flex flex-col md:flex-row min-h-0">
          {/* 申請の一覧 */}
          <div className={`md:w-64 flex-shrink-0 max-h-40 md:max-h-none overflow-y-auto border-b md:border-b-0 md:border-r ${border}`}>
            {requests.length === 0 ? (
              <div data-request-empty className={`p-4 text-sm leading-relaxed ${muted}`}>
                {isAdmin
                  ? '確認待ちの申請はありません。管理者以外の人が、共有フォルダにノートを作る・入れる・直すと、ここに届きます。'
                  : '申請はありません。共有フォルダにノートを作る・入れる・直すと、管理者の確認を待つあいだ、ここに並びます。'}
              </div>
            ) : requests.map(r => (
              <button
                key={r.id}
                data-request-row={r.id}
                onClick={() => pick(r.id)}
                className={`w-full text-left px-3 py-2 border-b ${border} text-sm transition ${r.id === selectedId ? (d ? 'bg-[#0193be]/25' : 'bg-[#0193be]/10 font-semibold') : hoverRow}`}
              >
                <div className="truncate">{r.title || '(無題)'}</div>
                <div className={`text-xs ${muted} truncate`}>{COMMON_REQUEST_KIND_LABELS[r.kind]} ・ {isAdmin ? `${r.requester} さん ・ ` : ''}{fmt(r.createdAt)}</div>
                {!isAdmin && <div className="mt-0.5">{chip(r)}</div>}
              </button>
            ))}
          </div>

          {/* 選んだ申請の内容 */}
          <div className="flex-1 min-w-0 min-h-0 overflow-y-auto p-4 space-y-3">
            {selected ? (
              <>
                <div data-request-summary className={`text-xs leading-relaxed ${muted}`}>
                  <b className={d ? 'text-slate-200' : 'text-slate-700'}>{COMMON_REQUEST_KIND_LABELS[selected.kind]}</b>
                  {' ・ '}{selected.requester} さんが {fmt(selected.createdAt)} に申請
                  <div>
                    {selected.kind === 'new' && <>「{placeOf(selected)}」に、新しいノートとして入ります。</>}
                    {selected.kind === 'add' && <>{selected.requester} さんのノートが、「{placeOf(selected)}」に入ります(全員が見られるようになります)。</>}
                    {selected.kind === 'edit' && <>「{placeOf(selected)}」のノートが、この内容に書き換わります(今の内容は履歴に残ります)。</>}
                  </div>
                </div>

                {!isAdmin && (
                  <div data-request-result className={`rounded-lg border ${border} px-3 py-2 text-sm leading-relaxed`}>
                    {chip(selected)}
                    {selected.status === 'pending' && <span className="ml-2">管理者が確認すると、共有フォルダに反映されます。</span>}
                    {selected.status === 'approved' && <span className="ml-2">{selected.reviewer} さんが反映しました。{selected.modified ? '内容は、管理者が直してから反映されています。' : ''}</span>}
                    {selected.status === 'rejected' && (
                      <>
                        <span className="ml-2">{selected.reviewer} さんが却下しました。</span>
                        <div data-request-reason className="mt-1 whitespace-pre-wrap"><b>理由:</b> {selected.reviewNote || '(書かれていません)'}</div>
                      </>
                    )}
                  </div>
                )}

                {mode === 'edit' ? (
                  <>
                    <div className={`text-xs ${muted}`}>直した内容で、共有フォルダに反映します。申請した人には「管理者が直してから反映した」と伝わります。</div>
                    <input
                      data-request-edit-title
                      value={editTitle}
                      onChange={e => setEditTitle(e.target.value)}
                      placeholder="タイトル"
                      className={`w-full rounded-lg border px-3 py-2 text-xl font-bold outline-none focus:border-[#0193be] ${d ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'}`}
                    />
                    <div className={`rounded-lg border ${border} ${d ? 'bg-[#141b2b]' : 'bg-white'} p-3 min-h-[12rem]`}>
                      <NoteEditor
                        key={`edit:${selected.id}`}
                        value={editBody}
                        onChange={setEditBody}
                        onUploadImage={onUploadImage}
                        onUploadFile={onUploadFile}
                        editable
                        isDarkMode={d}
                        placeholder="本文"
                        onError={setError}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    {selected.kind === 'edit' && (
                      <div data-note-diff-info className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs ${muted}`}>
                        {!target ? (
                          <span>もとのノートが見つからないため、今の内容と見比べられません(削除されたかもしれません)</span>
                        ) : (
                          <>
                            <label className="inline-flex items-center gap-1 cursor-pointer">
                              <input type="checkbox" checked={showDiff} onChange={e => setShowDiff(e.target.checked)} className="w-3.5 h-3.5 accent-[#0193be]" />
                              今のノートから変わるところに色をつける
                            </label>
                            {showDiff && (diff && (diff.added > 0 || diff.removed > 0 || diff.codeChanged || titleChanged) ? (
                              <span>
                                <span className="px-1 rounded-sm" style={{ backgroundColor: NOTE_DIFF_COLOR, color: '#1e293b' }}>この色</span>
                                {' '}= 追加・変更される文字({diff.added}文字){diff.removed > 0 ? ` / 削除される文字: ${diff.removed}文字` : ''}{diff.codeChanged ? ' / コードの枠の中にも変更があります(色はつきません)' : ''}
                              </span>
                            ) : (
                              <span>今のノートから、文字の変更はありません(書式・画像・添付だけの変更かもしれません)</span>
                            ))}
                          </>
                        )}
                      </div>
                    )}
                    <div className={`rounded-lg border ${border} ${d ? 'bg-[#141b2b]' : 'bg-slate-50'} px-3 py-2 text-xl font-bold`}>
                      <span data-request-title style={showDiff && titleChanged ? { backgroundColor: NOTE_DIFF_COLOR, color: '#1e293b' } : undefined} className={showDiff && titleChanged ? 'px-1 rounded-sm' : ''}>{selected.title || '(無題)'}</span>
                      {showDiff && titleChanged && target && (
                        <div className={`mt-1 text-xs font-normal ${muted}`}>今のタイトル: {target.title || '(無題)'}</div>
                      )}
                    </div>
                    <div data-request-body className={`rounded-lg border ${border} ${d ? 'bg-[#141b2b]' : 'bg-slate-50'} p-4 min-h-[8rem]`}>
                      {selected.body
                        ? <NoteEditor key={`${selected.id}:${diff ? 'd' : 'p'}`} value={diff ? diff.html : selected.body} editable={false} isDarkMode={d} />
                        : <div className={`text-sm ${muted}`}>(本文なし)</div>}
                    </div>
                  </>
                )}

                {mode === 'reject' && (
                  <div className="space-y-1">
                    <div className="text-sm font-bold">却下の理由(申請した人に見えます)</div>
                    <textarea
                      data-request-reason-input
                      value={reason}
                      onChange={e => setReason(e.target.value)}
                      rows={3}
                      maxLength={500}
                      placeholder="例: 同じ内容のノートが「手順書」にあります。そちらを直す申請をお願いします"
                      className={`w-full rounded-lg border px-3 py-2 text-sm outline-none focus:border-[#0193be] ${d ? 'bg-slate-800 border-slate-600' : 'bg-white border-slate-300'}`}
                    />
                  </div>
                )}
              </>
            ) : requests.length > 0 ? (
              <div className={`text-sm ${muted}`}>左の一覧から、申請を選んでください。</div>
            ) : null}
          </div>
        </div>

        <div className={`p-3 border-t ${border} flex flex-wrap items-center justify-end gap-2`}>
          {!selected ? (
            <button onClick={onClose} className={btn}>閉じる</button>
          ) : isAdmin ? (
            mode === 'edit' ? (
              <>
                <button onClick={() => setMode('view')} disabled={busy} className={btn}>やめる</button>
                <button data-request-approve-edited onClick={() => act(() => onApprove(selected, { title: editTitle, body: editBody }))} disabled={busy || (!editTitle.trim() && !editBody)} className="px-5 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50">{busy ? '反映しています…' : '直した内容で反映'}</button>
              </>
            ) : mode === 'reject' ? (
              <>
                <button onClick={() => setMode('view')} disabled={busy} className={btn}>やめる</button>
                <button data-request-reject-ok onClick={() => act(() => onReject(selected, reason.trim()))} disabled={busy || !reason.trim()} title={reason.trim() ? undefined : '理由を書いてください'} className="px-5 py-2 rounded-md text-sm font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50">{busy ? '却下しています…' : '却下する'}</button>
              </>
            ) : (
              <>
                <span className={`flex-1 min-w-[160px] text-xs ${muted}`}>反映すると、すぐに全員の共有フォルダに出ます。</span>
                <button data-request-reject onClick={() => setMode('reject')} disabled={busy} className={`${btn} text-red-600`}>却下</button>
                <button data-request-edit onClick={startEdit} disabled={busy} className={btn}>修正</button>
                <button data-request-approve onClick={() => act(() => onApprove(selected))} disabled={busy} className="px-5 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50">{busy ? '反映しています…' : '反映'}</button>
              </>
            )
          ) : selected.status === 'pending' ? (
            <>
              <span className={`flex-1 min-w-[160px] text-xs ${muted}`}>取り下げると、この申請は消えます{selected.kind === 'add' ? '(ノートは、自分の手元にそのまま残ります)' : ''}。</span>
              {selected.kind !== 'add' && <button data-request-keep onClick={() => act(() => onKeep(selected))} disabled={busy} className={btn}>取り下げて、マイノートに保存</button>}
              <button data-request-withdraw onClick={() => act(() => onWithdraw(selected))} disabled={busy} className={`${btn} text-red-600`}>取り下げる</button>
            </>
          ) : selected.status === 'rejected' ? (
            <>
              <span className={`flex-1 min-w-[160px] text-xs ${muted}`}>{selected.kind === 'add' ? 'ノートは、自分の手元にそのまま残っています。' : '書いた内容は、マイノートに残せます。'}</span>
              {selected.kind !== 'add' && <button data-request-keep onClick={() => act(() => onKeep(selected))} disabled={busy} className={btn}>マイノートに保存して片づける</button>}
              <button data-request-finish onClick={() => act(() => onFinish(selected))} disabled={busy} className={btn}>片づける</button>
            </>
          ) : (
            <button data-request-finish onClick={() => act(() => onFinish(selected))} disabled={busy} className="px-5 py-2 rounded-md text-sm font-bold text-white bg-[#0193be] hover:bg-[#017a9c] disabled:opacity-50">確認した(片づける)</button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default NoteCommonRequests;
