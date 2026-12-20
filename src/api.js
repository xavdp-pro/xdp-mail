import {tr} from './locale.js';
// On-device API adapter: same contract as the webmail `apiFetch`, but every route is served
// locally (native MailEngine plugin for IMAP/SMTP + SQLite, localStorage for UI preferences).
// Mail sync and delivery contact the provider. Account discovery may also query DNS and configuration services.
import { registerPlugin } from '@capacitor/core';

const MailEngine = registerPlugin('MailEngine');

const LOCAL_USER = { id: 1, username: 'local', displayName: tr("Moi"), email: '', role: 'admin' };
const BRANDING = {
  brandName: import.meta.env.VITE_BRAND_NAME || 'XDP Mail',
  brandBadge: import.meta.env.VITE_BRAND_BADGE || 'XDP',
  brandColor: import.meta.env.VITE_BRAND_COLOR || '#172947',
  brandSubtitle: import.meta.env.VITE_BRAND_SUBTITLE || tr("Messagerie multi-comptes sur Android"),
  brandFooter: import.meta.env.VITE_BRAND_FOOTER || 'XDP Advanced Dynamic AI Systems LLC',
  brandLogoUrl: import.meta.env.VITE_BRAND_LOGO_URL || './favicon.svg',
  defaultDomain: import.meta.env.VITE_BRAND_DOMAIN || 'xavdp.pro',
  defaultImapHost: import.meta.env.VITE_BRAND_IMAP_HOST || '',
  defaultSmtpHost: import.meta.env.VITE_BRAND_SMTP_HOST || '',
  quickLoginUsers: [],
  presetMailboxes: [],
};

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(`sm:${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    localStorage.setItem(`sm:${key}`, JSON.stringify(value));
  },
};

// Never replace an unreadable collection with an empty one during a write.
function storedMessages(key) {
  const raw=localStorage.getItem('sm:'+key);
  const list=key==='templates';
  if(raw===null) return list ? [] : {};
  const value=JSON.parse(raw);
  if(!value || typeof value!=='object' || Array.isArray(value)!==list)
    throw new Error(tr("Stockage local illisible."));
  if(list && value.some(item=>!item || typeof item!=='object' || Array.isArray(item)))
    throw new Error(tr("Stockage local illisible."));
  return value;
}

function tagsFor(messageId) {
  const links = store.get('msgTags', {});
  const all = store.get('tags', []);
  return (links[messageId] || []).map((id) => all.find((t) => t.id === id)).filter(Boolean);
}

function decorate(msg) {
  return msg ? { ...msg, tags: tagsFor(msg.id) } : msg;
}

function parse(path) {
  const url = new URL(path, 'https://local.invalid');
  return { p: url.pathname, qs: url.searchParams };
}

async function route(method, path, body) {
  const { p, qs } = parse(path);
  let m;

  // Auth & branding (single local user, no login)
  if (p === '/auth/me') return { user: LOCAL_USER, team: [LOCAL_USER] };
  if (p === '/auth/login') return { user: LOCAL_USER };
  if (p === '/auth/logout') return {};
  if (p === '/branding') return { branding: BRANDING };

  // Accounts
  if (p === '/mail/accounts' && method === 'GET') return MailEngine.listAccounts();
  if (p === '/mail/accounts' && method === 'POST') return MailEngine.saveAccount(body);
  if (p === '/mail/accounts/test' && method === 'POST') return MailEngine.testAccount(body);
  if (p === '/mail/accounts/discover' && method === 'POST') return MailEngine.discoverAccount(body);
  if ((m = p.match(/^\/mail\/accounts\/([^/]+)\/enabled$/))) {
    return MailEngine.setEnabled({ email: decodeURIComponent(m[1]), enabled: Boolean(body?.enabled) });
  }
  if ((m = p.match(/^\/mail\/accounts\/([^/]+)\/access$/))) {
    if (method === 'GET') {
      return { access: [{ user_id: 1, username: 'local', display_name: tr("Moi"), role: 'admin', can_read: true, can_send: true }] };
    }
    return {};
  }
  if ((m = p.match(/^\/mail\/accounts\/([^/]+)$/)) && method === 'DELETE') {
    return MailEngine.deleteAccount({ email: decodeURIComponent(m[1]) });
  }

  // Sync & folders
  if (p === '/mail/sync') return MailEngine.sync({ email: body?.mailbox || '', folder: body?.folder || null });
  if (p === '/mail/folders' && method === 'GET') {
    const email = qs.get('mailbox');
    let res = await MailEngine.listFolders({ email });
    if (!res.folders?.length) {
      await MailEngine.sync({ email }).catch(() => {});
      res = await MailEngine.listFolders({ email });
    }
    return res;
  }
  if (p === '/mail/folders' && method === 'POST') return MailEngine.createFolder({ email: body.mailbox, name: body.name });

  // Messages
  if (p === '/mail/messages' && method === 'GET') {
    const email = qs.get('mailbox');
    const folder = qs.get('folder') || 'INBOX';
    const args = {
      email,
      folder,
      page: Number(qs.get('page') || 1),
      pageSize: Number(qs.get('pageSize') || 30),
      q: qs.get('q') || '',
      read: qs.get('read') || 'all',
      attachments: qs.get('attachments') || 'all',
      period: qs.get('period') || 'all',
    };
    let res = await MailEngine.listMessages(args);
    const unfiltered = args.read === 'all' && args.attachments === 'all' && args.period === 'all' && (qs.get('tag') || 'all') === 'all';
    if (!args.q && unfiltered && res.total === 0) {
      const fRes = await MailEngine.listFolders({ email }).catch(() => ({ folders: [] }));
      const meta = (fRes.folders || []).find((f) => f.path === folder);
      if (Number(meta?.total || 0) > 0) {
        await MailEngine.sync({ email, folder }).catch(() => {});
        res = await MailEngine.listMessages(args);
      }
    }
    const tag = qs.get('tag') || 'all';
    let messages = res.messages.map(decorate);
    if (tag !== 'all') messages = messages.filter((x) => x.tags.some((t) => t.id === tag));
    return { ...res, messages };
  }
  if (p === '/mail/messages/bulk-read') {
    return MailEngine.setRead({ email: body.mailbox, folder: body.folder, uids: body.uids, read: Boolean(body.read) });
  }
  if (p === '/mail/messages/bulk-move') {
    return MailEngine.move({ email: body.mailbox, folder: body.folder, uids: body.uids, destination: body.destination });
  }
  if ((m = p.match(/^\/mail\/messages\/(\d+)\/thread$/))) {
    const res = await MailEngine.getThread({ email: qs.get('mailbox'), folder: qs.get('folder'), uid: Number(m[1]) });
    return { messages: res.messages.map(decorate) };
  }
  if ((m = p.match(/^\/mail\/messages\/(\d+)\/read$/))) {
    return MailEngine.setRead({ email: body.mailbox, folder: body.folder, uids: [Number(m[1])], read: Boolean(body.read) });
  }
  if ((m = p.match(/^\/mail\/messages\/(\d+)\/move$/))) {
    return MailEngine.move({ email: body.mailbox, folder: body.folder, uids: [Number(m[1])], destination: body.destination });
  }
  if ((m = p.match(/^\/mail\/messages\/(\d+)\/tags$/))) {
    const id = `${body.mailbox}::${body.folder}::${m[1]}`;
    const links = store.get('msgTags', {});
    links[id] = (body.tagIds || []).map(String);
    store.set('msgTags', links);
    return { tags: tagsFor(id) };
  }
  if ((m = p.match(/^\/mail\/messages\/(\d+)$/))) {
    const res = await MailEngine.getMessage({ email: qs.get('mailbox'), folder: qs.get('folder'), uid: Number(m[1]) });
    return { message: decorate(res.message) };
  }

  // Send & contacts
  if (p === '/mail/send') return MailEngine.send(body);
  if (p === '/mail/contacts') return MailEngine.contacts({ q: qs.get('q') || '' });

  // Local preferences (tags, templates, trusted senders, drafts)
  if (p === '/mail/tags' && method === 'GET') return { tags: store.get('tags', []) };
  if (p === '/mail/tags' && method === 'POST') {
    const tags = store.get('tags', []);
    const tag = { id: `t-${Date.now().toString(36)}`, name: String(body.name || '').slice(0, 40), color: body.color || '#6366f1' };
    store.set('tags', [...tags, tag]);
    return { tag };
  }
  if ((m = p.match(/^\/mail\/tags\/([^/]+)$/)) && method === 'DELETE') {
    store.set('tags', store.get('tags', []).filter((t) => t.id !== m[1]));
    return {};
  }
  if (p === '/mail/templates' && method === 'GET') return { templates: storedMessages('templates') };
  if (p === '/mail/templates' && method === 'POST') {
    const list = storedMessages('templates');
    const bodyHtml = body.body_html ?? body.html ?? '';
    const existingIdx = body.id ? list.findIndex((t) => t.id === body.id) : -1;
    const tpl = {
      id: existingIdx >= 0 ? body.id : `tpl-${Date.now().toString(36)}`,
      // Older templates did not record provenance. Require review when in doubt.
      assisted: body.assisted !== false || (existingIdx >= 0 && list[existingIdx].assisted !== false),
      name: body.name || tr("Modèle"),
      subject: body.subject || '',
      body_html: bodyHtml,
      html: bodyHtml,
    };
    const next = existingIdx >= 0 ? list.map((t, i) => (i === existingIdx ? tpl : t)) : [...list, tpl];
    store.set('templates', next);
    return { template: tpl };
  }
  if ((m = p.match(/^\/mail\/templates\/([^/]+)$/)) && method === 'DELETE') {
    store.set('templates', storedMessages('templates').filter((t) => t.id !== decodeURIComponent(m[1])));
    return {};
  }
  if (p === '/mail/trusted-senders' && method === 'GET') return { senders: store.get('trusted', []) };
  if (p === '/mail/trusted-senders' && method === 'POST') {
    const rule = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rule) && !/^@[a-z0-9.-]+\.[a-z]{2,}$/.test(rule)) {
      throw new Error(tr("Adresse ou domaine expéditeur invalide"));
    }
    store.set('trusted', [...new Set([...store.get('trusted', []), rule])]);
    return { sender: rule };
  }
  if ((m = p.match(/^\/mail\/trusted-senders\/([^/]+)$/)) && method === 'DELETE') {
    const rule = decodeURIComponent(m[1]).toLowerCase();
    store.set('trusted', store.get('trusted', []).filter((x) => x !== rule));
    return {};
  }
  if ((m = p.match(/^\/mail\/drafts\/([^/]+)$/))) {
    const key = decodeURIComponent(m[1]);
    const drafts = storedMessages('drafts');
    const saved=drafts[key];
    if(Object.hasOwn(drafts,key) && (!saved || typeof saved!=='object' || Array.isArray(saved)
      || (saved.body_html!=null && typeof saved.body_html!=='string')))
      throw new Error(tr("Stockage local illisible."));
    if (method === 'GET') return { draft: saved || null };
    if (method === 'DELETE') {
      delete drafts[key];
      store.set('drafts', drafts);
      return {};
    }
    // Persist only draft fields. File names and payloads stay in memory.
    drafts[key] = {
      mailbox: body.mailbox,
      subject: body.subject,
      inReplyTo: body.inReplyTo,
      references: body.references,
      attachmentCount: body.attachmentCount,
      assisted: body.assisted !== false,
      to_addr: body.to_addr ?? body.to ?? '',
      cc_addr: body.cc_addr ?? body.cc ?? '',
      bcc_addr: body.bcc_addr ?? body.bcc ?? '',
      body_html: body.body_html ?? body.html ?? '',
      updated_at: new Date().toISOString(),
    };
    store.set('drafts', drafts);
    return {};
  }

  throw new Error(tr("Route locale inconnue {} {}", method, p));
}

export async function apiFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  let body = null;
  if (options.body && typeof options.body === 'string') {
    try {
      body = JSON.parse(options.body);
    } catch {
      body = null;
    }
  }
  const { p, qs } = parse(path);
  const attMatch = p.match(/^\/mail\/messages\/(\d+)\/attachments\/(\d+)$/);
  if (options.raw && attMatch) {
    const res = await MailEngine.getAttachment({
      email: qs.get('mailbox'),
      folder: qs.get('folder'),
      uid: Number(attMatch[1]),
      index: Number(attMatch[2]),
    });
    const bin = atob(res.base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new Response(new Blob([bytes], { type: res.contentType || 'application/octet-stream' }), { status: 200 });
  }
  try {
    const data = await route(method, path, body);
    return { ok: true, ...(data || {}) };
  } catch (err) {
    const e = new Error(err?.message || String(err));
    e.status = 500;
    throw e;
  }
}
