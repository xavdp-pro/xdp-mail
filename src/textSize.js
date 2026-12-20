const key = 'xdp-mail-text-size';
export const sizes = ['small', 'medium', 'large'];

export function normalizeSize(value) {
  return sizes.includes(value) ? value : 'medium';
}

export function readSize() {
  try { return normalizeSize(localStorage.getItem(key)); }
  catch { return 'medium'; }
}

export function saveSize(value) {
  try { localStorage.setItem(key, normalizeSize(value)); }
  catch { /* The in-memory preference still works without storage. */ }
}

export function readingSize(value) {
  return {small: 15, medium: 18, large: 21}[normalizeSize(value)];
}
