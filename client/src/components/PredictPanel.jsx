import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, Lock, Target, XCircle } from 'lucide-react';
import { api } from '../lib/api.js';

const BUCKETS = [
  { id: '0-5', title: '0–5', subtitle: 'Tight over / wicket' },
  { id: '6-10', title: '6–10', subtitle: 'Steady scoring' },
  { id: '11+', title: '11+', subtitle: 'Big boundary over' },
];

export function PredictPanel({
  match,
  user,
  token,
  myPredictions,
  onOpenAuth,
  onPredictionCreated,
}) {
  const maxOvers = match?.maxOversPerInnings || 5;
  const currentInnings = match?.innings || 1;
  const currentActiveOver = match?.currentActiveOver || 0;
  const overBallCounts = match?.overBallCounts || {};

  const [selectedInnings, setSelectedInnings] = useState(currentInnings);
  const [selectedOver, setSelectedOver] = useState(null);
  const [selectedBucket, setSelectedBucket] = useState('6-10');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState(null);

  // Follow the match into Innings 2 automatically when Innings 1 wraps up
  useEffect(() => {
    setSelectedInnings((prev) => (prev < currentInnings ? currentInnings : prev));
  }, [currentInnings]);

  const getOverState = useMemo(() => {
    return (inn, ov) => {
      const existing = myPredictions.find((p) => p.innings === inn && p.over === ov);
      if (match?.status === 'completed') return { state: 'closed', existing };
      if (inn < currentInnings) return { state: 'done', existing };
      if (inn === currentInnings) {
        const ballsBowled = Number(overBallCounts[String(ov)] || 0);
        if (ov <= currentActiveOver || ballsBowled > 0) {
          return { state: ov === currentActiveOver ? 'live' : 'locked', existing };
        }
      }
      if (existing) return { state: 'picked', existing };
      return { state: 'open', existing: null };
    };
  }, [myPredictions, match?.status, currentInnings, currentActiveOver, overBallCounts]);

  const firstOpenOver = useMemo(() => {
    for (let ov = 1; ov <= maxOvers; ov += 1) {
      if (getOverState(selectedInnings, ov).state === 'open') return ov;
    }
    return null;
  }, [maxOvers, selectedInnings, getOverState]);

  const effectiveOver =
    selectedOver && getOverState(selectedInnings, selectedOver).state === 'open'
      ? selectedOver
      : firstOpenOver;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!user || !token) {
      onOpenAuth();
      return;
    }
    if (!effectiveOver) {
      setFeedback({ type: 'error', text: 'All overs in this innings are currently locked.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const data = await api.submitPrediction(
        match.matchId,
        { innings: selectedInnings, over: effectiveOver, bucket: selectedBucket },
        token
      );
      onPredictionCreated(data.prediction);
      setFeedback({
        type: 'success',
        text: `Locked "${selectedBucket}" for Innings ${selectedInnings}, Over ${effectiveOver}.`,
      });
      setSelectedOver(null);
    } catch (err) {
      setFeedback({ type: 'error', text: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-4">
      <section className="kb-card overflow-hidden rounded-2xl">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-subtle/60 px-4 py-3 sm:px-5">
          <div>
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-brand dark:text-emerald-400">
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Next-Over Challenge</span>
            </div>
            <h2 className="mt-0.5 text-sm font-bold text-ink">
              Predict runs in an upcoming over
            </h2>
          </div>

          <div className="flex items-center gap-1.5 text-[11px] font-semibold">
            <span className="rounded-md bg-brand-soft px-2 py-0.5 text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
              +10 exact
            </span>
            <span className="rounded-md bg-amber-100 px-2 py-0.5 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              +3 adj
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          {/* Innings Segmented Toggle */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-subtle p-1">
            {[1, 2].map((inn) => {
              const active = selectedInnings === inn;
              return (
                <button
                  key={inn}
                  type="button"
                  onClick={() => {
                    setSelectedInnings(inn);
                    setSelectedOver(null);
                    setFeedback(null);
                  }}
                  className={`rounded-lg py-2 text-xs font-bold transition ${
                    active
                      ? 'bg-surface text-ink shadow-sm'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Innings {inn}{' '}
                  <span className="font-medium text-ink-muted">
                    {inn < currentInnings ? '· Done' : inn === currentInnings ? '· Live' : '· Next'}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Over Selector */}
          <div className="mt-4">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-ink-muted">
              Choose an Open Over
            </div>
            <div className="grid grid-cols-5 gap-2">
              {Array.from({ length: maxOvers }, (_, idx) => idx + 1).map((ov) => {
                const info = getOverState(selectedInnings, ov);
                const isSelected = effectiveOver === ov && info.state === 'open';
                const disabled = info.state !== 'open';

                let badge = 'OPEN';
                let cls = 'border-line bg-surface text-ink hover:border-brand';
                if (info.state === 'picked') {
                  badge = info.existing.bucket;
                  cls = 'border-brand/40 bg-brand-soft text-brand dark:bg-emerald-950/60 dark:text-emerald-300';
                } else if (info.state === 'live') {
                  badge = 'LIVE';
                  cls = 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/40 dark:text-amber-300';
                } else if (info.state === 'locked' || info.state === 'done' || info.state === 'closed') {
                  badge = info.existing?.status === 'scored' ? `+${info.existing.points}` : 'LOCKED';
                  cls = 'border-line bg-subtle text-ink-muted opacity-75';
                }
                if (isSelected) {
                  cls = 'border-brand bg-brand text-white shadow-sm';
                }

                return (
                  <button
                    key={ov}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setSelectedOver(ov);
                      setFeedback(null);
                    }}
                    className={`flex flex-col items-center justify-center rounded-xl border px-1 py-2.5 text-center transition disabled:cursor-not-allowed ${cls}`}
                  >
                    <span className="font-score text-base font-bold leading-none tabular-nums">
                      Ov {ov}
                    </span>
                    <span className="mt-1 inline-flex items-center gap-0.5 text-[9px] font-bold uppercase tracking-wide">
                      {(info.state === 'locked' || info.state === 'done' || info.state === 'closed') &&
                        !info.existing?.status && <Lock className="h-2.5 w-2.5" aria-hidden="true" />}
                      {badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bucket Cards */}
          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              {BUCKETS.map((b) => {
                const active = selectedBucket === b.id;
                return (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setSelectedBucket(b.id)}
                    className={`rounded-xl border px-2.5 py-3.5 text-center transition ${
                      active
                        ? 'border-brand bg-brand-soft text-brand ring-1 ring-brand dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-500'
                        : 'border-line bg-surface text-ink hover:border-ink-muted/50'
                    }`}
                  >
                    <div className="font-score text-2xl font-extrabold leading-none tabular-nums">
                      {b.title}
                    </div>
                    <div className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
                      runs
                    </div>
                    <div className="mt-1 hidden text-[10px] text-ink-secondary sm:block">
                      {b.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {feedback && (
              <div
                role="status"
                className={`rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                  feedback.type === 'success'
                    ? 'border-emerald-300 bg-brand-soft text-brand dark:border-emerald-500/40 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : 'border-red-300 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (user && !effectiveOver)}
              className="w-full rounded-xl bg-brand py-3 text-sm font-bold text-white shadow-sm transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
            >
              {!user
                ? 'Sign in to Lock Prediction'
                : submitting
                  ? 'Locking pick…'
                  : effectiveOver
                    ? `Lock "${selectedBucket}" for Inn ${selectedInnings}, Over ${effectiveOver}`
                    : 'No Open Overs in This Innings'}
            </button>
          </form>
        </div>
      </section>

      {/* Pick History */}
      <section className="kb-card overflow-hidden rounded-2xl">
        <div className="border-b border-line bg-subtle/60 px-4 py-2.5 sm:px-5">
          <h3 className="text-xs font-bold uppercase tracking-widest text-ink-secondary">
            Your Picks · Cycle #{match?.cycleNumber || 1}
          </h3>
        </div>
        {!user ? (
          <p className="px-4 py-6 text-center text-xs text-ink-muted">
            Sign in to submit predictions and track live points.
          </p>
        ) : myPredictions.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-ink-muted">
            No predictions yet this cycle. Pick an open over above!
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {myPredictions.map((p) => {
              const isScored = p.status === 'scored';
              const icon = !isScored ? (
                <Clock className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
              ) : p.points === 10 ? (
                <CheckCircle2 className="h-4 w-4 text-brand dark:text-emerald-400" aria-hidden="true" />
              ) : p.points === 3 ? (
                <Target className="h-4 w-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-ink-muted" aria-hidden="true" />
              );

              return (
                <li
                  key={p._id || p.id || `${p.innings}-${p.over}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs sm:px-5"
                >
                  <div className="flex items-center gap-3">
                    {icon}
                    <div>
                      <div className="font-bold text-ink tabular-nums">
                        Inn {p.innings} · Over {p.over}{' '}
                        <span className="font-medium text-ink-muted">—</span>{' '}
                        <span className="text-brand dark:text-emerald-400">{p.bucket}</span>
                      </div>
                      <div className="text-[11px] text-ink-muted">
                        {isScored
                          ? `Actual: ${p.actualRuns} runs (${p.actualBucket}) · ${p.hitType}`
                          : 'Scores automatically after over ends'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tabular-nums ${
                      !isScored
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : p.points === 10
                          ? 'bg-brand text-white'
                          : p.points === 3
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            : 'bg-subtle text-ink-muted'
                    }`}
                  >
                    {isScored ? `+${p.points}` : 'PENDING'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
