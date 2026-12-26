const TOKEN_KEY = 'krikbuzz_auth_token';
const USER_KEY = 'krikbuzz_auth_user';
const CACHE_PREFIX = 'krikbuzz_match_cache_';

export function getStoredAuth() {
  try {
    const token = localStorage.getItem(TOKEN_KEY) || '';
    const userRaw = localStorage.getItem(USER_KEY);
    const user = userRaw ? JSON.parse(userRaw) : null;
    if (!token || !user) return { token: '', user: null };
    return { token, user };
  } catch {
    return { token: '', user: null };
  }
}

export function setStoredAuth(token, user) {
  try {
    if (token && user) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, JSON.stringify(user));
    } else {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function saveMatchCache(matchId, payload) {
  try {
    const serialized = JSON.stringify({
      ...payload,
      cachedAt: new Date().toISOString(),
    });
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, serialized);
  } catch {
    // Ignore quota errors on constrained devices
  }
}

export function loadMatchCache(matchId) {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
