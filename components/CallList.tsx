import React, { useState, useEffect, useRef } from 'react';
import { CallRequest, User } from '../types';
import CallListItem from './CallListItem';
import { CalendarIcon } from './icons';
import { PRECHECKER_ASSIGNEE_NAME, ELEC_ASSIGNEE_NAME, ELEC_TRACKING_RANKS, LINE_HONKAKU_RANKS } from '../constants';

interface CallListProps {
  calls: CallRequest[];
  selectedMember: string | undefined;
  /** opts.onApplied: 保存に進んだときに呼ばれる(確認で「戻って直す」を選んだときは呼ばれない) */
  onUpdateCall: (id: string, updatedData: Partial<Omit<CallRequest, 'id'>>, opts?: { onApplied?: () => void }) => void;
  onCreateCall?: (data: Partial<Omit<CallRequest, 'id'>>) => void;
  onSelectCall: (call: CallRequest) => void;
  highlightedCallId: string | null;
  recentlyUpdatedCallId?: string | null;
  recentlyAddedCallId?: string | null;
  /** mine / precheck / elec タブで未確認の新着案件IDセット */
  newCallIds?: Set<string>;
  members: string[];
  users: User[];
  isPrecheckTheme?: boolean;
  isElecTheme?: boolean;
  currentUser: User;
  normalDuplicateIds: Set<string>;
  precheckDuplicateIds: Set<string>;
  isDarkMode?: boolean;
  /** 回線前確・電気契確タブ横断で対応者の重複チェックを行うための全案件一覧（任意） */
  allCallsForPrecheckerCheck?: CallRequest[];
}

