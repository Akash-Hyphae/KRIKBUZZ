import React, { useCallback, useState } from 'react';
import {
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  Volume2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useOnlineStatus } from '../hooks/usePWA.ts';
import {
  VOICE_LANG_OPTIONS,
  useSpeechOutput,
  useVoiceAsk,
  type VoiceLang,
} from '../hooks/useVoiceAsk.ts';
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

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5];

export const AnalystPanel: React.FC<AnalystPanelProps> = ({ matchId }) => {
  const isOnline = useOnlineStatus();
  const [tab, setTab] = useState<AiTab>('ask');
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ question: string; response: AnalystResponse }>>([]);

  const [focus, setFocus] = useState<FocusMode>('situation');
  const [briefing, setBriefing] = useState<CricketAnalystBriefing | null>(null);
  const [inningsNum, setInningsNum] = useState<1 | 2 | 3 | 4>(2);
  const [summary, setSummary] = useState<InningsSummaryAIResponse | null>(null);

  const handleTranscript = useCallback((text: string) => {
    setQuestion(text.slice(0, 320));
  }, []);

  const voice = useVoiceAsk({ onTranscript: handleTranscript });
  const speech = useSpeechOutput();

  const submitQuestion = async (q: string) => {
    const cleaned = q.trim();
    if (!cleaned) return;
    if (!isOnline) {
      setError('You are offline. Ask the Match requires an active server connection.');
      return;
    }
    if (voice.state === 'listening') {
      voice.stopListening();
    }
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
    if (!isOnline) {
      setError('You are offline. AI Cricket Analyst requires an active connection.');
      return;
    }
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
    if (!isOnline) {
      setError('You are offline. Innings summary generation requires an active connection.');
      return;
    }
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

  const buildSpeakText = (resp: AnalystResponse): string => {
    const parts = [resp.answer];
    if (resp.facts && resp.facts.length > 0) {
      parts.push(`Verified facts: ${resp.facts.join('. ')}`);
    }
    if (resp.analysis) {
      parts.push(`Analysis: ${resp.analysis}`);
    }
    return parts.join(' ');
  };

  const voiceStatusText = loading
    ? 'Generating grounded answer...'
    : voice.state === 'listening'
      ? `Listening (${VOICE_LANG_OPTIONS.find((o) => o.value === voice.lang)?.label || voice.lang})... Speak your cricket question, then review or edit the transcript.`
      : voice.state === 'processing'
        ? 'Processing recognized speech. Review or edit your question before submitting.'
        : voice.state === 'denied' || voice.state === 'error'
          ? voice.errorMessage
          : !voice.supported
            ? 'Voice input is unavailable in this browser. Text Ask the Match remains fully available.'
            : null;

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
                  if (key === 'analyst' && !briefing && isOnline) void loadAnalystBriefing(focus);
                  if (key === 'summary' && !summary && isOnline) void loadInningsSummary(inningsNum);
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

          {/* Optional Speech Output Controls (Never auto-plays) */}
          {speech.supported && (
            <div className="pt-3 border-t border-[#DDD6C7] space-y-2">
              <p className="text-[11px] font-medium text-[#16241B] inline-flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[#173F32]" />
                Voice playback (opt-in only)
              </p>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[10px] text-[#526056] flex flex-col gap-1">
                  Speed
                  <select
                    aria-label="Speech playback speed"
                    value={speech.rate}
                    onChange={(e) => speech.setRate(Number(e.target.value))}
                    className="h-8 px-2 bg-[#FFFFFF] border border-[#DDD6C7] text-xs text-[#16241B]"
                  >
                    {SPEED_OPTIONS.map((s) => (
                      <option key={s} value={s}>
                        {s}x
                      </option>
                    ))}
                  </select>
                </label>
                {speech.voices.length > 0 && (
                  <label className="text-[10px] text-[#526056] flex flex-col gap-1">
                    Voice
                    <select
                      aria-label="Speech playback voice"
                      value={speech.selectedVoiceURI}
                      onChange={(e) => speech.setSelectedVoiceURI(e.target.value)}
                      className="h-8 px-2 bg-[#FFFFFF] border border-[#DDD6C7] text-xs text-[#16241B] truncate"
                    >
                      {speech.voices.map((v) => (
                        <option key={v.voiceURI} value={v.voiceURI}>
                          {v.name} ({v.lang})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
            </div>
          )}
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
        {!isOnline && (
          <p
            role="status"
            className="text-xs font-medium text-[#5D441B] bg-[#B18A50]/20 border border-[#B18A50]/40 px-3 py-2.5"
          >
            You are offline. Voice and text queries to Ask the Match resume when you reconnect.
          </p>
        )}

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
                    disabled={loading || !isOnline}
                    onClick={() => submitQuestion(q)}
                    className="px-3 py-1.5 text-xs text-[#16241B] bg-[#F7F4EC] border border-[#DDD6C7] hover:bg-[#EFECE2] disabled:opacity-50 transition-colors text-left cursor-pointer"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="space-y-4 max-h-[340px] overflow-y-auto pr-1">
                {history.length === 0 ? (
                  <p className="text-xs text-[#526056] py-6">
                    Ask by typing or using the microphone button (English or Hindi) about top scorer, most wickets, current run rate, partnership, session score, fall of wickets, or test refusal with an external question.
                  </p>
                ) : (
                  history.map((item, idx) => {
                    const utteranceId = `ask-${idx}`;
                    const isThisActive = speech.activeUtteranceId === utteranceId;
                    const textToSpeak = buildSpeakText(item.response);
                    return (
                      <div key={idx} className="p-4 bg-[#F7F4EC] border border-[#DDD6C7] space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-semibold text-[#16241B]">Q: {item.question}</p>
                          {speech.supported && (
                            <div
                              className="flex items-center gap-1 shrink-0"
                              role="group"
                              aria-label="Answer audio playback controls"
                            >
                              {!isThisActive || speech.playbackState === 'idle' ? (
                                <button
                                  type="button"
                                  onClick={() => speech.speak(textToSpeak, utteranceId, voice.lang)}
                                  aria-label="Listen to answer"
                                  className="h-7 px-2 border border-[#DDD6C7] bg-[#FFFFFF] hover:border-[#173F32] text-[11px] font-medium text-[#173F32] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Play className="w-3 h-3" />
                                  Listen
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={speech.togglePauseResume}
                                    aria-label={
                                      speech.playbackState === 'paused'
                                        ? 'Resume answer playback'
                                        : 'Pause answer playback'
                                    }
                                    className="h-7 px-2 border border-[#173F32] bg-[#173F32] text-[11px] font-medium text-[#F7F4EC] inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    {speech.playbackState === 'paused' ? (
                                      <Play className="w-3 h-3" />
                                    ) : (
                                      <Pause className="w-3 h-3" />
                                    )}
                                    {speech.playbackState === 'paused' ? 'Resume' : 'Pause'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={speech.stop}
                                    aria-label="Stop answer playback"
                                    className="h-7 px-2 border border-[#DDD6C7] bg-[#FFFFFF] hover:border-[#A52B32] text-[#A52B32] inline-flex items-center cursor-pointer"
                                  >
                                    <Square className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => speech.replay(textToSpeak, utteranceId, voice.lang)}
                                aria-label="Replay answer"
                                title="Replay answer"
                                className="h-7 px-1.5 border border-[#DDD6C7] bg-[#FFFFFF] hover:border-[#173F32] text-[#526056] hover:text-[#173F32] inline-flex items-center cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>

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
                    );
                  })
                )}
              </div>
            </div>

            <div className="pt-3 border-t border-[#EFECE2] space-y-2.5">
              {/* Voice Language & Live State Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2">
                  <label htmlFor="voice-lang-select" className="text-[#526056]">
                    Voice language:
                  </label>
                  <select
                    id="voice-lang-select"
                    aria-label="Voice recognition language"
                    value={voice.lang}
                    onChange={(e) => voice.setLang(e.target.value as VoiceLang)}
                    disabled={!voice.supported || voice.state === 'listening'}
                    className="h-7 px-2 bg-[#F7F4EC] border border-[#DDD6C7] text-[11px] text-[#16241B] disabled:opacity-50"
                  >
                    {VOICE_LANG_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <span className="text-[#526056]">
                  Speech is transcribed locally in-browser · Audio is never saved
                </span>
              </div>

              {voiceStatusText && (
                <p
                  role={voice.state === 'denied' || voice.state === 'error' ? 'alert' : 'status'}
                  aria-live="polite"
                  className={`text-xs px-3 py-2 border ${
                    voice.state === 'listening'
                      ? 'bg-[#A52B32]/10 border-[#A52B32]/40 text-[#A52B32] font-medium'
                      : voice.state === 'denied' || voice.state === 'error'
                        ? 'bg-[#A52B32]/8 border-[#A52B32]/30 text-[#A52B32]'
                        : 'bg-[#F7F4EC] border-[#DDD6C7] text-[#526056]'
                  }`}
                >
                  {voiceStatusText}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitQuestion(question);
                }}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
              >
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    maxLength={320}
                    placeholder="Type or speak a factual question about this match..."
                    aria-label="Ask the Match"
                    className="flex-1 h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm text-[#16241B] focus:outline-none focus:border-[#173F32]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      voice.state === 'listening' ? voice.stopListening() : voice.startListening()
                    }
                    disabled={!voice.supported || !isOnline || loading}
                    aria-pressed={voice.state === 'listening'}
                    aria-label={
                      !voice.supported
                        ? 'Voice input unsupported in this browser'
                        : voice.state === 'listening'
                          ? 'Stop listening'
                          : 'Ask with microphone'
                    }
                    title={
                      !voice.supported
                        ? 'Voice recognition is not supported in this browser'
                        : voice.state === 'listening'
                          ? 'Stop voice input'
                          : 'Speak your question'
                    }
                    className={`h-11 min-w-[44px] px-3 border flex items-center justify-center gap-1.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      voice.state === 'listening'
                        ? 'bg-[#A52B32] border-[#A52B32] text-[#FFFFFF] animate-pulse'
                        : 'bg-[#FFFFFF] border-[#DDD6C7] text-[#173F32] hover:bg-[#EFECE2]'
                    }`}
                  >
                    {voice.state === 'listening' ? (
                      <>
                        <MicOff className="w-4 h-4" />
                        <span className="hidden md:inline">Stop</span>
                      </>
                    ) : (
                      <Mic className="w-4 h-4" />
                    )}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={loading || !isOnline || !question.trim()}
                  className="h-11 px-4 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-55 text-[#F7F4EC] text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {loading ? 'Checking...' : 'Ask'}
                </button>
              </form>
            </div>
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
