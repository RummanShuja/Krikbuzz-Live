const rawApiBase = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');
const rawWsUrl = (import.meta.env.VITE_WS_URL || '').trim().replace(/\/+$/, '');

export const API_BASE = rawApiBase;

export function buildApiUrl(path) {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

export function buildWsUrl(matchId, since = 0) {
  const params = new URLSearchParams({
    matchId: String(matchId || 'demo'),
    since: String(Math.max(0, Number(since) || 0)),
  });

  if (rawWsUrl) {
    if (rawWsUrl.includes('/ws')) {
      return `${rawWsUrl}?${params.toString()}`;
    }
    return `${rawWsUrl}/ws?${params.toString()}`;
  }

  if (API_BASE && /^https?:\/\//i.test(API_BASE)) {
    const wsBase = API_BASE.replace(/^http/i, 'ws');
    return `${wsBase}/ws?${params.toString()}`;
  }

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws?${params.toString()}`;
}