const CallList: React.FC<CallListProps> = ({
  calls,
  selectedMember = '全体',
  onUpdateCall,
  onCreateCall,
  onSelectCall,
  highlightedCallId,
  recentlyUpdatedCallId = null,
  recentlyAddedCallId = null,
  newCallIds,
  members,
  users,
  isPrecheckTheme = false,
  isElecTheme = false,
  currentUser,
  normalDuplicateIds,
  precheckDuplicateIds,
  isDarkMode = false,
  allCallsForPrecheckerCheck,
}) => {
  const [hideCompleted, setHideCompleted] = useState(true);
  // 最初の状態: 電気契確は「追跡」と「完了」を隠す。回線前確は「本確」と「完了」を隠す
  const [hideTracking, setHideTracking] = useState(true);
  const [hideWaiting, setHideWaiting] = useState(false);
  /** 回線前確タブで、「本確」(SB光本確・AIR本確)の案件を隠すか */
  const [hideHonkaku, setHideHonkaku] = useState(true);
  /** 回線前確タブか(電気契確タブは含めない) */
  const isLinePrecheckTab = isPrecheckTheme && !isElecTheme;

  // 検索からのジャンプ先が「〜非表示」で隠れているときは、その切り替えを自動で「表示」にする。
  // 1回のジャンプにつき1回だけ(その後に自分で隠し直しても、勝手に戻さない)
  const revealedForJumpRef = useRef<string | null>(null);
  useEffect(() => {
    if (!highlightedCallId) { revealedForJumpRef.current = null; return; }
    if (revealedForJumpRef.current === highlightedCallId) return;
    const target = calls.find(c => c.id === highlightedCallId);
    if (!target) return;
    revealedForJumpRef.current = highlightedCallId;
    if (target.status === '完了') setHideCompleted(false);
    if (isElecTheme && ELEC_TRACKING_RANKS.includes(target.rank as any)) setHideTracking(false);
    if (isElecTheme && target.dateTime.split('T')[1] === '待機中') setHideWaiting(false);
    if (isLinePrecheckTab && LINE_HONKAKU_RANKS.includes(target.rank)) setHideHonkaku(false);
  }, [highlightedCallId, calls, isElecTheme, isLinePrecheckTab]);

  const mainColor = isElecTheme ? '#2d5a9e' : isPrecheckTheme ? '#118f82' : '#0193be';
  const mainColorClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
  const mainColorClass60 = isElecTheme ? 'text-[#2d5a9e]/60' : isPrecheckTheme ? 'text-[#118f82]/60' : 'text-[#0193be]/60';
  const mainColorClass80 = isElecTheme ? 'text-[#2d5a9e]/80' : isPrecheckTheme ? 'text-[#118f82]/80' : 'text-[#0193be]/80';
  const focusRingClass = isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]';
  const activeBgClass = isElecTheme ? 'bg-[#2d5a9e]' : isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]';

  // 電気契確タブの追跡案件フィルタリング
  const filteredByTracking = isElecTheme && hideTracking
    ? calls.filter(c => !ELEC_TRACKING_RANKS.includes(c.rank as any))
    : calls;

  // 電気契確タブの「待機中」案件フィルタリング（日時の時刻部分が「待機中」のもの）
  const filteredByWaiting = isElecTheme && hideWaiting
    ? filteredByTracking.filter(c => c.dateTime.split('T')[1] !== '待機中')
    : filteredByTracking;

  // 回線前確タブの「本確」案件フィルタリング（ランクが SB光本確・AIR本確 のもの）
  const filteredByHonkaku = isLinePrecheckTab && hideHonkaku
    ? filteredByWaiting.filter(c => !LINE_HONKAKU_RANKS.includes(c.rank))
    : filteredByWaiting;

  const headerBg = isElecTheme
    ? isDarkMode
      ? 'bg-[#162d5a]/20 border-[#2d5a9e]/30'
      : 'bg-gradient-to-r from-[#2d5a9e]/10 to-[#1e4080]/5 border-[#2d5a9e]/20'
    : isPrecheckTheme
    ? isDarkMode
      ? 'bg-[#0d7a6f]/20 border-[#118f82]/30'
      : 'bg-gradient-to-r from-[#0d7a6f]/10 to-[#118f82]/5 border-[#118f82]/20'
    : isDarkMode
    ? 'bg-[#0193be]/15 border-[#0193be]/25'
    : 'bg-gradient-to-r from-[#0193be]/10 to-[#0277a8]/5 border-[#0193be]/20';

  /**
   * 「〜非表示」のトグル。いつも同じ場所に出す(案件の有無で出たり消えたりすると、位置が変わって分かりにくいため)。
   * 対象の案件が1件も無いときは、グレーにして押せなくする
   */
  const renderToggle = (key: string, label: string, target: string, isOn: boolean, onToggle: () => void, hasTarget: boolean, onBg: string) => (
    <label
      data-hide-toggle={key}
      className={`flex items-center gap-1.5 select-none ${hasTarget ? 'cursor-pointer' : 'cursor-not-allowed opacity-40'}`}
      title={hasTarget ? (isOn ? `${target}を表示` : `${target}を非表示`) : `${target}はありません`}
    >
      <button
        {...(key === 'honkaku' ? { 'data-hide-honkaku': true } : {})}
        onClick={onToggle}
        disabled={!hasTarget}
        aria-pressed={isOn}
        className={`relative inline-flex h-4 w-7 flex-shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-offset-1 ${hasTarget ? 'cursor-pointer' : 'cursor-not-allowed'} ${focusRingClass} ${
          !hasTarget ? (isDarkMode ? 'bg-slate-600' : 'bg-slate-400') : isOn ? onBg : isDarkMode ? 'bg-slate-600' : 'bg-slate-300'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-3 w-3 rounded-full bg-white shadow transform transition-transform duration-200 ease-in-out ${
            isOn ? 'translate-x-3' : 'translate-x-0'
          }`}
        />
      </button>
      <span className={`text-[10px] font-bold ${hasTarget ? mainColorClass80 : isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{label}</span>
    </label>
  );
  const toggleItems = (
    <>
      {renderToggle('completed', '完了非表示', '完了した案件', hideCompleted, () => setHideCompleted(prev => !prev), calls.some(c => c.status === '完了'), activeBgClass)}
      {isElecTheme && renderToggle('tracking', '追跡非表示', '追跡案件', hideTracking, () => setHideTracking(prev => !prev), calls.some(c => ELEC_TRACKING_RANKS.includes(c.rank as any)), 'bg-[#2d5a9e]')}
      {isElecTheme && renderToggle('waiting', '待機中非表示', '待機中の案件', hideWaiting, () => setHideWaiting(prev => !prev), calls.some(c => c.dateTime.split('T')[1] === '待機中'), 'bg-[#2d5a9e]')}
      {isLinePrecheckTab && renderToggle('honkaku', '本確非表示', '本確の案件', hideHonkaku, () => setHideHonkaku(prev => !prev), calls.some(c => LINE_HONKAKU_RANKS.includes(c.rank)), 'bg-[#118f82]')}
    </>
  );

  if (filteredByHonkaku.length === 0 && calls.length === 0) {
    const isPrechecker = selectedMember === PRECHECKER_ASSIGNEE_NAME;
    const isElecChecker = selectedMember === ELEC_ASSIGNEE_NAME;

    return (
      <div>
      <div data-toggle-row className={`px-2 pt-1.5 pb-1 mb-2 border rounded-lg flex items-center gap-3 ${headerBg}`}>
        {toggleItems}
      </div>
      <div className={`text-center py-10 px-6 rounded-lg border-2 border-dashed ${isDarkMode ? 'bg-[#1a1f2e] border-slate-600' : 'bg-slate-50 border-slate-300'}`}>
        <div className={`mx-auto w-12 h-12 ${mainColorClass60}`}>
            <CalendarIcon />
        </div>
        <h3 className={`mt-2 text-lg font-medium ${mainColorClass}`}>
          {isElecChecker
            ? '電気契確依頼はありません'
            : isPrechecker
            ? '回線前確依頼はありません'
            : selectedMember === '全体'
            ? '依頼はまだありません'
            : `${selectedMember}さんの依頼はありません`}
        </h3>
        <p className={`mt-1 text-sm ${mainColorClass80}`}>
           {isElecChecker
            ? '新しい依頼を作成してください。'
            : isPrechecker
            ? '新しい依頼を作成してください。'
            : selectedMember === '全体'
            ? '上のフォームから新しい架電依頼を作成してください。'
            : '別のメンバーを選択するか、新しい依頼を作成してください。'}
        </p>
      </div>
      </div>
    );
  }

  const isAllMembersView = !selectedMember || selectedMember === '全体';
  const showRequesterColumn = !isAllMembersView && calls.some(call => call.requester !== call.assignee);

  const displayedCalls = filteredByHonkaku.filter(call => !hideCompleted || call.status !== '完了');
  const allCallsHidden = hideCompleted && displayedCalls.length === 0 && filteredByHonkaku.length > 0;

  // 「〜は非表示中」の帯に出す件数。「完了非表示」で隠れている完了案件は数えない
  // (数えると、帯を押しても何も出てこない案件まで「非表示中」と出てしまう)
  const countShown = (list: CallRequest[]) => list.filter(call => !hideCompleted || call.status !== '完了').length;
  const hiddenTrackingCount = countShown(calls) - countShown(filteredByTracking);
  const hiddenWaitingCount = countShown(filteredByTracking) - countShown(filteredByWaiting);
  const hiddenHonkakuCount = countShown(filteredByWaiting) - countShown(filteredByHonkaku);

  const listBg = isDarkMode
    ? 'linear-gradient(180deg, #0e1118 0%, #0b0e15 100%)'
    : 'linear-gradient(180deg, #f8fafc 0%, #f1f5f9 100%)';

  return (
    <div className="rounded-xl overflow-hidden" style={{ boxShadow: isDarkMode ? '0 2px 12px rgba(0,0,0,0.5), 0 0 0 1px rgba(255,255,255,0.06)' : '0 2px 12px rgba(0,0,0,0.07), 0 0 0 1px rgba(0,0,0,0.04)' }}>
        {/* トグル行 — 見出し行の上に独立した行として配置（列幅と無関係のためデータ行との整合を気にしなくてよい） */}
        <div data-toggle-row className={`px-2 pt-1.5 pb-1 border-b flex items-center gap-3 ${headerBg}`}>
          {toggleItems}
        </div>
        {/* Header */}
        {/* ヘッダーとデータ行(px-2 gap-1.5)の縦軸を揃えるため px-2 gap-1.5 を使用 */}
        <div data-call-list-header className={`px-2 py-1.5 border-b text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 max-sm:hidden ${headerBg} ${mainColorClass60}`}>
            {/* col-1: w-7 固定 — データ行チェックボックス列と幅を一致 */}
            <div className="w-7 flex-shrink-0" aria-hidden="true" />
            {isAllMembersView && <div className="w-20 flex-shrink-0 text-center">担当者</div>}
            {/* col-3(電気タブ以外はcol-2): 顧客ID */}
            <div className="w-28 flex-shrink-0 text-center">顧客ID</div>
            {(isPrecheckTheme || isElecTheme) && <div className="w-28 flex-shrink-0 text-center">申込番号</div>}
            <div className="w-24 flex-shrink-0 whitespace-nowrap text-center">日時</div>
            {!isPrecheckTheme && !isElecTheme && <div className="w-12 flex-shrink-0 text-center">種別</div>}
            <div className="w-24 flex-shrink-0 text-center">ランク</div>
            <div className="w-16 flex-shrink-0 text-center">留守</div>
            {/* データ行の★アイコン(flex justify-center)と中央揃えの実装方式を完全一致させる。
                text-center(text-align)とflex justify-centerは丸め誤差やtracking-widerの影響でズレるため、
                同じflexベースの中央揃えに統一する。tracking-widerも打ち消す。 */}
            <div className="w-8 flex-shrink-0 flex items-center justify-center tracking-normal">★</div>
            {isPrecheckTheme && !isElecTheme && <div className="w-14 flex-shrink-0 text-center">インポート</div>}
            {!isPrecheckTheme && !isElecTheme && <div className="flex-1">備考</div>}
            {(isPrecheckTheme || isElecTheme) && <div className="w-20 flex-shrink-0 text-center">対応者</div>}
            {showRequesterColumn && <div className="w-20 flex-shrink-0 text-center">依頼者</div>}
            <div className="w-8 flex-shrink-0" aria-hidden="true" />
        </div>
        {/* 追跡案件非表示バナー — ヘッダー直下・リスト最上部に表示 */}
        {isElecTheme && hideTracking && hiddenTrackingCount > 0 && (
            <div
              className="flex items-center justify-center gap-2 px-4 py-2 cursor-pointer select-none"
              style={{ backgroundColor: isDarkMode ? '#1b3868' : '#2d5a9e' }}
              onClick={() => setHideTracking(false)}
              title="クリックして追跡案件を表示"
            >
              <span className="text-white text-xs font-bold">
                追跡案件（{hiddenTrackingCount}件）は非表示中
              </span>
              <span className="text-white/80 text-xs">— クリックして表示</span>
            </div>
        )}
        {/* 待機中案件非表示バナー — ヘッダー直下・リスト最上部に表示 */}
        {isElecTheme && hideWaiting && hiddenWaitingCount > 0 && (
            <div
              className="flex items-center justify-center gap-2 px-4 py-2 cursor-pointer select-none"
              style={{ backgroundColor: isDarkMode ? '#1b3868' : '#2d5a9e' }}
              onClick={() => setHideWaiting(false)}
              title="クリックして待機中の案件を表示"
            >
              <span className="text-white text-xs font-bold">
                待機中の案件（{hiddenWaitingCount}件）は非表示中
              </span>
              <span className="text-white/80 text-xs">— クリックして表示</span>
            </div>
        )}
        {/* 本確案件非表示バナー — ヘッダー直下・リスト最上部に表示 */}
        {isLinePrecheckTab && hideHonkaku && hiddenHonkakuCount > 0 && (
            <div
              data-hide-honkaku-banner
              className="flex items-center justify-center gap-2 px-4 py-2 cursor-pointer select-none"
              style={{ backgroundColor: isDarkMode ? '#0a544d' : '#118f82' }}
              onClick={() => setHideHonkaku(false)}
              title="クリックして本確の案件を表示"
            >
              <span className="text-white text-xs font-bold">
                本確の案件（{hiddenHonkakuCount}件）は非表示中
              </span>
              <span className="text-white/80 text-xs">— クリックして表示</span>
            </div>
        )}
        {/* List */}
        {/* 根本原因: ul に左右paddingがあると、ヘッダー(px-2のみ)とデータ行(ul の px-2 + li内側の px-2 で二重)の
            基準点が8pxズレる。ヘッダーとデータ行の水平位置を完全一致させるため、ul の左右paddingは持たせず
            縦方向のみ py-2 とする（左右の余白は各 li 内側の px-2 のみで持つ）。 */}
        <ul className="space-y-1.5 py-2 px-0" style={{ background: listBg }}>
            {displayedCalls.map(call => (
                <CallListItem
                    key={call.id}
                    call={call}
                    onUpdateCall={onUpdateCall}
                    onCreateCall={onCreateCall}
                    onSelectCall={onSelectCall}
                    selectedMember={selectedMember}
                    isHighlighted={highlightedCallId === call.id}
                    isRecentlyUpdated={recentlyUpdatedCallId === call.id || recentlyAddedCallId === call.id}
                    isNewCall={newCallIds ? newCallIds.has(call.id) : false}
                    showRequesterColumn={showRequesterColumn}
                    members={members}
                    users={users}
                    isPrecheckTheme={isPrecheckTheme}
                    isElecTheme={isElecTheme}
                    currentUser={currentUser}
                    isDuplicate={
                      call.assignee === PRECHECKER_ASSIGNEE_NAME || call.assignee === ELEC_ASSIGNEE_NAME
                        ? precheckDuplicateIds.has(call.assignee + '::' + call.customerId.trim().toLowerCase())   // タブ(回線前確 / 電気契確)ごとに別々に判定
                        : normalDuplicateIds.has(call.customerId.trim().toLowerCase())
                    }
                    isDarkMode={isDarkMode}
                    allCallsForPrecheckerCheck={allCallsForPrecheckerCheck}
                />
            ))}
        </ul>
        {allCallsHidden && (
            <div className="text-center py-8 px-6" style={{ background: listBg }}>
                <p className={`text-sm ${isDarkMode ? 'text-slate-500' : 'text-slate-400'}`}>完了した依頼はすべて非表示になっています。</p>
            </div>
        )}

    </div>
  );
};

export default CallList;
