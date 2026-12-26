import React from 'react';
import { ChevronRight, Sparkles, Target, Trophy } from 'lucide-react';

export function RightRail({ match, leaderboard = [], onSelectTab, user }) {
  const topFive = leaderboard.slice(0, 5);
  const firstInnings = match?.inningsScores?.find((s) => s.innings === 1);

  return (
    <aside className="hidden space-y-4 lg:block">
      {/* Match Snapshot Card */}
      {match && (
        <div className="kb-card overflow-hidden rounded-2xl">
          <div className="border-b border-line bg-subtle/60 px-4 py-2.5">
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-ink-secondary">
              Match Snapshot
            </h3>
          </div>
          <div className="divide-y divide-line px-4 py-1 text-xs">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Format</span>
              <span className="font-semibold text-ink">{match.format}</span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Current Run Rate</span>
              <span className="font-bold text-ink tabular-nums">{match.runRate}</span>
            </div>
            {match.innings === 2 && match.target !== null && (
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">Target / RRR</span>
                <span className="font-bold text-amber-700 tabular-nums dark:text-amber-400">
                  {match.target} ({match.requiredRunRate})
                </span>
              </div>
            )}
            {firstInnings && match.innings === 2 && (
              <div className="flex items-center justify-between py-2.5">
                <span className="text-ink-muted">{firstInnings.teamCode} 1st Inn</span>
                <span className="font-semibold text-ink tabular-nums">
                  {firstInnings.runs}/{firstInnings.wickets} ({firstInnings.overs})
                </span>
              </div>
            )}
            <div className="flex items-center justify-between py-2.5">
              <span className="text-ink-muted">Active Over</span>
              <span className="font-semibold text-ink tabular-nums">
                Over {match.thisOverNumber || 1} of {match.maxOversPerInnings || 5}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Quick Action Cards */}
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => onSelectTab('predict')}
          className="kb-card group rounded-2xl p-3.5 text-left transition hover:border-brand/50"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-brand-soft text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
            <Target className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="mt-2.5 text-xs font-bold text-ink group-hover:text-brand dark:group-hover:text-emerald-400">
            Predict Over
          </div>
          <div className="text-[11px] text-ink-muted">Win up to 10 pts</div>
        </button>

        <button
          type="button"
          onClick={() => onSelectTab('ask')}
          className="kb-card group rounded-2xl p-3.5 text-left transition hover:border-blue-500/50"
        >
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
            <Sparkles className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="mt-2.5 text-xs font-bold text-ink group-hover:text-blue-700 dark:group-hover:text-blue-400">
            Ask Match AI
          </div>
          <div className="text-[11px] text-ink-muted">Voice or text</div>
        </button>
      </div>

      {/* Mini Leaderboard */}
      <div className="kb-card overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-line bg-subtle/60 px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <h3 className="text-[11px] font-bold uppercase tracking-widest text-ink-secondary">
              Top Predictors
            </h3>
          </div>
          <button
            type="button"
            onClick={() => onSelectTab('leaderboard')}
            className="inline-flex items-center text-[11px] font-bold text-brand hover:underline dark:text-emerald-400"
          >
            All
            <ChevronRight className="h-3 w-3" aria-hidden="true" />
          </button>
        </div>

        {topFive.length === 0 ? (
          <p className="px-4 py-5 text-center text-xs text-ink-muted">
            No scored picks yet. Lock an upcoming over to appear here!
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {topFive.map((row) => {
              const isMe = user && row.userId === user.id;
              return (
                <li
                  key={row.userId}
                  className={`flex items-center justify-between px-4 py-2.5 text-xs ${
                    isMe ? 'bg-brand-soft/60 dark:bg-emerald-950/30' : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-extrabold tabular-nums ${
                        row.rank === 1
                          ? 'bg-amber-400 text-slate-950'
                          : row.rank === 2
                            ? 'bg-slate-300 text-slate-900'
                            : row.rank === 3
                              ? 'bg-amber-700 text-white'
                              : 'bg-subtle text-ink-muted'
                      }`}
                    >
                      {row.rank}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold text-ink">{row.userName}</span>
                        {row.userTag && (
                          <span className="shrink-0 font-mono text-[9px] font-medium text-ink-muted">
                            {row.userTag}
                          </span>
                        )}
                        {isMe && (
                          <span className="shrink-0 rounded bg-brand px-1 py-0.5 text-[8px] font-bold leading-none text-white">
                            YOU
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <span className="font-score text-base font-bold text-ink tabular-nums">
                    {row.totalPoints}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
