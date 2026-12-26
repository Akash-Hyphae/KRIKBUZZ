import React, { useMemo, useState } from 'react';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import type { InningsSummary } from '../types.ts';

export const ScorecardPage: React.FC = () => {
  const { snapshot, allInnings, setDemoTab, navigate } = useMatchStore();
  const [selectedInnings, setSelectedInnings] = useState<number | null>(null);

  const inningsList: InningsSummary[] = useMemo(() => {
    if (allInnings.length > 0) return allInnings;
    if (!snapshot) return [];
    const list: InningsSummary[] = [];
    if (snapshot.previousInnings) list.push(snapshot.previousInnings);
    list.push(snapshot.currentInnings);
    return list;
  }, [allInnings, snapshot]);

  if (!snapshot || inningsList.length === 0) {
    return (
      <EmptyState
        title="Scorecard unavailable"
        description="Official batting and bowling ledgers will appear once innings data is recorded."
      />
    );
  }

  const active =
    inningsList.find((i) => i.innings === selectedInnings) ||
    inningsList[inningsList.length - 1];
  const { match } = snapshot;

  return (
    <div className="space-y-6">
      {/* Header & Innings Switcher */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs text-[#56635B]">
            Official Test scorecard · Innings {active.innings} · {match.venue}
          </p>
          <h1 className="text-3xl font-semibold text-[#16211C]">
            {active.battingTeam}{' '}
            <span className="font-mono-tabular text-[#173F32]">
              {active.runs}/{active.wickets}
            </span>{' '}
            <span className="font-mono-tabular text-lg font-normal text-[#56635B]">
              ({active.overs} ov)
            </span>
          </h1>
          <p className="text-xs font-mono-tabular text-[#56635B]">
            Run rate {active.runRate.toFixed(2)} · Extras {active.extrasTotal} (wd{' '}
            {active.extrasBreakdown.wides}, nb {active.extrasBreakdown.noballs}, b{' '}
            {active.extrasBreakdown.byes}, lb {active.extrasBreakdown.legbyes})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEEAE0] shrink-0">
          {inningsList.map((inn) => (
            <button
              key={inn.innings}
              type="button"
              onClick={() => setSelectedInnings(inn.innings)}
              className={`px-3.5 py-2 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                active.innings === inn.innings
                  ? 'bg-[#FFFFFF] text-[#16211C]'
                  : 'text-[#56635B] hover:text-[#16211C]'
              }`}
            >
              Inn {inn.innings}: {inn.battingTeam} ({inn.runs}/{inn.wickets})
            </button>
          ))}
        </div>
      </section>

      {/* Batting Table */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[#DCD6C8] bg-[#F7F5EF] flex items-center justify-between">
          <h2 className="font-sans text-sm font-semibold text-[#16211C]">Batting Card</h2>
          <span className="text-xs text-[#56635B]">
            {active.completed ? 'Completed innings' : 'In progress'}
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#DCD6C8] text-xs text-[#56635B]">
              <tr>
                <th className="py-3 px-6 font-medium">Batter</th>
                <th className="py-3 px-3 font-medium">Dismissal</th>
                <th className="py-3 px-3 font-medium text-right">R</th>
                <th className="py-3 px-3 font-medium text-right">B</th>
                <th className="py-3 px-3 font-medium text-right">4s</th>
                <th className="py-3 px-3 font-medium text-right">6s</th>
                <th className="py-3 px-6 font-medium text-right">SR</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEAE0]">
              {active.batting.map((line) => (
                <tr key={line.name} className="hover:bg-[#F7F5EF]/70">
                  <td className="py-3 px-6 font-medium text-[#16211C] whitespace-nowrap">
                    {line.name}
                    {active.innings === match.currentInnings && line.name === match.striker ? (
                      <span className="text-[#B18A50] ml-1">*</span>
                    ) : null}
                  </td>
                  <td className="py-3 px-3 text-xs text-[#56635B] whitespace-nowrap">
                    {line.dismissalText}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#16211C]">
                    {line.runs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.balls}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.fours}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.sixes}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-[#56635B]">
                    {line.strikeRate.toFixed(1)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Bowling Table */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[#DCD6C8] bg-[#F7F5EF]">
          <h2 className="font-sans text-sm font-semibold text-[#16211C]">Bowling Figures</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-[#DCD6C8] text-xs text-[#56635B]">
              <tr>
                <th className="py-3 px-6 font-medium">Bowler</th>
                <th className="py-3 px-3 font-medium text-right">O</th>
                <th className="py-3 px-3 font-medium text-right">M</th>
                <th className="py-3 px-3 font-medium text-right">R</th>
                <th className="py-3 px-3 font-medium text-right">W</th>
                <th className="py-3 px-3 font-medium text-right">Dots</th>
                <th className="py-3 px-6 font-medium text-right">Econ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEAE0]">
              {active.bowling.map((line) => (
                <tr key={line.name} className="hover:bg-[#F7F5EF]/70">
                  <td className="py-3 px-6 font-medium text-[#16211C] whitespace-nowrap">
                    {line.name}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.overs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.maidens}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.runs}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular font-semibold text-[#A52B32]">
                    {line.wickets}
                  </td>
                  <td className="py-3 px-3 text-right font-mono-tabular text-[#56635B]">
                    {line.dots}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-[#56635B]">
                    {line.economy.toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Fall of Wickets & Partnerships */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <h2 className="text-xl font-semibold text-[#16211C]">Fall of Wickets</h2>
          {active.fallOfWickets.length === 0 ? (
            <p className="text-xs text-[#56635B]">No wickets fallen in this innings.</p>
          ) : (
            <ol className="divide-y divide-[#EEEAE0]">
              {active.fallOfWickets.map((fow) => (
                <li key={fow.wicketNumber} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="min-w-0">
                    <span className="font-mono-tabular font-semibold text-[#A52B32] mr-2">
                      {fow.wicketNumber}-{fow.score}
                    </span>
                    <span className="font-medium text-[#16211C]">{fow.batter}</span>
                    <p className="text-xs text-[#56635B] mt-0.5">{fow.dismissalText}</p>
                  </div>
                  <span className="font-mono-tabular text-xs text-[#56635B] shrink-0">
                    {fow.overs} ov
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
          <h2 className="text-xl font-semibold text-[#16211C]">Partnerships</h2>
          {active.partnerships.length === 0 ? (
            <p className="text-xs text-[#56635B]">Partnership totals appear as overs progress.</p>
          ) : (
            <div className="space-y-3.5">
              {active.partnerships.map((p) => {
                const maxRuns = Math.max(...active.partnerships.map((x) => x.runs), 1);
                const pct = Math.max(8, Math.round((p.runs / maxRuns) * 100));
                return (
                  <div key={p.number} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-[#16211C] truncate">
                        {p.batter1} &amp; {p.batter2}
                        {p.active ? ' (unbroken)' : ''}
                      </span>
                      <span className="font-mono-tabular text-[#56635B] shrink-0">
                        {p.runs} ({p.balls}b)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-[#EEEAE0]">
                      <div
                        style={{ width: `${pct}%` }}
                        className={`h-full ${p.active ? 'bg-[#173F32]' : 'bg-[#B18A50]'}`}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Editorial Pitch Summary */}
      <section className="grid grid-cols-1 md:grid-cols-3 bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden items-stretch">
        <div className="relative min-h-[160px] bg-[#EEEAE0]">
          <img
            src="/src/assets/images/leather_ball_pitch_1797940301769.jpg"
            alt="Stitched leather red cricket ball beside wooden stumps"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
        </div>
        <div className="md:col-span-2 p-6 flex flex-col justify-center space-y-2.5">
          <p className="text-xs text-[#56635B]">Match notes &amp; comparison</p>
          <h3 className="text-xl font-semibold text-[#16211C]">
            Top performances — {active.battingTeam}
          </h3>
          <p className="text-sm text-[#56635B] leading-relaxed">
            Leading batter:{' '}
            <strong className="text-[#16211C]">
              {active.topBatter ? `${active.topBatter.name} ${active.topBatter.runs} (${active.topBatter.balls})` : 'TBD'}
            </strong>
            . Leading bowler:{' '}
            <strong className="text-[#16211C]">
              {active.topBowler ? `${active.topBowler.name} ${active.topBowler.wickets}/${active.topBowler.runs}` : 'TBD'}
            </strong>
            . {match.pitchNotes}
          </p>
          <div className="pt-1">
            <button
              type="button"
              onClick={() => {
                setDemoTab('players');
                if (snapshot.match.isDemo) navigate('demo', 'demo');
              }}
              className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
            >
              Open head-to-head player comparison →
            </button>
          </div>
        </div>
      </section>
    </div>
  );
};
