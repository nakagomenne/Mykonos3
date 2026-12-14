import React, { useState, useEffect } from 'react';
import { CallRequest, Rank, User } from '../types';
import { XMarkIcon, ClipboardDocumentIcon, CheckIcon, ArrowRightIcon, PencilIcon } from './icons';
import StatusBadge from './StatusBadge';
import { fetchCallHistory } from '../services/apiService';
import { NoteIcon } from './NoteIcons';
import { NoteLinkText } from './noteLinks';

interface CallDetailModalProps {
  calls?: CallRequest[] | null;
  duplicateCalls?: CallRequest[];
  /** 表示中の案件と同じ顧客IDを持つ他の案件（重複表示用） */
  selectedCallDuplicates?: CallRequest[];
  onClose: () => void;
  onJump?: (call: CallRequest) => void;
  onReactivate?: (call: CallRequest, newAssignee?: string) => void;
  isConfirmingDuplicate?: boolean;
  onConfirmDuplicate?: () => void;
  isPrecheckTheme?: boolean;
  showJumpButton?: boolean;
  isDeletedSearch?: boolean;
  users?: User[];
  /** 備考をノートに保存する(渡された場合のみボタンを表示) */
  onSaveToNote?: (call: CallRequest) => void;
}

const fieldLabels: Record<string, string> = {
    customerId: '顧客ID',
    requester: '依頼者',
    assignee: '担当者',
    listType: 'リスト種別',
    rank: 'ランク',
    dateTime: '架電予定日時',
    notes: '備考',
    status: 'ステータス',
    absenceCount: '留守回数',
};

const formatHistoryValue = (field: string, value: any) => {
    if (value === null || value === undefined || value === '') {
        return <span className="text-slate-400 italic">空</span>;
    }
    if (field === 'dateTime') {
        try {
            const [date, time] = String(value).split('T');
            const specialTimes = ['至急', 'このあとOK', '順次', '時設なし', '入電待ち'];
            if (time && specialTimes.includes(time)) {
                return `${date} ${time}`;
            }
            return String(value).replace('T', ' ');
        } catch {
            return String(value);
        }
    }
    return String(value);
};


