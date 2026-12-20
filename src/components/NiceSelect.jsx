import {tr} from '../locale.js';
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export default function NiceSelect({
  value,
  onChange,
  options = [],
  placeholder = tr("Sélectionner…"),
  className = '',
  buttonClassName = '',
  align = 'left',
  testId,
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef(null);
  const selected = options.find((o) => String(o.value) === String(value));

  useEffect(() => {
    if (!open) return undefined;
    function onDocClick(e) {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    function onKey(e) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`} data-testid={testId}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full inline-flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all cursor-pointer ${
          open
            ? 'border-indigo-500 bg-white text-slate-900 ring-2 ring-indigo-500/15'
            : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-white hover:border-slate-300'
        } ${buttonClassName}`}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          {selected?.dotColor && (
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: selected.dotColor }} />
          )}
          <span className="truncate">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown
          size={13}
          className={`text-slate-400 shrink-0 transition-transform duration-150 ${open ? 'rotate-180 text-indigo-500' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className={`absolute top-full mt-1 z-50 min-w-full w-max max-w-xs rounded-xl border border-slate-200 bg-white p-1 shadow-xl ring-1 ring-slate-900/5 max-h-64 overflow-y-auto ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {options.map((opt) => {
            const isSel = String(opt.value) === String(value);
            return (
              <button
                key={String(opt.value)}
                type="button"
                role="option"
                aria-selected={isSel}
                onClick={() => {
                  onChange?.(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-2.5 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                  isSel
                    ? 'bg-indigo-50 text-indigo-700 font-semibold'
                    : 'text-slate-700 hover:bg-slate-100/80'
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  {opt.dotColor && (
                    <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: opt.dotColor }} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                {isSel && <Check size={13} className="text-indigo-600 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
