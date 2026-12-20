import {tr} from '../locale.js';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';

export default function UiDialogModal({
  open,
  mode = 'confirm', // 'confirm' | 'prompt' | 'alert'
  title = '',
  message = '',
  details = null,
  placeholder = '',
  initialValue = '',
  confirmLabel = tr("Confirmer"),
  cancelLabel = tr("Annuler"),
  danger = false,
  onConfirm,
  onCancel,
}) {
  const [inputValue, setInputValue] = useState(initialValue);

  useEffect(() => {
    if (open) setInputValue(initialValue || '');
  }, [open, initialValue]);

  useEffect(() => {
    if (!open) return undefined;
    function onKey(e) {
      if (e.key === 'Escape') onCancel?.();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  function handleSubmit(e) {
    e.preventDefault();
    if (mode === 'prompt') {
      const trimmed = inputValue.trim();
      if (!trimmed) return;
      onConfirm?.(trimmed);
    } else {
      onConfirm?.(true);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/55 backdrop-blur-[1px] p-4"
      onClick={onCancel}
      data-testid="ui-dialog-modal"
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-white shadow-2xl border border-slate-200 max-h-[90dvh] overflow-y-auto"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 bg-slate-50/70">
          <div className="flex items-center gap-2">
            {danger ? (
              <AlertTriangle size={17} className="text-red-600 shrink-0" />
            ) : (
              <HelpCircle size={17} className="text-indigo-600 shrink-0" />
            )}
            <h3 className="text-sm font-bold text-slate-900">{title || tr("Confirmation")}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-3">
          {message && <p className="text-xs leading-relaxed whitespace-pre-line text-slate-600">{message}</p>}
          {details}
          {mode === 'prompt' && (
            <input
              type="text"
              autoFocus
              required
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={placeholder}
              data-testid="ui-dialog-input"
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none"
            />
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 bg-slate-50 border-t border-slate-100">
          {mode !== 'alert' && (
            <button
              type="button"
              onClick={onCancel}
              data-testid="ui-dialog-cancel"
              className="rounded-xl border border-slate-200 bg-white hover:bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              {cancelLabel}
            </button>
          )}
          <button
            type="submit"
            data-testid="ui-dialog-confirm"
            className={`rounded-xl px-4 py-1.5 text-xs font-bold text-white shadow-sm cursor-pointer ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-indigo-600 hover:bg-indigo-700'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
