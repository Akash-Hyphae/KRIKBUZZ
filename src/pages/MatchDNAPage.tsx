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
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import type { WhatIfResult } from '../types.ts';

export const MatchDNAPage: React.FC = () => {
  const { snapshot } = useMatchStore();
  const [oversToSimulate, setOversToSimulate] = useState(15);
  const [tempo, setTempo] = useState<'defensive' | 'balanced' | 'aggressive'>('balanced');
  const [extraWickets, setExtraWickets] = useState(2);
  const [whatIf, setWhatIf] = useState<WhatIfResult | null>(null);
  const [simLoading, setSimLoading] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);

  if (!snapshot) {
    return (
      <EmptyState
        title="Match DNA unavailable"
        description="Connect to a match feed to inspect phase analytics and momentum curves."
      />
    );
  }

  const { match, dna, momentum, sessions } = snapshot;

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
      setSimError((err as Error).message || 'Projection failed.');
    } finally {
      setSimLoading(false);
    }
  };

  const maxLengthBalls = Math.max(1, ...dna.lengthDistribution.map((l) => l.balls));

  return (
    <div className="space-y-8">
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs text-[#56635B]">
              Actual match record · Computed directly from persisted deliveries
            </p>
            <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">Match DNA Analytics</h1>
          </div>
          <span className="text-xs font-mono-tabular text-[#56635B]">
            {dna.phaseRunRates.reduce((s, p) => s + p.balls, 0)} legal balls analyzed
          </span>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DCD6C8] divide-y lg:divide-y-0 lg:divide-x divide-[#EEEAE0]">
          <div className="p-6">
            <p className="text-xs text-[#56635B]">Batting control</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#173F32] mt-1">
              {dna.controlPct}%
            </p>
            <p className="text-[11px] text-[#56635B] mt-1">Clean contact deliveries</p>
          </div>
          <div className="p-6">
            <p className="text-xs text-[#56635B]">Boundary share</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#B18A50] mt-1">
              {dna.boundaryPct}%
            </p>
            <p className="text-[11px] text-[#56635B] mt-1">Runs from 4s and 6s</p>
          </div>
          <div className="p-6">
            <p className="text-xs text-[#56635B]">Dot-ball pressure</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#A52B32] mt-1">
              {dna.dotBallPct}%
            </p>
            <p className="text-[11px] text-[#56635B] mt-1">Scoreless legal balls</p>
          </div>
          <div className="p-6">
            <p className="text-xs text-[#56635B]">Strike rotation</p>
            <p className="font-mono-tabular text-3xl font-semibold text-[#16211C] mt-1">
              {dna.strikeRotationPct}%
            </p>
            <p className="text-[11px] text-[#56635B] mt-1">1s, 2s &amp; 3s ratio</p>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-[#16211C]">Momentum Swing Curve</h2>
            <p className="text-xs text-[#56635B] mt-0.5">
              Positive values favour batting; negative swings indicate bowling pressure and wickets
            </p>
          </div>
          <div className="h-[260px] w-full">
            {momentum.length === 0 ? (
              <div className="h-full flex items-center justify-center text-xs text-[#56635B]">
                Momentum renders once deliveries are recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={momentum} margin={{ top: 10, right: 12, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" />
                  <XAxis dataKey="overNumber" tick={{ fontSize: 11, fill: '#56635B' }} />
                  <YAxis domain={[-100, 100]} tick={{ fontSize: 11, fill: '#56635B' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #DCD6C8',
                      fontSize: '12px',
                    }}
                  />
                  <ReferenceLine y={0} stroke="#B18A50" strokeDasharray="4 4" />
                  <Area
                    type="monotone"
                    dataKey="momentumScore"
                    name="Momentum"
                    stroke="#173F32"
                    fill="#173F32"
                    fillOpacity={0.14}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="lg:col-span-5 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-[#16211C]">Shot Zone Output</h2>
            <p className="text-xs text-[#56635B] mt-0.5">Runs scored by wagon-wheel region</p>
          </div>
          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={dna.shotDistribution}
                layout="vertical"
                margin={{ top: 4, right: 18, left: 12, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: '#56635B' }} />
                <YAxis
                  dataKey="label"
                  type="category"
                  width={84}
                  tick={{ fontSize: 11, fill: '#16211C' }}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #DCD6C8',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="runs" name="Runs">
                  {dna.shotDistribution.map((entry) => (
                    <Cell
                      key={entry.zone}
                      fill={entry.runs >= 10 ? '#173F32' : entry.runs >= 4 ? '#B18A50' : '#9EB0A6'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-[#16211C]">Bowling Length Profile</h2>
            <p className="text-xs text-[#56635B] mt-0.5">Volume, runs conceded, and wickets by length</p>
          </div>
          <div className="divide-y divide-[#EEEAE0]">
            {dna.lengthDistribution.map((row) => (
              <div key={row.length} className="py-3 flex items-center justify-between text-sm">
                <span className="capitalize font-medium text-[#16211C] w-20">{row.length}</span>
                <div className="flex-1 mx-4 h-2 bg-[#EEEAE0]">
                  <div
                    style={{
                      width: `${Math.min(100, Math.round((row.balls / maxLengthBalls) * 100))}%`,
                    }}
                    className={`h-full ${row.wickets > 0 ? 'bg-[#A52B32]' : 'bg-[#173F32]'}`}
                  />
                </div>
                <span className="font-mono-tabular text-xs text-[#56635B] shrink-0">
                  {row.balls}b · {row.runs}r · {row.wickets}w
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <div>
            <h2 className="text-xl font-semibold text-[#16211C]">Session Ledger</h2>
            <p className="text-xs text-[#56635B] mt-0.5">Morning, Afternoon, and Evening momentum table</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-[#DCD6C8] text-xs text-[#56635B]">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Session</th>
                  <th className="py-2.5 px-3 font-medium text-right">Runs</th>
                  <th className="py-2.5 px-3 font-medium text-right">Wkts</th>
                  <th className="py-2.5 px-3 font-medium text-right">Overs</th>
                  <th className="py-2.5 px-3 font-medium text-right">RR</th>
                  <th className="py-2.5 pl-3 font-medium">Control</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEEAE0]">
                {sessions.map((s) => (
                  <tr key={`${s.day}-${s.session}`}>
                    <td className="py-2.5 pr-4 font-medium text-[#16211C] whitespace-nowrap">
                      Day {s.day} · {s.session}
                      {s.status === 'active' && (
                        <span className="ml-2 text-xs font-normal text-[#173F32]">(Current)</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular">{s.runs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#A52B32]">{s.wickets}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#56635B]">{s.overs}</td>
                    <td className="py-2.5 px-3 text-right font-mono-tabular text-[#56635B]">
                      {s.runRate.toFixed(2)}
                    </td>
                    <td className="py-2.5 pl-3 text-xs text-[#56635B] whitespace-nowrap">
                      {s.dominantTeam}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Isolated What-If Simulator */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 sm:p-8 space-y-6">
        <div className="border-b border-[#DCD6C8] pb-4">
          <p className="text-xs font-medium text-[#B18A50]">
            Hypothetical simulation · Isolated from actual match record
          </p>
          <h2 className="text-2xl font-semibold text-[#16211C] mt-1">
            What If Scenario Simulator
          </h2>
        </div>

        <form onSubmit={runWhatIf} className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
          <div>
            <label htmlFor="wi-overs" className="block text-xs font-medium text-[#16211C] mb-1.5">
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
              className="w-full accent-[#173F32]"
            />
          </div>
          <div>
            <label htmlFor="wi-tempo" className="block text-xs font-medium text-[#16211C] mb-1.5">
              Batting approach
            </label>
            <select
              id="wi-tempo"
              value={tempo}
              onChange={(e) => setTempo(e.target.value as 'defensive' | 'balanced' | 'aggressive')}
              className="w-full h-11 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm"
            >
              <option value="defensive">Defensive attrition</option>
              <option value="balanced">Balanced Test tempo</option>
              <option value="aggressive">Aggressive counter-attack</option>
            </select>
          </div>
          <div>
            <label htmlFor="wi-wkts" className="block text-xs font-medium text-[#16211C] mb-1.5">
              Wickets lost ({extraWickets})
            </label>
            <input
              id="wi-wkts"
              type="range"
              min={0}
              max={8}
              value={extraWickets}
              onChange={(e) => setExtraWickets(Number(e.target.value))}
              className="w-full accent-[#A52B32]"
            />
          </div>
          <button
            type="submit"
            disabled={simLoading}
            className="h-11 px-5 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-60 text-[#F7F5EF] text-xs font-medium cursor-pointer"
          >
            {simLoading ? 'Projecting...' : 'Run Projection'}
          </button>
        </form>

        {simError && <p className="text-xs text-[#A52B32]">{simError}</p>}

        {whatIf && (
          <div className="p-5 bg-[#F7F5EF] border border-[#DCD6C8] grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <p className="text-xs text-[#56635B]">Projected total</p>
              <p className="font-mono-tabular text-3xl font-semibold text-[#16211C] mt-1">
                {whatIf.projected.runs}/{whatIf.projected.wickets}
              </p>
              <p className="text-xs font-mono-tabular text-[#56635B] mt-1">
                +{whatIf.projected.addedRuns} runs · {whatIf.projected.overs} ov · RR {whatIf.projected.runRate}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#56635B]">Batting win probability</p>
              <p className="font-mono-tabular text-3xl font-semibold text-[#173F32] mt-1">
                {whatIf.projected.winProbBatting}%
              </p>
              <div className="w-full h-2 bg-[#DCD6C8] mt-2">
                <div
                  style={{ width: `${whatIf.projected.winProbBatting}%` }}
                  className="h-full bg-[#173F32]"
                />
              </div>
            </div>
            <div className="flex flex-col justify-center">
              <p className="text-sm font-medium text-[#16211C]">{whatIf.projected.scenarioOutcome}</p>
              <p className="text-[11px] text-[#56635B] mt-1">{whatIf.disclaimer}</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
