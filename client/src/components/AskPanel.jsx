import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, Sparkles } from 'lucide-react';
import { api } from '../lib/api.js';

const SUGGESTIONS = [
  "What's the current score and run rate?",
  'Who is the top scorer so far?',
  'Who is the best bowler?',
  'Show the last 12 balls',
  'What is the fall of wickets?',
  "What's the weather forecast?",
];

export function AskPanel({ matchId }) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const [speechSupported, setSpeechSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [interimTranscript, setInterimTranscript] = useState('');
  const recognitionRef = useRef(null);
  const endRef = useRef(null);

  useEffect(() => {
    const SpeechRec =
      typeof window !== 'undefined' &&
      (window.SpeechRecognition || window.webkitSpeechRecognition);
    setSpeechSupported(Boolean(SpeechRec));
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore teardown errors
      }
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [history.length, asking]);

  const submitQuestion = useCallback(
    async (rawQuestion) => {
      const q = String(rawQuestion || '').trim();
      if (!q || asking) return;

      setAsking(true);
      setError('');
      setQuestion('');
      const entryId = `${Date.now()}-${Math.random()}`;
      setHistory((prev) => [...prev, { id: entryId, question: q, answer: null, source: null }]);

      try {
        const res = await api.askMatch(matchId, q);
        setHistory((prev) =>
          prev.map((item) =>
            item.id === entryId
              ? { ...item, answer: res.answer, source: res.source || 'stats-engine' }
              : item
          )
        );
      } catch (err) {
        setHistory((prev) => prev.filter((item) => item.id !== entryId));
        setError(err.message || 'Failed to query match stats.');
      } finally {
        setAsking(false);
      }
    },
    [matchId, asking]
  );

  const toggleListening = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      setError('Voice input is not supported in this browser. Try Chrome, Edge, or Safari.');
      return;
    }

    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      setInterimTranscript('');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = 'en-US';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsListening(true);
        setError('');
        setInterimTranscript('');
      };

      recognition.onresult = (event) => {
        let interim = '';
        let finalText = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const piece = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalText += piece;
          else interim += piece;
        }
        setInterimTranscript(interim);
        if (finalText.trim()) {
          setInterimTranscript('');
          setQuestion(finalText.trim());
          recognition.stop();
          void submitQuestion(finalText.trim());
        }
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        setInterimTranscript('');
        if (event.error === 'not-allowed') {
          setError('Microphone permission denied. Allow mic access to use voice search.');
        } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
          setError(`Voice capture error: ${event.error}`);
        }
      };

      recognition.onend = () => setIsListening(false);

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      setIsListening(false);
      setError(err.message || 'Unable to start voice recognition.');
    }
  };

  return (
    <section className="kb-card flex h-[540px] max-h-[calc(100dvh-260px)] min-h-[380px] flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center justify-between border-b border-line bg-subtle/60 px-4 py-3">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
          <h2 className="text-sm font-bold text-ink">Ask the Match</h2>
        </div>
        <span className="rounded-md bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand dark:bg-emerald-950/70 dark:text-emerald-300">
          DB-Grounded
        </span>
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
        {history.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 py-2 text-center">
            <div className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              <Sparkles className="h-6 w-6" aria-hidden="true" />
            </div>
            <div className="max-w-sm">
              <h3 className="text-sm font-bold text-ink">Ask anything from the live scorecard</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">
                Every number comes straight from MongoDB match records — team totals, batters,
                bowlers, fall of wickets, overs, and the last 12 balls.
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => submitQuestion(chip)}
                  className="rounded-full border border-line bg-subtle px-3 py-1.5 text-xs font-medium text-ink-secondary transition hover:border-brand hover:bg-brand-soft hover:text-brand dark:hover:text-emerald-300"
                >
                  {chip}
                </button>
              ))}
            </div>
            {!speechSupported && (
              <p className="text-[11px] text-ink-muted">
                Voice input is unavailable in this browser — type your question below.
              </p>
            )}
          </div>
        ) : (
          <>
            {history.map((item) => (
              <div key={item.id} className="space-y-2">
                <div className="flex justify-end">
                  <div className="max-w-[84%] rounded-2xl rounded-tr-sm bg-brand px-3.5 py-2 text-[13px] font-medium text-white">
                    {item.question}
                  </div>
                </div>
                <div className="flex justify-start">
                  <div className="max-w-[90%] rounded-2xl rounded-tl-sm border border-line bg-subtle px-3.5 py-2.5 text-[13px] leading-relaxed text-ink">
                    {item.answer ? (
                      <>
                        <p>{item.answer}</p>
                        <span className="mt-1.5 inline-block rounded bg-surface px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-ink-muted ring-1 ring-line">
                          {item.source === 'gemini' ? 'Gemini AI' : 'Match Stats Engine'}
                        </span>
                      </>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
                        <Sparkles className="h-3.5 w-3.5 animate-pulse text-brand" aria-hidden="true" />
                        Checking live scorecard…
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
            <div className="flex flex-wrap gap-1.5 pt-1">
              {SUGGESTIONS.slice(0, 3).map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={asking}
                  onClick={() => submitQuestion(chip)}
                  className="rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted transition hover:border-brand hover:text-brand disabled:opacity-50"
                >
                  {chip}
                </button>
              ))}
            </div>
          </>
        )}
        <div ref={endRef} />
      </div>

      <div className="border-t border-line bg-subtle/40 p-3">
        {isListening && (
          <div
            role="status"
            aria-live="polite"
            className="mb-2.5 flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-500/40 dark:bg-red-950/50 dark:text-red-300"
          >
            <span className="flex h-4 items-center gap-0.5" aria-hidden="true">
              <span className="h-3 w-1 origin-center animate-eq-1 rounded-full bg-red-600" />
              <span className="h-4 w-1 origin-center animate-eq-2 rounded-full bg-red-600" />
              <span className="h-3 w-1 origin-center animate-eq-3 rounded-full bg-red-600" />
            </span>
            <span className="truncate">
              {interimTranscript ? `"${interimTranscript}"` : 'Listening… speak your match question'}
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mb-2.5 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800 dark:border-amber-500/40 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError('')}
              aria-label="Dismiss error"
              className="opacity-70 hover:opacity-100"
            >
              ×
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(question);
          }}
          className="flex items-center gap-2"
        >
          <button
            type="button"
            onClick={toggleListening}
            aria-label={isListening ? 'Stop voice listening' : 'Ask with your voice'}
            title={
              speechSupported
                ? isListening
                  ? 'Stop listening'
                  : 'Voice Ask the Match'
                : 'Voice input unsupported in this browser'
            }
            className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
              isListening
                ? 'border-red-600 bg-red-600 text-white shadow-sm'
                : speechSupported
                  ? 'border-line bg-surface text-ink hover:border-brand hover:text-brand'
                  : 'border-line bg-subtle text-ink-muted/60'
            }`}
          >
            {isListening ? (
              <MicOff className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Mic className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={400}
            placeholder="Ask about score, batters, bowlers, overs…"
            aria-label="Question about the match"
            className="h-10 flex-1 rounded-xl border border-line bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none"
          />

          <button
            type="submit"
            disabled={asking || !question.trim()}
            aria-label="Submit question"
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-brand px-4 text-white transition hover:bg-brand-dark disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </form>
      </div>
    </section>
  );
}
