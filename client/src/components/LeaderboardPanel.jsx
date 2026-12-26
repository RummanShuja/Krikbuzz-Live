import React from 'react';
import { Award, Trophy } from 'lucide-react';

function rankBadgeClass(rank) {
  if (rank === 1) return 'bg-amber-400 text-slate-950';
  if (rank === 2) return 'bg-slate-300 text-slate-900';
  if (rank === 3) return 'bg-amber-700 text-white';
  return 'bg-subtle text-ink-muted';
}

export function LeaderboardPanel({ leaderboard = [], user }) {
  return (
    <section className="kb-card overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-line bg-subtle/60 px-4 py-3 sm:px-5">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
            <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Live Fan Standings · All Cycles</span>
          </div>
          <h2 className="mt-0.5 text-sm font-bold text-ink">Prediction Leaderboard</h2>
        </div>
        <span className="rounded-md bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink-muted ring-1 ring-line tabular-nums">
          {leaderboard.length} Ranked
        </span>
      </div>

      {leaderboard.length === 0 ? (
        <div className="px-6 py-12 text-center">
          <Award className="mx-auto mb-2.5 h-9 w-9 text-ink-muted/50" aria-hidden="true" />
          <p className="text-sm font-bold text-ink">No scored predictions yet</p>
          <p className="mt-1 text-xs text-ink-muted">
            Predict upcoming overs in the Predict tab — standings update live after every over.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-2.5 pl-4 pr-2 sm:pl-5">Rank</th>
                <th className="px-2 py-2.5">Fan</th>
                <th className="px-2 py-2.5 text-center">Exact</th>
                <th className="px-2 py-2.5 text-center">Adj</th>
                <th className="py-2.5 pl-2 pr-4 text-right sm:pr-5">Points</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {leaderboard.map((row) => {
                const isMe = user && row.userId === user.id;
                return (
                  <tr
                    key={row.userId}
                    className={`transition ${
                      isMe
                        ? 'bg-brand-soft/65 dark:bg-emerald-950/30'
                        : 'hover:bg-subtle/60'
                    }`}
                  >
                    <td className="py-3 pl-4 pr-2 sm:pl-5">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-extrabold tabular-nums ${rankBadgeClass(row.rank)}`}
                      >
                        {row.rank}
                      </span>
                    </td>
                    <td className="px-2 py-3">
                      <div className="flex flex-wrap items-center gap-1.5 font-bold text-ink">
                        <span className="max-w-[140px] truncate sm:max-w-[220px]">
                          {row.userName}
                        </span>
                        {row.userTag && (
                          <span className="font-mono text-[10px] font-medium text-ink-muted">
                            {row.userTag}
                          </span>
                        )}
                        {isMe && (
                          <span className="rounded bg-brand px-1.5 py-0.5 text-[9px] font-bold text-white">
                            YOU
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-ink-muted tabular-nums">
                        {row.predictionsCount} scored pick{row.predictionsCount === 1 ? '' : 's'}
                      </div>
                    </td>
                    <td className="px-2 py-3 text-center font-bold text-brand tabular-nums dark:text-emerald-400">
                      {row.exactHits}
                    </td>
                    <td className="px-2 py-3 text-center font-bold text-amber-700 tabular-nums dark:text-amber-400">
                      {row.adjacentHits}
                    </td>
                    <td className="py-3 pl-2 pr-4 text-right font-score text-xl font-extrabold text-ink tabular-nums sm:pr-5">
                      {row.totalPoints}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
