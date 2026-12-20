import {tr} from '../locale.js';
import React, { useState } from 'react';
import { X, Sparkles, AlertTriangle, MessageSquare, Info, Newspaper, ShieldAlert } from 'lucide-react';

function Section({ title, icon: Icon, badgeClass, items, onPick }) {
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const visible = expanded ? items : items.slice(0, 8);
  const remaining = items.length - visible.length;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <Icon size={14} className={badgeClass} />
        <span className="text-xs font-bold text-slate-800">{title}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 tabular-nums">
          {items.length}
        </span>
      </div>
      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
        {visible.map((m) => (
          <button
            key={`${m.folder}::${m.uid}`}
            type="button"
            onClick={() => onPick(m)}
            className="w-full text-left px-3.5 py-2.5 hover:bg-indigo-50/70 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-semibold text-slate-900">
                {m.from_name || m.from_address}
              </span>
              <span className="text-xs text-slate-400 shrink-0">
                {m.date ? new Date(m.date).toLocaleDateString(tr("fr-FR"), { day: '2-digit', month: 'short' }) : ''}
              </span>
            </div>
            <div className="truncate text-xs text-slate-700 mt-0.5">{m.subject || tr("(Sans objet)")}</div>
          </button>
        ))}
        {remaining > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="w-full h-11 text-center text-xs font-semibold text-indigo-600 hover:bg-indigo-50 cursor-pointer"
          >
            {remaining===1 ? tr("Voir le dernier message") : tr("Voir les {} autres messages",remaining)}
          </button>
        )}
      </div>
    </div>
  );
}

export default function BriefingModal({ briefing, onPickMessage, onClose }) {
  if (!briefing) return null;
  const displayedTotal =
    (briefing.urgent?.length || 0)
    + (briefing.toReply?.length || 0)
    + (briefing.info?.length || 0)
    + (briefing.noise?.length || 0);
  return (
    <div
      className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-slate-900/50 sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="briefing-modal"
        className="flex h-full sm:h-auto sm:max-h-[85vh] w-full sm:max-w-xl flex-col overflow-hidden sm:rounded-2xl bg-slate-50 shadow-2xl sm:border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 h-14 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Sparkles size={18} className="text-indigo-600 shrink-0" />
            <h2 className="text-sm font-bold text-slate-900 truncate">{tr("Briefing du matin")}</h2>
            <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-700 shrink-0">
              {displayedTotal===1 ? tr("1 non lu") : tr("{} non lus",displayedTotal)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("Fermer")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-200 shrink-0 cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {briefing.injectionCount > 0 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
              <ShieldAlert size={16} className="text-amber-600 shrink-0" />
              {briefing.injectionCount} {tr("message(s) avec motif de manipulation IA détecté et classé en priorité.")}
            </div>
          )}

          {displayedTotal === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              {tr("Aucun message non lu dans la vue courante. Tout est à jour !")}
            </div>
          ) : (
            <>
              <Section title={tr("Urgent / À vérifier")} icon={AlertTriangle} badgeClass="text-red-600" items={briefing.urgent} onPick={onPickMessage} />
              <Section title={tr("À répondre")} icon={MessageSquare} badgeClass="text-indigo-600" items={briefing.toReply} onPick={onPickMessage} />
              <Section title={tr("Informatif")} icon={Info} badgeClass="text-slate-500" items={briefing.info} onPick={onPickMessage} />
              <Section title={tr("Newsletters / Auto")} icon={Newspaper} badgeClass="text-amber-600" items={briefing.noise} onPick={onPickMessage} />
            </>
          )}
        </div>

        <div className="border-t border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-500 flex items-center justify-between shrink-0">
          <span>{tr("IA locale · 100 % hors ligne")}</span>
        </div>
      </div>
    </div>
  );
}