const CallDetailModal: React.FC<CallDetailModalProps> = ({
  calls, duplicateCalls, selectedCallDuplicates, onClose, onJump, onReactivate,
  isConfirmingDuplicate, onConfirmDuplicate,
  isPrecheckTheme = false, showJumpButton = false, isDeletedSearch = false, users = [], onSaveToNote
}) => {
  const [isCopied, setIsCopied] = useState(false);
  const [detailedCall, setDetailedCall] = useState<CallRequest | null>(null);

  // 完了案件編集用のstate
  const [isEditing, setIsEditing] = useState(false);
  const [editAssignee, setEditAssignee] = useState('');

  useEffect(() => {
    if (calls && calls.length === 1) {
        setDetailedCall(calls[0]);
    } else {
        setDetailedCall(null);
    }
    setIsEditing(false);
  }, [calls]);

  // 開くたびに、データベースから編集履歴を取り直す
  // （初期ロード時は history を除外している。画面が持っている履歴は、空か一部だけのことがある）
  useEffect(() => {
    if (!detailedCall) return;
    let cancelled = false;
    fetchCallHistory(detailedCall.id).then(history => {
      if (!cancelled && history && history.length > 0) {
        setDetailedCall(prev => prev ? { ...prev, history } : prev);
      }
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [detailedCall?.id]);

  useEffect(() => {
    if (detailedCall) {
      setEditAssignee(detailedCall.assignee);
      setIsEditing(false);
    }
  }, [detailedCall]);

  const handleCopy = async (customerId: string) => {
    try {
      await navigator.clipboard.writeText(customerId);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy Customer ID: ', err);
      alert('コピーに失敗しました。');
    }
  };

  const formatDetailDateTime = (dateTime: string) => {
    const specialTimes = ['待機中', '至急', 'このあとOK', '順次', '時設なし', '入電待ち'];
    try {
        const parts = dateTime.split('T');
        const timePart = parts[1];
        if (parts.length === 2 && timePart && specialTimes.includes(timePart)) {
            return timePart;
        }
        return new Date(dateTime).toLocaleString('ja-JP');
    } catch (e) {
        return dateTime.replace('T', ' ');
    }
  };

  const mainColorClass = isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
  const mainColorClassLight = isPrecheckTheme ? 'text-[#118f82]/80' : 'text-[#0193be]/80';
  const mainBgClass = isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]';
  const mainHoverBgClass = isPrecheckTheme ? 'hover:bg-[#0e7268]' : 'hover:bg-[#017a9a]';

  if (!calls && !isConfirmingDuplicate) return null;

  const isCompletedCall = detailedCall?.status === '完了';

  const renderSingleCallDetails = (callToRender: CallRequest) => {
      const absenteeRanks: Rank[] = ['見込C留守', '見込B留守', '見込A留守', '見込S留守'];
      const showAbsenceCount = absenteeRanks.includes(callToRender.rank);

      return (
      <div className="bg-white p-5 rounded-lg border border-slate-200">
        {isDeletedSearch && (
          <div className="mb-3 px-3 py-2 bg-slate-100 border border-slate-300 rounded-md flex items-center gap-2 text-sm text-slate-500">
            <span className="text-lg">🗑️</span>
            <span>この案件は、完了済み(前の日までに完了)または削除済みです。参照のみ可能です。</span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-x-3 gap-y-3 sm:gap-4 text-sm">
            {/* 顧客ID */}
            <div className="col-span-2">
              <strong className={`${mainColorClassLight} block mb-1`}>顧客ID:</strong>
              <div className="flex items-center gap-2">
                <span className={`${mainColorClass} font-semibold bg-slate-100 px-2 py-1 rounded`}>{callToRender.customerId}</span>
                <button onClick={() => handleCopy(callToRender.customerId)} className={`p-1.5 ${mainColorClassLight} rounded-full hover:bg-slate-200 hover:${mainColorClass} transition`} title={isCopied ? "コピーしました！" : "顧客IDをコピー"}>
                  {isCopied ? (
                    <CheckIcon className="w-5 h-5 text-green-600" />
                  ) : (
                    <ClipboardDocumentIcon className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>
            {/* 担当者 */}
            <div>
              <strong className={`${mainColorClassLight} block`}>担当者:</strong>
              {isEditing && callToRender.status === '完了' ? (
                <select
                  value={editAssignee}
                  onChange={e => setEditAssignee(e.target.value)}
                  className={`mt-1 w-full border border-slate-300 rounded px-2 py-1 text-sm ${mainColorClass} focus:outline-none focus:ring-2 focus:ring-[#0193be]/30`}
                >
                  {users.map(u => (
                    <option key={u.name} value={u.name}>{u.name}</option>
                  ))}
                </select>
              ) : (
                <span className={mainColorClass}>{callToRender.assignee}</span>
              )}
            </div>
            {/* 架電予定日時 */}
            <div><strong className={`${mainColorClassLight} block`}>架電予定日時:</strong> <span className={mainColorClass}>{formatDetailDateTime(callToRender.dateTime)}</span></div>
            {/* ランク */}
            <div><strong className={`${mainColorClassLight} block`}>ランク:</strong> <span className={mainColorClass}>{callToRender.rank}</span></div>
            {showAbsenceCount && callToRender.absenceCount != null && (
                <div><strong className={`${mainColorClassLight} block`}>留守回数:</strong> <span className={mainColorClass}>{callToRender.absenceCount}回</span></div>
            )}
            {/* リスト種別 */}
            <div><strong className={`${mainColorClassLight} block`}>リスト種別:</strong> <span className={mainColorClass}>{callToRender.listType}</span></div>
            {/* 申込番号(入っているときだけ) */}
            {(callToRender.applicationNumber ?? '').trim() !== '' && (
                <div data-call-detail-app><strong className={`${mainColorClassLight} block`}>申込番号:</strong> <span className={mainColorClass}>{callToRender.applicationNumber}</span></div>
            )}
            {/* 依頼者・作成日時 */}
            {!isConfirmingDuplicate && (
              <>
                <div><strong className={`${mainColorClassLight} block`}>依頼者:</strong> <span className={mainColorClass}>{callToRender.requester}</span></div>
                {callToRender.createdAt && (
                    <div><strong className={`${mainColorClassLight} block`}>作成日時:</strong> <span className={mainColorClass}>{new Date(callToRender.createdAt).toLocaleString('ja-JP')}</span></div>
                )}
              </>
            )}
            {/* 完了ステータス */}
            <div><strong className={`${mainColorClassLight} block`}>ステータス:</strong> <StatusBadge status={callToRender.status} /></div>
            {/* 備考 */}
            {callToRender.notes && (
              <div className="col-span-2">
                <div className="flex items-center justify-between gap-2">
                  <strong className={`${mainColorClassLight} block`}>備考:</strong>
                  {onSaveToNote && !isConfirmingDuplicate && (
                    <button
                      type="button"
                      onClick={() => onSaveToNote(callToRender)}
                      className="text-xs font-semibold px-2.5 py-1 rounded-md border border-[#0193be] text-[#0193be] hover:bg-[#0193be] hover:text-white transition"
                      title="この備考をノートに保存します"
                    ><NoteIcon name="book" /> ノートに保存</button>
                  )}
                </div>
                <p className={`${mainColorClass} whitespace-pre-wrap`}><NoteLinkText text={callToRender.notes} /></p>
              </div>
            )}
        </div>
      </div>
      );
  };

  const getTitle = () => {
    if (isConfirmingDuplicate) return '重複の確認';
    if (calls && calls.length > 1 && !detailedCall) return '検索結果';
    return '依頼詳細';
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50 transition-opacity duration-300" onClick={onClose}>
      <div className="bg-slate-50 rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col transform transition-all duration-300 scale-95 animate-fade-in-up" onClick={e => e.stopPropagation()}>
        <div className="p-4 sm:p-6 border-b border-slate-200 flex justify-between items-center">
          <h2 className={`text-2xl font-bold ${mainColorClass}`}>{getTitle()}</h2>
          <button onClick={onClose} className={`${mainColorClassLight} hover:${mainColorClass} transition`}>
            <XMarkIcon className="w-7 h-7" />
          </button>
        </div>
        
        <div className="p-3 sm:p-6 overflow-y-auto">
          {detailedCall ? (
            <>
              {renderSingleCallDetails(detailedCall)}

              {/* 重複案件セクション：同じ顧客IDの他の案件 */}
              {selectedCallDuplicates && selectedCallDuplicates.length > 0 && (
                <div className="mt-6 pt-4 border-t border-amber-200">
                  <h3 className="text-base font-semibold text-amber-700 mb-2 flex items-center gap-1.5">
                    <span className="inline-block w-2 h-2 rounded-full bg-amber-400"></span>
                    重複案件 ({selectedCallDuplicates.length}件)
                  </h3>
                  <div className="space-y-2">
                    {selectedCallDuplicates.map(dup => (
                      <div key={dup.id} className="bg-amber-50 border border-amber-200 rounded-md p-3 text-sm grid grid-cols-2 gap-x-4 gap-y-1.5">
                        <div>
                          <strong className="text-amber-600/80 block text-xs">担当者</strong>
                          <span className="text-amber-800 font-medium">{dup.assignee}</span>
                        </div>
                        <div>
                          <strong className="text-amber-600/80 block text-xs">ランク</strong>
                          <span className="text-amber-800 font-medium">{dup.rank}</span>
                        </div>
                        <div className="col-span-2">
                          <strong className="text-amber-600/80 block text-xs">架電予定日時</strong>
                          <span className="text-amber-800 font-medium">{formatDetailDateTime(dup.dateTime)}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {detailedCall.history && detailedCall.history.length > 0 && (
                <div className="mt-6 pt-4 border-t border-slate-200">
                  <h3 className={`text-lg font-semibold ${mainColorClass} mb-3`}>編集履歴</h3>
                  <ul className="space-y-4 max-h-64 overflow-y-auto pr-2">
                    {detailedCall.history.map((entry, index) => (
                      <li key={index} className="text-sm p-3 bg-slate-100 rounded-md border border-slate-200">
                        <div className="flex justify-between items-baseline mb-2">
                          <strong className="text-slate-700">{entry.editor}</strong>
                          <time className="text-xs text-slate-500">{new Date(entry.timestamp).toLocaleString('ja-JP')}</time>
                        </div>
                        <ul className="space-y-1.5 pl-4 border-l-2 border-slate-300 ml-1">
                          {entry.changes.map((change, cIndex) => (
                            <li key={cIndex} className="text-xs">
                              <strong className="font-medium text-slate-600 block">{fieldLabels[change.field] || change.field} を変更</strong>
                              <div className="flex items-center gap-1.5 text-slate-500 mt-0.5">
                                  <span className="text-red-500 line-through">{formatHistoryValue(change.field, change.oldValue)}</span>
                                  <ArrowRightIcon className="w-3 h-3 text-slate-400 flex-shrink-0" />
                                  <span className="text-green-600 font-medium">{formatHistoryValue(change.field, change.newValue)}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : isConfirmingDuplicate ? (
            <>
              {duplicateCalls && duplicateCalls.length > 1 ? (
                <div className="bg-white p-5 rounded-lg border border-slate-200">
                    <div className="flex justify-between items-baseline mb-2">
                        <strong className={`${mainColorClassLight} block`}>既存の依頼一覧:</strong>
                        <span className="text-sm text-slate-500">{duplicateCalls.length}件の重複</span>
                    </div>
                    <div className="space-y-3 max-h-64 overflow-y-auto pr-2 border-l-4 border-slate-200 pl-4">
                        {duplicateCalls.map((dupCall) => (
                            <div key={dupCall.id} className="p-3 bg-slate-50 rounded-md text-sm border border-slate-200">
                                <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                                    <strong className={`text-right ${mainColorClassLight}`}>顧客ID:</strong>
                                    <span className={`${mainColorClass} font-semibold`}>{dupCall.customerId}</span>
                                    <strong className={`text-right ${mainColorClassLight}`}>担当者:</strong>
                                    <span className={mainColorClass}>{dupCall.assignee}</span>
                                    {dupCall.notes && (
                                        <>
                                            <strong className={`text-right ${mainColorClassLight} self-start pt-1`}>備考:</strong>
                                            <p className={`${mainColorClass} whitespace-pre-wrap bg-white p-1.5 rounded text-xs border`}><NoteLinkText text={dupCall.notes} /></p>
                                        </>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
              ) : (
                duplicateCalls && duplicateCalls[0] && renderSingleCallDetails(duplicateCalls[0])
              )}
            </>
          ) : calls && calls.length > 1 ? (
            <div className="bg-white p-5 rounded-lg border border-slate-200">
                {isDeletedSearch && (
                  <div className="mb-3 px-3 py-2 bg-slate-100 border border-slate-300 rounded-md flex items-center gap-2 text-sm text-slate-500">
                    <span className="text-lg">🗑️</span>
                    <span>これらは、完了済み(前の日までに完了)または削除済みの案件です。参照のみ可能です。</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline mb-3">
                    <strong className={`${mainColorClassLight} block`}>検索結果:</strong>
                    <span className="text-sm text-slate-500">{calls.length}件の案件</span>
                </div>
                <ul className="space-y-3 max-h-96 overflow-y-auto pr-2">
                    {calls.map((callItem) => (
                        <li key={callItem.id}>
                            <button
                                onClick={() => setDetailedCall(callItem)}
                                className="w-full text-left p-3 bg-slate-50 rounded-md text-sm border border-slate-200 hover:bg-slate-100 hover:border-slate-300 transition focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[#0193be]"
                            >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 flex-1">
                                      <strong className={`text-right ${mainColorClassLight}`}>顧客ID:</strong>
                                      <span className={`${mainColorClass} font-semibold`}>{callItem.customerId}</span>
                                      <strong className={`text-right ${mainColorClassLight}`}>担当者:</strong>
                                      <span className={mainColorClass}>{callItem.assignee}</span>
                                      <strong className={`text-right ${mainColorClassLight}`}>ランク:</strong>
                                      <span className={mainColorClass}>{callItem.rank}</span>
                                  </div>
                                  {/* ステータスバッジ */}
                                  <span className={`flex-shrink-0 text-xs font-medium px-2 py-0.5 rounded-full mt-0.5 ${
                                    callItem.status === '完了'
                                      ? 'bg-green-100 text-green-700'
                                      : 'bg-blue-100 text-[#0193be]'
                                  }`}>
                                    {callItem.status}
                                  </span>
                                </div>
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
          ) : null }
        </div>
        
        <div className="p-4 bg-slate-100 border-t border-slate-200 flex justify-end items-center gap-3">
            {isConfirmingDuplicate ? (
                <div className="w-full">
                    <div className="p-3 mb-3 bg-yellow-100 border border-yellow-300 text-yellow-800 rounded-md text-sm">
                        <p><strong className="font-bold">警告:</strong> この顧客IDは既に登録されています。</p>
                        <p className="mt-1">重複して新しい依頼を作成しますか？</p>
                    </div>
                    <div className="flex justify-end gap-3">
                        <button onClick={onClose} className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-5 rounded-lg hover:bg-slate-50 transition">
                            キャンセル
                        </button>
                        <button onClick={onConfirmDuplicate} className="bg-red-600 text-white font-bold py-2 px-5 rounded-lg hover:bg-red-700 transition">
                            作成する
                        </button>
                    </div>
                </div>
            ) : (
                <div className="w-full flex justify-between items-center">
                    <div>
                        {calls && calls.length > 1 && detailedCall && (
                            <button
                                onClick={() => { setDetailedCall(null); setIsEditing(false); }}
                                className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-5 rounded-lg hover:bg-slate-50 transition"
                            >
                                戻る
                            </button>
                        )}
                    </div>
                    <div className="flex items-center gap-3">
                        {/* 完了案件：編集ボタン or 追客中に戻すボタン */}
                        {showJumpButton && detailedCall && isCompletedCall && onReactivate && (
                          <>
                            {isEditing ? (
                              <>
                                <button
                                  onClick={() => setIsEditing(false)}
                                  className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-4 rounded-lg hover:bg-slate-50 transition text-sm"
                                >
                                  キャンセル
                                </button>
                                <button
                                  onClick={() => {
                                    onReactivate(detailedCall, editAssignee !== detailedCall.assignee ? editAssignee : undefined);
                                    onClose();
                                  }}
                                  className="flex items-center gap-2 bg-blue-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-blue-700 transition text-sm"
                                >
                                  <CheckIcon className="w-4 h-4" />
                                  追客中に戻す
                                </button>
                              </>
                            ) : (
                              <button
                                onClick={() => setIsEditing(true)}
                                className="flex items-center gap-2 bg-slate-600 text-white font-bold py-2 px-4 rounded-lg hover:bg-slate-700 transition text-sm"
                              >
                                <PencilIcon className="w-4 h-4" />
                                編集
                              </button>
                            )}
                          </>
                        )}
                        {/* 追客中案件：ジャンプボタン */}
                        {onJump && detailedCall && showJumpButton && !isCompletedCall && (
                            <button
                                onClick={() => onJump(detailedCall)}
                                className="flex items-center justify-center gap-2 bg-slate-600 text-white font-bold py-2 px-5 rounded-lg hover:bg-slate-700 transition"
                            >
                                <ArrowRightIcon className="w-5 h-5" />
                                ジャンプ
                            </button>
                        )}
                        <button onClick={onClose} className={`${mainBgClass} text-white font-bold py-2 px-5 rounded-lg ${mainHoverBgClass} transition`}>
                            閉じる
                        </button>
                    </div>
                </div>
            )}
        </div>
      </div>
       <style>{`
        @keyframes fade-in-up {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-fade-in-up {
          animation: fade-in-up 0.3s ease-out forwards;
        }
      `}</style>
    </div>
  );
};

export default CallDetailModal;
