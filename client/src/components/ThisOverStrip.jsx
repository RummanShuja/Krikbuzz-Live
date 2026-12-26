import React from 'react';

// Classic broadcast cricket ball color language:
// 0 = neutral, 1-3 = clean ink/white, 4 = royal blue, 6 = forest green, W = crimson, Wd/Nb = soft amber
export function getBallBadgeClass(label) {
  if (!label) return 'bg-subtle text-ink-muted border border-line';
  if (label.includes('W')) {
    return 'bg-[#DC2626] text-white border border-[#DC2626]';
  }
  if (label === '6') {
    return 'bg-[#0B6B4F] text-white border border-[#0B6B4F]';
  }
  if (label === '4') {
    return 'bg-[#1D4ED8] text-white border border-[#1D4ED8]';
  }
  if (label.includes('Wd') || label.includes('Nb')) {
    return 'bg-amber-100 text-amber-900 border border-amber-300 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40';
  }
  if (label === '0') {
    return 'bg-subtle text-ink-muted border border-line';
  }
  return 'bg-surface text-ink border border-line font-bold';
}

function estimateOverRuns(labels) {
  let total = 0;
  for (const label of labels) {
    if (!label || label === '0' || label === 'W') continue;
    if (label.startsWith('W+')) {
      const m = label.match(/\d+/);
      if (m) total += Number(m[0]);
      continue;
    }
    if (label.includes('Wd') || label.includes('Nb')) {
      const m = label.match(/\d+/);
      total += m ? Number(m[0]) + (label.includes('+Nb') ? 1 : 0) : 1;
      continue;
    }
    if (label.endsWith('B') || label.endsWith('Lb')) {
      const m = label.match(/\d+/);
      if (m) total += Number(m[0]);
      continue;
    }
    const n = Number(label);
    if (Number.isFinite(n)) total += n;
  }
  return total;
}

export function ThisOverStrip({ thisOver = [], overNumber = 1, lastSeq = 0 }) {
  const overRuns = estimateOverRuns(thisOver);

  return (
    <section
      aria-label="This over deliveries"
      className="kb-card flex items-center justify-between gap-3 rounded-2xl px-4 py-2.5"
    >
      <div className="flex min-w-0 items-center gap-3">
        <div className="shrink-0 border-r border-line pr-3">
          <div className="text-[10px] font-bold uppercase tracking-widest text-ink-muted">
            Over {overNumber}
          </div>
          <div className="font-score text-base font-bold leading-none text-ink tabular-nums">
            {overRuns} run{overRuns === 1 ? '' : 's'}
          </div>
        </div>

        <div
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-0.5"
          aria-live="polite"
        >
          {thisOver.length === 0 ? (
            <span className="text-xs font-medium text-ink-muted">Waiting for first delivery…</span>
          ) : (
            thisOver.map((label, idx) => (
              <span
                key={`${overNumber}-${idx}-${label}-${idx === thisOver.length - 1 ? lastSeq : 'p'}`}
                className={`animate-pop-in inline-flex h-8 min-w-[32px] shrink-0 items-center justify-center rounded-full px-2 text-xs font-extrabold tabular-nums ${getBallBadgeClass(label)}`}
              >
                {label}
              </span>
            ))
          )}
        </div>
      </div>

      <span className="hidden shrink-0 text-[11px] font-semibold text-ink-muted tabular-nums sm:inline">
        #{lastSeq}
      </span>
    </section>
  );
}
