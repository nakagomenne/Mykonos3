import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CallRequest, ListType, Rank, User } from '../types';
import { RANK_OPTIONS, TIME_SLOTS, AVAILABILITY_STATUS_STYLES, ALL_TIME_OPTIONS, PRECHECK_ALL_TIME_OPTIONS, TODAY_ONLY_TIME_OPTIONS, LIST_TYPE_OPTIONS, PRECHECK_RANK_OPTIONS, PRECHECKER_ASSIGNEE_NAME, NON_PRECHECK_RANK_OPTIONS, ELEC_RANK_OPTIONS, ELEC_ASSIGNEE_NAME, LINE_HONKAKU_RANKS } from '../constants';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';
import AlertModal from './AlertModal';
import ConfirmationModal from './ConfirmationModal';
import RankSelector from './RankSelector';
import EmojiPicker from './EmojiPicker';

interface CallRequestFormProps {
  onAddCall: (call: Omit<CallRequest, 'id' | 'status' | 'createdAt'>) => boolean | Promise<boolean>;
  defaultAssignee?: string;
  currentUser: string;
  users: User[];
  /** 担当者ソート用に渡す案件一覧（enableProductFiltering=true 時のみ使用） */
  calls?: CallRequest[];
  formResetCounter: number;
  onAssigneeChange?: (assignee: string) => void;
  enableProductFiltering?: boolean;
  assigneeNonWorkingDays?: string[];
  isPrecheckMode?: boolean;
  isPrecheckTheme?: boolean;
  isElecTheme?: boolean;
  prefilledDate?: string | null;
  prefilledAssignee?: string | null;
  prefilledRequester?: string | null;
  onPrefillConsumed?: () => void;
  isDarkMode?: boolean;
}

const getInitialDateTime = () => {
    const now = new Date();
    
    const nextSlotToday = TIME_SLOTS.find(slot => {
        const [slotHour, slotMinute] = slot.split(':').map(Number);
        const slotDate = new Date(now.getFullYear(), now.getMonth(), now.getDate(), slotHour, slotMinute);
        return slotDate > now;
    });

    if (nextSlotToday) {
        return {
            date: now.toISOString().split('T')[0],
            time: nextSlotToday,
        };
    } else {
        const tomorrow = new Date();
        tomorrow.setDate(now.getDate() + 1);
        return {
            date: tomorrow.toISOString().split('T')[0],
            time: TIME_SLOTS[0] || '',
        };
    }
};

const getListTypeForAssignee = (
    assigneeName: string | undefined, 
    users: User[]
): ListType | '' => {
    if (!assigneeName) return '';
    
    const user = users.find(u => u.name === assigneeName);
    if (!user || !user.availableProducts || user.availableProducts.length === 0) return '';

    const hasKaisen = user.availableProducts.includes('回線');
    const hasMizu = user.availableProducts.includes('水');
    
    if (hasKaisen && hasMizu) return '';
    if (hasKaisen) return '回線';
    if (hasMizu) return 'MF';
    
    return '';
};


