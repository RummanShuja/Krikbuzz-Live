import React, { useEffect, useMemo, useState } from 'react';
import {
  MessageSquare,
  Radio,
  Sparkles,
  Target,
  Trophy,
  WifiOff,
  X,
} from 'lucide-react';
import { api } from './lib/api.js';
import { getStoredAuth, setStoredAuth } from './lib/storage.js';
import { getCurrentPushStatus, togglePushSubscription } from './lib/push.js';
import { useMatchStream } from './hooks/useMatchStream.js';
import { ScoreboardHeader } from './components/ScoreboardHeader.jsx';
import { MatchHeroCard } from './components/MatchHeroCard.jsx';
import { ThisOverStrip } from './components/ThisOverStrip.jsx';
import { LiveFeedPanel } from './components/LiveFeedPanel.jsx';
import { PredictPanel } from './components/PredictPanel.jsx';
import { LeaderboardPanel } from './components/LeaderboardPanel.jsx';
import { ChatPanel } from './components/ChatPanel.jsx';
import { AskPanel } from './components/AskPanel.jsx';
import { RightRail } from './components/RightRail.jsx';
import { AuthModal } from './components/AuthModal.jsx';

export default function App() {
  const initialAuth = useMemo(() => getStoredAuth(), []);
  const [token, setToken] = useState(initialAuth.token);
  const [user, setUser] = useState(initialAuth.user);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState('feed');
  const [simBusy, setSimBusy] = useState(false);
  const [toast, setToast] = useState(null);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem('krikbuzz_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [pushState, setPushState] = useState({
    supported: false,
    enabled: false,
    subscribed: false,
  });

  const activeMatchId = 'demo';

  const {
    match,
    balls,
    summaries,
    leaderboard,
    chatMessages,
    myPredictions,
    loading,
    error,
    setError,
    wsStatus,
    lastSyncedAt,
    flashEvent,
    appendChatMessageOptimistic,
    addPredictionLocal,
  } = useMatchStream(activeMatchId, token);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('krikbuzz_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  const showToast = (kind, text) => {
    setToast({ kind, text });
    window.clearTimeout(window.__kbToastTimer);
    window.__kbToastTimer = window.setTimeout(() => setToast(null), 3400);
  };

  useEffect(() => {
    if (!token) return;
    api
      .me(token)
      .then((res) => {
        if (res.user) {
          setUser(res.user);
          setStoredAuth(token, res.user);
        }
      })
      .catch((err) => {
        if (err.status === 401) {
          setToken('');
          setUser(null);
          setStoredAuth('', null);
        }
      });
  }, [token]);

  useEffect(() => {
    getCurrentPushStatus().then(setPushState);
  }, []);

  const handleAuthSuccess = (newToken, newUser) => {
    setToken(newToken);
    setUser(newUser);
    setStoredAuth(newToken, newUser);
    showToast('success', `Welcome, ${newUser.name}!`);
  };

  const handleLogout = () => {
    setToken('');
    setUser(null);
    setStoredAuth('', null);
    showToast('info', 'Signed out.');
  };

  const handleTogglePush = async () => {
    try {
      const result = await togglePushSubscription(token);
      setPushState((prev) => ({ ...prev, subscribed: result.subscribed }));
      showToast(
        'success',
        result.subscribed ? 'Wicket push alerts enabled!' : 'Wicket push alerts disabled.'
      );
    } catch (err) {
      showToast('warn', err.message);
    }
  };

  const handleSimulateStep = async () => {
    if (!token || user?.role !== 'admin') return;
    setSimBusy(true);
    try {
      const res = await api.simulate(activeMatchId, { action: 'step' }, token);
      showToast('success', `Simulated ball #${res.seq}: ${res.ball?.eventLabel || ''}`);
    } catch (err) {
      showToast('warn', err.message);
    } finally {
      setSimBusy(false);
    }
  };

  const handleToggleAutoSim = async () => {
    if (!token || user?.role !== 'admin') return;
    setSimBusy(true);
    try {
      const nextState = !match?.autoSimulate;
      await api.simulate(activeMatchId, { action: 'toggle', autoSimulate: nextState }, token);
      showToast('info', nextState ? 'Auto simulator resumed.' : 'Auto simulator paused.');
    } catch (err) {
      showToast('warn', err.message);
    } finally {
      setSimBusy(false);
    }
  };

  const handleResetMatch = async () => {
    if (!token || user?.role !== 'admin') return;
    setSimBusy(true);
    try {
      await api.simulate(activeMatchId, { action: 'reset' }, token);
      showToast('info', 'Started a new match cycle (seq preserved).');
    } catch (err) {
      showToast('warn', err.message);
    } finally {
      setSimBusy(false);
    }
  };

  const tabs = useMemo(
    () => [
      { id: 'feed', label: 'Live Feed', shortLabel: 'Live', icon: Radio, badge: 0 },
      {
        id: 'predict',
        label: 'Predict',
        shortLabel: 'Predict',
        icon: Target,
        badge: myPredictions.filter((p) => p.status === 'pending').length,
      },
      { id: 'leaderboard', label: 'Leaderboard', shortLabel: 'Board', icon: Trophy, badge: 0 },
      { id: 'chat', label: 'Fan Chat', shortLabel: 'Chat', icon: MessageSquare, badge: 0 },
      { id: 'ask', label: 'Ask AI', shortLabel: 'Ask AI', icon: Sparkles, badge: 0 },
    ],
    [myPredictions]
  );

  const syncedLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="flex min-h-[100dvh] flex-col bg-canvas text-ink transition-colors duration-200">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-white focus:px-3 focus:py-2 focus:text-xs focus:font-bold focus:text-[#0B6B4F] focus:shadow-elevated"
      >
        Skip to main content
      </a>
      <ScoreboardHeader
        match={match}
        wsStatus={wsStatus}
        user={user}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        pushState={pushState}
        onTogglePush={handleTogglePush}
        onOpenAuth={() => setAuthModalOpen(true)}
        onLogout={handleLogout}
        onSimulateStep={handleSimulateStep}
        onToggleAutoSim={handleToggleAutoSim}
        onResetMatch={handleResetMatch}
        simBusy={simBusy}
      />

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-3.5 pb-24 pt-3.5 sm:px-5 sm:pt-5 md:pb-10"
      >
        {/* Offline Banner */}
        {wsStatus === 'offline' && (
          <div
            role="status"
            aria-live="polite"
            className="mb-3.5 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-200"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Offline — showing last synced scorecard
              {syncedLabel ? ` (${syncedLabel})` : ''}. Live stream resumes automatically online.
            </span>
          </div>
        )}

        {/* Dismissible Error Banner */}
        {error && (
          <div
            role="alert"
            className="mb-3.5 flex items-center justify-between gap-2 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-300"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error banner"
              className="rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Toast */}
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className={`fixed right-3.5 top-16 z-40 max-w-xs rounded-xl border px-3.5 py-2.5 text-xs font-semibold shadow-elevated sm:right-5 ${
              toast.kind === 'success'
                ? 'border-brand bg-brand text-white'
                : toast.kind === 'warn'
                  ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-500/40 dark:bg-amber-950 dark:text-amber-200'
                  : 'border-line bg-surface text-ink'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Editorial Two-Column Broadcast Layout */}
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-5">
          {/* Primary Match Stage */}
          <div className="min-w-0 space-y-3.5">
            <MatchHeroCard
              match={match}
              flashEvent={flashEvent}
              tabs={tabs}
              activeTab={activeTab}
              onSelectTab={setActiveTab}
            />

            {match && (
              <ThisOverStrip
                thisOver={match.thisOver}
                overNumber={match.thisOverNumber}
                lastSeq={match.lastSeq}
              />
            )}

            <div
              id={`tabpanel-${activeTab}`}
              role="tabpanel"
              aria-labelledby={`tab-${activeTab}`}
            >
              {activeTab === 'feed' && (
                <LiveFeedPanel balls={balls} summaries={summaries} loading={loading} />
              )}

              {activeTab === 'predict' && match && (
                <PredictPanel
                  match={match}
                  user={user}
                  token={token}
                  myPredictions={myPredictions}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onPredictionCreated={addPredictionLocal}
                />
              )}

              {activeTab === 'leaderboard' && (
                <LeaderboardPanel leaderboard={leaderboard} user={user} />
              )}

              {activeTab === 'chat' && (
                <ChatPanel
                  matchId={activeMatchId}
                  messages={chatMessages}
                  user={user}
                  token={token}
                  onOpenAuth={() => setAuthModalOpen(true)}
                  onMessageSent={appendChatMessageOptimistic}
                />
              )}

              {activeTab === 'ask' && <AskPanel matchId={activeMatchId} />}
            </div>
          </div>

          {/* Desktop Right Rail */}
          <div className="lg:sticky lg:top-[76px]">
            <RightRail
              match={match}
              leaderboard={leaderboard}
              onSelectTab={setActiveTab}
              user={user}
            />
          </div>
        </div>
      </main>

      {/* Mobile Sticky Bottom Navigation */}
      <nav
        aria-label="Primary mobile navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 px-1 pt-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={`relative flex flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-bold transition ${
                  active ? 'text-brand dark:text-emerald-400' : 'text-ink-muted'
                }`}
              >
                {active && (
                  <span
                    className="absolute inset-x-4 -top-1 h-[3px] rounded-b-full bg-brand dark:bg-emerald-400"
                    aria-hidden="true"
                  />
                )}
                <span className="relative inline-flex h-5 w-5 items-center justify-center">
                  <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                  {tab.badge > 0 && (
                    <span className="absolute -right-2 -top-1 inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-brand px-1 text-[8px] font-bold text-white tabular-nums">
                      {tab.badge}
                    </span>
                  )}
                </span>
                <span className="truncate">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthSuccess={handleAuthSuccess}
      />
    </div>
  );
}
