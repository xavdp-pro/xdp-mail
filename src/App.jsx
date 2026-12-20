import {normalizeSize, readSize, saveSize} from './textSize.js';
import {tr} from './locale.js';
import ReplyIntent from "./components/ReplyIntent";
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Mail,
  Menu,
  Search,
  X,
  Plus,
  Settings,
  LogOut,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Shield,
  Sparkles,
  SlidersHorizontal,
  PenSquare,
} from 'lucide-react';
import { App as CapApp } from '@capacitor/app';
import { apiFetch } from './api';
import { buildMorningBriefing, loadAiSettings, loadNotifSettings } from './ai/localAi';
import MailSidebar from './components/MailSidebar';
import MailList from './components/MailList';
import MailView from './components/MailView';
import MailCompose from './components/MailCompose';
import AccountsModal from './components/AccountsModal';
import SettingsModal from './components/SettingsModal';
import BriefingModal from './components/BriefingModal';
import NiceSelect from './components/NiceSelect';
import BrandLogo from './components/BrandLogo';

const POLL_MS = 20000;

const DEFAULT_BRANDING = {
  brandName: 'XDP Mail',
  brandBadge: 'SH',
  brandColor: '#4f46e5',
  brandSubtitle: tr("Messagerie multi-comptes sur Android"),
  brandFooter: 'XDP Advanced Dynamic AI Systems LLC',
  brandLogoUrl: '',
  defaultDomain: '',
  defaultImapHost: '',
  defaultSmtpHost: '',
  quickLoginUsers: [],
  presetMailboxes: [],
};

