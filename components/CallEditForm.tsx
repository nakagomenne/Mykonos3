import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { CallRequest, ListType, Rank, User } from '../types';
import { LIST_TYPE_OPTIONS, ALL_TIME_OPTIONS, PRECHECK_ALL_TIME_OPTIONS, TODAY_ONLY_TIME_OPTIONS, NON_PRECHECK_RANK_OPTIONS, PRECHECK_RANK_OPTIONS, ELEC_RANK_OPTIONS, ELEC_AP_RETURN_RANK_OPTIONS, PRECHECKER_ASSIGNEE_NAME, ELEC_ASSIGNEE_NAME, JIRA_TRACKING_TARGET_RANKS, filterLineRankOptions } from '../constants';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import AlertModal from './AlertModal';
import ConfirmationModal from './ConfirmationModal';
import RankSelector from './RankSelector';
import EmojiPicker from './EmojiPicker';

interface CallEditFormProps {
  call: CallRequest;
  onSave: (updatedData: Partial<Omit<CallRequest, 'id'>>) => void;
  onCreateCall?: (data: Partial<Omit<CallRequest, 'id'>>) => void;
  onCancel: () => void;
  members: string[];
  users?: User[];
  isPrecheckTheme?: boolean;
  isElecTheme?: boolean;
  currentUserName?: string;
  currentUserIsElecChecker?: boolean;
  currentUserHasLineProduct?: boolean;
  /** 見込留守のまま保存するときの「見込に戻しますか?」を聞かない(自分の案件一覧で開いているとき) */
  skipRankBackAsk?: boolean;
  isDarkMode?: boolean;
}

/** 見込留守のランク → もとの見込のランク */
const ABSENTEE_TO_MIKOMI_RANK: Record<string, Rank> = {
  '見込S留守': '見込S',
  '見込A留守': '見込A',
  '見込B留守': '見込B',
  '見込C留守': '見込C',
};

const SLIDER_MIN = 11 * 60; // 11:00
const SLIDER_MAX = 21 * 60; // 21:00

