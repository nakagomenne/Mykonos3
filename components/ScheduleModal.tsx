import React, { useState, useMemo, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { User } from '../types';
import { XMarkIcon, ChevronLeftIcon, ChevronRightIcon } from './icons';

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User;
  onSave?: (userName: string, dates: string[]) => void;
  readOnly?: boolean;
  /** readOnly モードで日付をクリックしたときのコールバック（新規作成フォームへの連携用） */
  onDateSelect?: (dateStr: string) => void;
  /**
   * 非稼働日の入れ忘れを知らせる画面として出すとき、入っていない月(current = 今月 / next = 来月)。
   * 渡すと、上に赤い知らせを出し、入っていない月から開く
   */
  warning?: { current: boolean; next: boolean };
}

const ScheduleModal: React.FC<ScheduleModalProps> = ({ isOpen, onClose, user, onSave, readOnly = false, onDateSelect, warning }) => {
  const [currentDate, setCurrentDate] = useState(new Date());
  const [selectedDates, setSelectedDates] = useState<Set<string>>(new Set());

  // 開いたとき(と、表示する人が変わったとき)だけ、保存済みの内容を読み込む。
  // 開いているあいだにメンバーの情報が読み直されても(ほかの人の更新や定期的な再取得)、
  // 選びかけの日付や、めくった月を元に戻さない
  useEffect(() => {
    if (isOpen) {
        setSelectedDates(new Set(user.nonWorkingDays || []));
        const now = new Date();
        // 来月だけが入っていないときは、来月から開く
        setCurrentDate(warning && !warning.current && warning.next ? new Date(now.getFullYear(), now.getMonth() + 1, 1) : now);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user.name]);

  const today = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const calendarGrid = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDayOfMonth = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const grid = [];
    let day = 1;
    for (let i = 0; i < 6; i++) {
      const week = [];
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
  }, [currentDate]);

  const handleDayClick = (date: Date) => {
    const dateStr = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
    if (readOnly) {
      // readOnly モード: 日付選択で新規作成フォームへ連携
      if (onDateSelect) onDateSelect(dateStr);
      return;
    }
    setSelectedDates(prev => {
      const newSet = new Set(prev);
      if (newSet.has(dateStr)) {
        newSet.delete(dateStr);
      } else {
        newSet.add(dateStr);
      }
      return newSet;
    });
  };

  const handleSave = () => {
    if (onSave) {
        onSave(user.name, Array.from(selectedDates));
    }
    onClose();
  };

  const changeMonth = (amount: number) => {
    setCurrentDate(prev => {
      const newDate = new Date(prev.getFullYear(), prev.getMonth() + amount, 1);
      return newDate;
    });
  };

  if (!isOpen) return null;

  // 入れ忘れの知らせ: 入っていない月ごとに、いま選んでいる日数を出す
  const warnMonths = (() => {
    if (!warning) return [];
    const now = new Date();
    const list: { label: string; date: Date }[] = [];
    if (warning.current) list.push({ label: '今月', date: new Date(now.getFullYear(), now.getMonth(), 1) });
    if (warning.next) list.push({ label: '来月', date: new Date(now.getFullYear(), now.getMonth() + 1, 1) });
    return list.map(m => {
      const prefix = `${m.date.getFullYear()}-${(m.date.getMonth() + 1).toString().padStart(2, '0')}`;
      let count = 0;
      selectedDates.forEach(x => { if (x.startsWith(prefix)) count += 1; });
      return { ...m, month: m.date.getMonth() + 1, count };
    });
  })();

  return createPortal(
    <div 
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-50 transition-opacity duration-300 animate-fade-in"
      onClick={warning ? undefined : onClose}
      data-schedule-modal={warning ? 'warning' : readOnly ? 'view' : 'edit'}
    >
      <div 
        className="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col transform transition-all duration-300 scale-95 animate-fade-in-up"
        onClick={e => e.stopPropagation()}
      >
        {warning ? (
          <div className="p-4 border-b border-red-300 bg-red-500 text-white rounded-t-xl flex justify-between items-center gap-3">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-white text-red-600 font-black text-base leading-none flex-shrink-0">!</span>
              非稼働日が入っていません
            </h2>
            <button onClick={onClose} aria-label="閉じる" className="text-white/80 hover:text-white transition">
              <XMarkIcon className="w-6 h-6" />
            </button>
          </div>
        ) : (
        <div className="p-5 border-b border-slate-200 flex justify-between items-center">
          <h2 className="text-lg font-bold text-slate-800">{readOnly ? `${user.name}さんの非稼働日` : 'スケジュール設定 (非稼働日)'}</h2>
          <button onClick={onClose} className="text-slate-500 hover:text-slate-800 transition">
            <XMarkIcon className="w-6 h-6" />
          </button>
        </div>
        )}
        {warning && (
          <div data-schedule-warning className="px-5 pt-4 text-sm text-slate-700">
            <p>
              <b>{warnMonths.map(m => `${m.label}(${m.month}月)`).join('と')}</b>の非稼働日が、まだ入っていません。
              下のカレンダーで休みの日を押して選び、「保存」を押してください。
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {warnMonths.map(m => (
                <button
                  key={m.label}
                  type="button"
                  data-schedule-warning-month={m.label}
                  onClick={() => setCurrentDate(m.date)}
                  title={`${m.month}月のカレンダーを開きます`}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                    m.count > 0 ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-red-300 bg-red-50 text-red-700'}`}
                >{m.count > 0 ? '✓' : '!'} {m.label}({m.month}月): {m.count > 0 ? `${m.count}日 選択中` : '未設定'}</button>
              ))}
            </div>
          </div>
        )}
        
        <div className="p-6 overflow-y-auto">
          <div className="flex items-center justify-between mb-4">
            <button onClick={() => changeMonth(-1)} className="p-2 rounded-full hover:bg-slate-100 transition">
              <ChevronLeftIcon className="w-5 h-5 text-slate-600" />
            </button>
            <h3 className="text-lg font-semibold text-[#0193be]">
              {currentDate.getFullYear()}年 {currentDate.getMonth() + 1}月
            </h3>
            <button onClick={() => changeMonth(1)} className="p-2 rounded-full hover:bg-slate-100 transition">
              <ChevronRightIcon className="w-5 h-5 text-slate-600" />
            </button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-sm">
            {['日', '月', '火', '水', '木', '金', '土'].map(day => (
              <div key={day} className="font-medium text-slate-500 py-2">{day}</div>
            ))}
            {calendarGrid.flat().map((date, index) => {
              if (!date) return <div key={`empty-${index}`} />;
              
              const dateStr = `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}-${date.getDate().toString().padStart(2, '0')}`;
              const isSelected = selectedDates.has(dateStr);
              const isToday = date.getTime() === today.getTime();

              // readOnly + onDateSelect あり → クリック可能（新規作成用）
              const isClickable = !readOnly || !!onDateSelect;
              let dayClasses = `text-slate-700 ${isClickable ? 'hover:bg-slate-100' : ''}`;
              if (isSelected) {
                dayClasses = `bg-slate-400 text-white ${isClickable ? 'hover:bg-slate-500' : ''}`;
              } else if (isToday) {
                dayClasses = `bg-[#0193be] text-white font-bold${isClickable ? ' hover:bg-[#017a9a]' : ''}`;
              }
              if (!isClickable) {
                dayClasses += ' cursor-default';
              } else if (readOnly && onDateSelect) {
                // readOnly だがクリック可能（新規作成連携）
                dayClasses += ' cursor-pointer';
              }

              const buttonClasses = [
                'w-10 h-10 flex items-center justify-center rounded-full transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[#0193be]',
                dayClasses,
              ].filter(Boolean).join(' ');

              return (
                <div key={dateStr} className="py-1 flex justify-center items-center">
                  <button
                    onClick={() => handleDayClick(date)}
                    className={buttonClasses}
                    disabled={!isClickable}
                    title={readOnly && onDateSelect ? `${dateStr} で新規作成` : undefined}
                  >
                    {date.getDate()}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
        
        <div className="p-4 bg-slate-100 border-t border-slate-200 flex justify-between items-center gap-3">
            {readOnly ? (
              <div className="flex w-full items-center justify-between">
                {onDateSelect ? (
                  <p className="text-xs text-slate-500">📅 日付をタップして新規作成</p>
                ) : (
                  <span />
                )}
                <button
                  onClick={onClose}
                  className="bg-[#0193be] text-white font-bold py-2 px-5 rounded-lg hover:bg-[#017a9a] transition"
                >
                  閉じる
                </button>
              </div>
            ) : (
                <>
                    <button 
                      onClick={onClose} 
                      className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-5 rounded-lg hover:bg-slate-50 transition"
                    >
                      {warning ? 'あとで' : 'キャンセル'}
                    </button>
                    <button 
                      onClick={handleSave} 
                      className="bg-[#0193be] text-white font-bold py-2 px-5 rounded-lg hover:bg-[#017a9a] transition"
                    >
                      保存
                    </button>
                </>
            )}
        </div>
      </div>
      <style>{`
        @keyframes fade-in { from { opacity: 0; } to { opacity: 1; } }
        .animate-fade-in { animation: fade-in 0.2s ease-out forwards; }
        @keyframes fade-in-up {
          from { opacity: 0; transform: translateY(20px) scale(0.95); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        .animate-fade-in-up {
          animation: fade-in-up 0.3s ease-out forwards;
        }
      `}</style>
    </div>,
    document.body
  );
};

export default ScheduleModal;