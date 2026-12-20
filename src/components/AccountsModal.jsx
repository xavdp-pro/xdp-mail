import {tr} from '../locale.js';
import React, { useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Trash2,
  Server,
  MailCheck,
  ArrowLeft,
  RefreshCw,
  Settings2,
  Users,
  Search,
  ChevronDown,
  ChevronUp,
  Power,
  Eye,
  EyeOff,
} from 'lucide-react';
import { apiFetch } from '../api';
import UiDialogModal from './UiDialogModal';

const EMPTY_FORM = {
  email: '',
  label: '',
  imap_host: '',
  imap_port: 993,
  imap_secure: true,
  imap_user: '',
  imap_pass: '',
  smtp_host: '',
  smtp_port: 465,
  smtp_secure: true,
  smtp_user: '',
  smtp_pass: '',
  sent_folder: 'INBOX.Sent',
  trash_folder: 'INBOX.Trash',
  archive_folder: 'INBOX.Archive',
  signature_html: '',
  enabled: true,
};

// Known provider presets (auto-detected from the email domain, still editable).
const PROVIDERS = [
  { id: 'custom', label: tr("Serveur perso / cPanel"), match: [], imap: '', smtp: '', imapPort: 993, smtpPort: 465, folders: ['INBOX.Sent', 'INBOX.Trash', 'INBOX.Archive'] },
  { id: 'ovh', label: 'OVH (MX Plan)', match: [], imap: 'ssl0.ovh.net', smtp: 'ssl0.ovh.net', imapPort: 993, smtpPort: 465, folders: ['INBOX.Sent', 'INBOX.Trash', 'INBOX.Archive'] },
  { id: 'gmail', label: 'Gmail / Workspace', match: ['gmail.com', 'googlemail.com'], imap: 'imap.gmail.com', smtp: 'smtp.gmail.com', imapPort: 993, smtpPort: 465, folders: ['[Gmail]/Sent Mail', '[Gmail]/Trash', '[Gmail]/All Mail'] },
  { id: 'outlook', label: 'Outlook / Microsoft 365', match: ['outlook.com', 'hotmail.com', 'live.com', 'outlook.fr', 'hotmail.fr'], imap: 'outlook.office365.com', smtp: 'smtp.office365.com', imapPort: 993, smtpPort: 587, smtpStartTls: true, folders: ['Sent Items', 'Deleted Items', 'Archive'] },
  { id: 'icloud', label: 'iCloud', match: ['icloud.com', 'me.com', 'mac.com'], imap: 'imap.mail.me.com', smtp: 'smtp.mail.me.com', imapPort: 993, smtpPort: 587, smtpStartTls: true, folders: ['Sent Messages', 'Deleted Messages', 'Archive'] },
  { id: 'orange', label: 'Orange', match: ['orange.fr', 'wanadoo.fr'], imap: 'imap.orange.fr', smtp: 'smtp.orange.fr', imapPort: 993, smtpPort: 465, folders: ['OUTBOX', 'TRASH', 'Archive'] },
  { id: 'free', label: 'Free', match: ['free.fr'], imap: 'imap.free.fr', smtp: 'smtp.free.fr', imapPort: 993, smtpPort: 465, folders: ['Sent', 'Trash', 'Archive'] },
];