const minutesToTime = (mins: number): string => {
  const h = Math.floor(mins / 60).toString().padStart(2, '0');
  const m = (mins % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
};

const roundTo15 = (t: string): string => {
  const m = t.match(/^(\d{2}):(\d{2})$/);
  if (!m) return t;
  const totalMins = parseInt(m[1]) * 60 + parseInt(m[2]);
  const rounded = Math.round(totalMins / 15) * 15;
  const clamped = Math.max(SLIDER_MIN, Math.min(SLIDER_MAX, rounded));
  return minutesToTime(clamped);
};

const isSpecialTime = (t: string) => !/^\d{2}:\d{2}$/.test(t);

const CallEditForm: React.FC<CallEditFormProps> = ({ call, onSave, onCreateCall, onCancel, members, users = [], isPrecheckTheme = false, isElecTheme = false, skipRankBackAsk = false, currentUserName, currentUserIsElecChecker = false, currentUserHasLineProduct = false, isDarkMode = false }) => {
  const [customerId, setCustomerId] = useState(call.customerId);
  const [assignee, setAssignee] = useState(call.assignee);
  const [requester, setRequester] = useState(call.requester);
  const [listType, setListType] = useState<ListType | ''>(call.listType);
  const [rank, setRank] = useState<Rank>(call.rank);
  const [date, setDate] = useState(call.dateTime.split('T')[0]);
  const [time, setTime] = useState(call.dateTime.split('T')[1]);
  const [notes, setNotes] = useState(call.notes);
  const [emoji, setEmoji] = useState(call.emoji ?? '');
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const [emojiAnchorRect, setEmojiAnchorRect] = useState<DOMRect | null>(null);
  const [isStrict, setIsStrict] = useState(call.isStrict ?? false);
  const [isDetailedTime, setIsDetailedTime] = useState(call.isDetailedTime ?? false);
  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [alertContent, setAlertContent] = useState({ title: '', message: '' });

  // AP戻し / 回線受注 / 電気受注 チェック状態
  const [isApReturn, setIsApReturn] = useState(false);
  /** 見込留守の案件を保存するときに「見込に戻しますか?」と聞いている間、保存しようとしている中身 */
  const [rankBackPending, setRankBackPending] = useState<Partial<Omit<CallRequest, 'id'>> | null>(null);
  const [isLineOrder, setIsLineOrder] = useState(false);
  const [isElecOrder, setIsElecOrder] = useState(false);

  // call prop が外部（インライン編集など）で更新されたとき、フォームの state を同期する
  useEffect(() => {
    setCustomerId(call.customerId);
    setAssignee(call.assignee);
    setRequester(call.requester);
    setListType(call.listType);
    setRank(call.rank);
    setDate(call.dateTime.split('T')[0]);
    setTime(call.dateTime.split('T')[1]);
    setNotes(call.notes);
    setEmoji(call.emoji ?? '');
    setIsStrict(call.isStrict ?? false);
    setIsDetailedTime(call.isDetailedTime ?? false);
    setIsApReturn(false);
    setIsLineOrder(false);
    setIsElecOrder(false);
  }, [call.id, call.customerId, call.assignee, call.requester, call.listType, call.rank, call.dateTime, call.notes, call.emoji, call.isStrict, call.isDetailedTime]);

  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);

  // カレンダーポップアップ
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarDisplayDate, setCalendarDisplayDate] = useState(() => new Date());
  const dateInputRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const [calendarPosition, setCalendarPosition] = useState<{ top: number; left: number } | null>(null);

  // 担当者の非稼働日セット
  const assigneeNonWorkingDays = useMemo(() => {
    const user = users.find(u => u.name === assignee);
    return new Set(user?.nonWorkingDays || []);
  }, [assignee, users]);

  // カレンダーグリッド生成
  const calendarGrid = useMemo(() => {
    const safeDate = (calendarDisplayDate instanceof Date && !isNaN(calendarDisplayDate.getTime()))
      ? calendarDisplayDate : new Date();
    const year = safeDate.getFullYear();
    const month = safeDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const grid: (Date | null)[][] = [];
    let day = 1;
    for (let i = 0; i < 6; i++) {
      const week: (Date | null)[] = [];
      for (let j = 0; j < 7; j++) {
        if (i === 0 && j < firstDayOfMonth) week.push(null);
        else if (day > daysInMonth) week.push(null);
        else { week.push(new Date(year, month, day)); day++; }
      }
      grid.push(week);
      if (day > daysInMonth) break;
    }
    return grid;
  }, [calendarDisplayDate]);

  const safeCalendarDisplayDate = (calendarDisplayDate instanceof Date && !isNaN(calendarDisplayDate.getTime()))
    ? calendarDisplayDate : new Date();

  // カレンダー外クリックで閉じる
  useEffect(() => {
    if (!isCalendarOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        calendarRef.current && !calendarRef.current.contains(e.target as Node) &&
        dateInputRef.current && !dateInputRef.current.contains(e.target as Node)
      ) setIsCalendarOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isCalendarOpen]);

  // date が変わったらカレンダー表示月を同期
  useEffect(() => {
    if (date) {
      const d = new Date(date + 'T00:00:00');
      if (!isNaN(d.getTime())) setCalendarDisplayDate(d);
    }
  }, [date]);

  // AP戻し チェック ON/OFF
  const handleApReturnChange = (checked: boolean) => {
    // 電気受注チェックと排他制御：AP戻しをONにする際は電気受注をOFF
    if (checked && isElecOrder) {
      setIsElecOrder(false);
    }
    setIsApReturn(checked);
    if (checked) {
      // ランク → 通常選択肢「立ち上げ」
      setRank('立ち上げ');
      // 担当者 → 元の依頼者（call.requester）
      setAssignee(call.requester);
      // 依頼者 → チェックを入れたメンバー（currentUserName）
      if (currentUserName) setRequester(currentUserName);
      // 日時 → 今日の「このあとOK」
      setDate(today);
      setTime('このあとOK');
      // 備考 → 先頭に2行改行を追加
      setNotes(prev => '\n\n' + prev);
    } else {
      // 元の値に戻す
      setRank(call.rank);
      setAssignee(call.assignee);
      setRequester(call.requester);
      setDate(call.dateTime.split('T')[0]);
      setTime(call.dateTime.split('T')[1]);
      setNotes(call.notes);
    }
  };

  // 回線受注 チェック ON/OFF
  const handleLineOrderChange = (checked: boolean) => {
    setIsLineOrder(checked);
    if (checked) {
      // ランク → 前確選択肢「SB光前確」
      setRank('SB光前確');
      // 担当者 → 回線前確
      setAssignee(PRECHECKER_ASSIGNEE_NAME);
      // 依頼者 → チェックを入れたメンバー（currentUserName）
      if (currentUserName) setRequester(currentUserName);
      // 日時 → 今日の「順次」
      setDate(today);
      setTime('順次');
      // 備考 → 先頭に2行改行を追加
      setNotes(prev => '\n\n' + prev);
      // ★ クリア
      setEmoji('');
      // 厳守 → いったん外す(もとの案件の厳守は、前確依頼には引き継がない。
      //   前確依頼を厳守にしたいときは、このあと「厳守」にチェックを入れ直す)
      setIsStrict(false);
    } else {
      // 元の値に戻す
      setIsStrict(call.isStrict ?? false);
      setRank(call.rank);
      setAssignee(call.assignee);
      setRequester(call.requester);
      setDate(call.dateTime.split('T')[0]);
      setTime(call.dateTime.split('T')[1]);
      setNotes(call.notes);
    }
  };

  // 電気受注 チェック ON/OFF
  const handleElecOrderChange = (checked: boolean) => {
    // AP戻しと排他制御：電気受注をONにする際はAP戻しをOFF
    if (checked && isApReturn) {
      setIsApReturn(false);
    }
    setIsElecOrder(checked);
    if (checked) {
      setRank('ジライフ契確');
      setAssignee(ELEC_ASSIGNEE_NAME);
      if (currentUserName) setRequester(currentUserName);
      setDate(today);
      setTime('順次');
      setNotes(prev => '\n\n' + prev);
      setEmoji('');
    } else {
      setRank(call.rank);
      setAssignee(call.assignee);
      setRequester(call.requester);
      setDate(call.dateTime.split('T')[0]);
      setTime(call.dateTime.split('T')[1]);
      setNotes(call.notes);
    }
  };

  // AP戻し時は通常ランク選択肢、回線受注時は前確ランク選択肢、電気受注時は電気ランク選択肢
  // 電気タブでAP戻し時は専用選択肢（立ち上げ・キャッチ）
  const effectiveIsPrecheckForRank = isLineOrder ? true : isApReturn ? false : isPrecheckTheme;

  // 回線前確・電気契確の案件(このタブの案件、または「回線受注」「電気受注」で新しく作る案件)は「順次」、
  // それ以外(AP戻しで営業に返す場合を含む)は「このあとOK」を選択肢に出す
  const usesPrecheckTimes = isApReturn ? false : (assignee === PRECHECKER_ASSIGNEE_NAME || assignee === ELEC_ASSIGNEE_NAME || isLineOrder || isElecOrder || isPrecheckTheme || isElecTheme);
  const baseTimeOptions = usesPrecheckTimes ? PRECHECK_ALL_TIME_OPTIONS : ALL_TIME_OPTIONS;
  // 以前の選択肢で保存された時間(例: 前確の「このあとOK」)も、そのまま表示できるようにする
  const timeOptions = time && /^\D/.test(time) && !baseTimeOptions.includes(time) ? [time, ...baseTimeOptions] : baseTimeOptions;

  const rankOptionsForEdit = useMemo(() => {
    // SB光・AIR の 前確／後確／本確 は、保存されているランク(call.rank)から1段ずつだけ選べる
    const options = filterLineRankOptions(isElecTheme && isApReturn ? ELEC_AP_RETURN_RANK_OPTIONS
      : isElecOrder || isElecTheme ? ELEC_RANK_OPTIONS
      : effectiveIsPrecheckForRank ? PRECHECK_RANK_OPTIONS
      : NON_PRECHECK_RANK_OPTIONS, call.rank);
    if (!options.includes(rank)) {
      return [rank, ...options];
    }
    return options;
  }, [effectiveIsPrecheckForRank, isElecOrder, isElecTheme, isApReturn, rank, call.rank]);

  // listType に対応する商材キーを返す
  const requiredProduct = useMemo((): string | null => {
    if (!listType) return null;
    if (listType === '回線') return '回線';
    if (['MF', 'OK', 'NG'].includes(listType)) return '水';
    if (listType === '保険') return '保険';
    return null;
  }, [listType]);

  // AP戻し・回線受注チェック時は担当者選択肢を拡張（回線前確 or 元の依頼者が含まれるよう）
  // 通常時はリスト種別の商材でフィルタリング
  const baseAssigneeOptions = useMemo(() => {
    if (isApReturn || isLineOrder || isElecOrder) {
      const base = [...members];
      if (isApReturn && call.requester && !base.includes(call.requester)) {
        base.push(call.requester);
      }
      if (isLineOrder && !base.includes(PRECHECKER_ASSIGNEE_NAME)) {
        base.push(PRECHECKER_ASSIGNEE_NAME);
      }
      if (isElecOrder && !base.includes(ELEC_ASSIGNEE_NAME)) {
        base.push(ELEC_ASSIGNEE_NAME);
      }
      return base;
    }
    // 担当者が回線前確の場合は回線前確を選択肢の先頭に固定（商材フィルタを適用しない）
    if (call.assignee === PRECHECKER_ASSIGNEE_NAME) {
      const base = members.filter(name => name !== PRECHECKER_ASSIGNEE_NAME);
      return [PRECHECKER_ASSIGNEE_NAME, ...base];
    }
    // 担当者が電気契確の場合も同様
    if (call.assignee === ELEC_ASSIGNEE_NAME) {
      const base = members.filter(name => name !== ELEC_ASSIGNEE_NAME);
      return [ELEC_ASSIGNEE_NAME, ...base];
    }
    // 商材フィルタリング
    if (requiredProduct && users.length > 0) {
      return members.filter(name => {
        const user = users.find(u => u.name === name);
        if (!user) return false;
        const products = user.availableProducts ?? [];
        // 回線の場合は回線前確権限のあるメンバーも含める
        if (requiredProduct === '回線' && user.isLinePrechecker) return true;
        if (products.length === 0) return false;
        return products.includes(requiredProduct);
      });
    }
    return [...members];
  }, [members, users, isApReturn, isLineOrder, isElecOrder, call.assignee, call.requester, requiredProduct]);

  // 非稼働日フィルター：選択中の予定日が非稼働日のメンバーは担当者候補から除外する。
  // ただし、現在選択中の担当者は選択肢から消えて値が不正にならないよう残す。
  // その日が非稼働日のメンバーも選べる(保存するときに、確認のダイアログが出る)
  const assigneeOptions = baseAssigneeOptions;

  // listType が変わったとき、現在の担当者がフィルタ後リストにいなければ先頭に切り替え
  // ただし担当者が回線前確の場合は自動切り替えしない（AP戻しチェック時のみ切り替わる）
  useEffect(() => {
    if (isApReturn || isLineOrder || isElecOrder) return;
    if (assignee === PRECHECKER_ASSIGNEE_NAME || assignee === ELEC_ASSIGNEE_NAME) return;
    if (assigneeOptions.length > 0 && !assigneeOptions.includes(assignee)) {
      setAssignee(assigneeOptions[0]);
    }
  }, [assigneeOptions]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    // リスト種別は、もともと空の案件(一括タスクで作った案件など)なら、空のままでも保存できる
    // (備考だけを直したいときに、「必須項目を入力してください」で止まらないように)
    const listTypeMissing = !listType && !!call.listType;
    if (!customerId || !assignee || listTypeMissing || !date || !time) {
        setAlertContent({ title: '入力エラー', message: '必須項目をすべて入力してください。' });
        setIsAlertOpen(true);
        return;
    }
    
    if (TODAY_ONLY_TIME_OPTIONS.includes(time) && date !== today) {
        setAlertContent({ title: '日付エラー', message: `「${time}」が選択されている場合、日付は本日である必要があります。` });
        setIsAlertOpen(true);
        return;
    }

    // 電気受注チェック時：元案件は変更せず新規作成してフォームを閉じる
    if (isElecOrder && onCreateCall) {
      onCreateCall({
        customerId,
        assignee,
        requester,
        listType,
        rank,
        dateTime: `${date}T${time}`,
        notes,
        emoji,
        isStrict,
        isDetailedTime,
        absenceCount: 0,
      });
      onCancel(); // フォームを閉じる（CallListItem側でsetIsEditing(false)も呼ばれるが念のため）
      return;
    }

    // 電気契確タブでランクが「ジライフ契確」から追跡系ランクに変更された場合：
    //   ・日時を当日+待機中に変更
    //   ・対応者（prechecker）を未選択にリセット
    const isJiraTrackingTransition =
      isElecTheme &&
      call.rank === 'ジライフ契確' &&
      JIRA_TRACKING_TARGET_RANKS.includes(rank) &&
      rank !== call.rank;
    const jiraTrackingDateTime = (() => {
      if (!isJiraTrackingTransition) return null;
      const now = new Date();
      const localNow = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
      const todayStr = localNow.toISOString().split('T')[0];
      return `${todayStr}T待機中`;
    })();

    const payload: Partial<Omit<CallRequest, 'id'>> = {
      customerId,
      assignee,
      requester,
      listType: listType as ListType,
      rank,
      dateTime: jiraTrackingDateTime ?? `${date}T${time}`,
      notes,
      emoji,
      isStrict,
      isDetailedTime,
      // 回線受注チェック時：留守回数リセット・★クリア・作成日時を現在時刻に更新
      ...(isLineOrder ? {
        absenceCount: 0,
        createdAt: new Date().toISOString(),
      } : {}),
      ...(isJiraTrackingTransition && call.prechecker ? { prechecker: '' } : {}),
    };
    // 見込留守のランクのまま保存しようとしているときは、見込に戻すかを先に聞く
    // (自分でランクを変えたときと、自分の案件一覧で開いているときは、聞かない)
    if (!skipRankBackAsk && rank === call.rank && ABSENTEE_TO_MIKOMI_RANK[rank]) {
      setRankBackPending(payload);
      return;
    }
    onSave(payload);
  };
  
  const mainColorClassLight = isElecTheme ? 'text-[#2d5a9e]/80' : isPrecheckTheme ? 'text-[#118f82]/80' : 'text-[#0193be]/80';
  const mainRingClass = isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]';
  const mainBorderClass = isElecTheme ? 'focus:border-[#2d5a9e]' : isPrecheckTheme ? 'focus:border-[#118f82]' : 'focus:border-[#0193be]';
  const mainBgClass = isElecTheme ? 'bg-[#2d5a9e]' : isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]';
  const mainHoverBgClass = isElecTheme ? 'hover:bg-[#1e4080]' : isPrecheckTheme ? 'hover:bg-[#0e7268]' : 'hover:bg-[#017a9a]';
  const mainColorClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
  const checkboxColor = isElecTheme ? 'accent-[#2d5a9e]' : isPrecheckTheme ? 'accent-[#118f82]' : 'accent-[#0193be]';

  // カレンダーポップアップ JSX
  const CalendarPopup = isCalendarOpen && calendarPosition ? createPortal(
    <div
      ref={calendarRef}
      className={`fixed z-[9999] rounded-lg shadow-xl border p-3 w-72 ${isDarkMode ? 'bg-[#0f1623] border-slate-600' : 'bg-white border-slate-200'}`}
      style={{ top: calendarPosition.top, left: calendarPosition.left }}
      onClick={e => e.stopPropagation()}
    >
      <div className="flex items-center justify-between mb-2">
        <button type="button" onClick={() => setCalendarDisplayDate(d => { const s = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(); return new Date(s.getFullYear(), s.getMonth() - 1, 1); })} className={`p-1 rounded-full transition ${isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-slate-100'}`}>
          <ChevronLeftIcon className={`w-5 h-5 ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`} />
        </button>
        <div className={`font-semibold ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>
          {safeCalendarDisplayDate.getFullYear()}年 {safeCalendarDisplayDate.getMonth() + 1}月
        </div>
        <button type="button" onClick={() => setCalendarDisplayDate(d => { const s = (d instanceof Date && !isNaN(d.getTime())) ? d : new Date(); return new Date(s.getFullYear(), s.getMonth() + 1, 1); })} className={`p-1 rounded-full transition ${isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-slate-100'}`}>
          <ChevronRightIcon className={`w-5 h-5 ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`} />
        </button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs">
        {['日', '月', '火', '水', '木', '金', '土'].map(day => (
          <div key={day} className={`font-medium py-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>{day}</div>
        ))}
        {calendarGrid.flat().map((dayDate, index) => {
          if (!dayDate) return <div key={`empty-${index}`} />;
          const dateStr = `${dayDate.getFullYear()}-${(dayDate.getMonth() + 1).toString().padStart(2, '0')}-${dayDate.getDate().toString().padStart(2, '0')}`;
          const isNonWorking = assigneeNonWorkingDays.has(dateStr);
          const isSelected = dateStr === date;
          const localToday = new Date(); localToday.setHours(0,0,0,0);
          const dayDateObj = new Date(dayDate); dayDateObj.setHours(0,0,0,0);
          const isTodayDate = dayDateObj.getTime() === localToday.getTime();
          const isPast = dayDateObj < localToday;
          // 非稼働日も選べる(色を薄くして知らせる。保存するときに、確認のダイアログが出る)
          const isDisabled = isPast;
          let cls = isDarkMode ? 'text-slate-200 hover:bg-slate-700' : 'text-slate-700 hover:bg-sky-100';
          if (isNonWorking && !isPast && !isSelected) {
            cls = isDarkMode ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-slate-200 text-slate-500 hover:bg-slate-300';
          } else if (isPast) {
            cls = isDarkMode ? 'bg-slate-800 text-slate-600 cursor-not-allowed' : 'bg-slate-200 text-slate-400 cursor-not-allowed';
          } else if (isSelected) {
            cls = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
          } else if (isTodayDate) {
            cls = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
          }
          return (
            <div key={dateStr} className="py-1 flex justify-center items-center">
              <button
                type="button"
                onClick={() => { setDate(dateStr); setIsCalendarOpen(false); }}
                className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors duration-200 text-sm focus:outline-none focus:ring-2 focus:ring-offset-1 ${mainRingClass} ${cls}`}
                disabled={isDisabled}
                data-non-working={isNonWorking && !isPast ? '' : undefined}
                title={isNonWorking && !isPast ? '担当者の非稼働日です(選べます。保存するときに確認が出ます)' : undefined}
              >
                {dayDate.getDate()}
              </button>
            </div>
          );
        })}
      </div>
      {assigneeNonWorkingDays.size > 0 && (
        <div className={`mt-2 pt-2 border-t ${isDarkMode ? 'border-slate-600' : 'border-slate-200'} flex items-center gap-1.5 text-xs ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
          <span className="inline-block w-3 h-3 rounded-sm bg-slate-200 border border-slate-400 flex-shrink-0" />
          非稼働日
        </div>
      )}
    </div>,
    document.body
  ) : null;

  // ダークモード対応フィールドクラス
  const fieldBg      = isDarkMode ? 'bg-[#0f1623]'    : 'bg-white';
  const fieldBorder  = isDarkMode ? 'border-slate-600' : 'border-slate-300';
  const fieldDivider = isDarkMode ? 'border-slate-600' : 'border-slate-300';

  const inputClass   = `w-full px-2 py-1.5 border ${fieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${fieldBg} ${mainColorClass}`;
  const selectClass  = `w-full px-2 py-1.5 border ${fieldBorder} rounded-md shadow-sm ${fieldBg} ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`;
  const timeSelectClass = `w-1/2 px-2 py-1.5 border-0 border-l ${fieldDivider} rounded-r-md ${fieldBg} focus:ring-0 transition ${mainColorClass}`;
  const cancelBtnClass = isDarkMode
    ? 'bg-[#0f1623] text-slate-300 border border-slate-600 font-bold py-2 px-4 rounded-lg hover:bg-slate-700 transition'
    : 'bg-white text-slate-700 border border-slate-300 font-bold py-2 px-4 rounded-lg hover:bg-slate-50 transition';

  // AP戻し・回線受注 チェックボックスのスタイル
  const specialCheckBg = isDarkMode ? 'bg-[#1a2236] border-slate-600' : 'bg-slate-50 border-slate-200';

  return (
    <>
      {CalendarPopup}
      <form onSubmit={handleSubmit} className="space-y-3 text-sm">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`edit-customerId-${call.id}`} className={`block text-xs font-medium ${mainColorClassLight} mb-1`}>顧客ID</label>
            <input type="text" id={`edit-customerId-${call.id}`} value={customerId} onChange={(e) => setCustomerId(e.target.value)} required className={inputClass} />
          </div>
          <div>
            <label htmlFor={`edit-assignee-${call.id}`} className={`block text-xs font-medium ${mainColorClassLight} mb-1`}>担当者</label>
            <select id={`edit-assignee-${call.id}`} value={assignee} onChange={(e) => { setAssignee(e.target.value); if (currentUserName) setRequester(currentUserName); }} required className={selectClass}
              disabled={isApReturn || isLineOrder}
            >
              {assigneeOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className={`block text-xs font-medium ${mainColorClassLight} mb-1`}>予定日時</label>
            <div className={`flex items-center border ${fieldBorder} rounded-md shadow-sm focus-within:ring-1 ${isElecTheme ? 'focus-within:ring-[#2d5a9e] focus-within:border-[#2d5a9e]' : isPrecheckTheme ? 'focus-within:ring-[#118f82] focus-within:border-[#118f82]' : 'focus-within:ring-[#0193be] focus-within:border-[#0193be]'} transition`}>
              <div ref={dateInputRef} className="relative w-1/2">
                <button
                  type="button"
                  onClick={() => {
                    const rect = dateInputRef.current?.getBoundingClientRect();
                    if (rect) {
                      let top = rect.bottom + 4;
                      let left = rect.left;
                      if (top + 320 > window.innerHeight - 8) top = rect.top - 324;
                      if (left + 288 > window.innerWidth - 8) left = window.innerWidth - 296;
                      setCalendarPosition({ top, left });
                    }
                    setIsCalendarOpen(prev => !prev);
                  }}
                  className={`w-full px-2 py-1.5 rounded-l-md text-left ${fieldBg} ${mainColorClass} focus:outline-none`}
                >
                  {date || '日付を選択'}
                </button>
              </div>
              {/* isDetailedTime ON: 1分単位 select / OFF: 通常 select */}
              {isDetailedTime && !isSpecialTime(time) ? (
                <select
                  value={time}
                  onChange={(e) => { setTime(e.target.value); if (e.target.value === '待機中') { setIsStrict(false); setIsDetailedTime(false); } }}
                  className={timeSelectClass}
                >
                  {Array.from({ length: (SLIDER_MAX - SLIDER_MIN) + 1 }, (_, i) => minutesToTime(SLIDER_MIN + i)).map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              ) : (
                <select value={time} onChange={(e) => { setTime(e.target.value); if (e.target.value === '待機中') { setIsStrict(false); setIsDetailedTime(false); } }} required className={timeSelectClass}>
                  {timeOptions.map(slot => <option key={slot} value={slot}>{slot}</option>)}
                </select>
              )}
            </div>
            {/* 厳守 / 詳細な時設 チェックボックス */}
            <div className="mt-2 flex items-center gap-5">
              <label className={`flex items-center gap-1.5 text-sm font-medium cursor-pointer select-none ${mainColorClassLight}`}>
                <input
                  type="checkbox"
                  checked={isStrict}
                  onChange={e => setIsStrict(e.target.checked)}
                  className={`w-4 h-4 ${checkboxColor} cursor-pointer`}
                />
                <span>厳守</span>
              </label>
              <label className={`flex items-center gap-1.5 text-sm font-medium cursor-pointer select-none ${mainColorClassLight}`}>
                <input
                  type="checkbox"
                  checked={isDetailedTime}
                  onChange={e => {
                    const next = e.target.checked;
                    setIsDetailedTime(next);
                    if (!next) {
                      if (!isSpecialTime(time)) setTime(roundTo15(time));
                    } else {
                      if (isSpecialTime(time)) setTime('11:00');
                    }
                  }}
                  className="w-4 h-4 cursor-pointer"
                />
                <span>詳細な時設</span>
              </label>
            </div>
          </div>
          <div className="md:col-span-2">
            <RankSelector
              value={rank}
              options={rankOptionsForEdit}
              onChange={(r) => setRank(r)}
              required
              label="ランク"
              mainColorClassLight={mainColorClassLight}
              isDarkMode={isDarkMode}
            />
          </div>
          <div>
            <label htmlFor={`edit-listType-${call.id}`} className={`block text-xs font-medium ${mainColorClassLight} mb-1`}>リスト種別</label>
            <select id={`edit-listType-${call.id}`} value={listType} onChange={(e) => setListType(e.target.value as ListType | '')} required={!!call.listType} className={selectClass}>
              {/* もともと空の案件は、空のことが分かるように「未設定」を出す(出さないと、空なのに先頭の「回線」が選ばれているように見える) */}
              {!call.listType && <option value="">未設定</option>}
              {LIST_TYPE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`edit-requester-${call.id}`} className={`block text-xs font-medium ${mainColorClassLight} mb-1`}>依頼者</label>
            <select id={`edit-requester-${call.id}`} value={requester} onChange={(e) => setRequester(e.target.value)} required className={selectClass}
              disabled={isApReturn || isLineOrder}
            >
              {members
                .filter(opt => {
                  if (isApReturn || isLineOrder) return true; // チェック時は全員表示
                  return opt === currentUserName || opt === call.requester || opt === assignee;
                })
                .map(opt => <option key={opt} value={opt}>{opt}</option>)}
            </select>
          </div>
        </div>

        {/* ── AP戻し / 回線受注 / 電気受注チェック ── */}
        {/* AP戻し: 担当者が回線前確 or 電気契確の案件のみ表示 */}
        {(assignee === PRECHECKER_ASSIGNEE_NAME || assignee === ELEC_ASSIGNEE_NAME) && (
          <div className={`border rounded-lg px-3 py-2.5 ${specialCheckBg}`}>
            <label className={`flex items-center gap-2 ${isElecOrder ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} select-none`}>
              <input
                type="checkbox"
                checked={isApReturn}
                onChange={e => handleApReturnChange(e.target.checked)}
                disabled={isElecOrder}
                className="w-4 h-4 accent-[#0193be] cursor-pointer disabled:cursor-not-allowed"
              />
              <span className={`text-sm font-bold text-[#0193be]`}>AP戻し</span>
            </label>
          </div>
        )}

        {/* 回線受注: 電気タブ・前確タブ以外、かつ回線商材を持つ、かつ回線リスト種別の場合に表示 */}
        {!isPrecheckTheme && !isElecTheme && currentUserHasLineProduct && listType === '回線' && (
          <div className={`border rounded-lg px-3 py-2.5 ${specialCheckBg}`}>
            <label className={`flex items-center gap-2 cursor-pointer select-none`}>
              <input
                type="checkbox"
                checked={isLineOrder}
                onChange={e => handleLineOrderChange(e.target.checked)}
                className="w-4 h-4 accent-[#118f82] cursor-pointer"
              />
              <span className={`text-sm font-bold text-[#118f82]`}>回線受注</span>
            </label>
          </div>
        )}

        {/* 電気受注チェック: 電気タブ以外では全員に表示（電気タブ自体では不要） */}
        {!isElecTheme && (
          <div className={`border rounded-lg px-3 py-2.5 ${specialCheckBg}`}>
            <label className={`flex items-center gap-2 ${isApReturn ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'} select-none`}>
              <input
                type="checkbox"
                checked={isElecOrder}
                onChange={e => handleElecOrderChange(e.target.checked)}
                disabled={isApReturn}
                className="w-4 h-4 accent-[#2d5a9e] cursor-pointer disabled:cursor-not-allowed"
              />
              <span className={`text-sm font-bold text-[#2d5a9e]`}>電気受注</span>
            </label>
            {isElecOrder && (
              <p className={`text-xs mt-1 ml-6 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>元案件は変更せず「電気契確」担当で新規作成します</p>
            )}
          </div>
        )}

        <div>
          {/* 絵文字ピッカー */}
          <div className="mb-1.5 flex items-center gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setEmojiAnchorRect(rect);
                setIsEmojiPickerOpen(prev => !prev);
              }}
              className={`text-xs px-2 py-0.5 rounded border font-medium transition flex items-center gap-1 ${
                isDarkMode
                  ? 'border-slate-500 bg-slate-700 hover:bg-slate-600 text-white'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-600'
              }`}
            >
              <span>★</span>
              {emoji ? <span className="text-base leading-none">{emoji}</span> : <span className="text-slate-400 text-xs">未選択</span>}
            </button>
            {emoji && (
              <button
                type="button"
                onClick={() => setEmoji('')}
                className="text-xs text-slate-400 hover:text-slate-600 transition"
              >
                クリア
              </button>
            )}
          </div>
          {isEmojiPickerOpen && emojiAnchorRect && (
            <EmojiPicker
              value={emoji}
              onChange={(em) => setEmoji(em)}
              onClose={() => setIsEmojiPickerOpen(false)}
              anchorRect={emojiAnchorRect}
              isDarkMode={isDarkMode}
            />
          )}
          <div className="flex items-center justify-between mb-1">
            <label htmlFor={`edit-notes-${call.id}`} className={`block text-xs font-medium ${mainColorClassLight}`}>備考</label>
          </div>
          <textarea id={`edit-notes-${call.id}`} value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className={`w-full px-2 py-1.5 border ${fieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${fieldBg} ${mainColorClass}`}></textarea>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onCancel} className={cancelBtnClass}>キャンセル</button>
          <button type="submit" className={`${mainBgClass} text-white font-bold py-2 px-4 rounded-lg ${mainHoverBgClass} transition`}>保存</button>
        </div>
      </form>
      <AlertModal
        isOpen={isAlertOpen}
        onClose={() => setIsAlertOpen(false)}
        title={alertContent.title}
      >
        <p>{alertContent.message}</p>
      </AlertModal>
      <ConfirmationModal
        isOpen={!!rankBackPending}
        onClose={() => setRankBackPending(null)}
        onConfirm={() => { const p = rankBackPending; setRankBackPending(null); if (p) onSave(p); }}
        title="ランクを見込に戻しますか?"
        confirmLabel="そのまま保存"
        confirmClassName="bg-slate-200 text-slate-700 hover:bg-slate-300"
        cancelLabel="キャンセル"
        extraLabel={`${ABSENTEE_TO_MIKOMI_RANK[call.rank] ?? '見込'}に戻す`}
        onExtra={() => { const p = rankBackPending; setRankBackPending(null); if (p) onSave({ ...p, rank: ABSENTEE_TO_MIKOMI_RANK[call.rank] ?? p.rank, absenceCount: 0 }); }}
      >
        <p data-rank-back-dialog>この案件のランクは「{call.rank}」です。</p>
        <p className="mt-2">「{ABSENTEE_TO_MIKOMI_RANK[call.rank] ?? '見込'}に戻す」を選ぶと、ランクが「{ABSENTEE_TO_MIKOMI_RANK[call.rank] ?? '見込'}」に変わり、留守回数も 0 に戻ります。</p>
      </ConfirmationModal>
    </>
  );
};

export default CallEditForm;