function LoginScreen({ branding, onLoggedIn }) {
  const quickUsers = Array.isArray(branding?.quickLoginUsers) ? branding.quickLoginUsers : [];
  const [username, setUsername] = useState(quickUsers[0]?.username || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!username && quickUsers[0]?.username) {
      setUsername(quickUsers[0].username);
    }
  }, [quickUsers, username]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      onLoggedIn(res.user);
    } catch (err) {
      setError(err.message || tr("Échec de connexion"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-950 via-indigo-950 to-slate-900 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white/95 backdrop-blur p-7 shadow-2xl border border-white/20 space-y-6">
        <div className="flex items-center gap-3">
          <BrandLogo branding={branding} size={44} />
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">{branding.brandName}</h1>
            <p className="text-xs text-slate-500">{branding.brandSubtitle}</p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {quickUsers.length > 0 && (
            <div className="flex gap-2">
              {quickUsers.map((u) => (
                <button
                  key={u.username}
                  type="button"
                  onClick={() => setUsername(u.username)}
                  className={`flex-1 rounded-lg border py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    username === u.username
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {u.label || u.username}
                </button>
              ))}
            </div>
          )}

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-600">{tr("Identifiant ou Email")}</span>
            <input
              type="text"
              required
              data-testid="login-username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-slate-600">{tr("Mot de passe")}</span>
            <input
              type="password"
              required
              data-testid="login-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm focus:border-indigo-500 focus:outline-none"
              autoFocus
            />
          </label>

          {error && (
            <div className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            data-testid="login-submit"
            style={{ backgroundColor: branding.brandColor }}
            className="w-full rounded-xl hover:opacity-95 py-2.5 text-sm font-bold text-white shadow-md disabled:opacity-50 cursor-pointer"
          >
            {loading ? tr("Connexion…") : tr("Ouvrir {}", branding.brandName)}
          </button>
        </form>

        <div className="flex items-center justify-between text-[11px] text-slate-400 pt-1 border-t border-slate-100">
          <span className="inline-flex items-center gap-1">
            <Shield size={12} className="text-emerald-600" /> MeshSQL v2.6.2 SO_PEERCRED
          </span>
          <span>{branding.brandFooter}</span>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [textSize, setTextSize] = useState(readSize);
  React.useLayoutEffect(() => {
    document.documentElement.dataset.textSize = textSize;
  }, [textSize]);
  function changeTextSize(value) {
    const next = normalizeSize(value);
    saveSize(next);
    setTextSize(next);
  }

  const [branding, setBranding] = useState(DEFAULT_BRANDING);
  const [user, setUser] = useState(null);
  const [booting, setBooting] = useState(true);

  const [mailboxes, setMailboxes] = useState([]);
  const [activeMailbox, setActiveMailbox] = useState(() => localStorage.getItem('gbs-active-mailbox') || '');
  const [folders, setFolders] = useState([]);
  const [activeFolder, setActiveFolder] = useState(() => localStorage.getItem('gbs-active-folder') || 'INBOX');
  const [messages, setMessages] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [listLoading, setListLoading] = useState(false);

  const [activeMsg, setActiveMsg] = useState(null);
  const [msgLoading, setMsgLoading] = useState(false);
  const [threadMessages, setThreadMessages] = useState([]);

  const [searchQ, setSearchQ] = useState('');
  const [filterRead, setFilterRead] = useState('all');
  const [filterAtt, setFilterAtt] = useState('all');
  const [filterPeriod, setFilterPeriod] = useState('all');
  const [filterTag, setFilterTag] = useState('all');

  const [allTags, setAllTags] = useState([]);
  const [trustedSenders, setTrustedSenders] = useState([]);
  const [selectedUids, setSelectedUids] = useState(new Set());
  const [sidebarWidth, setSidebarWidth] = useState(() => Number(localStorage.getItem('gbs-mail-sidebar-w') || 224));
  const [listWidth, setListWidth] = useState(() => Number(localStorage.getItem('gbs-mail-list-w') || 360));
  const [lastRefresh, setLastRefresh] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [composeCtx, setComposeCtx] = useState(null);
  const [replyRequest,setReplyRequest]=useState(null);
  // Read flags and tags change without changing the message being answered.
  // Clear the old reply before the new message can accept a tap.
  React.useLayoutEffect(()=>setReplyRequest(null),[activeMsg?.uid,activeMsg?.folder,activeMailbox,composeCtx]);
  const [showAccountsModal, setShowAccountsModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [briefing, setBriefing] = useState(null);
  const [aiSettings, setAiSettings] = useState(() => loadAiSettings());
  const [notifSettings, setNotifSettings] = useState(() => loadNotifSettings());
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const notify = useCallback((msg, kind = 'ok') => {
    clearTimeout(toastTimer.current);
    setToast({ msg, kind });
    toastTimer.current = setTimeout(() => setToast(null), 4000);
  }, []);

  useEffect(() => {
    apiFetch('/branding')
      .then((res) => {
        if (res?.branding) {
          setBranding((prev) => ({ ...prev, ...res.branding }));
          document.title = tr("{} — Webmail Multi-Comptes", res.branding.brandName);
          const iconEl = document.querySelector("link[rel='icon']");
          if (iconEl) {
            iconEl.setAttribute('href', `/api/branding/favicon.svg?b=${encodeURIComponent(res.branding.brandBadge || 'SH')}`);
          }
        }
      })
      .catch(() => {});
    apiFetch('/auth/me')
      .then((res) => setUser(res.user))
      .catch(() => setUser(null))
      .finally(() => setBooting(false));
  }, []);

  const loadAuxData = useCallback(async () => {
    const [tRes, trRes] = await Promise.all([
      apiFetch('/mail/tags').catch(() => null),
      apiFetch('/mail/trusted-senders').catch(() => null),
    ]);
    if (tRes?.tags) setAllTags(tRes.tags);
    if (trRes?.senders) setTrustedSenders(trRes.senders);
  }, []);

  const currentMailbox = useRef(activeMailbox);
  const messageSequence = useRef(0);
  const loadSeqRef = useRef(0);
  const closeMessage = useCallback(() => {
    messageSequence.current++;
    setMsgLoading(false);
    setActiveMsg(null);
    setThreadMessages([]);
    localStorage.removeItem('gbs-active-msg');
  }, []);
  const selectMailbox = useCallback((email) => {
    if (email !== currentMailbox.current) {
      if (currentMailbox.current) closeMessage();
      loadSeqRef.current++;
      setMessages([]);
      setTotal(0);
      setListLoading(false);
      setFolders([]);
      currentMailbox.current = email;
      setActiveMailbox(email);
    }
    if (email) localStorage.setItem('gbs-active-mailbox', email);
    else localStorage.removeItem('gbs-active-mailbox');
  }, [closeMessage]);

  function openInbox(email) {
    if (email === activeMailbox) closeMessage();
    else selectMailbox(email);
    localStorage.setItem('gbs-active-folder', 'INBOX');
    setActiveFolder('INBOX');
    setPage(1);
    setShowAccountsModal(false);
    setMobileDrawerOpen(false);
  }

  const loadMailboxes = useCallback(async (preferredEmail = '') => {
    const requestedFor = currentMailbox.current;
    const res = await apiFetch('/mail/accounts');
    if (requestedFor !== currentMailbox.current) return;
    const boxes = res.mailboxes || [];
    setMailboxes(boxes);
    const stored = preferredEmail || currentMailbox.current;
    const chosen = boxes.find((b) => b.email === stored)?.email || boxes[0]?.email || '';
    selectMailbox(chosen);
    return boxes;
  }, [selectMailbox]);

  useEffect(() => {
    if (!user) return;
    loadAuxData();
    loadMailboxes();
  }, [user, loadAuxData, loadMailboxes]);

  const loadFolders = useCallback(async (boxEmail) => {
    if (!boxEmail) return;
    const res = await apiFetch(`/mail/folders?mailbox=${encodeURIComponent(boxEmail)}`);
    if (boxEmail === currentMailbox.current) setFolders(res.folders || []);
  }, []);

  const folderCacheRef = useRef(new Map());
  const loadMessages = useCallback(async ({ silent = false } = {}) => {
    if (!activeMailbox || activeMailbox !== currentMailbox.current) return;
    const seq = ++loadSeqRef.current;
    const isDefaultView = !searchQ && filterRead === 'all' && filterAtt === 'all' && filterPeriod === 'all' && filterTag === 'all' && page === 1;
    const cacheKey = `${activeMailbox}::${activeFolder}`;
    const cached = isDefaultView ? folderCacheRef.current.get(cacheKey) : null;
    if (cached) {
      setMessages(cached.messages);
      setTotal(cached.total);
    } else if (!silent) {
      setMessages([]);
      setTotal(0);
      setListLoading(true);
    }
    try {
      const qs = new URLSearchParams({
        mailbox: activeMailbox,
        folder: activeFolder,
        page: String(page),
        q: searchQ,
        read: filterRead,
        attachments: filterAtt,
        period: filterPeriod,
        tag: filterTag,
      });
      const res = await apiFetch(`/mail/messages?${qs.toString()}`);
      if (seq !== loadSeqRef.current) return; // a newer folder/filter request superseded this one
      const nextMsgs = res.messages || [];
      const nextTotal = Number(res.total || 0);
      setMessages(nextMsgs);
      setTotal(nextTotal);
      if (isDefaultView) folderCacheRef.current.set(cacheKey, { messages: nextMsgs, total: nextTotal });
      setLastRefresh(new Date().toLocaleTimeString(tr("fr-FR"), { hour: '2-digit', minute: '2-digit' }));
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      if (!silent) notify(err.message || tr("Erreur lors du chargement des messages"), 'error');
    } finally {
      if (seq === loadSeqRef.current) setListLoading(false);
    }
  }, [activeMailbox, activeFolder, page, searchQ, filterRead, filterAtt, filterPeriod, filterTag, notify]);

  useEffect(() => {
    if (!activeMailbox) return;
    loadFolders(activeMailbox);
  }, [activeMailbox, loadFolders]);

  useEffect(() => {
    setSelectedUids(new Set());
    loadMessages();
  }, [loadMessages]);

  // Background poll + immediate refresh on tab focus/visibility
  const lastPollAtRef = useRef(0);
  useEffect(() => {
    if (!user || !activeMailbox) return undefined;
    const refreshView = () => {
      if (document.visibilityState === 'hidden') return;
      const now = Date.now();
      if (now - lastPollAtRef.current < 4000) return;
      lastPollAtRef.current = now;
      loadMailboxes().catch(() => {});
      loadFolders(activeMailbox).catch(() => {});
      loadMessages({ silent: true }).catch(() => {});
    };
    const t = setInterval(refreshView, POLL_MS);
    const onFocusOrVisible = () => {
      if (document.visibilityState !== 'hidden') refreshView();
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      clearInterval(t);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [user, activeMailbox, loadMailboxes, loadFolders, loadMessages]);

  async function handleManualSync() {
    if (!activeMailbox) return;
    setSyncing(true);
    try {
      await apiFetch('/mail/sync', {
        method: 'POST',
        body: JSON.stringify({ mailbox: activeMailbox }),
      });
      await Promise.all([loadMailboxes(), loadFolders(activeMailbox), loadMessages({ silent: true })]);
      notify(tr("Boîte synchronisée avec le serveur IMAP"));
    } catch (err) {
      notify(err.message || tr("Échec de synchronisation IMAP"), 'error');
    } finally {
      setSyncing(false);
    }
  }

  const restoredMsgRef = useRef(false);

  async function handleSelectMessage(item, { silent = false } = {}) {
    const request = ++messageSequence.current;
    setMsgLoading(true);
    try {
      const folder = item.folder || activeFolder;
      const targetMailbox = item.mailbox || activeMailbox;
      if (targetMailbox !== currentMailbox.current) return;
      const [msgRes, threadRes] = await Promise.all([
        apiFetch(`/mail/messages/${item.uid}?mailbox=${encodeURIComponent(targetMailbox)}&folder=${encodeURIComponent(folder)}`),
        apiFetch(`/mail/messages/${item.uid}/thread?mailbox=${encodeURIComponent(targetMailbox)}&folder=${encodeURIComponent(folder)}`),
      ]);
      if (request !== messageSequence.current || targetMailbox !== currentMailbox.current) return;
      const full = msgRes.message;
      setActiveMsg(full);
      setThreadMessages(threadRes.messages || []);
      try {
        localStorage.setItem('gbs-active-msg', JSON.stringify({
          mailbox: targetMailbox,
          folder: full.folder || folder,
          uid: full.uid,
        }));
      } catch { /* ignore quota */ }

      if (!full.read) {
        apiFetch(`/mail/messages/${full.uid}/read`, {
          method: 'PATCH',
          body: JSON.stringify({ mailbox: targetMailbox, folder: full.folder, read: true }),
        }).then(() => {
          if (targetMailbox !== currentMailbox.current) return;
          setMessages((prev) => prev.map((m) => (m.uid === full.uid && m.folder === full.folder ? { ...m, read: true } : m)));
          setActiveMsg((cur) => (cur && cur.uid === full.uid && cur.folder === full.folder ? { ...cur, read: true } : cur));
          loadFolders(targetMailbox);
          loadMailboxes();
        }).catch(() => {});
      }
    } catch (err) {
      if (request !== messageSequence.current) return;
      if (silent) {
        localStorage.removeItem('gbs-active-msg');
      } else {
        notify(err.message || tr("Impossible d’ouvrir ce message"), 'error');
      }
    } finally {
      if (request === messageSequence.current) setMsgLoading(false);
    }
  }

  // Restore last opened message on refresh
  useEffect(() => {
    if (!user || !activeMailbox || restoredMsgRef.current) return;
    restoredMsgRef.current = true;
    try {
      const raw = localStorage.getItem('gbs-active-msg');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (saved && saved.mailbox === activeMailbox && saved.uid && saved.folder) {
        handleSelectMessage(
          { mailbox: saved.mailbox, folder: saved.folder, uid: saved.uid },
          { silent: true },
        );
      }
    } catch {
      localStorage.removeItem('gbs-active-msg');
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, activeMailbox]);

  function groupSelectionByFolder(keysSet) {
    const byFolder = new Map();
    for (const k of keysSet) {
      const idx = String(k).lastIndexOf('::');
      if (idx === -1) continue;
      const folder = String(k).slice(0, idx);
      const uid = Number(String(k).slice(idx + 2));
      if (!folder || !uid) continue;
      if (!byFolder.has(folder)) byFolder.set(folder, []);
      byFolder.get(folder).push(uid);
    }
    return byFolder;
  }

  async function handleToggleRead(msg) {
    const selection = messageSequence.current;
    try {
      const nextRead = !msg.read;
      await apiFetch(`/mail/messages/${msg.uid}/read`, {
        method: 'PATCH',
        body: JSON.stringify({ mailbox: activeMailbox, folder: msg.folder, read: nextRead }),
      });
      if (activeMailbox !== currentMailbox.current) return;
      setMessages((prev) => prev.map((m) => (m.uid === msg.uid && m.folder === msg.folder ? { ...m, read: nextRead } : m)));
      if (selection === messageSequence.current && activeMsg?.uid === msg.uid && activeMsg?.folder === msg.folder) setActiveMsg((c) => ({ ...c, read: nextRead }));
      loadFolders(activeMailbox);
      loadMailboxes();
    } catch (err) {
      notify(err.message || tr("Impossible de modifier le statut de lecture"), 'error');
    }
  }

  async function handleMoveMessage(msg, destination) {
    const selection = messageSequence.current;
    try {
      await apiFetch(`/mail/messages/${msg.uid}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ mailbox: activeMailbox, folder: msg.folder, destination }),
      });
      if (activeMailbox !== currentMailbox.current) return;
      setMessages((prev) => prev.filter((m) => !(m.uid === msg.uid && m.folder === msg.folder)));
      setTotal((t) => Math.max(0, t - 1));
      if (selection === messageSequence.current && activeMsg?.uid === msg.uid && activeMsg?.folder === msg.folder) {
        closeMessage();
      }
      loadFolders(activeMailbox);
      notify(destination === '__TRASH__' ? tr("Message déplacé dans la corbeille") : tr("Message déplacé"));
    } catch (err) {
      notify(err.message || tr("Impossible de déplacer le message"), 'error');
    }
  }

  async function handleBulkRead(read) {
    const byFolder = groupSelectionByFolder(selectedUids);
    if (!byFolder.size) return;
    const selection = messageSequence.current;
    try {
      for (const [folder, uids] of byFolder.entries()) {
        await apiFetch('/mail/messages/bulk-read', {
          method: 'POST',
          body: JSON.stringify({ mailbox: activeMailbox, folder, uids, read: Boolean(read) }),
        });
      }
      if (activeMailbox !== currentMailbox.current) return;
      setMessages((prev) => prev.map((m) => (selectedUids.has(`${m.folder}::${m.uid}`) ? { ...m, read: Boolean(read) } : m)));
      if (selection === messageSequence.current && activeMsg && selectedUids.has(`${activeMsg.folder}::${activeMsg.uid}`)) {
        setActiveMsg((c) => ({ ...c, read: Boolean(read) }));
      }
      const totalCount = selectedUids.size;
      setSelectedUids(new Set());
      loadFolders(activeMailbox);
      loadMailboxes();
      notify(tr("{} message(s) marqué(s) comme {}", totalCount, read ? tr('lu(s)') : tr('non lu(s)')));
    } catch (err) {
      notify(err.message || tr("Impossible de modifier le statut du lot"), 'error');
    }
  }

  async function handleBulkMove(destination, customKeys = null) {
    const targetSet = customKeys || selectedUids;
    const byFolder = groupSelectionByFolder(targetSet);
    if (!byFolder.size) return;
    const selection = messageSequence.current;
    try {
      for (const [folder, uids] of byFolder.entries()) {
        if (folder === destination) continue;
        await apiFetch('/mail/messages/bulk-move', {
          method: 'POST',
          body: JSON.stringify({ mailbox: activeMailbox, folder, uids, destination }),
        });
      }
      if (activeMailbox !== currentMailbox.current) return;
      if (selection === messageSequence.current && activeMsg && targetSet.has(`${activeMsg.folder}::${activeMsg.uid}`)) {
        closeMessage();
      }
      const totalCount = targetSet.size;
      setSelectedUids(new Set());
      await Promise.all([loadFolders(activeMailbox), loadMessages()]);
      notify(tr("{} message(s) déplacé(s)", totalCount));
    } catch (err) {
      notify(err.message || tr("Impossible de déplacer le lot"), 'error');
    }
  }

  async function handleUpdateTags(msg, tagIds) {
    const selection = messageSequence.current;
    try {
      const res = await apiFetch(`/mail/messages/${msg.uid}/tags`, {
        method: 'PATCH',
        body: JSON.stringify({ mailbox: activeMailbox, folder: msg.folder, tagIds }),
      });
      if (activeMailbox !== currentMailbox.current) return;
      setMessages((prev) => prev.map((m) => (m.uid === msg.uid && m.folder === msg.folder ? { ...m, tags: res.tags } : m)));
      if (selection === messageSequence.current && activeMsg?.uid === msg.uid && activeMsg?.folder === msg.folder) setActiveMsg((c) => ({ ...c, tags: res.tags }));
    } catch (err) {
      notify(err.message || tr("Impossible de mettre à jour les tags"), 'error');
    }
  }

  async function handleCreateFolder(name) {
    await apiFetch('/mail/folders', {
      method: 'POST',
      body: JSON.stringify({ mailbox: activeMailbox, name }),
    });
    await loadFolders(activeMailbox);
    notify(tr("Dossier {} créé", name));
  }

  async function handleTrustSender(emailOrDomain) {
    const rule = String(emailOrDomain || '').trim().toLowerCase();
    if (!rule) return;
    try {
      await apiFetch('/mail/trusted-senders', {
        method: 'POST',
        body: JSON.stringify({ email: rule }),
      });
      setTrustedSenders((prev) => [...new Set([...prev, rule])]);
      notify(
        rule.startsWith('@')
          ? tr("Images distantes autorisées pour tout le domaine {}", rule)
          : tr("Images distantes autorisées pour {}", rule),
      );
    } catch (err) {
      notify(err.message || tr("Impossible d'enregistrer l'autorisation"), 'error');
    }
  }

  async function handleRevokeTrustedSender(entry) {
    try {
      await apiFetch(`/mail/trusted-senders/${encodeURIComponent(entry)}`, { method: 'DELETE' });
      setTrustedSenders((prev) => prev.filter((x) => x !== entry));
      notify(tr("Autorisation retirée pour {}", entry));
    } catch (err) {
      notify(err.message || tr("Impossible de révoquer"), 'error');
    }
  }

  function handleAiReply(msg) { setReplyRequest(msg); }

  async function handleLogout() {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    localStorage.removeItem('gbs-active-msg');
    localStorage.removeItem('gbs-active-folder');
    restoredMsgRef.current = false;
    setUser(null);
    setTrustedSenders([]);
    setAllTags([]);
  }

  // Detect the on-screen keyboard (adjustResize shrinks the viewport) to hide sticky footers while typing
  useEffect(() => {
    let base = window.innerHeight;
    const onResize = () => {
      if (window.innerHeight > base) base = window.innerHeight;
      document.documentElement.classList.toggle('kb-open', window.innerHeight < base * 0.78);
    };
    const onRotate = () => { base = window.innerHeight; onResize(); };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onRotate);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onRotate);
    };
  }, []);

  // Android hardware / gesture Back button handler
  const composerBack=useRef(null);
  const replyBack=useRef(null);
  const backStateRef = useRef({});
  backStateRef.current = {
    composeCtx,
    replyRequest,
    briefing,
    showSettingsModal,
    showAccountsModal,
    mobileDrawerOpen,
    activeMsg,
  };
  useEffect(() => {
    let listener = null;
    let pauseListener = null;
    let disposed = false;
    CapApp.addListener('pause',()=>{
      if(!disposed)composerBack.current?.flushAutosave();
    }).then(h=>{
      if(disposed)h.remove();
      else pauseListener=h;
    }).catch(()=>{});
    CapApp.addListener('backButton', () => {
      if (disposed) return;
      const s = backStateRef.current;
      if (s.composeCtx) {
        composerBack.current?.back();
      } else if (s.replyRequest) {
        replyBack.current?.back();
      } else if (s.briefing) {
        setBriefing(null);
      } else if (s.showSettingsModal) {
        setShowSettingsModal(false);
      } else if (s.showAccountsModal) {
        setShowAccountsModal(false);
      } else if (s.mobileDrawerOpen) {
        setMobileDrawerOpen(false);
      } else if (s.activeMsg) {
        closeMessage();
      } else {
        CapApp.minimizeApp().catch(() => {});
      }
    }).then((h) => {
      if (disposed) h.remove();
      else listener = h;
    }).catch(() => {});
    return () => {
      disposed = true;
      listener?.remove?.();
      pauseListener?.remove?.();
    };
  }, []);

  if (booting) {
    return (
      <div className="h-screen flex items-center justify-center bg-slate-950 text-slate-300 text-sm">
        {tr("Initialisation de")} {branding.brandName}…
      </div>
    );
  }

  if (!user) {
    return <LoginScreen branding={branding} onLoggedIn={(u) => setUser(u)} />;
  }

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden">
      {/* Top Multi-Account Bar */}
      <header className="bg-slate-900 text-white px-2 sm:px-3.5 h-14 flex items-center justify-between gap-1.5 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            title={tr("Ouvrir les dossiers")}
            aria-label={tr("Ouvrir les dossiers")}
            data-testid="mobile-menu-btn"
            className="lg:hidden h-11 w-11 inline-flex items-center justify-center rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
          >
            <Menu size={20} />
          </button>
          <div className="flex items-center gap-2 shrink-0">
            <BrandLogo branding={branding} size={30} />
            <span className="font-bold text-sm tracking-tight hidden sm:inline">{branding.brandName}</span>
          </div>

          {/* Mobile active account label (clean ellipsis, opens Accounts) */}
          <button
            type="button"
            onClick={() => setShowAccountsModal(true)}
            data-testid="mobile-active-account-btn"
            className="lg:hidden min-w-0 flex-1 h-10 inline-flex items-center gap-2 rounded-xl bg-slate-800/80 px-2.5 text-left cursor-pointer"
          >
            <span className="text-sm font-semibold text-white truncate">
              {mailboxes.find((b) => b.email === activeMailbox)?.label || activeMailbox || branding.brandName}
            </span>
            {(mailboxes.find((b) => b.email === activeMailbox)?.unread || 0) > 0 && (
              <span className="rounded-full bg-indigo-500 px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums shrink-0">
                {mailboxes.find((b) => b.email === activeMailbox)?.unread}
              </span>
            )}
          </button>

          {/* Desktop Multi-Account Switcher Pills */}
          <div className="hidden lg:flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1" data-testid="mailbox-switcher">
            {mailboxes.map((box) => {
              const active = box.email === activeMailbox;
              return (
                <button
                  key={box.email}
                  type="button"
                  onClick={() => openInbox(box.email)}
                  className={`shrink-0 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                    active
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
                  }`}
                >
                  <span>{box.label}</span>
                  {box.unread > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                        active ? 'bg-white/20 text-white' : 'bg-indigo-500/30 text-indigo-200'
                      }`}
                    >
                      {box.unread}
                    </span>
                  )}
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setShowAccountsModal(true)}
              title={tr("Gérer les comptes email")}
              data-testid="manage-accounts-btn"
              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800/70 hover:bg-slate-700 px-2.5 py-1 text-xs text-slate-300 whitespace-nowrap cursor-pointer"
            >
              <Plus size={12} /> {tr("Comptes")}
            </button>
          </div>
        </div>

        {/* Right Controls — 44dp touch targets */}
        <div className="flex items-center gap-1 shrink-0">
          {aiSettings.enabled && aiSettings.autoBriefingEnabled && (
            <button
              type="button"
              data-testid="briefing-btn"
              onClick={() => setBriefing(buildMorningBriefing(messages, aiSettings))}
              title={tr("Briefing IA")}
              aria-label={tr("Briefing IA")}
              className="h-11 px-2.5 inline-flex items-center gap-1 rounded-xl bg-indigo-500/20 border border-indigo-400/30 hover:bg-indigo-500/30 text-xs font-semibold text-indigo-200 shrink-0 cursor-pointer"
            >
              <Sparkles size={16} /> <span className="hidden md:inline">{tr("Briefing")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleManualSync}
            disabled={syncing}
            title={tr("Synchroniser")}
            aria-label={tr("Synchroniser")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
          >
            <RefreshCw size={18} className={syncing ? 'animate-spin text-indigo-400' : ''} />
          </button>
          <button
            type="button"
            data-testid="settings-btn"
            onClick={() => setShowSettingsModal(true)}
            title={tr("Réglages")}
            aria-label={tr("Réglages")}
            className="h-11 w-11 inline-flex items-center justify-center rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-200 shrink-0 cursor-pointer"
          >
            <SlidersHorizontal size={18} />
          </button>
          <button
            type="button"
            onClick={() => setShowAccountsModal(true)}
            title={tr("Comptes email & Signatures")}
            className="hidden lg:inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
          >
            <Settings size={16} />
          </button>
          <div className="hidden lg:block h-4 w-px bg-slate-700 mx-1" />
          <span className="text-xs text-slate-300 font-medium hidden lg:inline">{user.displayName || user.username}</span>
          <button
            type="button"
            onClick={handleLogout}
            title={tr("Se déconnecter")}
            className="hidden lg:inline-flex h-10 w-10 items-center justify-center rounded-lg bg-slate-800 hover:bg-red-900/60 text-slate-300 hover:text-red-200 cursor-pointer"
          >
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Search & Quick Filters Bar */}
      <div className={`${(activeMsg || msgLoading) ? 'hidden lg:flex' : 'flex'} bg-white border-b border-slate-200 px-3 py-2 flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 shrink-0`}>
        <div className="relative w-full sm:flex-1 sm:min-w-52">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQ}
            onChange={(e) => {
              setSearchQ(e.target.value);
              setPage(1);
            }}
            placeholder={tr("Rechercher un message…")}
            className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50 pl-9 pr-9 text-sm text-slate-800 focus:bg-white focus:border-indigo-500 focus:outline-none"
          />
          {searchQ && (
            <button
              type="button"
              onClick={() => setSearchQ('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto sm:overflow-visible pb-0.5 sm:pb-0 shrink-0">
          <div className="shrink-0">
            <NiceSelect
              value={filterRead}
              testId="filter-read"
              onChange={(val) => {
                setFilterRead(val);
                setPage(1);
              }}
              options={[
                { value: 'all', label: tr("Tous (lus & non lus)") },
                { value: 'unread', label: tr("Non lus uniquement") },
                { value: 'read', label: tr("Lus uniquement") },
              ]}
            />
          </div>

          <div className="shrink-0">
            <NiceSelect
              value={filterAtt}
              testId="filter-att"
              onChange={(val) => {
                setFilterAtt(val);
                setPage(1);
              }}
              options={[
                { value: 'all', label: tr("Pièces jointes : toutes") },
                { value: 'with', label: tr("Avec pièce jointe") },
              ]}
            />
          </div>

          <div className="shrink-0">
            <NiceSelect
              value={filterPeriod}
              testId="filter-period"
              onChange={(val) => {
                setFilterPeriod(val);
                setPage(1);
              }}
              options={[
                { value: 'all', label: tr("Toute période") },
                { value: 'today', label: tr("Aujourd’hui") },
                { value: '7d', label: tr("7 derniers jours") },
                { value: '30d', label: tr("30 derniers jours") },
              ]}
            />
          </div>

          <div className="shrink-0">
            <NiceSelect
              value={filterTag}
              testId="filter-tag"
              align="right"
              onChange={(val) => {
                setFilterTag(val);
                setPage(1);
              }}
              options={[
                { value: 'all', label: tr("Tous les tags") },
                ...allTags.map((t) => ({
                  value: t.id,
                  label: tr("Tag : {}", t.name),
                  dotColor: t.color,
                })),
              ]}
            />
          </div>
        </div>
      </div>

      {/* Main 3-Pane Workspace */}
      {mailboxes.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
          <Mail size={42} className="text-indigo-500" />
          <h2 className="text-base font-bold text-slate-800">{tr("Aucune boîte email configurée")}</h2>
          <p className="text-xs text-slate-500 max-w-md">
            {tr("Ajoutez votre adresse email et votre mot de passe : les serveurs sont détectés automatiquement.")}
          </p>
          <button
            type="button"
            onClick={() => setShowAccountsModal(true)}
            className="rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow cursor-pointer"
          >
            {tr("Configurer un premier compte IMAP")}
          </button>
        </div>
      ) : (
        <main className="relative flex-1 min-h-0 min-w-0 flex overflow-hidden">
          {mobileDrawerOpen && (
            <div
              className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[1px] lg:hidden"
              onClick={() => setMobileDrawerOpen(false)}
            />
          )}
          <div className={mobileDrawerOpen ? 'fixed inset-y-0 left-0 z-50 flex w-[min(85vw,300px)] shadow-2xl lg:static lg:w-auto lg:shadow-none' : 'hidden lg:flex'}>
            <MailSidebar
              folders={folders}
              activeFolder={activeFolder}
              mobileOpen={mobileDrawerOpen}
              onCloseMobile={() => setMobileDrawerOpen(false)}
              onSelectFolder={(path) => {
                setActiveFolder(path);
                localStorage.setItem('gbs-active-folder', path);
                setPage(1);
                closeMessage();
                setMobileDrawerOpen(false);
              }}
              onCompose={() => {
                setComposeCtx({ type: 'new', mailbox: activeMailbox });
                setMobileDrawerOpen(false);
              }}
              loading={syncing || listLoading}
              onRefresh={handleManualSync}
              lastRefresh={lastRefresh}
              onDropMessage={async (keysOrSingle, dest) => {
                const keys = Array.isArray(keysOrSingle) ? keysOrSingle : [keysOrSingle];
                await handleBulkMove(dest, new Set(keys.map(String)));
              }}
              onCreateFolder={handleCreateFolder}
              width={sidebarWidth}
              onWidthChange={(w) => {
                setSidebarWidth(w);
                localStorage.setItem('gbs-mail-sidebar-w', String(w));
              }}
            />
          </div>

          <div className="flex-1 min-w-0 flex overflow-hidden">
            <div className={(activeMsg || msgLoading) ? 'hidden lg:flex lg:shrink-0 h-full min-h-0' : 'flex flex-1 min-w-0 lg:flex-none lg:shrink-0 h-full min-h-0'}>
              <MailList
                messages={messages}
                total={total}
                page={page}
                onPageChange={setPage}
                activeMsg={activeMsg}
                onSelect={handleSelectMessage}
                onToggleRead={handleToggleRead}
                onArchive={(msg) => handleMoveMessage(msg, '__ARCHIVE__')}
                onDelete={(msg) => handleMoveMessage(msg, '__TRASH__')}
                selectedUids={selectedUids}
                onToggleSelectUid={(key) => {
                  setSelectedUids((prev) => {
                    const next = new Set(prev);
                    if (next.has(key)) next.delete(key);
                    else next.add(key);
                    return next;
                  });
                }}
                onSelectAll={(checked) => {
                  setSelectedUids(checked ? new Set(messages.map((m) => `${m.folder}::${m.uid}`)) : new Set());
                }}
                onBulkTrash={() => handleBulkMove('__TRASH__')}
                onBulkArchive={() => handleBulkMove('__ARCHIVE__')}
                onBulkMarkRead={() => handleBulkRead(true)}
                onBulkMarkUnread={() => handleBulkRead(false)}
                onRefresh={handleManualSync}
                syncing={syncing}
                loading={listLoading}
                width={listWidth}
                onWidthChange={(w) => {
                  setListWidth(w);
                  localStorage.setItem('gbs-mail-list-w', String(w));
                }}
              />
            </div>

            <div className={(activeMsg || msgLoading) ? 'flex flex-1 min-w-0 h-full min-h-0' : 'hidden lg:flex lg:flex-1 min-w-0 h-full min-h-0'}>
              <MailView
                textSize={textSize}
                message={activeMsg}
                loading={msgLoading}
                mailbox={activeMailbox}
                folders={folders}
                threadMessages={threadMessages}
                allTags={allTags}
                trustedSenders={trustedSenders}
                onTrustSender={handleTrustSender}
                onSelectThreadMessage={handleSelectMessage}
                onComposeAction={(type, msg) => setComposeCtx({ type, message: msg, mailbox: activeMailbox })}
                onToggleRead={handleToggleRead}
                onMoveMessage={handleMoveMessage}
                onUpdateTags={handleUpdateTags}
                aiSettings={aiSettings}
                onAiReply={handleAiReply}
                onBack={() => {
                  closeMessage();
                }}
              />
            </div>
          </div>
        </main>
      )}

      {composeCtx && (
        <MailCompose
          backRef={composerBack}
          context={composeCtx}
          mailboxes={mailboxes}
          activeMailbox={activeMailbox}
          aiSettings={aiSettings}
          onClose={() => setComposeCtx(null)}
          onSent={() => {
            loadFolders(activeMailbox);
            loadMessages({ silent: true });
          }}
          notify={notify}
        />
      )}

      {replyRequest && !composeCtx && <ReplyIntent backRef={replyBack} settings={aiSettings} onClose={()=>setReplyRequest(null)} onApply={aiDraftHtml=>{
        setComposeCtx({type:"reply",message:replyRequest,mailbox:activeMailbox,aiDraftHtml});
        setReplyRequest(null);
      }}/>}
      {showSettingsModal && (
        <SettingsModal
          textSize={textSize}
          onTextSizeChange={changeTextSize}
          branding={branding}
          mailboxes={mailboxes}
          aiSettings={aiSettings}
          notifSettings={notifSettings}
          trustedSenders={trustedSenders}
          onChangeAiSettings={setAiSettings}
          onChangeNotifSettings={setNotifSettings}
          onRemoveTrustedSender={handleRevokeTrustedSender}
          onClose={() => setShowSettingsModal(false)}
          notify={notify}
        />
      )}

      {briefing && (
        <BriefingModal
          briefing={briefing}
          onClose={() => setBriefing(null)}
          onPickMessage={(m) => {
            setBriefing(null);
            handleSelectMessage(m);
          }}
        />
      )}

      {showAccountsModal && (
        <AccountsModal
          activeMailbox={activeMailbox}
          onOpenInbox={openInbox}
          branding={branding}
          mailboxes={mailboxes}
          onClose={() => setShowAccountsModal(false)}
          onSaved={(email) => loadMailboxes(email)}
          notify={notify}
        />
      )}

      {/* Mobile Compose FAB on Inbox list */}
      {mailboxes.length > 0 && !activeMsg && !composeCtx && !showSettingsModal && !showAccountsModal && !briefing && (
        <button
          type="button"
          data-testid="mobile-compose-fab"
          onClick={() => setComposeCtx({ type: 'new', mailbox: activeMailbox })}
          title={tr("Nouveau message")}
          aria-label={tr("Nouveau message")}
          className="lg:hidden fixed bottom-5 right-4 z-30 h-14 w-14 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xl flex items-center justify-center cursor-pointer"
        >
          <PenSquare size={22} />
        </button>
      )}

      {toast && (
        <div
          className={`fixed bottom-24 left-4 right-4 lg:left-auto lg:bottom-4 z-50 flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-xl border ${
            toast.kind === 'error'
              ? 'bg-red-600 text-white border-red-700'
              : 'bg-slate-900 text-white border-slate-700'
          }`}
        >
          {toast.kind === 'error' ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} className="text-emerald-400" />}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
}
