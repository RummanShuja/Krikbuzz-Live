import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Clock, MessageSquare, Send, ShieldCheck } from 'lucide-react';
import { api } from '../lib/api.js';

function formatTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export function ChatPanel({
  matchId,
  messages = [],
  user,
  token,
  onOpenAuth,
  onMessageSent,
}) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [alert, setAlert] = useState(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (cooldownSec <= 0) return undefined;
    const t = setTimeout(() => setCooldownSec((s) => Math.max(0, s - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldownSec]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!user || !token) {
      onOpenAuth();
      return;
    }

    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setAlert(null);
    try {
      const data = await api.sendChat(matchId, trimmed, token);
      if (data.message) onMessageSent(data.message);
      setText('');
    } catch (err) {
      if (err.status === 422) {
        setAlert({
          kind: 'moderation',
          text: `Blocked by moderation: ${err.data?.reason || err.message}`,
        });
      } else if (err.status === 429) {
        const sec = Math.max(1, Math.ceil((err.data?.retryAfterMs || 5000) / 1000));
        setCooldownSec(sec);
        setAlert({
          kind: 'ratelimit',
          text: `Rate limit reached (5 msgs / 10s). Try again in ${sec}s.`,
        });
      } else {
        setAlert({ kind: 'error', text: err.message || 'Could not send message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section className="kb-card flex h-[540px] max-h-[calc(100dvh-260px)] min-h-[380px] flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-line bg-subtle/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-brand dark:text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">Fan Stand Chat</h2>
        </div>
        <span className="rounded-md bg-surface px-2 py-0.5 text-[10px] font-semibold text-ink-muted ring-1 ring-line">
          Moderated · 5 / 10s
        </span>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center">
            <div className="mb-2.5 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-subtle text-ink-muted">
              <MessageSquare className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="text-sm font-bold text-ink">Start the conversation</p>
            <p className="mt-1 text-xs text-ink-muted">
              Friendly banter only — toxic messages are automatically blocked.
            </p>
          </div>
        ) : (
          messages.map((m) => {
            const isMe = user && m.userId === user.id;
            const initials = (m.userName || 'F')
              .split(' ')
              .map((p) => p[0])
              .join('')
              .slice(0, 2)
              .toUpperCase();

            return (
              <div
                key={m.id}
                className={`flex items-start gap-2.5 ${isMe ? 'flex-row-reverse' : ''}`}
              >
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    m.userRole === 'admin'
                      ? 'bg-amber-400 text-slate-950'
                      : isMe
                        ? 'bg-brand text-white'
                        : 'bg-subtle text-ink-secondary ring-1 ring-line'
                  }`}
                >
                  {initials}
                </span>

                <div
                  className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-[13px] ${
                    isMe
                      ? 'rounded-tr-sm bg-brand text-white'
                      : 'rounded-tl-sm border border-line bg-subtle text-ink'
                  }`}
                >
                  <div
                    className={`mb-0.5 flex items-center gap-1.5 text-[10px] ${
                      isMe ? 'text-emerald-100' : 'text-ink-muted'
                    }`}
                  >
                    <span className="font-bold">{m.userName}</span>
                    {m.userId && (
                      <span className="font-mono text-[9px] opacity-70">
                        #{String(m.userId).slice(-4)}
                      </span>
                    )}
                    {m.userRole === 'admin' && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-amber-400 px-1 text-[9px] font-bold text-slate-950">
                        <ShieldCheck className="h-2.5 w-2.5" aria-hidden="true" />
                        MOD
                      </span>
                    )}
                    <span className="tabular-nums">{formatTime(m.createdAt)}</span>
                  </div>
                  <p className="break-words leading-snug">{m.text}</p>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <div className="border-t border-line bg-subtle/40 p-3">
        {alert && (
          <div
            role="alert"
            className={`mb-2.5 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-medium ${
              alert.kind === 'moderation'
                ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-300'
                : 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-300'
            }`}
          >
            {alert.kind === 'ratelimit' ? (
              <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1">{alert.text}</span>
            <button
              type="button"
              onClick={() => setAlert(null)}
              aria-label="Dismiss alert"
              className="opacity-70 hover:opacity-100"
            >
              ×
            </button>
          </div>
        )}

        {user ? (
          <form onSubmit={handleSend} className="flex items-center gap-2">
            <input
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={300}
              placeholder="Write a message…"
              aria-label="Chat message"
              className="h-10 flex-1 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !text.trim() || cooldownSec > 0}
              aria-label="Send message"
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-brand px-4 text-xs font-bold text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cooldownSec > 0 ? (
                <span className="tabular-nums">{cooldownSec}s</span>
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-xl bg-brand py-2.5 text-xs font-bold text-white transition hover:bg-brand-dark"
          >
            Sign in to join the live fan chat
          </button>
        )}
      </div>
    </section>
  );
}
