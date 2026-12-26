import React from 'react';
import {
  Bell,
  BellOff,
  LogIn,
  LogOut,
  Moon,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Sun,
  WifiOff,
} from 'lucide-react';

export function ScoreboardHeader({
  match,
  wsStatus,
  user,
  darkMode,
  onToggleTheme,
  pushState,
  onTogglePush,
  onOpenAuth,
  onLogout,
  onSimulateStep,
  onToggleAutoSim,
  onResetMatch,
  simBusy,
}) {
  return (
    <header className="kb-topbar pt-safe sticky top-0 z-30 border-b border-black/10 text-white shadow-sm dark:border-line">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-3.5 sm:px-5">
        {/* Brand + live indicator */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
              <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
                <circle cx="12" cy="12" r="9" fill="#DC2626" />
                <path
                  d="M7.8 5.2C10.8 8.8 10.8 15.2 7.8 18.8M16.2 5.2C13.2 8.8 13.2 15.2 16.2 18.8"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeDasharray="2.2 2"
                  fill="none"
                />
              </svg>
            </span>
            <span className="font-score text-[23px] font-extrabold leading-none tracking-tight text-white">
              KRIK<span className="text-emerald-200">BUZZ</span>
            </span>
          </div>

          {wsStatus === 'live' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-white ring-1 ring-white/20">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-80" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-300" />
              </span>
              Live
            </span>
          ) : wsStatus === 'offline' ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-slate-950">
              <WifiOff className="h-3 w-3" aria-hidden="true" />
              Offline
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-100">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-300" />
              {wsStatus === 'reconnecting' ? 'Syncing' : 'Connecting'}
            </span>
          )}
        </div>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {user?.role === 'admin' && (
            <div className="flex items-center gap-1 border-r border-white/20 pr-1.5 sm:pr-2">
              <button
                type="button"
                disabled={simBusy}
                onClick={onSimulateStep}
                aria-label="Simulate next ball"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-amber-400 px-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 disabled:opacity-50"
              >
                <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sim Ball</span>
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={onToggleAutoSim}
                aria-label={match?.autoSimulate ? 'Pause auto simulator' : 'Resume auto simulator'}
                title={match?.autoSimulate ? 'Pause auto simulator' : 'Resume auto simulator'}
                className="hidden h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 sm:inline-flex"
              >
                {match?.autoSimulate ? (
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                disabled={simBusy}
                onClick={onResetMatch}
                aria-label="Reset demo match cycle"
                title="Start new cycle (preserves seq)"
                className="hidden h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/20 sm:inline-flex"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onTogglePush}
            aria-label={
              pushState?.subscribed
                ? 'Disable wicket push notifications'
                : 'Enable wicket push notifications'
            }
            title={
              !pushState?.supported
                ? 'Push notifications unsupported'
                : !pushState?.enabled
                  ? 'Add VAPID keys to server env to enable push'
                  : pushState?.subscribed
                    ? 'Wicket alerts ON'
                    : 'Enable wicket alerts'
            }
            className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
              pushState?.subscribed
                ? 'bg-white text-[#0B6B4F] shadow-sm'
                : 'bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            {pushState?.subscribed ? (
              <Bell className="h-4 w-4" aria-hidden="true" />
            ) : (
              <BellOff className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-white transition hover:bg-white/20"
          >
            {darkMode ? (
              <Sun className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          {user ? (
            <button
              type="button"
              onClick={onLogout}
              title={`Signed in as ${user.name} (${user.email}) — click to sign out`}
              aria-label={`Sign out ${user.name} (${user.email})`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-xs font-semibold text-white ring-1 ring-white/25 transition hover:bg-white/25"
            >
              <span className="max-w-[72px] truncate sm:max-w-[116px]">{user.name}</span>
              <LogOut className="h-3.5 w-3.5 opacity-80" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white px-3 text-xs font-bold text-[#0B6B4F] shadow-sm transition hover:bg-emerald-50"
            >
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign In</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