function escapeHtmlText(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function inputCls(extra = '') {
  return `w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs focus:border-indigo-500 focus:outline-none ${extra}`;
}

function Toggle({ checked, onChange, label, testId }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2.5 min-h-11 text-left text-xs text-slate-700 cursor-pointer"
    >
      <span className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? 'bg-indigo-600' : 'bg-slate-300'}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : 'translate-x-0.5'}`} />
      </span>
      {label && <span className="leading-snug">{label}</span>}
    </button>
  );
}

function formatSync(iso) {
  if (!iso) return 'jamais';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'jamais';
  const diff = Math.round((Date.now() - d.getTime()) / 1000);
  if (diff < 60) return tr("il y a {}s", diff);
  if (diff < 3600) return tr("il y a {} min", Math.round(diff / 60));
  return d.toLocaleString(tr("fr-FR"), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function AccountsModal({ branding, mailboxes = [], activeMailbox, onOpenInbox, onClose, onSaved, notify }) {
  const [editing, setEditing] = useState(null);
  const [tab, setTab] = useState('server');
  const [setupMode, setSetupMode] = useState('simple'); // 'simple' | 'advanced'
  const [aliasLogin, setAliasLogin] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [discovered, setDiscovered] = useState(null);
  const [showPass, setShowPass] = useState(false);
  const [showSmtpPass, setShowSmtpPass] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [providerId, setProviderId] = useState('custom');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [separateSmtp, setSeparateSmtp] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testStatus, setTestStatus] = useState(null);
  const [confirmDeleteEmail, setConfirmDeleteEmail] = useState('');
  const [filter, setFilter] = useState('');
  const [busyEmail, setBusyEmail] = useState('');
  const [access, setAccess] = useState([]);
  const accessReqRef = useRef('');
  const [accessLoading, setAccessLoading] = useState(false);

  const defaultImap = branding?.defaultImapHost || '';
  const defaultSmtp = branding?.defaultSmtpHost || defaultImap;
  const brandName = branding?.brandName || 'XDP Mail';
  const brandColor = branding?.brandColor || '#4f46e5';
  const presets = Array.isArray(branding?.presetMailboxes) ? branding.presetMailboxes : [];

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return mailboxes;
    return mailboxes.filter((m) => `${m.label} ${m.email} ${m.imap_host}`.toLowerCase().includes(q));
  }, [mailboxes, filter]);

  function applyProvider(id, base) {
    const p = PROVIDERS.find((x) => x.id === id);
    setProviderId(id);
    if (!p || id === 'custom') return base;
    return {
      ...base,
      imap_host: p.imap,
      smtp_host: p.smtp,
      imap_port: p.imapPort,
      smtp_port: p.smtpPort,
      imap_secure: true,
      smtp_secure: !p.smtpStartTls,
      sent_folder: p.folders[0],
      trash_folder: p.folders[1],
      archive_folder: p.folders[2],
    };
  }

  function onEmailChange(v) {
    setForm((f) => {
      let next = {
        ...f,
        email: v,
        imap_user: !f.imap_user || f.imap_user === f.email ? v : f.imap_user,
        smtp_user: !f.smtp_user || f.smtp_user === f.email ? v : f.smtp_user,
      };
      if (editing === 'new') {
        const domain = v.split('@')[1]?.toLowerCase() || '';
        const detected = PROVIDERS.find((p) => p.match.includes(domain));
        if (detected && detected.id !== providerId) next = applyProvider(detected.id, next);
      }
      return next;
    });
  }

  function startNew(presetEmail = '', presetLabel = '') {
    accessReqRef.current = '';
    setAccess([]);
    setEditing('new');
    setTab('server');
    setSetupMode('simple');
    setAliasLogin(false);
    setDiscovered(null);
    setTestStatus(null);
    setShowAdvanced(false);
    setSeparateSmtp(false);
    setProviderId('custom');
    setForm({
      ...EMPTY_FORM,
      imap_host: defaultImap,
      smtp_host: defaultSmtp,
      email: presetEmail,
      imap_user: presetEmail,
      smtp_user: presetEmail,
      label: presetLabel,
      signature_html: presetLabel
        ? `<div style="font-family:Arial,sans-serif;font-size:13px;color:#334155;margin-top:12px;border-top:1px solid #e2e8f0;padding-top:8px"><strong>${escapeHtmlText(presetLabel)}</strong><br/>${escapeHtmlText(brandName)}</div>`
        : '',
    });
  }

  async function resolveAutoConfig(baseForm) {
    const addr = String(baseForm.email || '').trim().toLowerCase();
    const domain = addr.split('@')[1] || '';
    const known = PROVIDERS.find((p) => p.match.includes(domain));
    if (known) {
      const merged = applyProvider(known.id, baseForm);
      return {
        merged,
        info: {
          imap_host: merged.imap_host,
          imap_port: merged.imap_port,
          imap_secure: merged.imap_secure,
          smtp_host: merged.smtp_host,
          smtp_port: merged.smtp_port,
          smtp_secure: merged.smtp_secure,
          source: 'preset',
        },
      };
    }
    const res = await apiFetch('/mail/accounts/discover', {
      method: 'POST',
      body: JSON.stringify({ email: addr }),
    });
    const merged = {
      ...baseForm,
      imap_host: res.imap_host,
      imap_port: Number(res.imap_port || 993),
      imap_secure: res.imap_secure !== false,
      smtp_host: res.smtp_host || res.imap_host,
      smtp_port: Number(res.smtp_port || 465),
      smtp_secure: res.smtp_secure !== false,
    };
    return { merged, info: res };
  }

  async function handleDiscoverOnly() {
    if (!form.email || !form.email.includes('@')) {
      setTestStatus({ ok: false, msg: tr("Saisissez d’abord votre adresse email") });
      return;
    }
    setDiscovering(true);
    setTestStatus(null);
    setDiscovered(null);
    try {
      const { merged, info } = await resolveAutoConfig(form);
      setForm(merged);
      setDiscovered(info);
      setTestStatus({
        ok: true,
        msg: tr("Détecté ({}) : IMAP {}:{} ({}) · SMTP {}:{} ({})", info.source, info.imap_host, info.imap_port, info.imap_secure ? 'SSL' : 'STARTTLS', info.smtp_host, info.smtp_port, info.smtp_secure ? 'SSL' : 'STARTTLS'),
      });
    } catch (err) {
      setTestStatus({ ok: false, msg: err.message || tr("Détection automatique impossible — utilisez le mode Avancé.") });
    } finally {
      setDiscovering(false);
    }
  }

  async function handleSimpleSubmit(e) {
    e.preventDefault();
    if (!form.email || !form.imap_pass) {
      setTestStatus({ ok: false, msg: tr("Adresse email et mot de passe requis") });
      return;
    }
    setSaving(true);
    setTestStatus(null);
    try {
      let nextForm = {
        ...form,
        label: form.label.trim() || form.email.trim(),
        imap_user: aliasLogin && form.imap_user.trim() ? form.imap_user.trim() : form.email.trim(),
      };
      nextForm.smtp_user = nextForm.imap_user;
      nextForm.smtp_pass = nextForm.imap_pass;
      if (!nextForm.imap_host) {
        const { merged, info } = await resolveAutoConfig(nextForm);
        nextForm = merged;
        setDiscovered(info);
        setForm(merged);
      }
      await apiFetch('/mail/accounts/test', { method: 'POST', body: JSON.stringify(nextForm) });
      await apiFetch('/mail/accounts', { method: 'POST', body: JSON.stringify(nextForm) });
      notify?.(tr("Boîte {} connectée et synchronisée", nextForm.email));
      setEditing(null);
      await onSaved?.(nextForm.email);
    } catch (err) {
      setTestStatus({ ok: false, msg: err.message || tr("Échec de détection ou connexion — essayez le mode Avancé.") });
    } finally {
      setSaving(false);
    }
  }

  async function loadAccess(email) {
    accessReqRef.current = email;
    setAccessLoading(true);
    try {
      const res = await apiFetch(`/mail/accounts/${encodeURIComponent(email)}/access`);
      if (accessReqRef.current !== email) return;
      setAccess(res.access || []);
    } catch (err) {
      notify?.(err.message || tr("Impossible de charger les accès"), 'error');
    } finally {
      setAccessLoading(false);
    }
  }

  function startEdit(box, initialTab = 'server') {
    accessReqRef.current = box.email;
    setAccess([]);
    setEditing(box.email);
    setTab(initialTab);
    setSetupMode('advanced');
    setAliasLogin(Boolean(box.imap_user && box.imap_user.toLowerCase() !== box.email.toLowerCase()));
    setDiscovered(null);
    setTestStatus(null);
    setShowAdvanced(false);
    setProviderId('custom');
    setSeparateSmtp(Boolean(box.smtp_user && box.smtp_user !== box.imap_user));
    setForm({ ...EMPTY_FORM, ...box, imap_pass: '', smtp_pass: '' });
    if (initialTab === 'access') loadAccess(box.email);
  }

  async function handleTest() {
    setTesting(true);
    setTestStatus(null);
    try {
      const payload = separateSmtp ? form : { ...form, smtp_user: form.imap_user, smtp_pass: form.imap_pass };
      const res = await apiFetch('/mail/accounts/test', { method: 'POST', body: JSON.stringify(payload) });
      setTestStatus({ ok: true, msg: tr("IMAP & SMTP vérifiés ({} dossiers détectés)", res.folders_detected) });
    } catch (err) {
      setTestStatus({ ok: false, msg: err.message || tr("Échec de connexion IMAP/SMTP") });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = separateSmtp ? form : { ...form, smtp_user: form.imap_user, smtp_pass: form.imap_pass };
      await apiFetch('/mail/accounts', { method: 'POST', body: JSON.stringify(payload) });
      notify?.(tr("Compte {} enregistré et synchronisation lancée", form.email));
      setEditing(null);
      await onSaved?.(form.email);
    } catch (err) {
      notify?.(err.message || tr("Impossible d’enregistrer le compte"), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function saveAccess() {
    setSaving(true);
    try {
      await apiFetch(`/mail/accounts/${encodeURIComponent(editing)}/access`, {
        method: 'PUT',
        body: JSON.stringify({ access }),
      });
      notify?.(tr("Accès mis à jour pour {}", editing));
      await onSaved?.();
    } catch (err) {
      notify?.(err.message || tr("Impossible d’enregistrer les accès"), 'error');
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled(box) {
    setBusyEmail(box.email);
    try {
      await apiFetch(`/mail/accounts/${encodeURIComponent(box.email)}/enabled`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !box.enabled }),
      });
      notify?.(`${box.email} ${box.enabled ? tr("désactivée") : tr("activée")}`);
      await onSaved?.();
    } catch (err) {
      notify?.(err.message || tr("Action impossible"), 'error');
    } finally {
      setBusyEmail('');
    }
  }

  async function syncNow(box) {
    setBusyEmail(box.email);
    try {
      await apiFetch('/mail/sync', { method: 'POST', body: JSON.stringify({ mailbox: box.email }) });
      notify?.(tr("{} synchronisée", box.email));
      await onSaved?.();
    } catch (err) {
      notify?.(err.message || tr("Échec de synchronisation"), 'error');
    } finally {
      setBusyEmail('');
    }
  }

  async function confirmDeleteAccount() {
    const email = confirmDeleteEmail;
    if (!email) return;
    try {
      await apiFetch(`/mail/accounts/${encodeURIComponent(email)}`, { method: 'DELETE' });
      notify?.(tr("Boîte {} retirée", email));
      if (editing === email) setEditing(null);
      await onSaved?.();
    } catch (err) {
      notify?.(err.message || tr("Suppression impossible"), 'error');
    } finally {
      setConfirmDeleteEmail('');
    }
  }

  const activeCount=mailboxes.filter(box=>box.enabled).length;
  const listView = (
    <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder={tr("Filtrer {} boîte(s)…", mailboxes.length)}
            className={inputCls('pl-8')}
          />
        </div>
        <button
          type="button"
          data-testid="accounts-add-btn"
          onClick={() => startNew('', '')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-white shadow-sm cursor-pointer"
          style={{ backgroundColor: brandColor }}
        >
          <Plus size={14} /> {tr("Ajouter une boîte")}
        </button>
      </div>

      {presets.some((p) => p?.email && !mailboxes.some((m) => m.email === p.email)) && (
        <div className="flex flex-wrap gap-1.5">
          {presets.filter((p) => p?.email && !mailboxes.some((m) => m.email === p.email)).map((p) => (
            <button
              key={p.email}
              type="button"
              onClick={() => startNew(p.email, p.label || p.email)}
              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 cursor-pointer"
            >
              <Plus size={13} /> {p.email}
            </button>
          ))}
        </div>
      )}

      {filtered.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">
          {tr("Aucune boîte. Ajoutez-en autant que nécessaire : chaque boîte est synchronisée en parallèle.")}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2">
        {filtered.map((box) => {
          const busy = busyEmail === box.email;
          return (
            <div
              key={box.email}
              data-testid="account-card"
              className={`rounded-xl border p-3 space-y-2 ${box.enabled ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50 opacity-75'}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        !box.enabled ? 'bg-slate-400' : box.last_sync_error ? 'bg-red-500' : 'bg-emerald-500'
                      }`}
                    />
                    <span className="truncate text-xs font-bold text-slate-900">{box.label}</span>
                  </div>
                  <div className="truncate text-[11px] text-slate-500">{box.email}</div>
                  <div className="truncate text-[10px] text-slate-400">
                    {box.imap_host}:{box.imap_port} {tr("· synchro")} {formatSync(box.last_sync_at)}
                    {box.unread > 0 ? (" " + tr("· {} non lus", box.unread)) : ''}
                  </div>
                </div>
                <Toggle checked={Boolean(box.enabled)} onChange={() => toggleEnabled(box)} testId="account-enabled-toggle" />
              </div>
              {onOpenInbox && (
                <button
                  type="button"
                  data-testid="account-open-inbox"
                  aria-current={box.email === activeMailbox ? 'true' : undefined}
                  aria-label={tr("Ouvrir la boîte") + ' · ' + box.email}
                  disabled={Boolean(busyEmail)}
                  onClick={() => onOpenInbox(box.email)}
                  className="w-full min-h-11 rounded-xl bg-indigo-50 text-indigo-800 text-sm font-semibold disabled:opacity-50"
                >
                  {box.email === activeMailbox ? tr("Boîte active · Ouvrir") : tr("Ouvrir la boîte")}
                </button>
              )}
              {box.last_sync_error && (
                <p className="rounded-md bg-red-50 px-2 py-1 text-[11px] text-red-700 break-words">{box.last_sync_error}</p>
              )}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => startEdit(box, 'server')}
                  title={tr("Configurer")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Settings2 size={12} /> {tr("Configurer")}
                </button>
                <button
                  type="button"
                  onClick={() => startEdit(box, 'access')}
                  title={tr("Accès utilisateurs")}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 cursor-pointer"
                >
                  <Users size={12} /> {tr("Accès")}
                </button>
                <button
                  type="button"
                  onClick={() => syncNow(box)}
                  disabled={busy || !box.enabled}
                  title={tr("Synchroniser maintenant")}
                  className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40 cursor-pointer"
                >
                  <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteEmail(box.email)}
                  title={tr("Retirer")}
                  className="ml-auto rounded-lg border border-red-200 bg-white p-1.5 text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const simpleForm = (
    <form onSubmit={handleSimpleSubmit} className="space-y-3 text-xs" data-testid="account-simple-form">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50/60 p-3 text-[11px] text-indigo-900">
        {tr("Saisissez simplement votre")} <strong>{tr("adresse email")}</strong> {tr("et votre")} <strong>{tr("mot de passe")}</strong> {tr(": les serveurs et ports IMAP/SMTP sont détectés et testés automatiquement.")}
      </div>

      <label className="block space-y-1">
        <span className="font-semibold text-slate-600">{tr("Adresse email (Envoyer en tant que)")}</span>
        <input
          type="email"
          required
          value={form.email}
          onChange={(e) => {
            const v = e.target.value;
            setDiscovered(null);
            setForm((f) => ({
              ...f,
              email: v,
              imap_host: '',
              smtp_host: '',
              imap_user: aliasLogin ? f.imap_user : v,
              smtp_user: aliasLogin ? f.smtp_user : v,
            }));
          }}
          placeholder="john.doe@example.com"
          className={inputCls()}
        />
      </label>

      <label className="block space-y-1">
        <span className="font-semibold text-slate-600">{tr("Mot de passe")}</span>
        <div className="relative">
          <input
            type={showPass ? 'text' : 'password'}
            required
            autoComplete="new-password"
            value={form.imap_pass}
            onChange={(e) => setForm((f) => ({ ...f, imap_pass: e.target.value, smtp_pass: e.target.value }))}
            placeholder={tr("Votre mot de passe")}
            className={inputCls('pr-10')}
          />
          <button
            type="button"
            onClick={() => setShowPass((v) => !v)}
            title={showPass ? tr("Masquer le mot de passe") : tr("Afficher le mot de passe")}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </div>
      </label>

      <label className="block space-y-1">
        <span className="font-semibold text-slate-600">{tr("Nom affiché")} <span className="font-normal text-slate-400">{tr("(facultatif)")}</span></span>
        <input
          type="text"
          value={form.label}
          onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
          placeholder="John Doe"
          className={inputCls()}
        />
      </label>

      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
        <Toggle
          checked={aliasLogin}
          onChange={(v) => {
            setAliasLogin(v);
            if (!v) setForm((f) => ({ ...f, imap_user: f.email, smtp_user: f.email }));
          }}
          label={tr("Identifiant de connexion différent (ex. alias)")}
          testId="account-alias-toggle"
        />
        {aliasLogin && (
          <label className="block space-y-1 pt-1">
            <span className="font-semibold text-slate-600">{tr("Identifiant IMAP / SMTP (login serveur)")}</span>
            <input
              type="text"
              required
              value={form.imap_user}
              onChange={(e) => setForm((f) => ({ ...f, imap_user: e.target.value, smtp_user: e.target.value }))}
              placeholder="login@example.com"
              className={inputCls()}
            />
            <span className="text-[10px] text-slate-500">
              {tr("Vous vous connectez avec cet identifiant, mais vos emails seront envoyés en tant que")} <strong>{form.email || tr("votre adresse")}</strong>.
            </span>
          </label>
        )}
      </div>

      {discovered && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] text-emerald-900">
          <strong>{tr("Serveurs trouvés :")}</strong> IMAP {discovered.imap_host}:{discovered.imap_port} ({discovered.imap_secure ? 'SSL' : 'STARTTLS'}) · SMTP {discovered.smtp_host}:{discovered.smtp_port} ({discovered.smtp_secure ? 'SSL' : 'STARTTLS'})
        </div>
      )}

      {testStatus && (
        <div
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
            testStatus.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
          }`}
        >
          {testStatus.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          <span className="break-words">{testStatus.msg}</span>
        </div>
      )}

      <div className="sticky bottom-0 -mx-3 sm:-mx-5 kb-hide flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2 border-t border-slate-200 bg-white px-3 sm:px-5 py-3">
        <button
          type="button"
          onClick={() => setSetupMode('advanced')}
          className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer text-center sm:text-left"
        >
          {tr("Configurer manuellement (Avancé)")}
        </button>
        <div className="flex flex-col-reverse sm:flex-row gap-2">
          <button
            type="button"
            disabled={discovering || saving}
            onClick={handleDiscoverOnly}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            {discovering ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
            {tr("Détecter les ports")}
          </button>
          <button
            type="submit"
            disabled={saving || discovering}
            data-testid="account-simple-save-btn"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 font-semibold text-white cursor-pointer"
            style={{ backgroundColor: brandColor }}
          >
            {saving && <Loader2 size={13} className="animate-spin" />}
            {tr("Détecter et connecter")}
          </button>
        </div>
      </div>
    </form>
  );

  const serverTab = (
    <form onSubmit={handleSave} className="space-y-3 text-xs" data-testid="account-form">
      {editing === 'new' && (
        <div className="space-y-1">
          <span className="font-semibold text-slate-600">{tr("Fournisseur")}</span>
          <div className="flex flex-wrap gap-1.5">
            {PROVIDERS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setForm((f) => applyProvider(p.id, f))}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                  providerId === p.id ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{tr("Adresse email (Envoyer en tant que)")}</span>
          <input
            type="email"
            required
            disabled={editing !== 'new'}
            value={form.email}
            onChange={(e) => onEmailChange(e.target.value)}
            placeholder="john.doe@example.com"
            className={inputCls('disabled:bg-slate-100')}
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{tr("Nom affiché")}</span>
          <input
            type="text"
            required
            value={form.label}
            onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
            placeholder="John Doe"
            className={inputCls()}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">{tr("Identifiant de connexion IMAP (si alias différent)")}</span>
          <input
            type="text"
            value={form.imap_user}
            onChange={(e) => setForm((f) => ({ ...f, imap_user: e.target.value }))}
            placeholder="login@example.com"
            className={inputCls()}
          />
        </label>
        <label className="space-y-1">
          <span className="font-semibold text-slate-600">
            {tr("Mot de passe")} {editing !== 'new' && <span className="font-normal text-slate-400">{tr("(vide = inchangé)")}</span>}
          </span>
          <div className="relative">
            <input
              type={showPass ? 'text' : 'password'}
              required={editing === 'new'}
              autoComplete="new-password"
              value={form.imap_pass}
              onChange={(e) => setForm((f) => ({ ...f, imap_pass: e.target.value }))}
              placeholder={tr("Votre mot de passe")}
              className={inputCls('pr-10')}
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              title={showPass ? tr("Masquer le mot de passe") : tr("Afficher le mot de passe")}
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              {showPass ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{tr("Serveur entrant (IMAP)")}</div>
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            required
            value={form.imap_host}
            onChange={(e) => setForm((f) => ({ ...f, imap_host: e.target.value }))}
            placeholder="imap.example.com"
            className={inputCls('col-span-2')}
          />
          <input
            type="number"
            min={1}
            max={65535}
            value={form.imap_port}
            onChange={(e) => setForm((f) => ({ ...f, imap_port: Number(e.target.value) }))}
            className={inputCls()}
          />
        </div>
        <Toggle checked={Boolean(form.imap_secure)} onChange={(v) => setForm((f) => ({ ...f, imap_secure: v }))} label={tr("SSL/TLS direct")} />

        <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 pt-1">{tr("Serveur sortant (SMTP)")}</div>
        <div className="grid grid-cols-3 gap-2">
          <input
            type="text"
            required
            value={form.smtp_host}
            onChange={(e) => setForm((f) => ({ ...f, smtp_host: e.target.value }))}
            placeholder="smtp.example.com"
            className={inputCls('col-span-2')}
          />
          <input
            type="number"
            min={1}
            max={65535}
            value={form.smtp_port}
            onChange={(e) => setForm((f) => ({ ...f, smtp_port: Number(e.target.value) }))}
            className={inputCls()}
          />
        </div>
        <div className="flex flex-wrap gap-4">
          <Toggle
            checked={Boolean(form.smtp_secure)}
            onChange={(v) => setForm((f) => ({ ...f, smtp_secure: v }))}
            label={form.smtp_secure ? tr("SSL/TLS direct (465)") : 'STARTTLS (587)'}
          />
          <Toggle checked={separateSmtp} onChange={setSeparateSmtp} label={tr("Identifiants SMTP distincts")} />
        </div>
        {separateSmtp && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              value={form.smtp_user}
              onChange={(e) => setForm((f) => ({ ...f, smtp_user: e.target.value }))}
              placeholder={tr("Identifiant SMTP")}
              className={inputCls()}
            />
            <div className="relative">
              <input
                type={showSmtpPass ? 'text' : 'password'}
                autoComplete="new-password"
                value={form.smtp_pass}
                onChange={(e) => setForm((f) => ({ ...f, smtp_pass: e.target.value }))}
                placeholder={tr("Mot de passe SMTP")}
                className={inputCls('pr-10')}
              />
              <button
                type="button"
                onClick={() => setShowSmtpPass((v) => !v)}
                title={showSmtpPass ? tr("Masquer le mot de passe") : tr("Afficher le mot de passe")}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                {showSmtpPass ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => setShowAdvanced((v) => !v)}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 cursor-pointer"
      >
        {showAdvanced ? <ChevronUp size={13} /> : <ChevronDown size={13} />} {tr("Dossiers, signature et options")}
      </button>

      {showAdvanced && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {[
              ['sent_folder', tr("Dossier Envoyés")],
              ['trash_folder', tr("Dossier Corbeille")],
              ['archive_folder', tr("Dossier Archives")],
            ].map(([key, lbl]) => (
              <label key={key} className="space-y-1">
                <span className="font-semibold text-slate-600">{lbl}</span>
                <input
                  type="text"
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                  className={inputCls()}
                />
              </label>
            ))}
          </div>
          <label className="block space-y-1">
            <span className="font-semibold text-slate-600">{tr("Signature HTML")}</span>
            <textarea
              rows={3}
              value={form.signature_html}
              onChange={(e) => setForm((f) => ({ ...f, signature_html: e.target.value }))}
              className={inputCls('font-mono text-[11px]')}
            />
          </label>
          <Toggle
            checked={form.enabled !== false}
            onChange={(v) => setForm((f) => ({ ...f, enabled: v }))}
            label={tr("Synchronisation automatique active")}
          />
        </div>
      )}

      {testStatus && (
        <div
          className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium ${
            testStatus.ok ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
          }`}
        >
          {testStatus.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
          <span className="break-words">{testStatus.msg}</span>
        </div>
      )}

      <div className="sticky bottom-0 -mx-3 sm:-mx-5 kb-hide flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 border-t border-slate-200 bg-white px-3 sm:px-5 py-3">
        <button
          type="button"
          disabled={testing}
          onClick={handleTest}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
        >
          {testing ? <Loader2 size={13} className="animate-spin" /> : <MailCheck size={13} />}
          {tr("Tester la connexion")}
        </button>
        <button
          type="submit"
          disabled={saving}
          data-testid="account-save-btn"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 font-semibold text-white cursor-pointer"
          style={{ backgroundColor: brandColor }}
        >
          {saving && <Loader2 size={13} className="animate-spin" />}
          {tr("Enregistrer")}
        </button>
      </div>
    </form>
  );

  const accessTab = (
    <div className="space-y-3 text-xs">
      <p className="text-slate-500">{tr("Choisissez quels utilisateurs voient cette boîte et peuvent envoyer depuis elle.")}</p>
      {accessLoading ? (
        <div className="flex items-center gap-2 text-slate-500"><Loader2 size={14} className="animate-spin" /> {tr("Chargement…")}</div>
      ) : (
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
          {access.map((a) => (
            <div key={a.user_id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3">
              <div>
                <div className="font-semibold text-slate-800">{a.display_name}</div>
                <div className="text-[11px] text-slate-400">{a.username} · {a.role}</div>
              </div>
              <div className="flex gap-4">
                <Toggle
                  checked={a.can_read}
                  onChange={(v) => setAccess((list) => list.map((x) => (x.user_id === a.user_id ? { ...x, can_read: v, can_send: v ? x.can_send : false } : x)))}
                  label={tr("Lecture")}
                />
                <Toggle
                  checked={a.can_send}
                  onChange={(v) => setAccess((list) => list.map((x) => (x.user_id === a.user_id ? { ...x, can_send: v, can_read: v ? true : x.can_read } : x)))}
                  label={tr("Envoi")}
                />
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={saving || accessLoading}
          onClick={saveAccess}
          className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 font-semibold text-white cursor-pointer"
          style={{ backgroundColor: brandColor }}
        >
          {saving && <Loader2 size={13} className="animate-spin" />} {tr("Enregistrer les accès")}
        </button>
      </div>
    </div>
  );

  const editView = (
    <div className="flex-1 overflow-y-auto">
      <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-white px-3 sm:px-5 py-2">
        <button
          type="button"
          onClick={() => setEditing(null)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <ArrowLeft size={13} /> {tr("Boîtes")}
        </button>
        <span className="truncate text-xs font-bold text-slate-800">
          {editing === 'new' ? tr("Nouvelle boîte") : editing}
        </span>
        {editing === 'new' ? (
          <div className="ml-auto flex rounded-lg border border-slate-200 p-0.5">
            {[
              ['simple', tr("Simple")],
              ['advanced', tr("Avancé")],
            ].map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                data-testid={`setup-mode-${id}`}
                onClick={() => setSetupMode(id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                  setupMode === id ? 'bg-indigo-600 text-white' : 'text-slate-600'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        ) : (
          <div className="ml-auto flex rounded-lg border border-slate-200 p-0.5">
            {[
              ['server', tr("Serveur")],
              ['access', tr("Accès")],
            ].map(([id, lbl]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  if (id === 'access') loadAccess(editing);
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${tab === id ? 'bg-indigo-600 text-white' : 'text-slate-600'}`}
              >
                {lbl}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="p-3 sm:p-5">
        {editing === 'new'
          ? (setupMode === 'simple' ? simpleForm : serverTab)
          : (tab === 'access' ? accessTab : serverTab)}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-stretch sm:items-center justify-center bg-slate-900/50 sm:p-4" onClick={onClose}>
      <div
        data-testid="accounts-modal"
        className="flex h-full sm:h-auto sm:max-h-[90vh] w-full sm:max-w-4xl flex-col overflow-hidden sm:rounded-2xl bg-white shadow-2xl sm:border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-3 sm:px-5 py-3 bg-slate-50">
          <div className="flex items-center gap-2 min-w-0">
            <Server size={17} style={{ color: brandColor }} />
            <h2 className="truncate text-sm font-bold text-slate-900">{tr("Boîtes email ·")} {mailboxes.length}</h2>
            <span className="hidden sm:inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
              <Power size={10} /> {activeCount===1 ? tr("1 active") : tr("{} actives",activeCount)}
            </span>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 text-slate-400 hover:bg-slate-200 cursor-pointer">
            <X size={18} />
          </button>
        </div>

        {editing ? editView : listView}
      </div>

      <UiDialogModal
        open={Boolean(confirmDeleteEmail)}
        mode="confirm"
        danger
        title={tr("Retirer cette boîte email ?")}
        message={tr("Retirer la boîte {} du webmail ? Les emails conservés sur le serveur IMAP ne sont pas supprimés.", confirmDeleteEmail)}
        confirmLabel={tr("Retirer la boîte")}
        onConfirm={confirmDeleteAccount}
        onCancel={() => setConfirmDeleteEmail('')}
      />
    </div>
  );
}
