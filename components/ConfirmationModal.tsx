import React from 'react';
import { createPortal } from 'react-dom';
import { XMarkIcon } from './icons';

interface ConfirmationModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  titleClassName?: string;
  children: React.ReactNode;
  confirmLabel?: string;
  /** OK のボタンの色(指定しなければ、いつもの青) */
  confirmClassName?: string;
  /** 見出しの帯を、ブランドの青に白い文字にする */
  brandHeader?: boolean;
  cancelLabel?: string;
  /** もう1つの選択肢のボタン(指定したときだけ、右端に目立つ色で出す) */
  extraLabel?: string;
  onExtra?: () => void;
  /** もう1つの選択肢のボタンを押せなくする */
  extraDisabled?: boolean;
}

const ConfirmationModal: React.FC<ConfirmationModalProps> = ({ isOpen, onClose, onConfirm, title, titleClassName = 'text-slate-800', children, confirmLabel = 'OK', confirmClassName = 'bg-[#0193be] text-white hover:bg-[#017a9a]', cancelLabel = 'キャンセル', brandHeader = false, extraLabel, onExtra, extraDisabled = false }) => {
  if (!isOpen) return null;

  return createPortal(
    <div 
      data-confirmation-modal
      className="fixed inset-0 bg-black bg-opacity-60 flex items-center justify-center p-4 z-[60] transition-opacity duration-300 animate-fade-in"
      onClick={onClose}
    >
      <div 
        className="bg-white rounded-xl shadow-2xl w-full max-w-md max-h-[90vh] flex flex-col transform transition-all duration-300 scale-95 animate-fade-in-up" 
        onClick={e => e.stopPropagation()}
      >
        <div data-confirm-header className={`p-5 border-b flex justify-between items-center ${brandHeader ? 'bg-[#0193be] border-[#0193be] rounded-t-xl' : 'border-slate-200'}`}>
          <h2 className={`text-lg font-bold ${brandHeader ? 'text-white' : titleClassName}`}>{title}</h2>
          <button onClick={onClose} className={`transition ${brandHeader ? 'text-white/80 hover:text-white' : 'text-slate-500 hover:text-slate-800'}`}>
            <XMarkIcon className="w-6 h-6" />
          </button>
        </div>
        
        <div className="p-6 text-slate-600">
          {children}
        </div>
        
        <div className="p-4 bg-slate-100 border-t border-slate-200 flex flex-wrap justify-end items-center gap-3">
            <button 
              onClick={onClose} 
              className="bg-white text-slate-700 border border-slate-300 font-bold py-2 px-5 rounded-lg hover:bg-slate-50 transition"
            >
                {cancelLabel}
            </button>
            <button 
              onClick={onConfirm} 
              data-confirm-ok
              className={`${confirmClassName} font-bold py-2 px-5 rounded-lg transition`}
            >
                {confirmLabel}
            </button>
            {extraLabel && onExtra && (
              <button
                data-confirm-extra
                onClick={onExtra}
                disabled={extraDisabled}
                className="bg-[#118f82] text-white font-bold py-2 px-5 rounded-lg hover:enabled:bg-[#0d7a6f] transition disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {extraLabel}
              </button>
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

export default ConfirmationModal;