const CallRequestForm: React.FC<CallRequestFormProps> = ({ onAddCall, defaultAssignee, currentUser, users, calls = [], formResetCounter, onAssigneeChange, enableProductFiltering = false, isPrecheckMode = false, isPrecheckTheme = false, isElecTheme = false, prefilledDate = null, prefilledAssignee = null, prefilledRequester = null, onPrefillConsumed = () => {}, isDarkMode = false }) => {
  // users を ref でも保持することで resetForm の useCallback 依存から外し、
  // Realtime更新による users 参照変化がフォームリセットを引き起こさないようにする
  const usersRef = useRef(users);
  useEffect(() => { usersRef.current = users; }, [users]);

  // カレンダーから日付が prefill されたことを追跡するフラグ
  // これが true の間は assignee の変化で日付を上書きしない
  const isPrefillActiveRef = useRef(false);

  const [customerId, setCustomerId] = useState('');
  const [assignee, setAssignee] = useState(prefilledAssignee || defaultAssignee || '');
  const [requesterOverride, setRequesterOverride] = useState<string | null>(prefilledRequester || null);
  const [listType, setListType] = useState<ListType | ''>(isPrecheckMode ? '回線' : '');
  const [rank, setRank] = useState<Rank | ''>('');
  
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [isStrict, setIsStrict] = useState(false);
  const [isDetailedTime, setIsDetailedTime] = useState(false);
  // 1分スライダー用: HH:MM 形式の time を分数に変換（特殊値は -1）
  const SLIDER_MIN = 11 * 60;  // 11:00
  const SLIDER_MAX = 21 * 60;  // 21:00
  const timeToMinutes = (t: string): number => {
    const m = t.match(/^(\d{2}):(\d{2})$/);
    if (!m) return SLIDER_MIN;
    return parseInt(m[1]) * 60 + parseInt(m[2]);
  };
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

  const [notes, setNotes] = useState('');
  const [emoji, setEmoji] = useState('');
  const [isEmojiPickerOpen, setIsEmojiPickerOpen] = useState(false);
  const emojiButtonRef = useRef<HTMLButtonElement>(null);
  const [emojiAnchorRect, setEmojiAnchorRect] = useState<DOMRect | null>(null);

  const [isAssigneeDropdownOpen, setIsAssigneeDropdownOpen] = useState(false);
  const assigneeDropdownRef = useRef<HTMLDivElement>(null);
  
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [calendarDisplayDate, setCalendarDisplayDate] = useState(() => new Date());
  const dateInputRef = useRef<HTMLDivElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);
  const [calendarPosition, setCalendarPosition] = useState<{ top: number; left: number } | null>(null);

  const [isAlertOpen, setIsAlertOpen] = useState(false);
  const [alertContent, setAlertContent] = useState({ title: '', message: '' });
  // 担当者の対応可能商材外のリスト種別で依頼を作成しようとした際の確認待ちフラグ
  const [isProductMismatchConfirmOpen, setIsProductMismatchConfirmOpen] = useState(false);

  const today = useMemo(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }, []);
  
  const assigneeNonWorkingDays = useMemo(() => {
      const user = users.find(u => u.name === assignee);
      return new Set(user?.nonWorkingDays || []);
  }, [assignee, users]);
  
  const calendarGrid = useMemo(() => {
    // Invalid Date ガード
    const safeDate = (calendarDisplayDate instanceof Date && !isNaN(calendarDisplayDate.getTime()))
      ? calendarDisplayDate
      : new Date();
    const year = safeDate.getFullYear();
    const month = safeDate.getMonth();
    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const grid: (Date | null)[][] = [];
    let day = 1;
    for (let i = 0; i < 6; i++) {
        const week: (Date | null)[] = [];
        for (let j = 0; j < 7; j++) {
            if (i === 0 && j < firstDayOfMonth) {
                week.push(null);
            } else if (day > daysInMonth) {
                week.push(null);
            } else {
                week.push(new Date(year, month, day));
                day++;
            }
        }
        grid.push(week);
        if (day > daysInMonth) break;
    }
    return grid;
  }, [calendarDisplayDate]);

  // calendarDisplayDate の表示用（NaN ガード済み）
  const safeCalendarDisplayDate = (calendarDisplayDate instanceof Date && !isNaN(calendarDisplayDate.getTime()))
    ? calendarDisplayDate
    : new Date();

  const timeOptions = isPrecheckMode ? PRECHECK_ALL_TIME_OPTIONS : ALL_TIME_OPTIONS;

  // 電気契確モード時はELECランク、前確モード時は前確ランク、それ以外は通常ランク
  const rankOptionsToDisplay = isElecTheme
    ? ELEC_RANK_OPTIONS
    : isPrecheckMode
      // 「本確」は一覧からは選べない(後確の案件に、69 から始まる申込番号を入れると自動で本確になる)
      ? PRECHECK_RANK_OPTIONS.filter(r => !LINE_HONKAKU_RANKS.includes(r))
      : NON_PRECHECK_RANK_OPTIONS;

  useEffect(() => {
    if (prefilledDate) {
        isPrefillActiveRef.current = true;
        setDate(prefilledDate);
        // 回線前確・電気契確は「順次」(当日以外でも選べる)
        setTime(isPrecheckMode ? '順次' : prefilledDate > today ? '11:00' : 'このあとOK');
    }
    if (prefilledAssignee) {
        setAssignee(prefilledAssignee);
    }
    if (prefilledRequester) {
        setRequesterOverride(prefilledRequester);
    }
    if (prefilledDate || prefilledAssignee || prefilledRequester) {
        if (onPrefillConsumed) {
            onPrefillConsumed();
        }
    }
  }, [prefilledDate, onPrefillConsumed, today]);

  const filteredUsers = useMemo(() => {
    if (isPrecheckMode) {
        return users; // App.tsx will already have filtered to pre-checkers
    }

    // 商材による絞り込みは行わない（対応可能商材外のメンバーも選択可能にし、
    // 送信時に警告ダイアログで確認を取る方式に変更）。
    let base = users;

    if (!enableProductFiltering) {
      return base;
    }

    // その日が非稼働日のメンバーも、担当者に選べる(作成するときに、確認のダイアログが出る)

    // ソート：①受付可を上位 → ②受付可の中では直近予定日時付き案件が少ない順
    const now = new Date();
    // 直近（今日以降）の未完了案件数をメンバーごとに集計
    const upcomingCountMap = new Map<string, number>();
    for (const call of calls) {
      if (call.status === '完了') continue;
      // dateTime が「YYYY-MM-DDThh:mm」形式の案件のみカウント
      if (!call.dateTime || !call.dateTime.includes('T')) continue;
      const dt = new Date(call.dateTime);
      if (isNaN(dt.getTime()) || dt < now) continue;
      upcomingCountMap.set(call.assignee, (upcomingCountMap.get(call.assignee) || 0) + 1);
    }

    return [...base].sort((a, b) => {
      const aIsAvailable = a.availabilityStatus === '受付可' ? 0 : 1;
      const bIsAvailable = b.availabilityStatus === '受付可' ? 0 : 1;
      if (aIsAvailable !== bIsAvailable) return aIsAvailable - bIsAvailable;
      // 受付可同士は直近案件数が少ない順
      if (aIsAvailable === 0) {
        const aCount = upcomingCountMap.get(a.name) || 0;
        const bCount = upcomingCountMap.get(b.name) || 0;
        return aCount - bCount;
      }
      return 0;
    });
  }, [users, calls, listType, date, enableProductFiltering, isPrecheckMode]);
  
  // リスト種別の選択肢は商材で絞り込まず常に全種別を表示する
  // （担当者が対応していない商材を選んだ場合は送信時に警告ダイアログで確認する）
  const filteredListTypeOptions = useMemo(() => {
    if (isPrecheckMode) {
        return ['回線'];
    }
    return LIST_TYPE_OPTIONS;
  }, [isPrecheckMode]);

  // リスト種別に対応する商材キーを返す
  const requiredProductForListType = (lt: ListType | ''): string | null => {
    if (!lt) return null;
    if (lt === '回線') return '回線';
    if (['MF', 'OK', 'NG'].includes(lt)) return '水';
    if (lt === '保険') return '保険';
    return null;
  };

  // 担当者が選択中のリスト種別の商材に対応しているか（対応可能商材フィルター対象フォームのみ判定）
  const isAssigneeProductMismatch = useMemo(() => {
    if (!enableProductFiltering || isPrecheckMode || !assignee || !listType) return false;
    const selectedUser = users.find(user => user.name === assignee);
    if (!selectedUser) return false;
    const requiredProduct = requiredProductForListType(listType);
    if (!requiredProduct) return false;
    // 回線は回線前確権限でも可とする
    if (requiredProduct === '回線' && selectedUser.isLinePrechecker) return false;
    return !(selectedUser.availableProducts ?? []).includes(requiredProduct);
  }, [assignee, listType, users, enableProductFiltering, isPrecheckMode]);

  useEffect(() => {
    if (enableProductFiltering && assignee && !defaultAssignee) {
      const isAssigneeValid = filteredUsers.some(user => user.name === assignee);
      if (!isAssigneeValid) {
        setAssignee('');
      }
    }
  }, [filteredUsers, assignee, defaultAssignee, enableProductFiltering]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (assigneeDropdownRef.current && !assigneeDropdownRef.current.contains(event.target as Node)) {
        setIsAssigneeDropdownOpen(false);
      }
      if (
        isCalendarOpen &&
        dateInputRef.current && !dateInputRef.current.contains(event.target as Node) &&
        calendarRef.current && !calendarRef.current.contains(event.target as Node)
      ) {
        setIsCalendarOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isCalendarOpen]);

  const resetForm = useCallback(() => {
    isPrefillActiveRef.current = false;
    setCustomerId('');
    setRank('');
    setNotes('');
    setEmoji('');
    setIsEmojiPickerOpen(false);
    setIsStrict(false);
    setIsDetailedTime(false);

    const newAssignee = defaultAssignee || '';
    setAssignee(newAssignee);
    
    if (isPrecheckMode) {
        setListType('回線');
        setDate(new Date().toISOString().split('T')[0]);
        setTime('順次');
        return;
    }

    // usersRef.current を使うことで users が依存配列に不要になり、
    // Realtime による users 更新でこの関数が再生成されなくなる
    const latestUsers = usersRef.current;
    setListType(getListTypeForAssignee(newAssignee, latestUsers));

    const isMineView = defaultAssignee === currentUser;
    const isOthersViewContext = !isMineView;

    if (isOthersViewContext && newAssignee) {
        const assigneeUser = latestUsers.find(u => u.name === newAssignee);
        if (assigneeUser && assigneeUser.availabilityStatus === '受付可') {
            setDate(new Date().toISOString().split('T')[0]);
            setTime('このあとOK');
            return;
        }
    }

    const newDefaultDateTime = getInitialDateTime();
    setDate(newDefaultDateTime.date);
    setTime(newDefaultDateTime.time);
  // users を依存配列から除去済み（usersRef経由で最新値を参照）
  }, [defaultAssignee, isPrecheckMode, currentUser]);

  // ※ useEffect(() => { resetForm(); }, [resetForm]) は削除
  // 　 理由: resetForm が依存する props が変わるたびにフォームがリセットされ、
  // 　       他ユーザーのRealtime更新が入力中のフォームを消す原因になっていた。
  // 　       初期値は useState の初期値で設定済みのため、このuseEffectは不要。

  useEffect(() => {
    if (formResetCounter > 0) {
      // カレンダーから prefill された直後は resetForm をスキップ
      if (isPrefillActiveRef.current) return;
      resetForm();
    }
  }, [formResetCounter, resetForm]);

  useEffect(() => {
    if (onAssigneeChange) {
      onAssigneeChange(assignee);
    }
  }, [assignee, onAssigneeChange]);

  useEffect(() => {
    if (enableProductFiltering && !prefilledDate && !isPrecheckMode) {
        // カレンダーから prefill された直後は日付を上書きしない
        if (isPrefillActiveRef.current) {
            isPrefillActiveRef.current = false;
            return;
        }
        const assigneeUser = users.find(u => u.name === assignee);
        if (assigneeUser && assigneeUser.availabilityStatus === '受付可') {
            setDate(new Date().toISOString().split('T')[0]);
            setTime('このあとOK');
        } else {
            const newDefaultDateTime = getInitialDateTime();
            setDate(newDefaultDateTime.date);
            setTime(newDefaultDateTime.time);
        }
    }
  }, [assignee, users, enableProductFiltering, prefilledDate, isPrecheckMode]);

  const submitCall = async () => {
    // onAddCall は async（Promise<boolean>）のため必ず await する。
    // await しないと Promise が常に truthy となり、重複確認などのダイアログが出て
    // false が返るケースでも resetForm() が走って入力内容が消えてしまう。
    const success = await onAddCall({
      customerId,
      requester: requesterOverride || currentUser,
      assignee,
      listType,
      rank,
      dateTime: `${date}T${time}`,
      notes,
      emoji,
      isStrict,
      isDetailedTime,
    });

    if (success) {
      resetForm();
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerId || !assignee || !listType || !rank || !date || !time) {
        setAlertContent({ title: '入力エラー', message: '必須項目をすべて入力してください。' });
        setIsAlertOpen(true);
        return;
    }

    if (TODAY_ONLY_TIME_OPTIONS.includes(time) && date !== today) {
        setAlertContent({ title: '日付エラー', message: `「${time}」が選択されている場合、日付は本日である必要があります。` });
        setIsAlertOpen(true);
        return;
    }

    // 担当者が選択中のリスト種別の対応可能商材を持っていない場合は、
    // 警告ダイアログで確認を取った上で作成できるようにする
    if (isAssigneeProductMismatch) {
      setIsProductMismatchConfirmOpen(true);
      return;
    }

    submitCall();
  };

  const handleConfirmProductMismatch = () => {
    setIsProductMismatchConfirmOpen(false);
    submitCall();
  };
  
  const showAssigneeField = defaultAssignee !== PRECHECKER_ASSIGNEE_NAME;
  const isAssigneeDisabled = !!defaultAssignee && showAssigneeField;


  const mainColorClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
  const mainColorClassLight = isElecTheme ? 'text-[#2d5a9e]/80' : isPrecheckTheme ? 'text-[#118f82]/80' : 'text-[#0193be]/80';
  const mainRingClass = isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]';
  const mainBorderClass = isElecTheme ? 'focus:border-[#2d5a9e]' : isPrecheckTheme ? 'focus:border-[#118f82]' : 'focus:border-[#0193be]';
  const mainBgClass = isElecTheme ? 'bg-[#2d5a9e]' : isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]';
  const mainHoverBgClass = isElecTheme ? 'hover:bg-[#1e4080]' : isPrecheckTheme ? 'hover:bg-[#0e7268]' : 'hover:bg-[#017a9a]';

  // ダークモード用フィールドスタイル
  const darkFieldBg    = isDarkMode ? 'bg-[#0f1623]' : 'bg-white';
  const darkFieldBorder = isDarkMode ? 'border-slate-600' : 'border-slate-300';
  const darkFieldText  = isDarkMode ? mainColorClass : mainColorClass;
  const darkFieldDisabled = isDarkMode
    ? 'disabled:bg-[#0a0e16] disabled:text-slate-500 disabled:cursor-not-allowed'
    : 'disabled:bg-slate-100 disabled:cursor-not-allowed';
  const darkDropdownBg = isDarkMode ? 'bg-[#0f1623] border-slate-600' : 'bg-white border-slate-200';
  const darkDropdownHover = isDarkMode ? 'hover:bg-slate-700' : 'hover:bg-slate-100';
  const darkClearBtn   = isDarkMode
    ? 'bg-[#0f1623] text-slate-300 border border-slate-600 hover:bg-slate-700'
    : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50';
  
  const CalendarPopup = (
    <div
      ref={calendarRef}
      className={`fixed z-20 rounded-lg shadow-xl border p-3 w-72 ${isDarkMode ? 'bg-[#0f1623] border-slate-600' : 'bg-white border-slate-200'}`}
      style={calendarPosition ? { top: `${calendarPosition.top}px`, left: `${calendarPosition.left}px` } : {}}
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
                
                const localToday = new Date();
                localToday.setHours(0,0,0,0);
                const dayDateObj = new Date(dayDate);
                dayDateObj.setHours(0,0,0,0);

                const isTodayDate = dayDateObj.getTime() === localToday.getTime();

                const isPast = dayDateObj < localToday;
                // 非稼働日も選べる(色を薄くして知らせる。作成するときに、確認のダイアログが出る)
                const isDisabled = isPast;

                let daySpecificClasses = isDarkMode ? 'text-slate-200 hover:bg-slate-700' : 'text-slate-700 hover:bg-sky-100';

                if (isNonWorking && !isPast && !isSelected) {
                    daySpecificClasses = isDarkMode ? 'bg-slate-800 text-slate-400 hover:bg-slate-700' : 'bg-slate-200 text-slate-500 hover:bg-slate-300';
                } else if (isDisabled) {
                    daySpecificClasses = isDarkMode ? 'bg-slate-800 text-slate-600 cursor-not-allowed' : 'bg-slate-200 text-slate-400 cursor-not-allowed';
                } else if (isSelected) {
                    daySpecificClasses = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
                } else if (isTodayDate) {
                    daySpecificClasses = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
                }

                const buttonClasses = [
                    `w-8 h-8 flex items-center justify-center rounded-full transition-colors duration-300 text-sm focus:outline-none focus:ring-2 focus:ring-offset-1 ${mainRingClass}`,
                    daySpecificClasses,
                ].filter(Boolean).join(' ');


                return (
                    <div key={dateStr} className="py-1 flex justify-center items-center">
                        <button 
                            type="button"
                            onClick={() => {
                                setDate(dateStr);
                                setIsCalendarOpen(false);
                            }} 
                            className={buttonClasses}
                            disabled={isDisabled}
                            data-non-working={isNonWorking && !isPast ? '' : undefined}
                            title={isNonWorking && !isPast ? '担当者の非稼働日です(選べます。作成するときに確認が出ます)' : undefined}
                        >
                            {dayDate.getDate()}
                        </button>
                    </div>
                );
            })}
        </div>
    </div>
  );

  return (
    <>
      <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="md:col-span-2">
          <label htmlFor="customerId" className={`block text-sm font-medium ${mainColorClassLight} mb-1`}>顧客ID <span className="text-red-500">*</span></label>
          <input type="text" id="customerId" value={customerId} onChange={(e) => setCustomerId(e.target.value)} required className={`w-full px-3 py-2 border ${darkFieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${mainColorClass} ${darkFieldBg}`} autoComplete="off"/>
        </div>
        {showAssigneeField && (
          <div className="md:col-span-2 relative" ref={assigneeDropdownRef}>
            <label htmlFor="assignee-button" className={`block text-sm font-medium ${mainColorClassLight} mb-1`}>担当者 <span className="text-red-500">*</span></label>
            <input type="hidden" name="assignee" value={assignee} required />
            <button 
              type="button"
              id="assignee-button"
              onClick={() => !isAssigneeDisabled && setIsAssigneeDropdownOpen(prev => !prev)}
              className={`w-full px-3 py-2 border ${darkFieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${darkFieldBg} ${mainColorClass} ${darkFieldDisabled} flex justify-between items-center text-left`}
              disabled={isAssigneeDisabled}
              aria-haspopup="listbox"
              aria-expanded={isAssigneeDropdownOpen}
            >
              <span>{assignee || '--'}</span>
              <ChevronDownIcon className={`w-5 h-5 text-slate-400 transition-transform ${isAssigneeDropdownOpen ? 'rotate-180' : ''}`} />
            </button>
            {isAssigneeDropdownOpen && (
                <div className={`absolute z-10 mt-1 w-full rounded-md shadow-lg border max-h-60 overflow-auto ${darkDropdownBg}`}>
                    <ul role="listbox" aria-labelledby="assignee-button">
                        {filteredUsers.map(user => {
                            const status = user.availabilityStatus;
                            const statusStyle = AVAILABILITY_STATUS_STYLES[status];
                            return (
                                <li
                                    key={user.name}
                                    onClick={() => {
                                        setAssignee(user.name);
                                        setIsAssigneeDropdownOpen(false);
                                    }}
                                    className={`px-3 py-2 ${darkDropdownHover} cursor-pointer flex items-center gap-2 ${mainColorClass}`}
                                    role="option"
                                    aria-selected={assignee === user.name}
                                >
                                    <span>{user.name}</span>
                                    <span
                                        className={`block h-2.5 w-2.5 rounded-full ${statusStyle.bg}`}
                                        title={`稼働状況: ${status}`}
                                    />
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}
          </div>
        )}
        <div className="md:col-span-2">
          <label htmlFor="date" className={`block text-sm font-medium ${mainColorClassLight} mb-1`}>予定日時 <span className="text-red-500">*</span></label>
          <div className={`flex items-center border ${darkFieldBorder} rounded-md shadow-sm focus-within:ring-1 ${isElecTheme ? 'focus-within:ring-[#2d5a9e] focus-within:border-[#2d5a9e]' : isPrecheckTheme ? 'focus-within:ring-[#118f82] focus-within:border-[#118f82]' : 'focus-within:ring-[#0193be] focus-within:border-[#0193be]'} transition ${darkFieldBg}`}>
              <div ref={dateInputRef} className="relative w-1/2">
                  <button 
                      type="button"
                      id="date" 
                      onClick={() => {
                          if (isCalendarOpen) {
                              setIsCalendarOpen(false);
                          } else {
                              if (dateInputRef.current) {
                                  const rect = dateInputRef.current.getBoundingClientRect();
                                  const calendarHeight = 320; // Approximate height of the calendar
                                  const calendarWidth = 288; // w-72
                                  let top = rect.bottom + 4;
                                  let left = rect.left;

                                  if (top + calendarHeight > window.innerHeight) {
                                      top = rect.top - calendarHeight - 4;
                                  }
                                  if (left + calendarWidth > window.innerWidth) {
                                      left = rect.right - calendarWidth;
                                  }

                                  if (top < 0) top = 4;
                                  if (left < 0) left = 4;
                                  
                                  setCalendarPosition({ top, left });
                              }
                              setCalendarDisplayDate(
                                  date ? (() => { const d = new Date(date + 'T00:00:00'); return isNaN(d.getTime()) ? new Date() : d; })() : new Date()
                              );
                              setIsCalendarOpen(true);
                          }
                      }}
                      className={`w-full text-left px-3 py-2 border-0 rounded-l-md focus:ring-0 ${mainColorClass} ${isDarkMode ? 'disabled:bg-[#0a0e16] disabled:text-slate-500' : 'disabled:bg-slate-100'} disabled:cursor-not-allowed`}
                  >
                      {date}
                  </button>
                  {isCalendarOpen && createPortal(CalendarPopup, document.body)}
              </div>
            {/* isDetailedTime ON: 1分単位 select / OFF: 通常 select */}
            {isDetailedTime && !isSpecialTime(time) ? (
              <select
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className={`w-1/2 px-3 py-2 border-0 border-l ${darkFieldBorder} rounded-r-md focus:ring-0 ${darkFieldBg} ${mainColorClass}`}
              >
                {Array.from({ length: (SLIDER_MAX - SLIDER_MIN) + 1 }, (_, i) => minutesToTime(SLIDER_MIN + i)).map(t => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            ) : (
              <select 
                id="time" 
                value={time} 
                onChange={(e) => setTime(e.target.value)} 
                required 
                className={`w-1/2 px-3 py-2 border-0 border-l ${darkFieldBorder} rounded-r-md focus:ring-0 ${darkFieldBg} ${mainColorClass}`}
              >
                <option value="" disabled>--</option>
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
                className={`w-4 h-4 ${isElecTheme ? 'accent-[#2d5a9e]' : isPrecheckTheme ? 'accent-[#118f82]' : 'accent-[#0193be]'} cursor-pointer`}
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
                className={`w-4 h-4 ${isElecTheme ? 'accent-[#2d5a9e]' : isPrecheckTheme ? 'accent-[#118f82]' : 'accent-[#0193be]'} cursor-pointer`}
              />
              <span>詳細な時設</span>
            </label>
          </div>
        </div>
        <div>
            <RankSelector
              value={rank}
              options={rankOptionsToDisplay}
              onChange={(r) => setRank(r)}
              required
              label="ランク"
              mainColorClassLight={mainColorClassLight}
              isDarkMode={isDarkMode}
            />
        </div>
        <div>
          <label htmlFor="listType" className={`block text-sm font-medium ${mainColorClassLight} mb-1`}>リスト種別 <span className="text-red-500">*</span></label>
          <select 
            id="listType" 
            value={listType} 
            onChange={(e) => setListType(e.target.value as ListType)} 
            required 
            disabled={isPrecheckMode}
            className={`w-full px-3 py-2 border ${darkFieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${darkFieldBg} ${mainColorClass} ${darkFieldDisabled}`}
          >
            <option value="" disabled>--</option>
            {filteredListTypeOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
          </select>
        </div>
        <div className="md:col-span-2">
          {/* 絵文字ピッカー */}
          <div className="mb-2 flex items-center gap-2">
            <button
              ref={emojiButtonRef}
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                const rect = e.currentTarget.getBoundingClientRect();
                setEmojiAnchorRect(rect);
                setIsEmojiPickerOpen(prev => !prev);
              }}
              className={`text-sm px-3 py-1 rounded border font-medium transition flex items-center gap-1.5 ${
                isDarkMode
                  ? 'border-slate-500 bg-slate-700 hover:bg-slate-600 text-white'
                  : 'border-slate-300 bg-white hover:bg-slate-50 text-slate-600'
              }`}
            >
              <span>★</span>
              {emoji ? <span className="text-base leading-none">{emoji}</span> : <span className="text-slate-400">未選択</span>}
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
            <label htmlFor="notes" className={`block text-sm font-medium ${mainColorClassLight}`}>備考</label>
          </div>
          <textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} className={`w-full px-3 py-2 border ${darkFieldBorder} rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${darkFieldBg} ${mainColorClass}`}></textarea>
        </div>
        <div className="md:col-span-2 flex justify-end gap-3">
          <button 
            type="button" 
            onClick={resetForm}
            className={`font-bold py-2 px-6 rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-slate-400 transition duration-500 ease-in-out ${darkClearBtn}`}
          >
            クリア
          </button>
          <button type="submit" className={`${mainBgClass} text-white font-bold py-2 px-6 rounded-lg ${mainHoverBgClass} focus:outline-none focus:ring-2 focus:ring-offset-2 ${mainRingClass} transition duration-500 ease-in-out`}>
            依頼を作成
          </button>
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
        isOpen={isProductMismatchConfirmOpen}
        onClose={() => setIsProductMismatchConfirmOpen(false)}
        onConfirm={handleConfirmProductMismatch}
        title="対応可能商材外の確認"
        confirmLabel="作成する"
      >
        <p>
          <strong className="text-slate-800">{assignee}</strong>さんは
          <strong className="text-slate-800 mx-1">「{listType}」</strong>
          を対応可能商材として設定していません。
        </p>
        <p className="mt-2">このまま依頼を作成しますか？</p>
      </ConfirmationModal>
    </>
  );
};

export default CallRequestForm;