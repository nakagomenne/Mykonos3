import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Rank } from '../types';
import { rankStyleFor } from '../constants';

interface RankSelectorProps {
  value: Rank | '';
  options: Rank[];
  onChange: (rank: Rank) => void;
  required?: boolean;
  label?: string;
  mainColorClassLight?: string;
  isDarkMode?: boolean;
}

const RankSelector: React.FC<RankSelectorProps> = ({
  value,
  options,
  onChange,
  required = false,
  label,
  mainColorClassLight = 'text-[#0193be]/80',
  isDarkMode = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [dropdownPosition, setDropdownPosition] = useState<{ top: number; left: number; width: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // 外クリックで閉じる
  useEffect(() => {
    if (!isOpen) return;
    const handleClick = (e: MouseEvent) => {
      if (
        buttonRef.current && !buttonRef.current.contains(e.target as Node) &&
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, [isOpen]);

  const isEmpty = !value;

  const selectedStyle = value
    ? (rankStyleFor(value as Rank, isDarkMode) || (isDarkMode ? { backgroundColor: '#2c3850', color: '#e6ebf2' } : { backgroundColor: '#f1f5f9', color: '#1e293b' }))
    : null;

  const handleButtonClick = () => {
    if (!isOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      const dropdownHeight = Math.min(options.length * 36 + 16, 280);
      let top = rect.bottom + 4;
      if (top + dropdownHeight > window.innerHeight) {
        top = rect.top - dropdownHeight - 4;
      }
      if (top < 4) top = 4;
      let left = rect.left;
      const width = Math.max(rect.width, 120);
      if (left + width > window.innerWidth) {
        left = window.innerWidth - width - 8;
      }
      setDropdownPosition({ top, left, width });
    }
    setIsOpen(prev => !prev);
  };

  // 未選択時のボタン背景・枠
  const emptyButtonClass = isDarkMode
    ? 'bg-[#0f1623] border border-slate-600 text-slate-400'
    : 'bg-white border border-slate-300 text-slate-400';

  // ドロップダウン背景・枠
  const dropdownBgClass = isDarkMode
    ? 'bg-[#0f1623] border-slate-600'
    : 'bg-white border-slate-200';

  return (
    <div>
      {label && (
        <label className={`block text-sm font-medium ${mainColorClassLight} mb-1`}>
          {label} {required && <span className="text-red-500">*</span>}
        </label>
      )}
      {/* hidden input for form required validation */}
      {required && <input type="hidden" value={value} required={required} />}
      <button
        ref={buttonRef}
        type="button"
        onClick={handleButtonClick}
        style={isEmpty ? undefined : {
          backgroundColor: selectedStyle!.backgroundColor,
          color: selectedStyle!.color,
          border: (selectedStyle as any)?.border || '1px solid transparent',
        }}
        className={`w-full text-center px-3 py-2 text-sm font-bold rounded-md shadow-sm transition focus:outline-none focus:ring-2 focus:ring-[#0193be] focus:ring-offset-1 ${
          isEmpty ? emptyButtonClass : ''
        }`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
      >
        {value || '--'}
      </button>

      {isOpen && dropdownPosition && createPortal(
        <div
          ref={dropdownRef}
          className={`fixed z-[200] rounded-md shadow-xl border max-h-72 overflow-auto animate-wipe-in-down ${dropdownBgClass}`}
          style={{
            top: `${dropdownPosition.top}px`,
            left: `${dropdownPosition.left}px`,
            width: `${dropdownPosition.width}px`,
            minWidth: '120px',
          }}
        >
          <ul className="p-1.5 space-y-1" role="listbox">
            {options.map(opt => {
              const style = rankStyleFor(opt, isDarkMode) || (isDarkMode ? { backgroundColor: '#2c3850', color: '#e6ebf2' } : { backgroundColor: '#f1f5f9', color: '#1e293b' });
              return (
                <li key={opt} role="option" aria-selected={value === opt}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange(opt);
                      setIsOpen(false);
                    }}
                    style={{
                      backgroundColor: style.backgroundColor,
                      color: style.color,
                      border: (style as any).border || '1px solid transparent',
                    }}
                    className={`w-full text-center px-2 py-1.5 text-xs font-bold rounded-md transition-transform duration-150 hover:scale-105 focus:outline-none focus:ring-2 focus:ring-offset-1 ring-blue-400 ${value === opt ? 'ring-2 ring-offset-1 ring-blue-400' : ''}`}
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
  );
};

export default RankSelector;
