import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CallRequest, Rank, User } from '../types';
import { CheckIcon, ClipboardDocumentIcon, PencilIcon, PhoneMissedIcon } from './icons';
import InlineEditPopup from './InlineEditPopup';
import CallEditForm from './CallEditForm';
import ConfirmationModal from './ConfirmationModal';
import AlertModal from './AlertModal';
import EmojiPicker from './EmojiPicker';
import { replaceNoteLinks, useNoteLinkApi } from './noteLinks';
import { rankStyleFor, NON_PRECHECK_RANK_OPTIONS, PRECHECK_RANK_OPTIONS, ELEC_RANK_OPTIONS, PRECHECKER_ASSIGNEE_NAME, ELEC_ASSIGNEE_NAME, JIRA_TRACKING_TARGET_RANKS, LINE_KOUKAKU_RANKS, LINE_HONKAKU_RANKS, LINE_NEXT_RANK, filterLineRankOptions, isHonkakuApplicationNumber } from '../constants';

interface CallListItemProps {
  call: CallRequest;
  /** opts.onApplied: 保存に進んだときに呼ばれる(確認で「戻って直す」を選んだときは呼ばれない) */
  onUpdateCall: (id: string, updatedData: Partial<Omit<CallRequest, 'id'>>, opts?: { onApplied?: () => void }) => void;
  onCreateCall?: (data: Partial<Omit<CallRequest, 'id'>>) => void;
  onSelectCall: (call: CallRequest) => void;
  selectedMember: string | undefined;
  isHighlighted: boolean;
  isRecentlyUpdated?: boolean;
  /** mine/precheck タブで自分が未確認の新着案件 */
  isNewCall?: boolean;
  showRequesterColumn: boolean;
  members: string[];
  users: User[];
  isPrecheckTheme?: boolean;
  isElecTheme?: boolean;
  currentUser: User;
  isDuplicate: boolean;
  isDarkMode?: boolean;
  /** 回線前確・電気契確タブ横断で対応者の重複チェックを行うための全案件一覧（任意） */
  allCallsForPrecheckerCheck?: CallRequest[];
}

type EditableField = 'dateTime' | 'listType' | 'notes' | 'assignee' | 'requester' | 'applicationNumber';
interface EditingState {
  field: EditableField;
  targetRect: DOMRect;
}

