import React, { useMemo, useState } from 'react';
import type { InningsSummary, MatchRecord } from '../types.ts';

interface ScorecardViewProps {
  match: MatchRecord;
  currentInnings: InningsSummary;
  previousInnings: InningsSummary | null;
}

export const ScorecardView: React.FC<ScorecardViewProps> = ({
  match,
  currentInnings,
  previousInnings,
}) => {
  const [selectedInningsIdx, setSelectedInningsIdx] = useState<'current' | 'previous'>('current');
  const active =
    selectedInningsIdx === 'previous' && previousInnings ? previousInnings : currentInnings;

  const [compareA, setCompareA] = useState<string>(active.batting[0]?.name || '');
  const [compareB, setCompareB] = useState<string>(active.batting[1]?.name || '');

  const allBatters = useMemo(() => {
    const names = new Set<string>();
    active.batting.forEach((b) => names.add(b.name));
    previousInnings?.batting.forEach((b) => names.add(b.name));
    return Array.from(names);
  }, [active, previousInnings]);

  const findBatterStats = (name: string) => {
    return (
      active.batting.find((b) => b.name === name) ||
      previousInnings?.batting.find((b) => b.name === name) ||
      null
    );
  };

  const batterA = findBatterStats(compareA || allBatters[0] || '');
  const batterB = findBatterStats(compareB || allBatters[1] || '');

  return (
    <section className="space-y-6" aria-label="Full Match Scorecard">
      {/* Header & Innings Switcher */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#526056]">Official match ledger · Actual match record</p>
          <h2 className="text-2xl sm:text-3xl font-semibold text-[#16241B] mt-1">
            {active.battingTeam} — {active.runs}/{active.wickets}{' '}
            <span className="font-mono-tabular text-xl text-[#526056]">({active.overs} ov)</span>
          </h2>
          <p className="text-xs text-[#526056] mt-1 font-mono-tabular">
            Run rate {active.runRate.toFixed(2)} · Extras {active.extrasTotal} (wd{' '}
            {active.extrasBreakdown.wides}, nb {active.extrasBreakdown.noballs}, b{' '}
            {active.extrasBreakdown.byes}, lb {active.extrasBreakdown.legbyes})
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE2] shrink-0">
          <button
            type="button"
            onClick={() => setSelectedInningsIdx('current')}
            className={`px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
              selectedInningsIdx === 'current'
                ? 'bg-[#FFFFFF] text-[#16241B]'
                : 'text-[#526056] hover:text-[#16241B]'
            }`}
          >
            {currentInnings.battingTeam} ({currentInnings.runs}/{currentInnings.wickets})
          </button>
          {previousInnings && (
            <button
              type="button"
              onClick={() => setSelectedInningsIdx('previous')}
              className={`px-4 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                selectedInningsIdx === 'previous'
                  ? 'bg-[#FFFFFF] text-[#16241B]'
                  : 'text-[#526056] hover:text-[#16241B]'
              }`}
            >
              {previousInnings.battingTeam} ({previousInnings.runs}/{previousInnings.wickets})
            </button>
          )}
        </div>
      </div>

      {/* Batting Table */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#DDD6C7] bg-[#F7F4EC] flex items-center justify-between">
          <h3 className="font-sans text-sm font-semibold text-[#16241B]">Batting</h3>
          <span className="text-xs text-[#526056]">{active.completed ? 'Innings completed' : 'In progress'}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#DDD6C7] text-xs text-[#526056]">
              <tr>
                <th className="py-3 px-5 font-medium">Batter</th>
                <th className="py-3 px-3 font-medium">Dismissal</th>
                <th className="py-3 px-3 font-medium text-right">R</th>
                <th className="py-3 px-3 font-medium text-right">B</th>
                <th className="py-3 px-3 font-medium text-right">4s</th>
                <th className="py-3 px-3 font-medium text-right">6s</th>
                <th className="py-3 px-5 font-medium text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {active.batting.map((line) => (
                <tr key={line.name} className="hover:bg-[#F7F4EC]/70">
                  <td className="py-3 px-5 font-medium text-[#16241B] whitespace-nowrap">
                    {line.name}
                    {line.name === match.striker && selectedInningsIdx === 'current' ? '*' : ''}
                  </td>
                  <td className="py-3 px-3 text-xs text-[#526056] whitespace-nowrap">
                    {line.dismissalText}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#16241B]">
                    {line.runs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.balls}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.fours}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.sixes}
                  </td>
                  <td className="py-3 px-5 text-right font-mono-tabular text-[#526056]">
                    {line.strikeRate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bowling Table */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#DDD6C7] bg-[#F7F4EC]">
          <h3 className="font-sans text-sm font-semibold text-[#16241B]">Bowling</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#DDD6C7] text-xs text-[#526056]">
              <tr>
                <th className="py-3 px-5 font-medium">Bowler</th>
                <th className="py-3 px-3 font-medium text-right">O</th>
                <th className="py-3 px-3 font-medium text-right">M</th>
                <th className="py-3 px-3 font-medium text-right">R</th>
                <th className="py-3 px-3 font-medium text-right">W</th>
                <th className="py-3 px-3 font-medium text-right">Dots</th>
                <th className="py-3 px-5 font-medium text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE2]">
              {active.bowling.map((line) => (
                <tr key={line.name} className="hover:bg-[#F7F4EC]/70">
                  <td className="py-3 px-5 font-medium text-[#16241B] whitespace-nowrap">
                    {line.name}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.overs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.maidens}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.runs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#9E2A2B]">
                    {line.wickets}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#526056]">
                    {line.dots}
                  </td>
                  <td className="py-3 px-5 text-right font-mono-tabular text-[#526056]">
                    {line.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fall of Wickets Timeline & Partnerships */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-5 space-y-4">
          <h3 className="text-lg font-semibold text-[#16241B]">Fall of Wickets</h3>
          {active.fallOfWickets.length === 0 ? (
            <p className="text-xs text-[#526056]">No wickets recorded in this innings yet.</p>
          ) : (
            <ol className="divide-y divide-[#EFECE2]">
              {active.fallOfWickets.map((fow) => (
                <li key={fow.wicketNumber} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className="font-mono-tabular font-semibold text-[#9E2A2B] mr-2">
                      {fow.wicketNumber}-{fow.score}
                    </span>
                    <span className="font-medium text-[#16241B]">{fow.batter}</span>
                    <span className="block text-xs text-[#526056]">{fow.dismissalText}</span>
                  </div>
                  <span className="font-mono-tabular text-xs text-[#526056] shrink-0">
                    {fow.overs} ov
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-5 space-y-4">
          <h3 className="text-lg font-semibold text-[#16241B]">Partnerships</h3>
          {active.partnerships.length === 0 ? (
            <p className="text-xs text-[#526056]">Partnership data updates as deliveries are recorded.</p>
          ) : (
            <div className="space-y-3">
              {active.partnerships.map((p) => {
                const maxRuns = Math.max(...active.partnerships.map((x) => x.runs), 1);
                const pct = Math.max(8, Math.round((p.runs / maxRuns) * 100));
                return (
                  <div key={p.number} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-[#16241B] truncate">
                        {p.batter1} &amp; {p.batter2}
                        {p.active ? ' (unbroken)' : ''}
                      </span>
                      <span className="font-mono-tabular text-[#526056] shrink-0">
                        {p.runs} ({p.balls}b)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#EFECE2]">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full ${p.active ? 'bg-[#1B4332]' : 'bg-[#A9843B]'}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Player Comparison Panel */}
      {allBatters.length >= 2 && (
        <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-[#16241B]">Player Comparison</h3>
              <p className="text-xs text-[#526056]">Compare match batting figures directly from recorded scorecards</p>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={compareA || allBatters[0]}
                onChange={(e) => setCompareA(e.target.value)}
                aria-label="Select first player"
                className="h-9 px-2.5 bg-[#F7F4EC] border border-[#DDD6C7] text-xs"
              >
                {allBatters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="text-xs text-[#526056]">vs</span>
              <select
                value={compareB || allBatters[1]}
                onChange={(e) => setCompareB(e.target.value)}
                aria-label="Select second player"
                className="h-9 px-2.5 bg-[#F7F4EC] border border-[#DDD6C7] text-xs"
              >
                {allBatters.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {batterA && batterB && (
            <div className="grid grid-cols-3 text-center divide-x divide-[#EFECE2] border-t border-[#EFECE2] pt-4 text-sm">
              <div className="space-y-2 pr-3">
                <p className="font-semibold text-[#1B4332]">{batterA.name}</p>
                <p className="font-mono-tabular text-2xl font-semibold">{batterA.runs}</p>
                <p className="font-mono-tabular text-xs text-[#526056]">{batterA.balls} balls</p>
                <p className="font-mono-tabular text-xs text-[#526056]">SR {batterA.strikeRate.toFixed(1)}</p>
                <p className="font-mono-tabular text-xs text-[#526056]">
                  {batterA.fours} fours · {batterA.sixes} sixes
                </p>
              </div>
              <div className="flex flex-col justify-center gap-3 text-xs text-[#526056] px-2">
                <span>Runs</span>
                <span>Balls Faced</span>
                <span>Strike Rate</span>
                <span>Boundaries</span>
              </div>
              <div className="space-y-2 pl-3">
                <p className="font-semibold text-[#9E2A2B]">{batterB.name}</p>
                <p className="font-mono-tabular text-2xl font-semibold">{batterB.runs}</p>
                <p className="font-mono-tabular text-xs text-[#526056]">{batterB.balls} balls</p>
                <p className="font-mono-tabular text-xs text-[#526056]">SR {batterB.strikeRate.toFixed(1)}</p>
                <p className="font-mono-tabular text-xs text-[#526056]">
                  {batterB.fours} fours · {batterB.sixes} sixes
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Editorial Leather Ball Innings Summary Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden items-stretch">
        <div className="md:col-span-1 relative min-h-[160px] bg-[#EFECE2]">
          <img
            src="/src/assets/images/leather_ball_pitch_1797940301769.jpg"
            alt="Stitched red leather Test cricket ball beside wooden stumps"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
        <div className="md:col-span-2 p-6 flex flex-col justify-center space-y-2">
          <p className="text-xs text-[#526056]">Innings summary · {active.battingTeam}</p>
          <h3 className="text-xl font-semibold text-[#16241B]">
            {active.runs}/{active.wickets} in {active.overs} overs
          </h3>
          <p className="text-sm text-[#526056] leading-relaxed">
            Top scorer:{' '}
            <span className="font-medium text-[#16241B]">
              {active.topBatter ? `${active.topBatter.name} (${active.topBatter.runs} off ${active.topBatter.balls})` : 'TBD'}
            </span>
            . Leading wicket-taker:{' '}
            <span className="font-medium text-[#16241B]">
              {active.topBowler ? `${active.topBowler.name} (${active.topBowler.wickets}/${active.topBowler.runs})` : 'TBD'}
            </span>
            . Pitch condition: {match.pitchNotes}
          </p>
        </div>
      </div>
    </section>
  );
};
