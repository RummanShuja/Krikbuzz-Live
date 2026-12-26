import { buildApiUrl } from './config.js';

export class ApiError extends Error {
  constructor(message, status, data = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

async function request(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res;
  try {
    res = await fetch(buildApiUrl(path), {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Network unavailable. Showing last synced data if cached.', 0);
  }

  let data = {};
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = {};
    }
  }

  if (!res.ok) {
    const msg =
      data.reason ||
      data.error ||
      data.message ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status, data);
  }

  return data;
}

export const api = {
  health: () => request('/api/health'),
  signup: (payload) => request('/api/auth/signup', { method: 'POST', body: payload }),
  login: (payload) => request('/api/auth/login', { method: 'POST', body: payload }),
  me: (token) => request('/api/auth/me', { token }),
  getMatches: () => request('/api/matches'),
  getMatch: (id) => request(`/api/matches/${encodeURIComponent(id)}`),
  getBalls: (id, since = 0) =>
    request(`/api/matches/${encodeURIComponent(id)}/balls?since=${encodeURIComponent(since)}`),
  getSummaries: (id) => request(`/api/matches/${encodeURIComponent(id)}/summaries`),
  getLeaderboard: (id) => request(`/api/matches/${encodeURIComponent(id)}/leaderboard`),
  getMyPredictions: (id, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions/me`, { token }),
  submitPrediction: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/predictions`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getChat: (id) => request(`/api/matches/${encodeURIComponent(id)}/chat`),
  sendChat: (id, text, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/chat`, {
      method: 'POST',
      body: { text },
      token,
    }),
  askMatch: (id, question) =>
    request(`/api/matches/${encodeURIComponent(id)}/ask`, {
      method: 'POST',
      body: { question },
    }),
  simulate: (id, payload, token) =>
    request(`/api/matches/${encodeURIComponent(id)}/simulate`, {
      method: 'POST',
      body: payload,
      token,
    }),
  getVapidKey: () => request('/api/push/vapid-public-key'),
  subscribePush: (subscription, token) =>
    request('/api/push/subscribe', {
      method: 'POST',
      body: { subscription },
      token,
    }),
  unsubscribePush: (endpoint, token) =>
    request('/api/push/subscribe', {
      method: 'DELETE',
      body: { endpoint },
      token,
    }),
};
