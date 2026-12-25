
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { CallRequest, ListType, Rank, User } from '../types';
import { LIST_TYPE_OPTIONS, RANK_OPTIONS, ALL_TIME_OPTIONS, PRECHECK_ALL_TIME_OPTIONS, TODAY_ONLY_TIME_OPTIONS, PRECHECKER_ASSIGNEE_NAME, ELEC_ASSIGNEE_NAME, TIME_SLOTS, NON_PRECHECK_RANK_OPTIONS, ELEC_RANK_OPTIONS, filterLineRankOptions } from '../constants';
import { ChevronLeftIcon, ChevronRightIcon } from './icons';
import AlertModal from './AlertModal';

type EditableField = 'dateTime' | 'listType' | 'rank' | 'notes' | 'assignee' | 'requester' | 'applicationNumber';

interface InlineEditPopupProps {
  field: EditableField;
  call: CallRequest;
  onSave: (updatedData: Partial<Omit<CallRequest, 'id'>>) => void;
  onClose: () => void;
  targetRect: DOMRect;
  members: string[];
  users: User[];
  isPrecheckTheme?: boolean;
  isElecTheme?: boolean;
}

const FIELD_TITLES: Record<EditableField, string> = {
    dateTime: '日時を編集',
    listType: 'リスト種別を編集',
    rank: 'ランクを編集',
    notes: '備考を編集',
    assignee: '担当者を編集',
    requester: '依頼者を編集',
    applicationNumber: '申込番号を編集',
};


