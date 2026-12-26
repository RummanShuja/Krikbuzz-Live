import React from 'react';
import { MapPin } from 'lucide-react';

function TeamCrest({ team, size = 'md' }) {
  if (!team) return null;
  const dims = size === 'lg' ? 'h-11 w-11 text-sm' : 'h-8 w-8 text-[11px]';
  const bg = team.code === 'IND' ? '#1D4ED8' : team.code === 'AUS' ? '#D97706' : team.color || '#0B6B4F';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-xl font-score font-extrabold tracking-wide text-white shadow-sm ${dims}`}
      style={{
        background: `linear-gradient(145deg, ${bg}, ${bg}dd)`,
      }}
      aria-hidden="true"
    >
      {team.code}
    </span>
  );
}

export function MatchHeroCard({
  match,
  flashEvent,
  tabs,
  activeTab,
  onSelectTab,
}) {
  if (!match) {
    return (
      <section className="kb-card overflow-hidden rounded-2xl p-5">
        <div className="space-y-3">
          <div className="skeleton h-3.5 w-52 rounded" />
          <div className="flex items-center justify-between gap-4">
            <div className="skeleton h-14 w-44 rounded-lg" />
            <div className="skeleton h-10 w-28 rounded-lg" />
          </div>
          <div className="skeleton h-3 w-64 rounded" />
        </div>
      </section>
    );
  }

  const firstInnings = match.inningsScores?.find((s) => s.innings === 1);
  const battingTeam = match.battingTeam;
  const bowlingTeam = match.bowlingTeam;
  const maxOvers = match.maxOversPerInnings || 5;
  const projectedTotal = Math.round((Number(match.runRate) || 0) * maxOvers);

  const chasePct =
    match.innings === 2 && match.target
      ? Math.min(100, Math.round(((match.runs || 0) / match.target) * 100))
      : Math.min(100, Math.round(((match.legalBalls || 0) / (maxOvers * 6)) * 100));

  const team1Color = match.teams?.[0]?.code === 'IND' ? '#1D4ED8' : match.teams?.[0]?.color || '#1D4ED8';
  const team2Color = match.teams?.[1]?.code === 'AUS' ? '#D97706' : match.teams?.[1]?.color || '#D97706';

  const flashBannerStyle =
    flashEvent?.kind === 'wicket'
      ? 'bg-red-600 text-white'
      : flashEvent?.kind === 'six'
        ? 'bg-[#0B6B4F] text-white'
        : 'bg-blue-600 text-white';

  return (
    <section className="kb-card overflow-hidden rounded-2xl">
      {/* Subtle dual-team accent ribbon */}
      <div
        className="h-1 w-full"
        style={{
          background: `linear-gradient(90deg, ${team1Color} 0%, ${team1Color} 45%, ${team2Color} 55%, ${team2Color} 100%)`,
        }}
        aria-hidden="true"
      />

      <div className="px-4 pt-3.5 sm:px-6 sm:pt-4">
        {/* Match Meta Kicker */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-medium text-ink-muted">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
              {match.format || 'LIVE'}
            </span>
            <span className="inline-flex min-w-0 items-center gap-1 truncate">
              <MapPin className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{match.venue}</span>
            </span>
          </div>
          <span className="shrink-0 font-semibold uppercase tracking-wide tabular-nums">
            Inn {match.innings}/2 · #{match.cycleNumber || 1}
          </span>
        </div>

        {/* Main Scoreboard Row */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3" aria-live="polite" aria-atomic="true">
          {/* Active Batting Side */}
          <div className="flex items-center gap-3.5">
            <TeamCrest team={battingTeam} size="lg" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-ink">{battingTeam?.name}</span>
                {flashEvent && (
                  <span
                    className={`animate-pop-in rounded px-2 py-0.5 font-score text-xs font-extrabold uppercase tracking-wider ${flashBannerStyle}`}
                  >
                    {flashEvent.label}!
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-baseline gap-2.5">
                <span className="font-score text-[46px] font-extrabold leading-[0.95] tracking-tight text-ink tabular-nums sm:text-[56px]">
                  {match.runs}/{match.wickets}
                </span>
                <div className="flex flex-col leading-tight">
                  <span className="text-sm font-bold text-ink-secondary tabular-nums">
                    ({match.overs}/{maxOvers} ov)
                  </span>
                  <span className="text-[11px] font-semibold text-ink-muted tabular-nums">
                    CRR <span className="text-ink">{match.runRate}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Opposition Side */}
          <div className="flex items-center gap-3 rounded-xl bg-subtle px-3.5 py-2.5 sm:min-w-[180px] sm:justify-between">
            <div className="flex items-center gap-2.5">
              <TeamCrest team={bowlingTeam} size="sm" />
              <div className="leading-tight">
                <div className="text-xs font-bold text-ink">{bowlingTeam?.code}</div>
                <div className="text-[11px] text-ink-muted">
                  {match.innings === 2 && firstInnings ? '1st Innings' : 'Bowling'}
                </div>
              </div>
            </div>
            <div className="text-right leading-tight tabular-nums">
              {match.innings === 2 && firstInnings ? (
                <>
                  <div className="font-score text-2xl font-bold text-ink">
                    {firstInnings.runs}/{firstInnings.wickets}
                  </div>
                  <div className="text-[10px] font-medium text-ink-muted">
                    ({firstInnings.overs} ov)
                  </div>
                </>
              ) : (
                <div className="text-[11px] font-semibold text-ink-muted">Yet to bat</div>
              )}
            </div>
          </div>
        </div>

        {/* Situation / Chase Bar */}
        <div className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
            {match.resultText ? (
              <span className="text-brand dark:text-emerald-400">{match.resultText}</span>
            ) : match.innings === 2 && match.target !== null ? (
              <span className="text-amber-700 dark:text-amber-400">
                {battingTeam?.code} need{' '}
                <strong className="tabular-nums">{match.runsNeeded}</strong> run
                {match.runsNeeded === 1 ? '' : 's'} in{' '}
                <strong className="tabular-nums">{match.ballsRemaining}</strong> ball
                {match.ballsRemaining === 1 ? '' : 's'}
              </span>
            ) : (
              <span className="text-ink-secondary">{match.tossText}</span>
            )}

            <span className="text-[11px] font-semibold text-ink-muted tabular-nums">
              {match.innings === 2 && match.target !== null && match.status === 'live' ? (
                <>
                  Target <span className="text-ink">{match.target}</span> · RRR{' '}
                  <span className="text-ink">{match.requiredRunRate}</span>
                </>
              ) : match.legalBalls > 0 && match.status === 'live' ? (
                <>
                  Proj. <span className="text-ink">{projectedTotal}</span>
                </>
              ) : null}
            </span>
          </div>

          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                match.resultText
                  ? 'bg-brand'
                  : match.innings === 2
                    ? 'bg-amber-500'
                    : 'bg-brand'
              }`}
              style={{ width: `${chasePct}%` }}
            />
          </div>
        </div>

        {/* Compact Live Crease Table */}
        {(match.activeBatters?.length > 0 || match.activeBowler) && (
          <div className="mt-4 grid gap-3 border-t border-line py-3 md:grid-cols-[1.35fr_1fr] md:gap-6">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                    <th className="pb-1 font-semibold">Batter</th>
                    <th className="pb-1 text-right font-semibold">R</th>
                    <th className="pb-1 text-right font-semibold">B</th>
                    <th className="pb-1 text-right font-semibold">4s</th>
                    <th className="pb-1 text-right font-semibold">6s</th>
                    <th className="pb-1 text-right font-semibold">SR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {(match.activeBatters || []).map((bat) => (
                    <tr key={bat.name}>
                      <td className="py-1.5 pr-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              bat.onStrike ? 'bg-brand dark:bg-emerald-400' : 'bg-transparent'
                            }`}
                            aria-hidden="true"
                          />
                          <span className={bat.onStrike ? 'font-bold' : 'font-medium text-ink-secondary'}>
                            {bat.name}
                          </span>
                          {bat.onStrike && <span className="sr-only">on strike</span>}
                        </span>
                      </td>
                      <td className="py-1.5 pl-2 text-right font-bold text-ink tabular-nums">{bat.runs}</td>
                      <td className="py-1.5 pl-2 text-right text-ink-muted tabular-nums">{bat.balls}</td>
                      <td className="py-1.5 pl-2 text-right text-ink-secondary tabular-nums">{bat.fours}</td>
                      <td className="py-1.5 pl-2 text-right text-ink-secondary tabular-nums">{bat.sixes}</td>
                      <td className="py-1.5 pl-2 text-right text-ink-muted tabular-nums">{bat.strikeRate}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {match.activeBowler && (
              <div className="border-t border-line pt-2.5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                      <th className="pb-1 font-semibold">Bowler</th>
                      <th className="pb-1 text-right font-semibold">O</th>
                      <th className="pb-1 text-right font-semibold">R</th>
                      <th className="pb-1 text-right font-semibold">W</th>
                      <th className="pb-1 text-right font-semibold">Eco</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td className="py-1.5 pr-2 font-semibold text-ink">
                        {match.activeBowler.name}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-ink-secondary tabular-nums">
                        {match.activeBowler.overs}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-ink-secondary tabular-nums">
                        {match.activeBowler.runs}
                      </td>
                      <td className="py-1.5 pl-2 text-right font-bold text-ink tabular-nums">
                        {match.activeBowler.wickets}
                      </td>
                      <td className="py-1.5 pl-2 text-right text-ink-muted tabular-nums">
                        {match.activeBowler.economy}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Desktop Underline Navigation Tabs (Cricbuzz / FotMob style) */}
      <div
        role="tablist"
        aria-label="Match sections"
        className="hidden border-t border-line bg-subtle/60 px-4 md:flex md:gap-1 sm:px-6"
        onKeyDown={(e) => {
          const idx = tabs.findIndex((t) => t.id === activeTab);
          if (idx === -1) return;
          let nextIdx = -1;
          if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
          else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = tabs.length - 1;
          if (nextIdx !== -1) {
            e.preventDefault();
            onSelectTab(tabs[nextIdx].id);
            const buttons = e.currentTarget.querySelectorAll('[role="tab"]');
            buttons[nextIdx]?.focus();
          }
        }}
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tab-${tab.id}`}
              role="tab"
              type="button"
              tabIndex={active ? 0 : -1}
              aria-selected={active}
              aria-controls={`tabpanel-${tab.id}`}
              onClick={() => onSelectTab(tab.id)}
              className={`relative inline-flex items-center gap-1.5 px-4 py-3 text-xs font-bold tracking-wide transition ${
                active
                  ? 'text-brand dark:text-emerald-400'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.badge > 0 && (
                <span className="rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold leading-none text-white tabular-nums">
                  {tab.badge}
                </span>
              )}
              {active && (
                <span
                  className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-brand dark:bg-emerald-400"
                  aria-hidden="true"
                />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
