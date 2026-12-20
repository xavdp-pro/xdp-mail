import {tr} from '../locale.js';
import React, { useEffect, useRef } from 'react';
import { Archive, Mail, MailOpen, Paperclip, RefreshCw, Trash2 } from 'lucide-react';

const WIDTH_MIN = 280;
const WIDTH_MAX = 560;

function clampWidth(val) {
  return Math.max(WIDTH_MIN, Math.min(WIDTH_MAX, Number(val) || 360));
}

function formatDate(date) {
  if (!date) return '';
  const d = new Date(date);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(tr("fr-FR"), { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString(tr("fr-FR"), { day: '2-digit', month: 'short' });
}

function startOfWeek(date) {
  const value = new Date(date);
  const day = value.getDay() || 7;
  value.setHours(0, 0, 0, 0);
  value.setDate(value.getDate() - day + 1);
  return value;
}

function formatGroupLabel(date) {
  if (!date) return tr("Récents");
  const value = new Date(date);
  const today = new Date();
  const thisWeek = startOfWeek(today);
  const msgWeek = startOfWeek(value);
  const diffWeeks = Math.round((thisWeek - msgWeek) / (7 * 86400000));
  if (diffWeeks === 0) return tr("Cette semaine");
  if (diffWeeks > 0 && diffWeeks <= 4) {
    const friday = new Date(msgWeek);
    friday.setDate(msgWeek.getDate() + 4);
    return tr("Semaine du {} au {}", ...[msgWeek,friday].map(d=>d.toLocaleDateString(tr("fr-FR"), {day:"2-digit",month:"short"})));
  }
  if (value.getFullYear() === today.getFullYear() && value.getMonth() === today.getMonth()) {
    return tr("Ce mois-ci");
  }
  return value.toLocaleDateString(tr("fr-FR"), { month: 'long', year: 'numeric' });
}

function groupStyle(label) {
  if (label === tr("Cette semaine")) {
    return {
      bar: 'border-y border-indigo-100 bg-indigo-50/95 text-indigo-700 shadow-[inset_3px_0_0_#6366f1]',
      dot: 'bg-indigo-500',
    };
  }
  if (label.startsWith(tr("Semaine du"))) {
    return {
      bar: 'border-y border-amber-100 bg-amber-50/95 text-amber-800 shadow-[inset_3px_0_0_#f59e0b]',
      dot: 'bg-amber-500',
    };
  }
  if (label === tr("Ce mois-ci")) {
    return {
      bar: 'border-y border-emerald-100 bg-emerald-50/95 text-emerald-700 shadow-[inset_3px_0_0_#10b981]',
      dot: 'bg-emerald-500',
    };
  }
  return {
    bar: 'border-y border-slate-200 bg-slate-100/95 text-slate-600 shadow-[inset_3px_0_0_#94a3b8]',
    dot: 'bg-slate-400',
  };
}

export default function MailList({
  messages = [],
  total = 0,
  page = 1,
  pageSize = 30,
  onPageChange,
  activeMsg,
  onSelect,
  onToggleRead,
  onArchive,
  onDelete,
  selectedUids = new Set(),
  onToggleSelectUid,
  onSelectAll,
  onBulkTrash,
  onBulkArchive,
  onBulkMarkRead,
  onBulkMarkUnread,
  onRefresh,
  syncing,
  loading,
  width = 360,
  onWidthChange,
}) {
  const dragRef = useRef(null);

  useEffect(() => {
    function onMove(e) {
      if (!dragRef.current || !onWidthChange) return;
      onWidthChange(clampWidth(dragRef.current.startWidth + (e.clientX - dragRef.current.startX)));
    }
    function onUp() {
      if (!dragRef.current) return;
      dragRef.current = null;
      document.body.classList.remove('select-none', 'cursor-col-resize');
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [onWidthChange]);

  const pages = Math.max(1, Math.ceil(total / pageSize));
  const allChecked = messages.length > 0 && messages.every((m) => selectedUids.has(`${m.folder}::${m.uid}`));

  return (
    <section
      style={{ '--mail-list-w': `${width}px` }}
      className="relative w-full lg:w-[var(--mail-list-w)] shrink-0 flex flex-col h-full min-h-0 overflow-hidden lg:border-r border-slate-200 bg-white"
    >
      <div className="px-3.5 py-2.5 border-b border-slate-200 flex items-center justify-between gap-2 bg-slate-50/60 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <input
            type="checkbox"
            aria-label={tr("Tout sélectionner")}
            checked={allChecked}
            onChange={(e) => onSelectAll?.(e.target.checked)}
            className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
          />
          <span className="text-xs font-medium text-slate-500 whitespace-nowrap tabular-nums">
            {total===1 ? tr("1 message") : tr("{} messages",total)}
          </span>
          {selectedUids.size > 0 && (
            <div className="flex items-center gap-1 shrink-0" data-testid="bulk-actions-bar">
              <button
                type="button"
                onClick={onBulkMarkRead}
                title={tr("Marquer comme lu ({})", selectedUids.size)}
                aria-label={tr("Marquer comme lu")}
                data-testid="bulk-mark-read"
                className="p-1.5 rounded-md bg-slate-200/70 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer"
              >
                <MailOpen size={14} />
              </button>
              <button
                type="button"
                onClick={onBulkMarkUnread}
                title={tr("Marquer comme non lu ({})", selectedUids.size)}
                aria-label={tr("Marquer comme non lu")}
                data-testid="bulk-mark-unread"
                className="p-1.5 rounded-md bg-slate-200/70 hover:bg-indigo-100 text-slate-700 hover:text-indigo-700 transition-colors cursor-pointer"
              >
                <Mail size={14} />
              </button>
              <button
                type="button"
                onClick={onBulkArchive}
                title={tr("Archiver ({})", selectedUids.size)}
                aria-label={tr("Archiver")}
                data-testid="bulk-archive"
                className="p-1.5 rounded-md bg-slate-200/70 hover:bg-slate-300 text-slate-700 transition-colors cursor-pointer"
              >
                <Archive size={14} />
              </button>
              <button
                type="button"
                onClick={onBulkTrash}
                title={tr("Corbeille ({})", selectedUids.size)}
                aria-label={tr("Corbeille")}
                data-testid="bulk-trash"
                className="p-1.5 rounded-md bg-red-50 hover:bg-red-100 text-red-600 hover:text-red-700 transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={syncing}
            title={tr("Forcer le refresh IMAP")}
            aria-label={tr("Forcer le refresh IMAP")}
            data-testid="list-refresh-imap"
            className="p-1.5 rounded-md text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 disabled:opacity-50 transition-colors cursor-pointer"
          >
            <RefreshCw size={14} className={syncing ? 'animate-spin text-indigo-600' : ''} />
          </button>

          {pages > 1 && (
            <div className="flex items-center gap-1 text-xs text-slate-500 shrink-0 tabular-nums">
              <button
                type="button"
                onClick={() => onPageChange(page - 1)}
                disabled={page <= 1}
                className="px-1.5 py-0.5 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
              >
                ‹
              </button>
              <span>{page}/{pages}</span>
              <button
                type="button"
                onClick={() => onPageChange(page + 1)}
                disabled={page >= pages}
                className="px-1.5 py-0.5 rounded hover:bg-slate-200 disabled:opacity-30 cursor-pointer"
              >
                ›
              </button>
            </div>
          )}
        </div>
      </div>

      {loading ? (
        <div className="p-4 space-y-4 overflow-hidden">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="animate-pulse space-y-2">
              <div className="flex justify-between">
                <div className="h-3 w-28 bg-slate-200 rounded" />
                <div className="h-2.5 w-12 bg-slate-100 rounded" />
              </div>
              <div className="h-2.5 w-4/5 bg-slate-100 rounded" />
              <div className="h-2 w-3/5 bg-slate-50 rounded" />
            </div>
          ))}
        </div>
      ) : messages.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center text-slate-400 gap-2 p-6">
          <Mail size={32} strokeWidth={1.25} />
          <span className="text-sm">{tr("Aucun message dans ce dossier")}</span>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
          {messages.map((msg, idx) => {
            const isActive = activeMsg && activeMsg.uid === msg.uid && activeMsg.folder === msg.folder;
            const isUnread = !msg.read;
            const group = formatGroupLabel(msg.date);
            const prevGroup = idx > 0 ? formatGroupLabel(messages[idx - 1].date) : null;
            const gs = groupStyle(group);
            const sender = msg.from_name || msg.from_address || tr("Inconnu");

            return (
              <div key={`${msg.folder}:${msg.uid}`}>
                {group !== prevGroup && (
                  <div className={`sticky top-0 z-10 px-3.5 py-1.5 text-[10px] font-extrabold uppercase tracking-wider backdrop-blur ${gs.bar}`}>
                    <span className="flex items-center gap-1.5">
                      <span className={`h-1.5 w-1.5 rounded-full ${gs.dot}`} />
                      {group}
                    </span>
                  </div>
                )}

                <div
                  draggable
                  onDragStart={(e) => {
                    const msgKey = `${msg.folder}::${msg.uid}`;
                    const keysToDrag = selectedUids.has(msgKey) && selectedUids.size > 0
                      ? [...selectedUids]
                      : [msgKey];
                    e.dataTransfer.setData('application/x-mail-uid', msgKey);
                    e.dataTransfer.setData('application/x-mail-uids', JSON.stringify(keysToDrag));
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => onSelect(msg)}
                  className={`group relative px-3.5 py-3 cursor-pointer transition-colors ${
                    isActive
                      ? 'bg-indigo-50/90 shadow-[inset_3px_0_0_#4f46e5]'
                      : isUnread
                        ? 'bg-white hover:bg-slate-50'
                        : 'bg-slate-50/40 hover:bg-slate-100/70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedUids.has(`${msg.folder}::${msg.uid}`)}
                      onClick={(e) => e.stopPropagation()}
                      onChange={() => onToggleSelectUid(`${msg.folder}::${msg.uid}`)}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer shrink-0"
                    />
                    {isUnread && <span className="h-2 w-2 rounded-full bg-indigo-600 shrink-0" />}
                    <span className={`text-xs truncate flex-1 ${isUnread ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                      {sender}
                    </span>
                    {msg.hasAttachments && <Paperclip size={12} className="text-slate-400 shrink-0" />}
                    <span className="text-[11px] text-slate-400 shrink-0 tabular-nums">{formatDate(msg.date)}</span>
                  </div>

                  <div className={`mt-1 text-xs truncate ${isUnread ? 'font-semibold text-slate-800' : 'text-slate-600'}`}>
                    {msg.subject || tr("(Sans objet)")}
                  </div>

                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="text-xs text-slate-400 truncate flex-1">
                      {(msg.snippet || '').replace(/[\[\(]?\s*https?:\/\/\S+[\]\)]?/gi, '').replace(/\s+/g, ' ').trim() || '—'}
                    </p>
                    <div className="hidden group-hover:flex items-center gap-0.5 shrink-0 bg-white/90 rounded shadow-xs px-1">
                      <button
                        type="button"
                        title={msg.read ? tr("Marquer non lu") : tr("Marquer lu")}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleRead?.(msg);
                        }}
                        className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                      >
                        {msg.read ? <Mail size={13} /> : <MailOpen size={13} />}
                      </button>
                      <button
                        type="button"
                        title={tr("Archiver")}
                        onClick={(e) => {
                          e.stopPropagation();
                          onArchive?.(msg);
                        }}
                        className="p-1 text-slate-400 hover:text-emerald-600 cursor-pointer"
                      >
                        <Archive size={13} />
                      </button>
                      <button
                        type="button"
                        title={tr("Mettre à la corbeille")}
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete?.(msg);
                        }}
                        className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>

                  {Array.isArray(msg.tags) && msg.tags.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {msg.tags.map((t) => (
                        <span
                          key={t.id}
                          style={{ backgroundColor: `${t.color}18`, color: t.color, borderColor: `${t.color}40` }}
                          className="inline-flex items-center rounded-full border px-1.5 py-0.2 text-[10px] font-semibold"
                        >
                          {t.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <div
        role="separator"
        aria-orientation="vertical"
        onPointerDown={(e) => {
          e.preventDefault();
          dragRef.current = { startX: e.clientX, startWidth: width };
          document.body.classList.add('select-none', 'cursor-col-resize');
        }}
        className="absolute inset-y-0 right-0 z-20 hidden lg:block w-1.5 cursor-col-resize hover:bg-indigo-400/50 active:bg-indigo-600/60"
      />
    </section>
  );
}
