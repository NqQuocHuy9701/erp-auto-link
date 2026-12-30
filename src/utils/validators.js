export function isValidClassInUrl(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    if (url.username || url.password) return false;
    if (url.protocol === 'https:') return Boolean(url.hostname);
    return url.protocol === 'classin:'
      && url.hostname === 'www.eeo.cn'
      && url.pathname === '/enterclass';
  } catch {
    return false;
  }
}
