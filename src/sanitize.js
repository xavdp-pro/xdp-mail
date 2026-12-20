import DOMPurify from 'dompurify';

export function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeRichHtml(html, { allowStyle = false } = {}) {
  if (!html) return '';
  return DOMPurify.sanitize(String(html), {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'meta', 'link', 'base', 'svg', 'math', 'style'],
    FORBID_ATTR: allowStyle
      ? ['formaction']
      : ['style', 'formaction', 'srcset', 'poster', 'background'],
    ALLOW_UNKNOWN_PROTOCOLS: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|cid|tel):|data:image\/(?:png|jpe?g|gif|webp);base64,)/i,
    ADD_ATTR: ['target', 'data-gbs-sig'],
  });
}
