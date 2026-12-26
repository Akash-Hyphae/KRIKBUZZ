import React, { useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest } from '../lib/api.ts';
import type {
  MatchDNA,
  MatchRecord,
  OverMomentumPoint,
  SessionRecord,
  WhatIfResult,
} from '../types.ts';

interface AnalyticsViewProps {
  match: MatchRecord;
  dna: MatchDNA;
  momentum: OverMomentumPoint[];
  sessions: SessionRecord[];
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  match,
  dna,
  momentum,
  sessions,
}) => {
  const [oversToSimulate, setOversToSimulate] = useState(15);
  const [tempo, setTempo] = useState<'defensive' | 'balanced' | 'aggressive'>('balanced');
  const [extraWickets, setExtraWickets] = useState(2);
  const [whatIf, setWhatIf] = useState<WhatIfResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  const runWhatIf = async (e: React.FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    setSimError(null);
    try {
      const res = await apiRequest<WhatIfResult>(`/api/matches/${match.id}/whatif`, {
        method: 'POST',
        body: JSON.stringify({ oversToSimulate, tempo, extraWickets }),
      });
      setWhatIf(res);
    } catch (err) {
      setSimError((err as Error).message || 'Could not run projection.');
    } finally {
      setSimLoading(false);
    }
  };

  return (
    <section className="space-y-8" aria-label="Match DNA and Analytics">
      {/* Match DNA Key Metrics Strip */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-[#526056]">Actual match record · Computed from persisted deliveries</p>
            <h2 className="text-2xl sm:text-3xl font-semibold text-[#16241B] mt-0.5">Match DNA</h2>
          </div>
          <p className="text-xs text-[#526056]">
            {dna.phaseRunRates.reduce((s, p) => s + p.balls, 0)} legal balls analyzed
          </p>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DDD6C7] divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE2]">
          <div className="p-5">
            <p className="text-xs text-[#526056]">Batting control</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#1B4332] mt-1">
              {dna.controlPct}%
            </p>
            <p className="text-[11px] text-[#526056] mt-1">Clean contact deliveries</p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#526056]">Boundary share</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#A9843B] mt-1">
              {dna.boundaryPct}%
            </p>
            <p className="text-[11px] text-[#526056] mt-1">Runs from 4s and 6s</p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#526056]">Dot-ball pressure</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#9E2A2B] mt-1">
              {dna.dotBallPct}%
            </p>
            <p className="text-[11px] text-[#526056] mt-1">Scoreless legal balls</p>
          </div>
          <div className="p-5">
            <p className="text-xs text-[#526056]">Strike rotation</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#16241B] mt-1">
              {dna.strikeRotationPct}%
            </p>
            <p className="text-[11px] text-[#526056] mt-1">1s, 2s &amp; 3s ratio</p>
          </div>
        </div>
      </div>

      {/* Momentum Engine & Win Probability */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4">
          <div>
            <h3 className="text-xl font-semibold text-[#16241B]">Match Momentum Engine</h3>
            <p className="text-xs text-[#526056] mt-0.5">
              Positive values favour the batting side; negative swings reflect bowling pressure and wickets
            </p>
          </div>
          <div className="h-[260px] w-full">
            {momentum.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#526056]">
                Momentum curve renders once deliveries are recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={momentum} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EFECE2" />
                  <XAxis dataKey="overNumber" tick={{ fontSize: 11, fill: '#526056' }} />
                  <YAxis domain={[-100, 100]} tick={{ fontSize: 11, fill: '#526056' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #DDD6C7',
                      fontSize: '12px',
                    }}
                  />
                  <ReferenceLine y={0} stroke="#A9843B" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="momentumScore"
                    name="Momentum"
                    stroke="#1B4332"
                    fill="#1B4332"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4">
          <div>
            <h3 className="text-xl font-semibold text-[#16241B]">Shot Zone Output</h3>
            <p className="text-xs text-[#526056] mt-0.5">Runs scored by wagon-wheel region</p>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={dna.shotDistribution}
                layout="vertical"
                margin={{ top: 4, right: 18, left: 16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EFECE2" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#526056' }} />
                <YAxis
                  dataKey="label"
                  type="category"
                  width={84}
                  tick={{ fontSize: 11, fill: '#16241B' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #DDD6C7',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="runs" name="Runs">
                  {dna.shotDistribution.map((entry) => (
                    <Cell
                      key={entry.zone}
                      fill={entry.runs >= 10 ? '#1B4332' : entry.runs >= 4 ? '#A9843B' : '#9EB3A7'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bowling Length Breakdown & Test Match Session Tracker */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4">
          <div>
            <h3 className="text-xl font-semibold text-[#16241B]">Bowling Length DNA</h3>
            <p className="text-xs text-[#526056] mt-0.5">Deliveries, runs conceded, and wickets by length</p>
          </div>
          <div className="divide-y divide-[#EFECE2]">
            {dna.lengthDistribution.map((row) => (
              <div key={row.length} className="py-3 flex items-center justify-between text-sm">
                <span className="capitalize font-medium text-[#16241B] w-20">{row.length}</span>
                <div className="flex-1 mx-4 h-2 bg-[#EFECE2]">
                  <div
                    style={{
                      width: `${Math.min(100, Math.round((row.balls / Math.max(1, ...dna.lengthDistribution.map((l) => l.balls))) * 100))}%`,
                    }}
                    className={`h-full ${row.wickets > 0 ? 'bg-[#9E2A2B]' : 'bg-[#1B4332]'}`}
                  />
                </div>
                <span className="font-mono-tabular text-xs text-[#526056] shrink-0">
                  {row.balls}b · {row.runs}r · {row.wickets}w
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4">
          <div>
            <h3 className="text-xl font-semibold text-[#16241B]">Test Match Session Tracker</h3>
            <p className="text-xs text-[#526056] mt-0.5">Morning, Afternoon, and Evening session momentum ledger</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[#DDD6C7] text-xs text-[#526056]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Session</th>
                  <th className="py-2.5 px-3 font-medium text-right">Runs</th>
                  <th className="py-2.5 px-3 font-medium text-right">Wkts</th>
                  <th className="py-2.5 px-3 font-medium text-right">Overs</th>
                  <th className="py-2.5 px-3 font-medium text-right">RR</th>
                  <th className="py-2.5 pl-3 font-medium">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE2]">
                {sessions.map((s) => (
                  <tr key={`${s.day}-${s.session}`}>
                    <td className="py-2.5 pr-4 font-medium text-[#16241B] whitespace-nowrap">
                      Day {s.day} · {s.session}
                      {s.status === 'active' && (
                        <span className="text-xs font-normal text-[#1B4332] ml-2">(Current)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.runs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#9E2A2B]">{s.wickets}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#526056]">{s.overs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#526056]">{s.runRate.toFixed(2)}</td>
                    <td className="py-2.5 pl-3 text-xs text-[#526056] whitespace-nowrap">{s.dominantTeam}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Isolated What If Simulator */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-6 sm:p-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-[#DDD6C7]">
          <div>
            <p className="text-xs font-medium text-[#A9843B]">
              Hypothetical simulation · Separate from actual match record
            </p>
            <h3 className="text-2xl font-semibold text-[#16241B] mt-1">What If Scenario Simulator</h3>
          </div>
        </div>

        <form onSubmit={runWhatIf} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label htmlFor="wi-overs" className="block text-xs font-medium text-[#16241B] mb-1.5">
              Next overs ({oversToSimulate})
            </label>
            <input
              id="wi-overs"
              type="range"
              min={5}
              max={60}
              step={5}
              value={oversToSimulate}
              onChange={(e) => setOversToSimulate(Number(e.target.value))}
              className="w-full accent-[#1B4332]"
            />
          </div>
          <div>
            <label htmlFor="wi-tempo" className="block text-xs font-medium text-[#16241B] mb-1.5">
              Batting approach
            </label>
            <select
              id="wi-tempo"
              value={tempo}
              onChange={(e) => setTempo(e.target.value as 'defensive' | 'balanced' | 'aggressive')}
              className="w-full h-11 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm"
            >
              <option value="defensive">Defensive (attrition)</option>
              <option value="balanced">Balanced Test tempo</option>
              <option value="aggressive">Aggressive counter-attack</option>
            </select>
          </div>
          <div>
            <label htmlFor="wi-wkts" className="block text-xs font-medium text-[#16241B] mb-1.5">
              Wickets lost ({extraWickets})
            </label>
            <input
              id="wi-wkts"
              type="range"
              min={0}
              max={8}
              value={extraWickets}
              onChange={(e) => setExtraWickets(Number(e.target.value))}
              className="w-full accent-[#9E2A2B]"
            />
          </div>
          <button
            type="submit"
            disabled={simLoading}
            className="h-11 px-5 bg-[#1B4332] hover:bg-[#0F291E] disabled:opacity-60 text-[#F7F4EC] text-xs font-medium cursor-pointer"
          >
            {simLoading ? 'Calculating...' : 'Run Projection'}
          </button>
        </form>

        {simError && <p className="text-xs text-[#9E2A2B]">{simError}</p>}

        {whatIf && (
          <div className="p-5 bg-[#F7F4EC] border border-[#DDD6C7] grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <p className="text-xs text-[#526056]">Projected score</p>
              <p className="font-mono-tabular text-3xl font-semibold text-[#16241B] mt-1">
                {whatIf.projected.runs}/{whatIf.projected.wickets}
              </p>
              <p className="text-xs text-[#526056] font-mono-tabular mt-1">
                +{whatIf.projected.addedRuns} runs · {whatIf.projected.overs} ov · RR {whatIf.projected.runRate}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#526056]">Projected batting win chance</p>
              <p className="font-mono-tabular text-3xl font-semibold text-[#1B4332] mt-1">
                {whatIf.projected.winProbBatting}%
              </p>
              <div className="w-full h-2 bg-[#DDD6C7] mt-2">
                <div
                  style={{ width: `${whatIf.projected.winProbBatting}%` }}
                  className="h-full bg-[#1B4332]"
                />
              </div>
            </div>
            <div className="flex flex-col justify-center">
              <p className="text-sm font-medium text-[#16241B]">{whatIf.projected.scenarioOutcome}</p>
              <p className="text-[11px] text-[#526056] mt-1">{whatIf.disclaimer}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
