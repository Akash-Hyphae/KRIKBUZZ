import React, { useState } from 'react';
import { RefreshCw, Send } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import type {
  AnalystResponse,
  CricketAnalystBriefing,
  InningsSummaryAIResponse,
} from '../types.ts';

interface AnalystPanelProps {
  matchId: string;
}

type AiTab = 'ask' | 'analyst' | 'summary';
type FocusMode = 'situation' | 'batting' | 'bowling' | 'tactical';

const SUGGESTED_QUESTIONS = [
  'Who is the top scorer in this innings?',
  'Who has taken the most wickets so far?',
  'What is the current run rate and session score?',
  'Who will win the World Cup next year?',
];

const FOCUS_OPTIONS: Array<{ value: FocusMode; label: string }> = [
  { value: 'situation', label: 'Match situation' },
  { value: 'batting', label: 'Batting form' },
  { value: 'bowling', label: 'Bowling attack' },
  { value: 'tactical', label: 'Tactical trends' },
];

export const AnalystPanel: React.FC<AnalystPanelProps> = ({ matchId }) => {
  const [tab, setTab] = useState<AiTab>('ask');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ question: string; response: AnalystResponse }>>([]);

  const [focus, setFocus] = useState<FocusMode>('situation');
  const [briefing, setBriefing] = useState<CricketAnalystBriefing | null>(null);
  const [inningsNum, setInningsNum] = useState<1 | 2 | 3 | 4>(2);
  const [summary, setSummary] = useState<InningsSummaryAIResponse | null>(null);

  const submitQuestion = async (q: string) => {
    const cleaned = q.trim();
    if (!cleaned) return;
    setLoading(true);
    setError(null);
    try {
      const response = await apiRequest<AnalystResponse>(`/api/matches/${matchId}/ask`, {
        method: 'POST',
        body: JSON.stringify({ question: cleaned }),
      });
      setHistory((prev) => [{ question: cleaned, response }, ...prev]);
      setQuestion('');
    } catch (err) {
      setError((err as Error).message || 'Ask the Match request failed.');
    } finally {
      setLoading(false);
    }
  };

  const loadAnalystBriefing = async (nextFocus: FocusMode) => {
    setFocus(nextFocus);
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<CricketAnalystBriefing>(`/api/matches/${matchId}/analyst`, {
        method: 'POST',
        body: JSON.stringify({ focus: nextFocus }),
      });
      setBriefing(res);
    } catch (err) {
      setError((err as Error).message || 'Could not generate analyst briefing.');
    } finally {
      setLoading(false);
    }
  };

  const loadInningsSummary = async (inn: 1 | 2 | 3 | 4) => {
    setInningsNum(inn);
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<InningsSummaryAIResponse>(
        `/api/matches/${matchId}/innings/${inn}/summary`
      );
      setSummary(res);
    } catch (err) {
      setError((err as Error).message || 'Could not load innings summary.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <section
      aria-label="Grounded AI Cricket Intelligence"
      className="bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch"
    >
      <div className="lg:col-span-4 relative bg-[#F7F4EC] border-b lg:border-b-0 lg:border-r border-[#DDD6C7] p-6 flex flex-col justify-between gap-6">
        <div className="space-y-3">
          <p className="text-xs font-medium text-[#173F32]">
            AI interpretation · Verified DB aggregation
          </p>
          <h2 className="text-2xl font-semibold text-[#16241B]">Match Intelligence</h2>
          <p className="text-xs text-[#526056] leading-relaxed">
            Every numeric figure is aggregated directly from stored deliveries before Gemini composes text. Facts and tactical analysis are always separated, and unrecorded queries are refused.
          </p>

          <div className="pt-2 flex flex-col gap-1.5">
            {(
              [
                ['ask', 'Ask the Match'],
                ['analyst', 'AI Cricket Analyst'],
                ['summary', 'Innings Summary (3 Highlights)'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setTab(key);
                  setError(null);
                  if (key === 'analyst' && !briefing) void loadAnalystBriefing(focus);
                  if (key === 'summary' && !summary) void loadInningsSummary(inningsNum);
                }}
                className={`px-3 py-2 text-left text-xs font-medium border transition-colors cursor-pointer ${
                  tab === key
                    ? 'bg-[#173F32] text-[#F7F4EC] border-[#173F32]'
                    : 'bg-[#FFFFFF] text-[#16241B] border-[#DDD6C7] hover:bg-[#EFECE2]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative h-32 overflow-hidden border border-[#DDD6C7] bg-[#EFECE2]">
          <img
            src="/src/assets/images/scorebook_emblem_1797940302697.jpg"
            alt="Vintage linen-bound cricket scorebook and forest green fountain pen"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
      </div>

      <div className="lg:col-span-8 p-6 flex flex-col justify-between gap-5">
        {error && (
          <p role="alert" className="text-xs font-medium text-[#A52B32] bg-[#A52B32]/8 px-3 py-2.5">
            {error}
          </p>
        )}

        {tab === 'ask' && (
          <>
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    disabled={loading}
                    onClick={() => submitQuestion(q)}
                    className="px-3 py-1.5 text-xs text-[#16241B] bg-[#F7F4EC] border border-[#DDD6C7] hover:bg-[#EFECE2] transition-colors text-left cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="space-y-4 max-h-[320px] overflow-y-auto pr-1">
                {history.length === 0 ? (
                  <p className="text-xs text-[#526056] py-6">
                    Ask about top scorer, most wickets, current run rate, partnership, session score, fall of wickets, or test refusal with an external question.
                  </p>
                ) : (
                  history.map((item, idx) => (
                    <div key={idx} className="p-4 bg-[#F7F4EC] border border-[#DDD6C7] space-y-2.5">
                      <p className="text-xs font-semibold text-[#16241B]">Q: {item.question}</p>
                      <p className="text-sm text-[#16241B] leading-relaxed">{item.response.answer}</p>

                      {item.response.facts && item.response.facts.length > 0 && (
                        <div className="pt-2 border-t border-[#DDD6C7]/70 space-y-1">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#173F32]">
                            Verified match facts
                          </p>
                          <ul className="text-xs text-[#16241B] font-mono-tabular space-y-0.5">
                            {item.response.facts.map((f, i) => (
                              <li key={i}>• {f}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {item.response.analysis && (
                        <div className="pt-2 border-t border-[#DDD6C7]/70 space-y-0.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#B18A50]">
                            Analysis
                          </p>
                          <p className="text-xs text-[#526056] leading-relaxed">
                            {item.response.analysis}
                          </p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#526056] pt-1">
                        <span
                          className={
                            item.response.refused
                              ? 'text-[#A52B32] font-medium'
                              : 'text-[#173F32] font-medium'
                          }
                        >
                          {item.response.refused ? 'Unavailable in match DB' : 'Verified DB grounded'}
                        </span>
                        {item.response.citedSeqs.length > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">
                              Citations: {item.response.citedSeqs.map((s) => `#${s}`).join(', ')}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span>{item.response.model}</span>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                submitQuestion(question);
              }}
              className="flex items-center gap-2 pt-3 border-t border-[#EFECE2]"
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={320}
                placeholder="Ask a factual question about this match..."
                aria-label="Ask the Match"
                className="flex-1 h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
              />
              <button
                type="submit"
                disabled={loading || !question.trim()}
                className="h-11 px-4 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-55 text-[#F7F4EC] text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {loading ? 'Checking...' : 'Ask'}
              </button>
            </form>
          </>
        )}

        {tab === 'analyst' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {FOCUS_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    disabled={loading}
                    onClick={() => void loadAnalystBriefing(opt.value)}
                    className={`px-3 py-1.5 text-xs font-medium border cursor-pointer ${
                      focus === opt.value
                        ? 'bg-[#173F32] text-[#F7F4EC] border-[#173F32]'
                        : 'bg-[#F7F4EC] text-[#16241B] border-[#DDD6C7] hover:bg-[#EFECE2]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadAnalystBriefing(focus)}
                className="px-2.5 py-1.5 text-xs border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {briefing ? (
              <div className="p-5 bg-[#F7F4EC] border border-[#DDD6C7] space-y-4">
                <div>
                  <p className="text-[11px] font-medium text-[#B18A50]">
                    AI tactical briefing · Separate from official score
                  </p>
                  <h3 className="text-xl font-semibold text-[#16241B] mt-0.5">{briefing.headline}</h3>
                </div>

                <div className="space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#173F32]">
                    Verified facts from database
                  </p>
                  <ul className="text-xs font-mono-tabular text-[#16241B] space-y-1">
                    {briefing.verifiedFacts.map((f, i) => (
                      <li key={i}>• {f}</li>
                    ))}
                  </ul>
                </div>

                <div className="pt-3 border-t border-[#DDD6C7] space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#B18A50]">
                    Tactical interpretation
                  </p>
                  <p className="text-sm text-[#16241B] leading-relaxed">{briefing.tacticalAnalysis}</p>
                </div>

                <div className="pt-3 border-t border-[#DDD6C7] space-y-1">
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#526056]">
                    Observed trends
                  </p>
                  <ul className="text-xs text-[#526056] space-y-1">
                    {briefing.trends.map((t, i) => (
                      <li key={i}>• {t}</li>
                    ))}
                  </ul>
                </div>

                <p className="text-[11px] text-[#526056] pt-2 border-t border-[#DDD6C7]">
                  {briefing.disclaimer} · {briefing.model}
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#526056] py-8">
                {loading ? 'Preparing grounded analyst briefing...' : 'Choose a tactical focus above.'}
              </p>
            )}
          </div>
        )}

        {tab === 'summary' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {([1, 2, 3, 4] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    disabled={loading}
                    onClick={() => void loadInningsSummary(n)}
                    className={`px-3 py-1.5 text-xs font-mono-tabular border cursor-pointer ${
                      inningsNum === n
                        ? 'bg-[#173F32] text-[#F7F4EC] border-[#173F32]'
                        : 'bg-[#F7F4EC] text-[#16241B] border-[#DDD6C7] hover:bg-[#EFECE2]'
                    }`}
                  >
                    Inn {n}
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadInningsSummary(inningsNum)}
                className="px-2.5 py-1.5 text-xs border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {summary ? (
              <div className="space-y-3">
                <div className="flex items-baseline justify-between border-b border-[#DDD6C7] pb-2">
                  <h3 className="text-lg font-semibold text-[#16241B]">
                    {summary.battingTeam} — Innings {summary.innings}
                  </h3>
                  <span className="font-mono-tabular text-sm font-semibold text-[#173F32]">
                    {summary.score} ({summary.overs} ov)
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {summary.highlights.map((h, i) => (
                    <div key={i} className="p-4 bg-[#F7F5EF] border border-[#DCD6C8]">
                      <p className="text-xs font-semibold text-[#173F32]">
                        {i + 1}. {h.title}
                      </p>
                      <p className="text-xs text-[#56635B] mt-1 leading-relaxed">{h.detail}</p>
                      {h.citedSeqs.length > 0 && (
                        <p className="text-[11px] font-mono-tabular text-[#56635B] mt-1">
                          Cited deliveries: {h.citedSeqs.map((s) => `#${s}`).join(', ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                <p className="text-[11px] text-[#526056]">
                  Generated from persisted innings records · {summary.model}
                </p>
              </div>
            ) : (
              <p className="text-xs text-[#526056] py-8">
                {loading ? 'Summarizing stored innings records...' : 'Select an innings to generate 3 highlights.'}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