const InlineEditPopup: React.FC<InlineEditPopupProps> = ({ field, call, onSave, onClose, targetRect, members, users, isPrecheckTheme = false, isElecTheme = false }) => {
    const popupRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState({ top: targetRect.bottom + 4, left: targetRect.left });
    const [positionReady, setPositionReady] = useState(false);
    const today = useMemo(() => {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }, []);

    const [date, setDate] = useState(call.dateTime.split('T')[0]);
    const [time, setTime] = useState(call.dateTime.split('T')[1]);
    const [listType, setListType] = useState<ListType | ''>(call.listType);
    const [rank, setRank] = useState<Rank>(call.rank);
    const [notes, setNotes] = useState(call.notes);
    const [member, setMember] = useState(call.assignee);
    const [requester, setRequester] = useState(call.requester);
    const [applicationNumber, setApplicationNumber] = useState(call.applicationNumber ?? '');
    const [isStrict, setIsStrict] = useState(call.isStrict ?? false);
    const [isDetailedTime, setIsDetailedTime] = useState(call.isDetailedTime ?? false);

    // 1分スライダーヘルパー
    const SLIDER_MIN = 11 * 60;
    const SLIDER_MAX = 21 * 60;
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

    const [isAlertOpen, setIsAlertOpen] = useState(false);
    const [alertContent, setAlertContent] = useState({ title: '', message: '' });

    // Calendar state
    const [isCalendarOpen, setIsCalendarOpen] = useState(false);
    const [calendarDisplayDate, setCalendarDisplayDate] = useState(new Date(call.dateTime.split('T')[0] + 'T00:00:00'));
    const dateInputRef = useRef<HTMLDivElement>(null);
    const calendarRef = useRef<HTMLDivElement>(null);
    const [calendarPosition, setCalendarPosition] = useState<{ top: number; left: number } | null>(null);

    const assigneeNonWorkingDays = useMemo(() => {
        const user = users.find(u => u.name === call.assignee);
        return new Set(user?.nonWorkingDays || []);
    }, [call.assignee, users]);

    const baseTimeOptions = (isPrecheckTheme || isElecTheme || call.assignee === PRECHECKER_ASSIGNEE_NAME || call.assignee === ELEC_ASSIGNEE_NAME) ? PRECHECK_ALL_TIME_OPTIONS : ALL_TIME_OPTIONS;
    // 以前の選択肢で保存された時間(例: 前確の「このあとOK」)も、そのまま表示できるようにする
    const timeOptions = time && /^\D/.test(time) && !baseTimeOptions.includes(time) ? [time, ...baseTimeOptions] : baseTimeOptions;

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            // 確認の画面(「時設なし」の確認など)の中を押したときは、閉じない(「戻って直す」で、この窓に戻れるように)
            if ((event.target as Element | null)?.closest?.('[data-confirmation-modal]')) return;
            if (
                popupRef.current && !popupRef.current.contains(event.target as Node) &&
                (!calendarRef.current || !calendarRef.current.contains(event.target as Node))
            ) {
                onClose();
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
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [onClose, isCalendarOpen]);

    const recalcPosition = () => {
      if (!popupRef.current) return;
      const popupRect = popupRef.current.getBoundingClientRect();
      const MARGIN = 8;
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // デフォルト: クリック要素の真下
      let top = targetRect.bottom + 4;
      let left = targetRect.left;

      // 右端はみ出し補正
      if (left + popupRect.width > vw - MARGIN) {
        left = vw - popupRect.width - MARGIN;
      }
      left = Math.max(MARGIN, left);

      // 下端はみ出し → 要素の真上に表示
      if (top + popupRect.height > vh - MARGIN) {
        top = targetRect.top - popupRect.height - 4;
      }
      // 上にも収まらない場合は画面内に収める
      if (top < MARGIN) {
        top = MARGIN;
      }

      // fixed なので scrollY は不要
      setPosition({ top, left });
      setPositionReady(true);
    };

    // マウント直後 + targetRect 変化時に計算
    useEffect(() => {
      recalcPosition();
    }, [targetRect]); // eslint-disable-line react-hooks/exhaustive-deps

    // ポップアップ自体のサイズ変化（カレンダー開閉など）にも追従
    useEffect(() => {
      if (!popupRef.current) return;
      const ro = new ResizeObserver(() => recalcPosition());
      ro.observe(popupRef.current);
      return () => ro.disconnect();
    }, [targetRect]); // eslint-disable-line react-hooks/exhaustive-deps


    const handleSave = () => {
        let updatedData: Partial<Omit<CallRequest, 'id'>> = {};
        switch (field) {
            case 'dateTime':
                if (TODAY_ONLY_TIME_OPTIONS.includes(time) && date !== today) {
                    setAlertContent({ title: '日付エラー', message: `「${time}」が選択されている場合、日付は本日である必要があります。` });
                    setIsAlertOpen(true);
                    return;
                }
                updatedData = { dateTime: `${date}T${time}`, isStrict, isDetailedTime };
                break;
            case 'listType':
                updatedData = { listType };
                break;
            case 'rank':
                updatedData = { rank };
                break;
            case 'notes':
                updatedData = { notes };
                break;
            case 'assignee':
                updatedData = { assignee: member };
                break;
            case 'requester':
                updatedData = { requester };
                break;
            case 'applicationNumber':
                updatedData = { applicationNumber };
                break;
        }
        onSave(updatedData);
    };
    
    const getOptionsWithCurrent = (options: string[], currentValue: string) => {
        const optionSet = new Set(options);
        if (!optionSet.has(currentValue)) {
          optionSet.add(currentValue);
        }
        return Array.from(optionSet);
    };

    const calendarGrid = useMemo(() => {
        const year = calendarDisplayDate.getFullYear();
        const month = calendarDisplayDate.getMonth();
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

    const mainColorClass = isElecTheme ? 'text-[#2d5a9e]' : isPrecheckTheme ? 'text-[#118f82]' : 'text-[#0193be]';
    const mainRingClass = isElecTheme ? 'focus:ring-[#2d5a9e]' : isPrecheckTheme ? 'focus:ring-[#118f82]' : 'focus:ring-[#0193be]';
    const mainBorderClass = isElecTheme ? 'focus:border-[#2d5a9e]' : isPrecheckTheme ? 'focus:border-[#118f82]' : 'focus:border-[#0193be]';
    const mainBgClass = isElecTheme ? 'bg-[#2d5a9e]' : isPrecheckTheme ? 'bg-[#118f82]' : 'bg-[#0193be]';
    const mainHoverBgClass = isElecTheme ? 'hover:bg-[#1e4080]' : isPrecheckTheme ? 'hover:bg-[#0e7268]' : 'hover:bg-[#017a9a]';

    const rankOptionsForPopup = useMemo(() => {
        // 電気契確テーマ → ELECランク、前確テーマ → 全ランク、通常 → 通常ランク
        const options = filterLineRankOptions(isElecTheme ? ELEC_RANK_OPTIONS : isPrecheckTheme ? RANK_OPTIONS : NON_PRECHECK_RANK_OPTIONS, call.rank);
        if (!options.includes(call.rank)) {
            return [call.rank, ...options];
        }
        return options;
    }, [isElecTheme, isPrecheckTheme, call.rank]);

    const CalendarPopup = (
    <div
      ref={calendarRef}
      className="fixed z-[60] bg-white rounded-lg shadow-xl border border-slate-200 p-3 w-72"
      style={calendarPosition ? { top: `${calendarPosition.top}px`, left: `${calendarPosition.left}px` } : {}}
      onClick={e => e.stopPropagation()}
    >
        <div className="flex items-center justify-between mb-2">
            <button type="button" onClick={() => setCalendarDisplayDate(d => new Date(d.getFullYear(), d.getMonth() - 1, 1))} className="p-1 rounded-full hover:bg-slate-100 transition">
                <ChevronLeftIcon className="w-5 h-5 text-slate-600" />
            </button>
            <div className="font-semibold text-slate-700">
                {calendarDisplayDate.getFullYear()}年 {calendarDisplayDate.getMonth() + 1}月
            </div>
            <button type="button" onClick={() => setCalendarDisplayDate(d => new Date(d.getFullYear(), d.getMonth() + 1, 1))} className="p-1 rounded-full hover:bg-slate-100 transition">
                <ChevronRightIcon className="w-5 h-5 text-slate-600" />
            </button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs">
            {['日', '月', '火', '水', '木', '金', '土'].map(day => (
                <div key={day} className="font-medium text-slate-500 py-1">{day}</div>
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
                // 非稼働日も選べる(色を薄くして知らせる。保存するときに、確認のダイアログが出る)
                const isDisabled = isPast;

                let daySpecificClasses = 'text-slate-700 hover:bg-sky-100';

                if (isNonWorking && !isPast && !isSelected) {
                    daySpecificClasses = 'bg-slate-200 text-slate-500 hover:bg-slate-300';
                } else if (isDisabled) {
                    daySpecificClasses = 'bg-slate-200 text-slate-400 cursor-not-allowed';
                } else if (isSelected) {
                    daySpecificClasses = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
                } else if (isTodayDate) {
                    daySpecificClasses = `${mainBgClass} text-white font-bold ${mainHoverBgClass}`;
                }

                const buttonClasses = [
                    `w-8 h-8 flex items-center justify-center rounded-full transition-colors duration-200 text-sm focus:outline-none focus:ring-2 focus:ring-offset-1 ${mainRingClass}`,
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
                            title={isNonWorking && !isPast ? '担当者の非稼働日です(選べます。保存するときに確認が出ます)' : undefined}
                        >
                            {dayDate.getDate()}
                        </button>
                    </div>
                );
            })}
        </div>
    </div>
    );

    const renderField = () => {
        switch (field) {
            case 'dateTime':
                return (
                    <>
                        <div className={`flex items-center border border-slate-300 rounded-md shadow-sm focus-within:ring-1 ${isPrecheckTheme ? 'focus-within:ring-[#118f82] focus-within:border-[#118f82]' : 'focus-within:ring-[#0193be] focus-within:border-[#0193be]'} transition`}>
                            <div ref={dateInputRef} className="relative w-1/2">
                                <button
                                    type="button"
                                    onClick={() => {
                                        if (isCalendarOpen) {
                                            setIsCalendarOpen(false);
                                        } else {
                                            if (popupRef.current) {
                                                const popupRect = popupRef.current.getBoundingClientRect();
                                                const calendarHeight = 320; 
                                                const calendarWidth = 288;
                                                let top = popupRect.top;
                                                let left = popupRect.left - calendarWidth - 8;
                                                
                                                if(left < 0){
                                                  left = popupRect.right + 8
                                                }
                                                if(left + calendarWidth > window.innerWidth){
                                                  left = window.innerWidth - calendarWidth - 8
                                                }
                                                if (top + calendarHeight > window.innerHeight) {
                                                    top = window.innerHeight - calendarHeight - 8;
                                                }
                                                if (top < 0) top = 8;
                                                
                                                setCalendarPosition({ top, left });
                                            }
                                            setCalendarDisplayDate(new Date(date + 'T00:00:00'));
                                            setIsCalendarOpen(true);
                                        }
                                    }}
                                    className={`w-full text-left px-3 py-1.5 border-0 rounded-l-md focus:ring-0 ${mainColorClass} disabled:bg-slate-100 disabled:cursor-not-allowed`}
                                >
                                    {date}
                                </button>
                            </div>
                            {isDetailedTime && !isSpecialTime(time) ? (
                                <select
                                    value={time}
                                    onChange={(e) => { setTime(e.target.value); if (e.target.value === '待機中') { setIsStrict(false); setIsDetailedTime(false); } }}
                                    className={`w-1/2 px-2 py-1.5 border-0 border-l border-slate-300 rounded-r-md bg-white focus:ring-0 transition ${mainColorClass}`}
                                >
                                    {Array.from({ length: (SLIDER_MAX - SLIDER_MIN) + 1 }, (_, i) => minutesToTime(SLIDER_MIN + i)).map(t => (
                                        <option key={t} value={t}>{t}</option>
                                    ))}
                                </select>
                            ) : (
                                <select value={time} onChange={(e) => { setTime(e.target.value); if (e.target.value === '待機中') { setIsStrict(false); setIsDetailedTime(false); } }} className={`w-1/2 px-2 py-1.5 border-0 border-l border-slate-300 rounded-r-md bg-white focus:ring-0 transition ${mainColorClass}`}>
                                    {timeOptions.map(slot => <option key={slot} value={slot}>{slot}</option>)}
                                </select>
                            )}
                        </div>
                        {/* 厳守 / 詳細な時設 チェックボックス */}
                        <div className="mt-2 flex items-center gap-5">
                            <label className={`flex items-center gap-1.5 text-sm font-medium cursor-pointer select-none ${mainColorClass}/80`}>
                                <input
                                    type="checkbox"
                                    checked={isStrict}
                                    onChange={e => setIsStrict(e.target.checked)}
                                    className={`w-4 h-4 ${isElecTheme ? 'accent-[#2d5a9e]' : isPrecheckTheme ? 'accent-[#118f82]' : 'accent-[#0193be]'} cursor-pointer`}
                                />
                                <span>厳守</span>
                            </label>
                            <label className={`flex items-center gap-1.5 text-sm font-medium cursor-pointer select-none ${mainColorClass}/80`}>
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
                        {isCalendarOpen && createPortal(CalendarPopup, document.body)}
                    </>
                );
            case 'listType':
                return (
                    <select value={listType} onChange={(e) => setListType(e.target.value as ListType)} className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm bg-white ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`}>
                        {LIST_TYPE_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                );
            case 'rank':
                return (
                    <select value={rank} onChange={(e) => setRank(e.target.value as Rank)} className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm bg-white ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`}>
                        {rankOptionsForPopup.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                );
            case 'notes':
                return (
                    <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`} autoFocus></textarea>
                );
            case 'assignee':
                // 予定日が非稼働日のメンバーも選べる(保存するときに、確認のダイアログが出る)
                const assigneeOptions = getOptionsWithCurrent(members, call.assignee);
                return (
                     <select value={member} onChange={(e) => setMember(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm bg-white ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`}>
                        {assigneeOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                );
            case 'requester':{
                const requesterOptions = getOptionsWithCurrent(members, call.requester);
                return (
                     <select value={requester} onChange={(e) => setRequester(e.target.value)} className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm bg-white ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`}>
                        {requesterOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                );}
            case 'applicationNumber':
                return (
                    <input
                        type="text"
                        value={applicationNumber}
                        onChange={(e) => setApplicationNumber(e.target.value)}
                        className={`w-full px-2 py-1.5 border border-slate-300 rounded-md shadow-sm ${mainRingClass} ${mainBorderClass} transition ${mainColorClass}`}
                        placeholder="申込番号を入力"
                        autoFocus
                        onKeyDown={(e) => { if (e.key === 'Enter') handleSave(); }}
                    />
                );
            default:
                return null;
        }
    };
    
    return (
      <>
        {createPortal(
            <div 
              ref={popupRef}
              className="fixed z-50 bg-white rounded-lg shadow-xl border border-slate-200 p-2 w-80 animate-fade-in"
              style={{ top: position.top, left: position.left, opacity: positionReady ? 1 : 0 }}
              onClick={e => e.stopPropagation()}
            >
                <h4 className={`font-bold text-md mb-1 ${mainColorClass}`}>{FIELD_TITLES[field]}</h4>
                <div className="space-y-2">
                    {renderField()}
                    <div className="flex justify-end gap-2 pt-1">
                        <button onClick={onClose} className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition">キャンセル</button>
                        <button onClick={handleSave} className={`px-3 py-1.5 text-sm font-medium text-white ${mainBgClass} rounded-md ${mainHoverBgClass} transition`}>保存</button>
                    </div>
                </div>
                <style>{`
                    @keyframes fade-in {
                        from { opacity: 0; transform: translateY(-10px); }
                        to { opacity: 1; transform: translateY(0); }
                    }
                    .animate-fade-in {
                        animation: fade-in 0.15s ease-out forwards;
                    }
                `}</style>
            </div>,
            document.body
        )}
        <AlertModal
            isOpen={isAlertOpen}
            onClose={() => setIsAlertOpen(false)}
            title={alertContent.title}
        >
            <p>{alertContent.message}</p>
        </AlertModal>
      </>
    );
};

export default InlineEditPopup;