const CallListItem: React.FC<CallListItemProps> = ({ call, onUpdateCall, onCreateCall, onSelectCall, selectedMember = '全体', isHighlighted, isRecentlyUpdated = false, isNewCall = false, showRequesterColumn, members, users, isPrecheckTheme = false, isElecTheme = false, currentUser, isDuplicate, isDarkMode = false, allCallsForPrecheckerCheck }) => {
  /** 備考に貼られたノートリンクを「📝タイトル」と出すための窓口 */
  const noteLinkApi = useNoteLinkApi();
  const [isCopied, setIsCopied] = useState(false);
  const [isAppNumCopied, setIsAppNumCopied] = useState(false);
  const [editingState, setEditingState] = useState<EditingState | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [isConfirmationModalOpen, setConfirmationModalOpen] = useState(false);
  /** 見込留守の案件の日時を一覧で変えたときに「見込に戻しますか?」と聞いている間、保存しようとしている中身 */
  const [rankBackPending, setRankBackPending] = useState<Partial<Omit<CallRequest, 'id'>> | null>(null);
  const liRef = useRef<HTMLLIElement>(null);
  const [isRankDropdownOpen, setIsRankDropdownOpen] = useState(false);
  const rankButtonRef = useRef<HTMLButtonElement>(null);
  const dropdownMenuRef = useRef<HTMLDivElement>(null);
  /** ランクボタンの画面上の位置(ドロップダウンを置く基準) */
  const [rankAnchor, setRankAnchor] = useState<{top: number; bottom: number; left: number; width: number} | null>(null);
  /** 画面内に収まるよう補正した後のドロップダウン位置 */
  const [dropdownPosition, setDropdownPosition] = useState<{top: number; left: number; maxHeight: number} | null>(null);
  const [isAbsenceDropdownOpen, setIsAbsenceDropdownOpen] = useState(false);
  const absenceButtonRef = useRef<HTMLButtonElement>(null);
  const absenceDropdownRef = useRef<HTMLDivElement>(null);
  const [absenceDropdownPosition, setAbsenceDropdownPosition] = useState<{top: number; left: number} | null>(null);
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [emojiAnchorRect, setEmojiAnchorRect] = useState<DOMRect | null>(null);


  useEffect(() => {
    if (isHighlighted && liRef.current) {
        liRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [isHighlighted]);
  
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        isRankDropdownOpen &&
        dropdownMenuRef.current && !dropdownMenuRef.current.contains(event.target as Node) &&
        rankButtonRef.current && !rankButtonRef.current.contains(event.target as Node)
      ) {
        setIsRankDropdownOpen(false);
      }
      if (
        isAbsenceDropdownOpen &&
        absenceDropdownRef.current && !absenceDropdownRef.current.contains(event.target as Node) &&
        absenceButtonRef.current && !absenceButtonRef.current.contains(event.target as Node)
      ) {
        setIsAbsenceDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isRankDropdownOpen, isAbsenceDropdownOpen]);

  // ランクのドロップダウン: 画面の下端・右端からはみ出す場合は、上向きに開く/位置をずらす/高さを縮める
  useLayoutEffect(() => {
    if (!isRankDropdownOpen || !rankAnchor) return;
    const menu = dropdownMenuRef.current;
    if (!menu) return;
    const MARGIN = 8, GAP = 4, MAX_H = 240;
    const vh = window.innerHeight, vw = window.innerWidth;
    const h = Math.min(menu.scrollHeight + 2, MAX_H);
    const w = menu.offsetWidth;
    const spaceBelow = vh - rankAnchor.bottom - GAP - MARGIN;
    const spaceAbove = rankAnchor.top - GAP - MARGIN;
    let top: number, maxHeight: number;
    if (h <= spaceBelow || spaceBelow >= spaceAbove) {
      // 下に収まる(または上より下のほうが広い): 下向き
      top = rankAnchor.bottom + GAP;
      maxHeight = Math.min(MAX_H, Math.max(spaceBelow, 80));
    } else {
      // 下に入らず上のほうが広い: 上向き
      maxHeight = Math.min(MAX_H, Math.max(spaceAbove, 80));
      top = rankAnchor.top - GAP - Math.min(h, maxHeight);
    }
    top = Math.max(MARGIN, top);
    const left = Math.max(MARGIN, Math.min(rankAnchor.left, vw - w - MARGIN));
    setDropdownPosition(prev =>
      prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight ? prev : { top, left, maxHeight });
  }, [isRankDropdownOpen, rankAnchor]);

  // 開いている間にスクロール・リサイズされたら、ボタンの位置に追従させる
  useEffect(() => {
    if (!isRankDropdownOpen) return;
    const update = () => {
      const btn = rankButtonRef.current;
      if (!btn) return;
      const r = btn.getBoundingClientRect();
      setRankAnchor({ top: r.top, bottom: r.bottom, left: r.left, width: r.width });
    };
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [isRankDropdownOpen]);

  const { liStyle, dateTimeStyle, absenceCounterClass } = useMemo((): { liStyle: React.CSSProperties; dateTimeStyle: React.CSSProperties; absenceCounterClass: string; } => {
    const defaultMainTextClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
    if (call.status === '完了') {
      return {
        liStyle: {
          background: isDarkMode
            ? 'linear-gradient(135deg, #2a2f3a 0%, #1e2330 100%)'
            : 'linear-gradient(135deg, #4b5563 0%, #374151 100%)',
          color: isDarkMode ? 'rgba(255,255,255,0.55)' : 'white',
          boxShadow: '0 1px 4px rgba(0,0,0,0.12)',
        },
        dateTimeStyle: { color: isDarkMode ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.75)' },
        absenceCounterClass: isDarkMode ? 'text-white/40' : 'text-white/70'
      };
    }

    const now = new Date();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [datePart, timePart] = call.dateTime.split('T');
    
    let finalLiStyle: React.CSSProperties = {};
    let finalDateTimeStyle: React.CSSProperties = {};
    let finalAbsenceCounterClass = defaultMainTextClass;

    if (datePart) {
      const callDay = new Date(`${datePart}T00:00:00`);

      // Rule 1: Previous day or earlier (Highest priority)
      if (callDay < today) {
          // 日時を過ぎている案件は、見落とさないように、ダークモードでも同じ目立つ赤にする
          finalLiStyle = { backgroundColor: '#ff0000', color: 'white' };
          finalDateTimeStyle = { color: 'white' };
          finalAbsenceCounterClass = 'text-white';
      }
      // Rule for '待機中'
      else if (timePart === '待機中') {
          finalLiStyle = isDarkMode
            ? { backgroundColor: '#1a3d2e', color: '#7ed1aa' }
            : { backgroundColor: '#7ed1aa', color: 'white' };
          finalDateTimeStyle = { color: isDarkMode ? '#7ed1aa' : 'white' };
          finalAbsenceCounterClass = isDarkMode ? 'text-green-300' : 'text-white';
      }
      // All subsequent rules are for today
      else if (callDay.getTime() === today.getTime()) {
          const isUrgent = ['至急', 'このあとOK', '順次'].includes(timePart);
          
          const timeRegex = /^\d{2}:\d{2}$/;
          let isOverdue = false;
          let isWithinAnHour = false;
          
          if (timePart && timeRegex.test(timePart)) {
              const callDateTime = new Date(`${datePart}T${timePart}`);
              
              if (callDateTime < now) {
                  isOverdue = true;
              }

              const oneHourFromNow = new Date(now.getTime() + 60 * 60 * 1000);
              if (callDateTime > now && callDateTime <= oneHourFromNow) {
                  isWithinAnHour = true;
              }
          }

          // Rule 2: Urgent / Overdue Today
          if (isUrgent || isOverdue) {
              finalLiStyle = isDarkMode
                ? { backgroundColor: '#5c1f42', color: '#ffa6cb' }
                : { backgroundColor: '#f793a4', color: 'white' };
              finalDateTimeStyle = { color: isDarkMode ? '#ffa6cb' : 'white' };
              finalAbsenceCounterClass = isDarkMode ? 'text-pink-300' : 'text-white';
          }
          // Rule 3: Within one hour from now
          else if (isWithinAnHour) {
              finalLiStyle = isDarkMode
                ? { backgroundColor: '#3d1b30' }
                : { backgroundColor: '#ffe0e0' };
          }
          // Rule 4: Today's non-urgent/non-overdue calls
          else {
              finalLiStyle = isDarkMode
                ? { backgroundColor: '#151b28' }
                : { backgroundColor: '#ffffff' };
              finalDateTimeStyle = isDarkMode
                ? { backgroundColor: '#3d1b30' }
                : { backgroundColor: '#ffe0e0' };
          }
      }
    }

    // Overrides for specific time parts on the date/time banner
    if (timePart === '至急') {
        finalDateTimeStyle.backgroundColor = isDarkMode ? '#5c1a1a' : '#ff0000';
        finalDateTimeStyle.color = isDarkMode ? '#ffaaaa' : 'white';
    } else if (timePart === '時設なし' || timePart === '入電待ち') {
        finalDateTimeStyle.color = isDarkMode ? '#6b7280' : '#797979';
    }



    return { 
        liStyle: finalLiStyle, 
        dateTimeStyle: finalDateTimeStyle, 
        absenceCounterClass: finalAbsenceCounterClass 
    };
  }, [call.status, call.dateTime, call.isStrict, isPrecheckTheme, isDarkMode]);
  
  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await navigator.clipboard.writeText(call.customerId);
      setIsCopied(true);
      setTimeout(() => setIsCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
      alert('コピーに失敗しました。');
    }
  };
  
  const handleCopyAppNum = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = call.applicationNumber || '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setIsAppNumCopied(true);
      setTimeout(() => setIsAppNumCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy text: ', err);
      alert('コピーに失敗しました。');
    }
  };

  /**
   * 回線前確の案件で、完了にする前に「次のランクへの変更の誤りではないか」を確かめるランク
   * (SB光・AIR の 前確 → 後確、後確 → 本確)。本確やほかのランクでは null
   */
  const nextLineRank = call.assignee === PRECHECKER_ASSIGNEE_NAME ? (LINE_NEXT_RANK[call.rank] ?? null) : null;
  /** 次のランクが「本確」か(本確には、69 から始まる申込番号を入れないと進めない) */
  const nextIsHonkaku = !!nextLineRank && LINE_HONKAKU_RANKS.includes(nextLineRank);
  /** 完了確認のダイアログで入力する申込番号(ダイアログを開くたびに、いまの申込番号から始める) */
  const [confirmAppNumber, setConfirmAppNumber] = useState('');
  useEffect(() => {
    if (isConfirmationModalOpen) setConfirmAppNumber(call.applicationNumber || '');
  }, [isConfirmationModalOpen]);
  const canChangeToNextRank = !nextIsHonkaku || isHonkakuApplicationNumber(confirmAppNumber);
  /** 完了にせず、次のランクに変える */
  const handleChangeToNextRank = () => {
    if (!nextLineRank || !canChangeToNextRank) return;
    if (nextIsHonkaku) {
      // 申込番号を保存する(69 から始まる番号なので、保存と同時にランクが本確に変わる)
      onUpdateCall(call.id, {
        applicationNumber: confirmAppNumber.trim(),
        ...(isPrecheckTheme && hasPrecheckPermission ? { imported: true } : {}),
      });
    } else {
      onUpdateCall(call.id, { rank: nextLineRank });
    }
    setConfirmationModalOpen(false);
  };

  const handleConfirmComplete = () => {
    onUpdateCall(call.id, { status: '完了' });
    setConfirmationModalOpen(false);
  };

  const handleCheckboxClick = (e: React.MouseEvent<HTMLInputElement>) => {
    e.stopPropagation();
    // Only prevent default when checking, to show the confirmation modal first.
    if (call.status !== '完了') {
      e.preventDefault();
      setConfirmationModalOpen(true);
    }
    // When un-checking, we let the default browser behavior proceed,
    // and the onChange handler will update the application state.
  };

  const handleCheckboxChange = () => {
    // This handler is now only responsible for un-checking.
    if (call.status === '完了') {
      onUpdateCall(call.id, { status: '追客中' });
    }
  };

  const formatDateTimeDisplay = () => {
    try {
      const [datePart, timePart] = call.dateTime.split('T');
      
      const isSpecialTime = ['待機中', '至急', 'このあとOK', '順次', '時設なし', '入電待ち'].includes(timePart);

      const callDate = new Date(isSpecialTime ? datePart : call.dateTime);
      if (isNaN(callDate.getTime())) return <span className="text-red-500">Invalid Date</span>;

      const today = new Date();
      const isToday =
        callDate.getFullYear() === today.getFullYear() &&
        callDate.getMonth() === today.getMonth() &&
        callDate.getDate() === today.getDate();
      
      let timeDisplay: string;
      if (isSpecialTime) {
          timeDisplay = timePart;
      } else {
          const hours = callDate.getHours().toString().padStart(2, '0');
          const minutes = callDate.getMinutes().toString().padStart(2, '0');
          timeDisplay = `${hours}:${minutes}`;
      }

      if (isToday) {
        return <span className="text-lg font-semibold">{timeDisplay}</span>;
      } else {
        const month = (callDate.getMonth() + 1).toString().padStart(2, '0');
        const day = callDate.getDate().toString().padStart(2, '0');
        return <span>{`${month}/${day} ${timeDisplay}`}</span>;
      }
    } catch (e) {
      return <span className="text-red-500">Invalid Date</span>;
    }
  };

  const isCompleted = call.status === '完了';
  const isAllMembersView = !selectedMember || selectedMember === '全体';
  /** 自分の案件一覧で見ているか(ここでは「見込に戻しますか?」を聞かない) */
  const isOwnList = !!currentUser?.name && selectedMember === currentUser.name;
  
  const absenteeRanks: Rank[] = ['見込C留守', '見込B留守', '見込A留守', '見込S留守'];
  const mikomRanks: Record<string, Rank> = {
    '見込S': '見込S留守',
    '見込A': '見込A留守',
    '見込B': '見込B留守',
    '見込C': '見込C留守',
  };
  // 見込留守→見込の逆引きマップ
  const absenteeToMikomRanks: Record<string, Rank> = {
    '見込S留守': '見込S',
    '見込A留守': '見込A',
    '見込B留守': '見込B',
    '見込C留守': '見込C',
  };
  const isMikomRank = Object.keys(mikomRanks).includes(call.rank);
  const isAbsenteeRank = absenteeRanks.includes(call.rank);
  // 全ランクで留守ボタン・カウンターを表示（完了案件は除く）
  const showAbsenceCount = !isCompleted;

  const mainTextClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
  const mainRingClass = isElecTheme ? 'ring-[#2d5a9e]' : isPrecheckTheme ? 'ring-[#118f82]' : 'ring-[#0193be]';
  const focusRingClass = isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]';

  const liClasses = [
    'relative', 'transition-all', 'duration-200', 'rounded-lg',
    isEditing ? `ring-2 ring-offset-1 ${mainRingClass}` : '',
    isHighlighted
      ? `scale-[1.015] ${isDarkMode ? 'bg-[#0193be]/10' : 'bg-[#0193be]/8'}`
      : isCompleted
      ? ''  // completed style is set via liStyle (gradient)
      : `${isDarkMode ? 'bg-[#151b28]' : 'bg-white'} ${mainTextClass} card-shadow-hover`,
  ].filter(Boolean).join(' ');

  const handleEditClick = (e: React.MouseEvent, field: EditableField) => {
    e.stopPropagation();
    if (isCompleted || isEditing) return;
    setEditingState({
        field,
        targetRect: (e.currentTarget as HTMLElement).getBoundingClientRect(),
    });
  };

  const handleSaveInline = (updatedData: Partial<Omit<CallRequest, 'id'>>) => {
      // 担当者が自分・回線前確以外の場合、依頼者を編集者の名前に自動更新
      const effectiveAssignee = updatedData.assignee !== undefined ? updatedData.assignee : call.assignee;
      if (effectiveAssignee !== currentUser.name && effectiveAssignee !== PRECHECKER_ASSIGNEE_NAME && effectiveAssignee !== ELEC_ASSIGNEE_NAME) {
          updatedData = { ...updatedData, requester: currentUser.name };
      }
      // 回線前確タブで申込番号に値が入力された場合、インポート完了チェックを自動ON
      if (isPrecheckTheme && hasPrecheckPermission && updatedData.applicationNumber && updatedData.applicationNumber.trim() !== '') {
          updatedData = { ...updatedData, imported: true };
      }
      // 回線前確タブでランクが「IMP依頼」の案件に申込番号が入力された場合：
      //   ・日時を当日+待機中に変更
      //   ・ランクを「ET待ち」に変更
      //   ・対応者（prechecker）を未選択（空文字）にリセット
      if (
          isPrecheckTheme &&
          call.rank === 'IMP依頼' &&
          updatedData.applicationNumber &&
          updatedData.applicationNumber.trim() !== ''
      ) {
          const now = new Date();
          const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
          const todayStr = localNow.toISOString().split('T')[0];
          updatedData = {
              ...updatedData,
              dateTime: `${todayStr}T待機中`,
              rank: 'ET待ち',
              ...(call.prechecker ? { prechecker: '' } : {}),
          };
      }
      // 電気契確タブでランクが「プラチナIMP」の案件に申込番号が入力された場合：
      //   ・日時を当日+待機中に変更
      //   ・ランクを「プラ両方追跡」に変更
      //   ・対応者（prechecker）を未選択（空文字）にリセット
      if (
          isElecTheme &&
          call.rank === 'プラチナIMP' &&
          updatedData.applicationNumber &&
          updatedData.applicationNumber.trim() !== ''
      ) {
          const now = new Date();
          const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
          const todayStr = localNow.toISOString().split('T')[0];
          updatedData = {
              ...updatedData,
              dateTime: `${todayStr}T待機中`,
              rank: 'プラ両方追跡',
              ...(call.prechecker ? { prechecker: '' } : {}),
          };
      }
      // 見込留守の案件の日時を変えたときは、見込に戻すかを先に聞く(自分の案件一覧では聞かない)
      if (
          !isOwnList &&
          editingState?.field === 'dateTime' &&
          absenteeToMikomRanks[call.rank] &&
          updatedData.rank === undefined &&
          updatedData.dateTime !== undefined && updatedData.dateTime !== call.dateTime
      ) {
          setRankBackPending(updatedData);
          return;
      }
      // 保存に進んだら閉じる。確認で「戻って直す」を選んだときは、書きかけのまま開いておく
      onUpdateCall(call.id, updatedData, { onApplied: () => setEditingState(null) });
  };
  /** 「見込に戻しますか?」の答えを受けて保存する(back: 見込に戻して、留守回数も 0 にする) */
  const resolveRankBack = (back: boolean) => {
      const p = rankBackPending;
      setRankBackPending(null);
      if (!p) return;
      const data = back && absenteeToMikomRanks[call.rank] ? { ...p, rank: absenteeToMikomRanks[call.rank], absenceCount: 0 } : p;
      onUpdateCall(call.id, data, { onApplied: () => setEditingState(null) });
  };

  const handleClosePopup = () => {
      setEditingState(null);
  };

  const handleSaveFull = (updatedData: Partial<Omit<CallRequest, 'id'>>) => {
    // 担当者が自分・回線前確・電気契確以外の場合、依頼者を編集者の名前に自動更新
    const effectiveAssignee = updatedData.assignee !== undefined ? updatedData.assignee : call.assignee;
    if (effectiveAssignee !== currentUser.name && effectiveAssignee !== PRECHECKER_ASSIGNEE_NAME && effectiveAssignee !== ELEC_ASSIGNEE_NAME) {
      updatedData = { ...updatedData, requester: currentUser.name };
    }
    // 保存に進んだら閉じる。確認で「戻って直す」を選んだときは、書きかけのまま開いておく
    onUpdateCall(call.id, updatedData, { onApplied: () => setIsEditing(false) });
  };

  const handleCreateCallFromEdit = (data: Partial<Omit<CallRequest, 'id'>>) => {
    onCreateCall?.(data);
    setIsEditing(false);
  };

  // 注: text-left/text-center は各呼び出し側で明示的に付与する（後勝ちのクラス結合に依存しない）
  const editableFieldClasses = "w-full rounded p-1 -m-1 disabled:cursor-not-allowed hover:enabled:bg-slate-200/60 transition decoration-dashed underline-offset-4 hover:enabled:underline";
  const isFieldDisabled = isCompleted || isEditing;

  const handleAbsenceCountIncrement = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isFieldDisabled) return;

    const currentCount = call.absenceCount || 0;
    const newCount = Math.min(currentCount + 1, 9);
    // 見込SABCの場合は対応する留守ランクに自動変更
    const newRank = isMikomRank ? mikomRanks[call.rank] : call.rank;

    const updateData: Partial<Omit<CallRequest, 'id'>> = { absenceCount: newCount, rank: newRank };

    // 回線前確・電気契確タブで0→1になるとき、架電時間を自動で「待機中」に変更
    if ((isPrecheckTheme || isElecTheme) && currentCount === 0) {
      const datePart = call.dateTime.split('T')[0];
      updateData.dateTime = `${datePart}T待機中`;
    }

    // 回線前確・電気契確タブで留守回数が加算された際、対応者が入力されていれば空欄にリセット
    if ((isPrecheckTheme || isElecTheme) && call.prechecker) {
      updateData.prechecker = null;
    }

    onUpdateCall(call.id, updateData);
  };
  
  const rankOptionsForDisplay = useMemo(() => {
    const options = filterLineRankOptions(isElecTheme ? ELEC_RANK_OPTIONS : isPrecheckTheme ? PRECHECK_RANK_OPTIONS : NON_PRECHECK_RANK_OPTIONS, call.rank);
    if (!options.includes(call.rank)) {
        return [call.rank, ...options];
    }
    return options;
  }, [isElecTheme, isPrecheckTheme, call.rank]);

  const rankStyle = rankStyleFor(call.rank, isDarkMode) || (isDarkMode ? { backgroundColor: '#2c3850', color: '#e6ebf2' } : { backgroundColor: '#f1f5f9', color: '#1e293b' });

  const hasPrecheckPermission = currentUser.isLinePrechecker;
  const hasElecPermission = currentUser.isElecChecker;
  /** この一覧(回線前確 / 電気契確)の「対応者」「インポート」を操作できる権限があるか */
  const canOperateChecks = isElecTheme ? !!hasElecPermission : !!hasPrecheckPermission;
  /** 権限のないメンバーがチェックしようとしたときに出すお知らせ(押した項目名) */
  const [permissionAlert, setPermissionAlert] = useState<string | null>(null);

  // 対応者重複チェック用モーダルの状態
  const [precheckerConflictCall, setPrecheckerConflictCall] = useState<CallRequest | null>(null);

  /**
   * 「SB光後確」「AIR後確」「SB光本確」「AIR本確」の案件で対応者になったら、顧客IDをクリップボードにコピーする
   * (後確・本確はこのあとすぐ顧客IDを使うので、コピーの手間を省く)。コピーできなくても、対応者のチェックは進める
   */
  const copyCustomerIdForKoukaku = (targetCall: CallRequest) => {
    if (!(LINE_KOUKAKU_RANKS.includes(targetCall.rank) || LINE_HONKAKU_RANKS.includes(targetCall.rank)) || !targetCall.customerId) return;
    try {
      void navigator.clipboard.writeText(targetCall.customerId).then(() => {
        setIsCopied(true);
        setTimeout(() => setIsCopied(false), 2000);
      }).catch(err => console.error('Failed to copy customer ID: ', err));
    } catch (err) {
      console.error('Failed to copy customer ID: ', err);
    }
  };

  const assignPrechecker = (targetCall: CallRequest, releaseOther?: CallRequest) => {
    if (releaseOther) {
      onUpdateCall(releaseOther.id, { prechecker: null });
    }
    onUpdateCall(targetCall.id, { prechecker: currentUser.name });
    copyCustomerIdForKoukaku(targetCall);
  };

  const handlePrecheckerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCompleted) return;
    if (!canOperateChecks) { setPermissionAlert('対応者'); return; }

    if (call.prechecker) {
      if (call.prechecker === currentUser.name) {
        onUpdateCall(call.id, { prechecker: null });
      } else {
        onUpdateCall(call.id, { prechecker: currentUser.name });
        copyCustomerIdForKoukaku(call);
      }
      return;
    }

    // 回線前確・電気契確タブを横断して、自分が既に対応者になっている別案件がないかチェック
    if ((isPrecheckTheme || isElecTheme) && allCallsForPrecheckerCheck) {
      const otherCall = allCallsForPrecheckerCheck.find(c =>
        c.id !== call.id &&
        c.prechecker === currentUser.name &&
        c.status !== '完了' &&
        (c.assignee === PRECHECKER_ASSIGNEE_NAME || c.assignee === ELEC_ASSIGNEE_NAME)
      );
      if (otherCall) {
        setPrecheckerConflictCall(otherCall);
        return;
      }
    }

    assignPrechecker(call);
  };

  const handleImportClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isCompleted) return;
    if (!canOperateChecks) { setPermissionAlert('インポート'); return; }
    
    const newImportedStatus = !call.imported;
    const updateData: Partial<Omit<CallRequest, 'id'>> = { imported: newImportedStatus };

    // 待機中への変更は留守回数0→1時のみ行う（handleAbsenceCountIncrementで処理）
    // インポートチェックでは希望時間を変更しない

    onUpdateCall(call.id, updateData);
  };

  const customerIdButtonClasses = [
    "flex-grow", "truncate", "text-center", "max-sm:text-left", "max-sm:flex-grow-0", "p-1", "-m-1", "rounded", "transition", "font-bold",
    "cursor-pointer",
    isDuplicate && !isCompleted
        ? (isDarkMode ? 'bg-yellow-500/20 text-yellow-300 ring-1 ring-yellow-500/50 hover:bg-yellow-500/30' : 'bg-yellow-400 text-white hover:bg-yellow-500')
        : 'hover:bg-slate-200/60'
  ].join(' ');

  return (
    <li ref={liRef} className={liClasses} style={liStyle}>
      {/* ID検索ジャンプ：スポットライト + グロー発光オーバーレイ */}
      {isHighlighted && (
        <div className="highlight-spotlight" style={{ position: 'absolute', inset: 0, borderRadius: 8, zIndex: 10, pointerEvents: 'none' }} />
      )}
      {/* 編集後：グロー発光パルス */}
      {isRecentlyUpdated && (
        <div className="animate-datetime-updated" style={{ position: 'absolute', inset: 0, borderRadius: 8, zIndex: 10, pointerEvents: 'none' }} />
      )}
      {/* 新規追加：グロー発光パルス + 左縦帯 + NEWバッジ */}
      {isNewCall && (
        <>
          <div className="animate-new-call-glow" style={{ position: 'absolute', inset: 0, borderRadius: 8, zIndex: 10, pointerEvents: 'none' }} />
          {/* 左端の縦帯 */}
          <div style={{
            position: 'absolute', top: 0, left: 0, bottom: 0, width: 4,
            background: isElecTheme ? '#2d5a9e' : isPrecheckTheme ? '#118f82' : '#0193be',
            borderRadius: '8px 0 0 8px',
            zIndex: 11,
            pointerEvents: 'none',
          }} />
          {/* NEW バッジ */}
          <div style={{
            position: 'absolute', top: 4, left: 6,
            background: isElecTheme ? '#2d5a9e' : isPrecheckTheme ? '#118f82' : '#0193be',
            color: 'white',
            fontSize: 9,
            fontWeight: 700,
            lineHeight: 1,
            padding: '2px 4px',
            borderRadius: 3,
            zIndex: 12,
            pointerEvents: 'none',
            letterSpacing: '0.05em',
          }}>NEW</div>
        </>
      )}
      {/* スマホ幅では折り返して、3段のカードにする(1段目=顧客ID・日時 / 2段目=種別・ランク・留守・★・依頼者 / 3段目=備考)。並びは order で決める */}
      <div data-call-row className="px-2 py-1 flex items-center gap-1.5 text-sm max-sm:flex-wrap max-sm:gap-y-1 max-sm:py-2">
          <div className="hidden max-sm:block basis-full h-0 order-2" aria-hidden="true" />
          <div className="hidden max-sm:block basis-full h-0 order-4" aria-hidden="true" />
          {/* col-1: w-7 固定 — ヘッダー完了トグルコンテナと幅を一致 */}
          <div className="w-7 flex-shrink-0 flex justify-center items-center max-sm:order-1">
            <div className="relative h-5 w-5">
              <input
                  type="checkbox"
                  id={`call-item-checkbox-${call.id}`}
                  className={`appearance-none cursor-pointer h-5 w-5 rounded-full border-2 border-slate-400 bg-white transition-colors checked:border-transparent focus:outline-none focus:ring-2 focus:ring-offset-2 ${isElecTheme ? 'checked:bg-[#2d5a9e] focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'checked:bg-[#118f82] focus:ring-[#118f82]' : 'checked:bg-[#0193be] focus:ring-[#0193be]'} disabled:opacity-50`}
                  checked={call.status === '完了'}
                  onClick={handleCheckboxClick}
                  onChange={handleCheckboxChange}
                  aria-label={`Mark call ${call.customerId} as complete`}
              />
              {call.status === '完了' && (
                  <CheckIcon className="absolute top-1/2 left-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 text-white pointer-events-none" />
              )}
            </div>
          </div>
          {isAllMembersView && (
            <div className={`w-20 flex-shrink-0 truncate max-sm:order-3 ${isCompleted ? 'line-through' : 'text-current/80'}`}>
                <button onClick={(e) => handleEditClick(e, 'assignee')} disabled={isFieldDisabled} className={`${editableFieldClasses} text-center`} title="担当者を編集">
                  {call.assignee}
                </button>
            </div>
          )}

          <div className="w-28 flex-shrink-0 flex items-center gap-1 group max-sm:order-1 max-sm:w-auto max-sm:flex-1 max-sm:basis-0 max-sm:min-w-0">
              <button 
                  onClick={(e) => { 
                      e.stopPropagation();
                      if (isEditing) return;
                      onSelectCall(call);
                  }}
                  className={customerIdButtonClasses}
                  title={call.customerId}
              >
                  {call.customerId}
              </button>
              {isCopied ? (
                  <CheckIcon className="w-4 h-4 text-green-500 flex-shrink-0" />
              ) : (
                  <button onClick={handleCopy} className="p-1 text-current/60 rounded hover:bg-slate-300/50 hover:text-current/80 transition duration-300 flex-shrink-0" title="顧客IDをコピー">
                      <ClipboardDocumentIcon className="w-4 h-4" />
                  </button>
              )}
          </div>

          {(isPrecheckTheme || isElecTheme) && (
            <div className="w-28 flex-shrink-0 flex items-center gap-1 group max-sm:order-3">
              <button
                onClick={(e) => handleEditClick(e, 'applicationNumber')}
                disabled={isFieldDisabled}
                className={`flex-grow truncate text-center p-1 -m-1 rounded transition hover:enabled:bg-slate-200/60 disabled:cursor-not-allowed ${call.applicationNumber ? '' : 'text-slate-300'}`}
                title={call.applicationNumber ? `申込番号: ${call.applicationNumber}` : '申込番号を入力'}
              >
                {call.applicationNumber || '-'}
              </button>
              {isAppNumCopied ? (
                <CheckIcon className="w-4 h-4 text-green-500 flex-shrink-0" />
              ) : (
                <button
                  onClick={handleCopyAppNum}
                  className={`p-1 rounded hover:bg-slate-300/50 transition duration-300 flex-shrink-0 ${call.applicationNumber ? 'text-current/60 hover:text-current/80' : 'text-slate-200 cursor-default'}`}
                  title={call.applicationNumber ? '申込番号をコピー' : '申込番号未入力'}
                  disabled={!call.applicationNumber}
                >
                  <ClipboardDocumentIcon className="w-4 h-4" />
                </button>
              )}
            </div>
          )}

          <div className={`w-24 flex-shrink-0 whitespace-nowrap max-sm:order-1 ${isCompleted ? 'line-through' : ''}`}>
             <button
               onClick={(e) => handleEditClick(e, 'dateTime')}
               disabled={isFieldDisabled}
               className={`${editableFieldClasses} text-center${call.isStrict && !isCompleted ? ' strict-pulse' : ''}`}
               title="日時を編集"
               style={dateTimeStyle}
             >
               {formatDateTimeDisplay()}
             </button>
          </div>

          {!isPrecheckTheme && !isElecTheme && (
            <div className={`w-12 flex-shrink-0 truncate max-sm:order-3 max-sm:w-auto max-sm:pl-1 ${isCompleted ? 'line-through' : 'text-current/80'}`}>
              <button onClick={(e) => handleEditClick(e, 'listType')} disabled={isFieldDisabled} className={`${editableFieldClasses} text-center`} title="種別を編集">
                {call.listType}
              </button>
            </div>
          )}

          <div className="w-24 flex-shrink-0 max-sm:order-3">
            <button
              ref={rankButtonRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (isFieldDisabled) return;

                if (isRankDropdownOpen) {
                  setIsRankDropdownOpen(false);
                } else {
                  const rect = e.currentTarget.getBoundingClientRect();
                  setDropdownPosition(null);
                  setRankAnchor({ top: rect.top, bottom: rect.bottom, left: rect.left, width: rect.width });
                  setIsRankDropdownOpen(true);
                }
              }}
              disabled={isFieldDisabled}
              style={{
                backgroundColor: rankStyle.backgroundColor,
                color: rankStyle.color,
                border: rankStyle.border || '1px solid transparent',
              }}
              className={`w-full text-center px-2 py-1 text-xs font-bold rounded-md transition-opacity disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-0 ${mainRingClass} ${isCompleted ? 'opacity-50' : ''}${!isCompleted && call.assignee === PRECHECKER_ASSIGNEE_NAME && LINE_KOUKAKU_RANKS.includes(call.rank) && (call.absenceCount ?? 0) === 0 ? ' rank-pulse' : ''}`}
              title="ランクを編集"
              aria-haspopup="listbox"
              aria-expanded={isRankDropdownOpen}
            >
              {call.rank}
            </button>
            {isRankDropdownOpen && rankAnchor && createPortal(
              <div
                ref={dropdownMenuRef}
                className="fixed z-50 bg-white rounded-md shadow-lg border border-slate-200 max-h-60 overflow-auto animate-wipe-in-down"
                style={{
                  // 位置が決まるまで(測定の1フレーム)は見えないようにして、ちらつきを防ぐ
                  top: `${dropdownPosition ? dropdownPosition.top : rankAnchor.bottom + 4}px`,
                  left: `${dropdownPosition ? dropdownPosition.left : rankAnchor.left}px`,
                  minWidth: `${rankAnchor.width}px`,
                  width: 'max-content',
                  maxHeight: dropdownPosition ? `${dropdownPosition.maxHeight}px` : undefined,
                  visibility: dropdownPosition ? 'visible' : 'hidden',
                }}
              >
                <ul className="p-1 space-y-1" role="listbox">
                  {rankOptionsForDisplay.map(opt => {
                    const style = rankStyleFor(opt, isDarkMode) || (isDarkMode ? { backgroundColor: '#2c3850', color: '#e6ebf2' } : { backgroundColor: '#f1f5f9', color: '#1e293b' });
                    return (
                      <li key={opt} role="option" aria-selected={call.rank === opt}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            // 見込留守→見込 に変更する場合は留守回数をリセット
                            const updateData: Partial<Omit<CallRequest, 'id'>> = { rank: opt };
                            if (absenteeRanks.includes(call.rank) && Object.values(mikomRanks).includes(opt as Rank) === false && Object.keys(mikomRanks).includes(opt)) {
                              updateData.absenceCount = 0;
                            }
                            // 見込留守 → 見込SABC への変更時も留守回数リセット
                            if (isAbsenteeRank && Object.keys(mikomRanks).includes(opt)) {
                              updateData.absenceCount = 0;
                            }
                            // 電気契確タブでランクが「ジライフ契確」から追跡系ランクに変更された場合：
                            //   ・日時を当日+待機中に変更
                            //   ・対応者（prechecker）を未選択にリセット
                            if (
                              isElecTheme &&
                              call.rank === 'ジライフ契確' &&
                              JIRA_TRACKING_TARGET_RANKS.includes(opt as Rank)
                            ) {
                              const now = new Date();
                              const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
                              const todayStr = localNow.toISOString().split('T')[0];
                              updateData.dateTime = `${todayStr}T待機中`;
                              if (call.prechecker) {
                                updateData.prechecker = null;
                              }
                            }
                            onUpdateCall(call.id, updateData);
                            setIsRankDropdownOpen(false);
                          }}
                          style={{
                            backgroundColor: style.backgroundColor,
                            color: style.color,
                            border: style.border || '1px solid transparent',
                            fontSize: '10px',
                          }}
                          className="w-full text-center px-2 py-1 font-bold rounded-md transition-transform duration-300 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-offset-1 ring-blue-400 whitespace-nowrap"
                        >
                          {opt}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>,
              document.body
            )}
          </div>
          
          <div className={`w-16 flex-shrink-0 text-center max-sm:order-3 max-sm:w-auto ${isCompleted ? 'line-through' : 'text-current/80'}`}>
            {showAbsenceCount ? (
              <div className="flex items-center justify-center gap-0.5">
                {/* ☎ボタン：+1 */}
                <button
                  onClick={handleAbsenceCountIncrement}
                  disabled={isFieldDisabled}
                  className={`flex items-center justify-center rounded p-0.5 transition ${absenceCounterClass} hover:enabled:bg-slate-200/60 disabled:opacity-40 disabled:cursor-not-allowed`}
                  title={!isFieldDisabled ? (isMikomRank ? `クリックで留守1・${mikomRanks[call.rank]}に変更` : '留守回数を+1') : ''}
                >
                  <PhoneMissedIcon className="w-3.5 h-3.5" />
                </button>
                {/* 回数カスタムドロップダウン（全ランク共通） */}
                <div className="relative">
                    <button
                      ref={absenceButtonRef}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isFieldDisabled) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        setAbsenceDropdownPosition({ top: rect.bottom + 4, left: rect.left });
                        setIsAbsenceDropdownOpen(prev => !prev);
                      }}
                      disabled={isFieldDisabled}
                      className={`text-xs font-bold px-1 py-0.5 rounded transition hover:enabled:bg-slate-200/60 disabled:cursor-not-allowed ${absenceCounterClass}`}
                    >
                      {(call.absenceCount && call.absenceCount > 0) ? call.absenceCount : '-'}
                    </button>
                    {isAbsenceDropdownOpen && absenceDropdownPosition && createPortal(
                      <div
                        ref={absenceDropdownRef}
                        className="fixed z-50 bg-white rounded-md shadow-lg border border-slate-200 overflow-hidden"
                        style={{ top: absenceDropdownPosition.top, left: absenceDropdownPosition.left, width: '2rem' }}
                      >
                        {[{ label: '-', value: null }, ...Array.from({ length: 9 }, (_, i) => ({ label: String(i + 1), value: i + 1 }))].map(opt => (
                          <button
                            key={opt.label}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (opt.value === null) {
                                // 「-」選択：見込留守ランクのみランク戻し、それ以外は回数リセットのみ
                                if (isAbsenteeRank && absenteeToMikomRanks[call.rank]) {
                                  onUpdateCall(call.id, { absenceCount: 0, rank: absenteeToMikomRanks[call.rank] });
                                } else {
                                  onUpdateCall(call.id, { absenceCount: 0 });
                                }
                              } else {
                                const absenceUpdateData: Partial<Omit<CallRequest, 'id'>> = { absenceCount: opt.value };
                                // 回線前確・電気契確タブで留守回数が加算された際、対応者が入力されていれば空欄にリセット
                                if ((isPrecheckTheme || isElecTheme) && call.prechecker && opt.value > (call.absenceCount || 0)) {
                                  absenceUpdateData.prechecker = null;
                                }
                                onUpdateCall(call.id, absenceUpdateData);
                              }
                              setIsAbsenceDropdownOpen(false);
                            }}
                            className={`w-full text-center px-2 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100 transition ${
                              opt.value === null
                                ? (!call.absenceCount ? 'bg-slate-100' : '')
                                : (call.absenceCount === opt.value ? 'bg-slate-100' : '')
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>,
                      document.body
                    )}
                  </div>
              </div>
            ) : (
              <span className="text-slate-300">-</span>
            )}
          </div>

          {/* 絵文字列（前確・通常共通） */}
          <div className="w-8 flex-shrink-0 flex items-center justify-center max-sm:order-3">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  if (isFieldDisabled) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  setEmojiAnchorRect(rect);
                  setIsEmojiPickerOpen(prev => !prev);
                }}
                disabled={isFieldDisabled}
                className={`w-full h-full flex items-center justify-center text-base leading-none rounded transition ${
                  isFieldDisabled ? 'cursor-not-allowed opacity-40' : 'hover:bg-slate-200/60 cursor-pointer'
                }`}
                title={call.emoji ? `絵文字: ${call.emoji}` : '絵文字を設定'}
              >
                {call.emoji || <span className="text-xs text-slate-300">★</span>}
              </button>
              {isEmojiPickerOpen && emojiAnchorRect && (
                <EmojiPicker
                  value={call.emoji ?? ''}
                  onChange={(em) => {
                    onUpdateCall(call.id, { emoji: em });
                    setIsEmojiPickerOpen(false);
                  }}
                  onClose={() => setIsEmojiPickerOpen(false)}
                  anchorRect={emojiAnchorRect}
                  isDarkMode={isDarkMode}
                />
              )}
            </div>

          {isPrecheckTheme && !isElecTheme && (
            <div className="w-14 flex-shrink-0 flex items-center justify-center max-sm:order-3 max-sm:w-auto max-sm:gap-1 max-sm:pl-1">
              {/* スマホ幅では見出し行がないので、何の丸かを小さく添える */}
              <span className="hidden max-sm:inline text-[10px] font-bold opacity-80">インポート</span>
              {call.imported ? (
                <button
                  onClick={handleImportClick}
                  disabled={isCompleted}
                  className={`px-2 py-1 text-xs font-medium rounded transition ${
                    isCompleted
                      ? 'cursor-not-allowed bg-slate-100 text-slate-500'
                      : 'cursor-pointer bg-green-100 text-green-800 hover:bg-green-200'
                  }`}
                  title={canOperateChecks ? "クリックして解除" : ""}
                >
                  完了
                </button>
              ) : (
                <div className="relative h-5 w-5">
                  <button
                    className={`cursor-pointer h-5 w-5 rounded-full border-2 border-slate-400 bg-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                      isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]'
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                    disabled={isCompleted}
                    onClick={handleImportClick}
                    aria-label={`Mark import for call ${call.customerId}`}
                  />
                </div>
              )}
            </div>
          )}

          {!isPrecheckTheme && !isElecTheme && (
            <div data-call-notes className={`flex-1 min-w-0 truncate max-sm:order-5 max-sm:basis-full max-sm:flex-none max-sm:pl-1 max-sm:text-xs ${(call.notes ?? '').trim() ? '' : 'max-sm:hidden'} ${isCompleted ? 'line-through' : 'text-current/80'}`}>
              <button 
                onClick={(e) => {
                    e.stopPropagation();
                    if (isEditing) return;
                    onSelectCall(call);
                }} 
                disabled={isFieldDisabled} 
                className={`${editableFieldClasses} text-left cursor-pointer`} 
                title={replaceNoteLinks(call.notes ?? '', noteLinkApi?.titleOf)}
              >
                {replaceNoteLinks(call.notes ?? '', noteLinkApi?.titleOf) || '-'}
              </button>
            </div>
          )}

          {(isPrecheckTheme || isElecTheme) && (
            <div className="w-20 flex-shrink-0 flex items-center justify-center max-sm:order-3 max-sm:w-auto max-sm:gap-1 max-sm:pl-1">
              <span className="hidden max-sm:inline text-[10px] font-bold opacity-80">対応者</span>
              {call.prechecker ? (
                <button
                  onClick={handlePrecheckerClick}
                  disabled={isCompleted}
                  className={`px-2 py-1 text-xs font-medium rounded transition ${
                       isCompleted ? 'cursor-not-allowed bg-slate-100 text-slate-500' : 'cursor-pointer bg-green-100 text-green-800 hover:bg-green-200'
                  }`}
                  title={canOperateChecks ? "クリックして変更/解除" : ""}
                >
                  {call.prechecker}
                </button>
              ) : (
                <div className="relative h-5 w-5">
                  <button
                    className={`cursor-pointer h-5 w-5 rounded-full border-2 border-slate-400 bg-white transition-colors focus:outline-none focus:ring-2 focus:ring-offset-2 ${
                        isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]'
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                    disabled={isCompleted}
                    onClick={handlePrecheckerClick}
                    aria-label={`Mark precheck for call ${call.customerId}`}
                  />
                </div>
              )}
            </div>
          )}

          {showRequesterColumn && (
            <div className={`w-20 flex-shrink-0 truncate text-center max-sm:order-3 max-sm:w-auto max-sm:flex-1 max-sm:basis-0 max-sm:min-w-0 max-sm:text-right ${isCompleted ? 'line-through' : 'text-current/80'}`}>
                <button onClick={(e) => handleEditClick(e, 'requester')} disabled={isFieldDisabled} className={`${editableFieldClasses} text-center`} title="依頼者を編集">
                  {call.requester === call.assignee ? '' : call.requester}
                </button>
            </div>
          )}
          
          <div className="w-8 flex-shrink-0 flex items-center justify-center max-sm:order-1">
              <button
                  onClick={(e) => {
                      e.stopPropagation();
                      if (isCompleted) return;
                      setIsEditing((prev) => !prev);
                  }}
                  disabled={isCompleted}
                  className="p-1.5 text-current/60 rounded-full hover:enabled:bg-slate-200/60 hover:text-current/80 transition duration-300 disabled:cursor-not-allowed"
                  title="この依頼を編集する"
              >
                  <PencilIcon className="w-5 h-5" />
              </button>
          </div>
      </div>

      <div className={`grid transition-all duration-500 ease-in-out ${isEditing ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
          <div className="overflow-hidden">
              <div className="px-4 pb-3 pt-2 border-t border-slate-300/70 bg-slate-100/50">
                  <CallEditForm 
                      call={call}
                      onSave={handleSaveFull}
                      onCreateCall={handleCreateCallFromEdit}
                      onCancel={() => setIsEditing(false)}
                      members={members}
                      users={users}
                      isPrecheckTheme={isPrecheckTheme}
                      isElecTheme={isElecTheme}
                      currentUserName={currentUser.name}
                      currentUserIsElecChecker={!!currentUser.isElecChecker}
                      currentUserHasLineProduct={!!(currentUser.availableProducts ?? []).includes('回線')}
                      skipRankBackAsk={isOwnList}
                      isDarkMode={isDarkMode}
                  />
              </div>
          </div>
      </div>
      
      {editingState && createPortal(
        <InlineEditPopup
            field={editingState.field}
            call={call}
            onSave={handleSaveInline}
            onClose={handleClosePopup}
            targetRect={editingState.targetRect}
            members={members}
            users={users}
            isPrecheckTheme={isPrecheckTheme}
            isElecTheme={isElecTheme}
        />,
        document.body
      )}

      <ConfirmationModal
        isOpen={isConfirmationModalOpen}
        onClose={() => setConfirmationModalOpen(false)}
        onConfirm={handleConfirmComplete}
        title={isElecTheme && call.rank === 'プラチナIMP' ? '警告！' : nextLineRank ? 'ランクの確認' : '完了確認'}
        titleClassName={isElecTheme && call.rank === 'プラチナIMP' ? 'text-red-600' : nextLineRank ? 'text-amber-600' : 'text-slate-800'}
        confirmLabel={nextLineRank ? 'このまま完了' : '完了'}
        cancelLabel="キャンセル"
        extraLabel={nextLineRank ? `「${nextLineRank}」に変更` : undefined}
        onExtra={nextLineRank ? handleChangeToNextRank : undefined}
        extraDisabled={!canChangeToNextRank}
      >
        {nextLineRank ? (
          <div data-next-rank-confirm>
            <p className="font-bold text-amber-600">
              「{nextLineRank}」へのランク変更の誤りではありませんか？
            </p>
            <p className="mt-2">
              この案件のランクは<strong className="text-slate-800 mx-1">「{call.rank}」</strong>です。
              {nextIsHonkaku
                ? <>完了にするのではなく、ランクを「{nextLineRank}」に進める場合は、69から始まる申込番号を入力して、緑のボタンを押してください。</>
                : <>完了にするのではなく、ランクを「{nextLineRank}」に進める場合は、緑のボタンを押してください。</>}
            </p>
            <p className="mt-2">顧客ID: {call.customerId}</p>
            {nextIsHonkaku && (
              <div className="mt-3">
                <label className="block text-sm font-bold text-slate-700 mb-1">申込番号(「{nextLineRank}」に変更する場合)</label>
                <input
                  data-confirm-app-number
                  type="text"
                  value={confirmAppNumber}
                  onChange={(e) => setConfirmAppNumber(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter' && canChangeToNextRank) handleChangeToNextRank(); }}
                  placeholder="69から始まる申込番号を入力"
                  className="w-full px-3 py-2 border border-slate-300 rounded-md shadow-sm focus:ring-[#118f82] focus:border-[#118f82] transition text-slate-800"
                />
                {!canChangeToNextRank && (
                  <p data-confirm-app-number-hint className="mt-1 text-sm text-amber-600">
                    69から始まる申込番号を入力すると、「{nextLineRank}」に変更できます。
                  </p>
                )}
              </div>
            )}
          </div>
        ) : isElecTheme && call.rank === 'プラチナIMP' ? (
          <p className="text-red-600">
            この案件を完了してよろしいですか？
            追跡案件ではないかご確認ください。
            顧客ID: {call.customerId}
          </p>
        ) : (
          <p>顧客ID: <strong className="text-slate-800">{call.customerId}</strong> を完了しますか？</p>
        )}
      </ConfirmationModal>

      <AlertModal
        isOpen={!!permissionAlert}
        onClose={() => setPermissionAlert(null)}
        title="権限がありません"
      >
        <p>
          「{permissionAlert}」のチェックは、{isElecTheme ? '電気契確' : '回線前確'}の権限を持っているメンバーだけが操作できます。
        </p>
      </AlertModal>

      <ConfirmationModal
        isOpen={!!rankBackPending}
        onClose={() => setRankBackPending(null)}
        onConfirm={() => resolveRankBack(false)}
        title="ランクを見込に戻しますか?"
        confirmLabel="そのまま保存"
        confirmClassName="bg-slate-200 text-slate-700 hover:bg-slate-300"
        cancelLabel="キャンセル"
        extraLabel={`${absenteeToMikomRanks[call.rank] ?? '見込'}に戻す`}
        onExtra={() => resolveRankBack(true)}
      >
        <p data-rank-back-dialog>この案件のランクは「{call.rank}」です。</p>
        <p className="mt-2">「{absenteeToMikomRanks[call.rank] ?? '見込'}に戻す」を選ぶと、ランクが「{absenteeToMikomRanks[call.rank] ?? '見込'}」に変わり、留守回数も 0 に戻ります。</p>
      </ConfirmationModal>

      <ConfirmationModal
        isOpen={!!precheckerConflictCall}
        onClose={() => setPrecheckerConflictCall(null)}
        onConfirm={() => {
          if (precheckerConflictCall) {
            assignPrechecker(call, precheckerConflictCall);
          }
          setPrecheckerConflictCall(null);
        }}
        title="対応者の重複"
        confirmLabel="この案件に切り替える"
        cancelLabel="キャンセル"
      >
        <p>
          既に別の案件（
          <strong className="text-slate-800">
            {precheckerConflictCall?.assignee === PRECHECKER_ASSIGNEE_NAME ? '回線前確' : '電気契確'}
            ・顧客ID: {precheckerConflictCall?.customerId}
          </strong>
          ）で対応者になっています。
        </p>
        <p className="mt-2">
          こちらの顧客ID: <strong className="text-slate-800">{call.customerId}</strong> の対応者に切り替えますか？
          <br />
          （切り替えると、元の案件の対応者は解除されます）
        </p>
      </ConfirmationModal>
    </li>
  );
};

export default CallListItem;
