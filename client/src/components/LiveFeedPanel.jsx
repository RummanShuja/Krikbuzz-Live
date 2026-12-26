import React from 'react';
import { Sparkles, Trophy } from 'lucide-react';
import { getBallBadgeClass } from './ThisOverStrip.jsx';

function InningsSummaryCard({ summary }) {
  return (
    <article className="kb-card overflow-hidden rounded-2xl border-l-4 border-l-brand">
      <div className="p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-brand dark:text-emerald-400">
                <span>Innings {summary.innings} Summary</span>
                <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[9px] dark:bg-emerald-950/70">
                  {summary.source === 'gemini' ? 'Gemini AI' : 'Match Stats'}
                </span>
              </div>
              <h3 className="mt-0.5 text-sm font-bold text-ink">{summary.headline}</h3>
            </div>
          </div>

          <div className="shrink-0 text-right tabular-nums">
            <div className="font-score text-2xl font-extrabold leading-none text-ink">
              {summary.runs}/{summary.wickets}
            </div>
            <div className="mt-0.5 text-[11px] font-medium text-ink-muted">
              {summary.overs} ov · RR {summary.runRate}
            </div>
          </div>
        </div>

        <ol className="mt-3.5 space-y-2 border-t border-line pt-3">
          {(summary.highlights || []).map((point, idx) => (
            <li key={idx} className="flex items-start gap-2.5 text-[13px] text-ink-secondary">
              <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-subtle text-[10px] font-bold text-ink tabular-nums">
                {idx + 1}
              </span>
              <span className="leading-snug">{point}</span>
            </li>
          ))}
        </ol>
      </div>
    </article>
  );
}

export function LiveFeedPanel({ balls, summaries, loading }) {
  if (loading && balls.length === 0) {
    return (
      <div className="kb-card divide-y divide-line overflow-hidden rounded-2xl">
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="flex items-start gap-3.5 p-4">
            <div className="skeleton h-9 w-9 shrink-0 rounded-full" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-3.5 w-44 rounded" />
              <div className="skeleton h-3 w-full rounded" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {summaries.length > 0 && (
        <div className="space-y-3">
          {[...summaries]
            .sort((a, b) => b.innings - a.innings)
            .map((s) => (
              <InningsSummaryCard key={`${s.cycleNumber}-${s.innings}`} summary={s} />
            ))}
        </div>
      )}

      {balls.length === 0 ? (
        <div className="kb-card rounded-2xl px-6 py-12 text-center">
          <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-soft text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
            <Sparkles className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="text-sm font-bold text-ink">Waiting for the opening delivery</h3>
          <p className="mt-1 text-xs text-ink-muted">
            Ball-by-ball updates stream live every few seconds with instant AI commentary.
          </p>
        </div>
      ) : (
        <section
          className="kb-card overflow-hidden rounded-2xl"
          aria-label="Ball-by-ball commentary"
        >
          <div className="flex items-center justify-between border-b border-line bg-subtle/60 px-4 py-2.5">
            <h2 className="text-xs font-bold uppercase tracking-widest text-ink-secondary">
              Ball-by-Ball Commentary
            </h2>
            <span className="text-[11px] font-medium text-ink-muted tabular-nums">
              Latest {balls.length}
            </span>
          </div>

          <div className="divide-y divide-line" role="feed">
            {balls.map((ball, index) => {
              const label =
                ball.eventLabel || (ball.isWicket ? 'W' : String(ball.runsTotal ?? 0));
              const highlightRow = ball.isWicket
                ? 'bg-red-50/70 dark:bg-red-950/20'
                : ball.runsBatter === 6
                  ? 'bg-emerald-50/60 dark:bg-emerald-950/15'
                  : ball.runsBatter === 4
                    ? 'bg-blue-50/55 dark:bg-blue-950/15'
                    : '';

              return (
                <article
                  key={ball.seq}
                  className={`flex items-start gap-3.5 px-4 py-3.5 transition ${highlightRow} ${
                    index === 0 ? 'animate-slide-down' : ''
                  }`}
                >
                  <div className="flex w-10 shrink-0 flex-col items-center gap-1 pt-0.5">
                    <span
                      className={`inline-flex h-8 min-w-[32px] items-center justify-center rounded-full px-1.5 text-xs font-extrabold tabular-nums ${getBallBadgeClass(label)}`}
                    >
                      {label}
                    </span>
                    <span className="text-[11px] font-bold text-ink-muted tabular-nums">
                      {ball.displayOver}
                    </span>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-[13px] font-bold text-ink">
                        {ball.bowler}{' '}
                        <span className="font-normal text-ink-muted">to</span>{' '}
                        {ball.striker}
                      </p>
                      <span className="text-[10px] font-semibold uppercase tracking-wide text-ink-muted tabular-nums">
                        Inn {ball.innings}
                      </span>
                    </div>

                    {ball.isWicket && ball.dismissalText && (
                      <p className="mt-1 inline-block rounded bg-red-100 px-2 py-0.5 text-xs font-bold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                        WICKET · {ball.dismissalText}
                      </p>
                    )}

                    {ball.commentary ? (
                      <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">
                        {ball.commentary}
                      </p>
                    ) : (
                      <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-muted">
                        <Sparkles className="h-3 w-3 animate-pulse text-brand" aria-hidden="true" />
                        <span>Live commentary incoming…</span>
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
