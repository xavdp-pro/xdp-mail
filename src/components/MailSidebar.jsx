import {tr} from '../locale.js';
import React, { useEffect, useRef, useState } from 'react';
import {
  Inbox,
  Send,
  Trash2,
  Archive,
  AlertOctagon,
  FolderOpen,
  FolderPlus,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  PenSquare,
  Bell,
  FileBarChart2,
  Handshake,
  FileEdit,
  X,
} from 'lucide-react';

function resolveFolderMeta(folder) {
  const p = String(folder.path || '').toLowerCase();
  const su = String(folder.specialUse || '').toLowerCase();
  if (p === 'inbox') return { label: tr("Boîte de réception"), icon: Inbox, order: 1 };
  if (p === 'inbox.alertes' || p.endsWith('.alertes')) return { label: tr("Alertes"), icon: Bell, order: 2 };
  if (p === 'inbox.rapports' || p.endsWith('.rapports')) return { label: tr("Rapports"), icon: FileBarChart2, order: 3 };
  if (p === 'inbox.partenaires' || p.endsWith('.partenaires')) return { label: tr("Partenaires"), icon: Handshake, order: 4 };
  if (su === 'sent' || p.endsWith('.sent') || p === 'sent') return { label: tr("Envoyés"), icon: Send, order: 5 };
  if (su === 'drafts' || p.endsWith('.drafts') || p === 'drafts') return { label: tr("Brouillons"), icon: FileEdit, order: 6 };
  if (su === 'archive' || p.endsWith('.archive') || p === 'archive') return { label: tr("Archives"), icon: Archive, order: 7 };
  if (su === 'spam' || p.endsWith('.spam') || p.endsWith('.junk') || p === 'junk' || p === 'spam') {
    const raw = (folder.name || '').toLowerCase();
    const label = !raw || raw === 'junk' || raw === 'spam' ? tr("Indésirables") : folder.name;
    return { label, icon: AlertOctagon, order: 8 };
  }
  if (su === 'trash' || p.endsWith('.trash') || p === 'trash') return { label: tr("Corbeille"), icon: Trash2, order: 9 };
  return null;
}

const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 420;

function clampSidebarWidth(val) {
  return Math.max(SIDEBAR_MIN, Math.min(SIDEBAR_MAX, Number(val) || 224));
}

export default function MailSidebar({
  folders = [],
  activeFolder,
  onSelectFolder,
  onCompose,
  loading,
  onRefresh,
  lastRefresh,
  onDropMessage,
  onCreateFolder,
  width = 224,
  onWidthChange,
  mobileOpen = false,
  onCloseMobile,
}) {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('gbs-mail-sidebar-collapsed') === 'true');
  const [creating, setCreating] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const dragRef = useRef(null);

  useEffect(() => {
    function onMove(e) {
      if (!dragRef.current || !onWidthChange) return;
      onWidthChange(clampSidebarWidth(dragRef.current.startWidth + (e.clientX - dragRef.current.startX)));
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

  const special = [];
  const custom = [];
  for (const f of folders) {
    const meta = resolveFolderMeta(f);
    if (meta) special.push({ ...f, meta });
    else custom.push(f);
  }
  special.sort((a, b) => a.meta.order - b.meta.order);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('gbs-mail-sidebar-collapsed', String(next));
  }

  function dragProps(folderPath) {
    return {
      onDragOver: (e) => {
        if (e.dataTransfer.types.includes('application/x-mail-uid') && folderPath !== activeFolder) {
          e.preventDefault();
          e.currentTarget.classList.add('ring-2', 'ring-indigo-400', 'bg-indigo-50');
        }
      },
      onDragLeave: (e) => {
        e.currentTarget.classList.remove('ring-2', 'ring-indigo-400', 'bg-indigo-50');
      },
      onDrop: (e) => {
        e.preventDefault();
        e.currentTarget.classList.remove('ring-2', 'ring-indigo-400', 'bg-indigo-50');
        const rawMulti = e.dataTransfer.getData('application/x-mail-uids');
        const singleKey = e.dataTransfer.getData('application/x-mail-uid');
        let keys = [];
        if (rawMulti) {
          try {
            const parsed = JSON.parse(rawMulti);
            if (Array.isArray(parsed)) keys = parsed.map(String).filter(Boolean);
          } catch { /* fallback to single */ }
        }
        if (!keys.length && singleKey) keys = [String(singleKey)];
        if (keys.length && folderPath !== activeFolder && onDropMessage) {
          onDropMessage(keys, folderPath);
        }
      },
    };
  }

  async function handleCreateSubmit(e) {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    await onCreateFolder?.(trimmed);
    setNewFolderName('');
    setCreating(false);
  }

  const clampedWidth = clampSidebarWidth(width);
  const isCompact = !mobileOpen && collapsed;
  const labelVis = mobileOpen ? 'inline' : 'hidden lg:inline';
  const badgeVis = mobileOpen ? 'inline-flex' : 'hidden lg:inline-flex';
  const rowAlign = mobileOpen ? 'justify-start px-3' : 'justify-center px-0 lg:justify-start lg:px-3';

  return (
    <aside
      data-testid="mail-sidebar"
      style={!isCompact ? { '--mail-sidebar-w': `${clampedWidth}px` } : undefined}
      className={`relative shrink-0 flex flex-col h-full bg-white border-r border-slate-200 ${
        mobileOpen
          ? 'w-72'
          : isCompact
            ? 'w-13 transition-all duration-200'
            : 'w-13 lg:w-[var(--mail-sidebar-w)]'
      }`}
    >
      <div
        className={`flex items-center border-b border-slate-200 shrink-0 ${
          mobileOpen
            ? 'flex-row gap-2 p-3'
            : isCompact
              ? 'flex-col gap-1.5 py-2.5 px-1'
              : 'flex-col lg:flex-row gap-1.5 lg:gap-2 py-2.5 px-1 lg:p-3'
        }`}
      >
        <button
          type="button"
          onClick={onCompose}
          title={tr("Nouveau message")}
          data-testid="compose-button"
          className={`bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-sm cursor-pointer ${
            mobileOpen
              ? 'flex-1 px-3 py-2 text-xs whitespace-nowrap'
              : isCompact
                ? 'w-9 h-9'
                : 'w-9 h-9 lg:w-auto lg:flex-1 lg:px-3 lg:py-2 lg:text-xs whitespace-nowrap'
          }`}
        >
          <PenSquare size={14} className="shrink-0" />
          {!isCompact && <span className={labelVis}>{tr("Nouveau message")}</span>}
        </button>
        {mobileOpen && onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            title={tr("Fermer les dossiers")}
            className="lg:hidden p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 shrink-0 cursor-pointer"
          >
            <X size={16} />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            title={collapsed ? tr("Développer les dossiers") : tr("Réduire les dossiers")}
            className="p-1.5 rounded-md text-slate-400 hover:text-indigo-600 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {special.map((f) => {
          const Icon = f.meta.icon;
          const isActive = activeFolder === f.path;
          return (
            <button
              key={f.path}
              type="button"
              onClick={() => onSelectFolder(f.path)}
              {...dragProps(f.path)}
              title={tr("{} ({} non lus / {})", f.meta.label, f.unread || 0, f.total || 0)}
              className={`w-full flex items-center gap-2.5 rounded-lg py-2 text-xs transition-colors cursor-pointer ${
                isCompact ? 'justify-center px-0' : rowAlign
              } ${
                isActive
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Icon size={15} className="shrink-0" />
              {!isCompact && <span className={`${labelVis} truncate`}>{f.meta.label}</span>}
              {Number(f.unread) > 0 && !isCompact && (
                <span className={`${badgeVis} ml-auto rounded-full bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 tabular-nums`}>
                  {f.unread}
                </span>
              )}
            </button>
          );
        })}

        <div className={`${isCompact ? 'hidden' : mobileOpen ? 'flex' : 'hidden lg:flex'} items-center justify-between pt-3 pb-1 px-3`}>
          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{tr("Dossiers IMAP")}</span>
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            title={tr("Créer un dossier IMAP")}
            className="text-slate-400 hover:text-indigo-600 cursor-pointer"
          >
            <FolderPlus size={13} />
          </button>
        </div>

        {creating && !isCompact && (
          <form onSubmit={handleCreateSubmit} className={`${mobileOpen ? 'flex' : 'hidden lg:flex'} gap-1 px-2 py-1`}>
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={tr("Nom du dossier…")}
              className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-xs focus:border-indigo-500 focus:outline-none"
              autoFocus
            />
            <button
              type="submit"
              className="rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
            >
              OK
            </button>
          </form>
        )}

        {custom.map((f) => {
          const isActive = activeFolder === f.path;
          return (
            <button
              key={f.path}
              type="button"
              onClick={() => onSelectFolder(f.path)}
              {...dragProps(f.path)}
              title={tr("{} ({} non lus)", f.name, f.unread || 0)}
              className={`w-full flex items-center gap-2.5 rounded-lg py-2 text-xs transition-colors cursor-pointer ${
                isCompact ? 'justify-center px-0' : rowAlign
              } ${
                isActive
                  ? 'bg-indigo-50 text-indigo-700 font-semibold'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              <FolderOpen size={15} className="shrink-0" />
              {!isCompact && <span className={`${labelVis} truncate`}>{f.name}</span>}
              {Number(f.unread) > 0 && !isCompact && (
                <span className={`${badgeVis} ml-auto rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 tabular-nums`}>
                  {f.unread}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className={`border-t border-slate-200 ${isCompact ? 'p-1.5' : 'p-2.5'}`}>
        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          title={lastRefresh ? tr("Synchronisé à {}", lastRefresh) : tr("Synchroniser IMAP")}
          className="w-full flex items-center justify-center gap-1.5 rounded-md py-1 text-xs text-slate-500 hover:text-indigo-600 hover:bg-slate-50 transition-colors disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin text-indigo-600' : ''} />
          {!isCompact && (
            <span className={`${labelVis} truncate`}>
              {loading ? tr("Synchro IMAP…") : lastRefresh ? tr("Synchro {}", lastRefresh) : tr("Synchroniser")}
            </span>
          )}
        </button>
      </div>

      {!collapsed && (
        <div
          role="separator"
          aria-orientation="vertical"
          title={tr("Redimensionner la colonne des dossiers")}
          data-testid="sidebar-resizer"
          onPointerDown={(e) => {
            e.preventDefault();
            dragRef.current = { startX: e.clientX, startWidth: clampedWidth };
            document.body.classList.add('select-none', 'cursor-col-resize');
          }}
          className="hidden lg:block absolute top-0 right-0 w-1.5 h-full cursor-col-resize hover:bg-indigo-400/50 active:bg-indigo-500 transition-colors z-20"
        />
      )}
    </aside>
  );
}
