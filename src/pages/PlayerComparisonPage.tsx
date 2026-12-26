import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useMatchStore } from '../store/useMatchStore.ts';
import { EmptyState } from '../components/ui/StateViews.tsx';
import type { PlayerRecord } from '../types.ts';

function calcSR(runs: number, balls: number): number {
  return balls > 0 ? Number(((runs * 100) / balls).toFixed(1)) : 0;
}

function calcEcon(runs: number, legalBalls: number): number {
  return legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;
}

export const PlayerComparisonPage: React.FC = () => {
  const { players, playersLoading, snapshot } = useMatchStore();
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [leftId, setLeftId] = useState<string>('');
  const [rightId, setRightId] = useState<string>('');

  const teams = useMemo(() => {
    const codes = new Set<string>();
    players.forEach((p) => codes.add(p.teamCode));
    return ['ALL', ...Array.from(codes)];
  }, [players]);

  const filteredPlayers = useMemo(
    () => (teamFilter === 'ALL' ? players : players.filter((p) => p.teamCode === teamFilter)),
    [players, teamFilter]
  );

  const playerA: PlayerRecord | null =
    players.find((p) => p.id === leftId) || filteredPlayers[0] || players[0] || null;
  const playerB: PlayerRecord | null =
    players.find((p) => p.id === rightId) ||
    filteredPlayers[1] ||
    players.find((p) => p.id !== playerA?.id) ||
    null;

  if (playersLoading && players.length === 0) {
    return <div className="h-72 bg-[#EEEAE0] animate-pulse border border-[#DCD6C8]" />;
  }

  if (!playerA || !playerB) {
    return (
      <EmptyState
        title="No player records available"
        description="Squad profiles populate automatically from the match database."
      />
    );
  }

  const getMatchBat = (name: string) => {
    if (!snapshot) return null;
    return (
      snapshot.currentInnings.batting.find((b) => b.name === name) ||
      snapshot.previousInnings?.batting.find((b) => b.name === name) ||
      null
    );
  };

  const getMatchBowl = (name: string) => {
    if (!snapshot) return null;
    return (
      snapshot.currentInnings.bowling.find((b) => b.name === name) ||
      snapshot.previousInnings?.bowling.find((b) => b.name === name) ||
      null
    );
  };

  const batA = getMatchBat(playerA.name);
  const batB = getMatchBat(playerB.name);
  const bowlA = getMatchBowl(playerA.name);
  const bowlB = getMatchBowl(playerB.name);

  const chartData = [
    {
      metric: 'Career Runs',
      [playerA.name]: playerA.careerSummary.runs,
      [playerB.name]: playerB.careerSummary.runs,
    },
    {
      metric: 'Strike Rate',
      [playerA.name]: calcSR(playerA.careerSummary.runs, playerA.careerSummary.ballsFaced),
      [playerB.name]: calcSR(playerB.careerSummary.runs, playerB.careerSummary.ballsFaced),
    },
    {
      metric: 'Match Runs',
      [playerA.name]: batA?.runs ?? 0,
      [playerB.name]: batB?.runs ?? 0,
    },
    {
      metric: 'Career Wkts',
      [playerA.name]: playerA.careerSummary.wickets,
      [playerB.name]: playerB.careerSummary.wickets,
    },
  ];

  const rows: Array<{ label: string; a: string; b: string }> = [
    { label: 'Team & role', a: `${playerA.teamName} · ${playerA.role.replace('_', ' ')}`, b: `${playerB.teamName} · ${playerB.role.replace('_', ' ')}` },
    { label: 'Batting style', a: playerA.battingStyle, b: playerB.battingStyle },
    { label: 'Bowling style', a: playerA.bowlingStyle, b: playerB.bowlingStyle },
    { label: 'Current match batting', a: batA ? `${batA.runs} (${batA.balls}b, SR ${batA.strikeRate.toFixed(1)})` : 'Did not bat', b: batB ? `${batB.runs} (${batB.balls}b, SR ${batB.strikeRate.toFixed(1)})` : 'Did not bat' },
    { label: 'Current match bowling', a: bowlA ? `${bowlA.wickets}/${bowlA.runs} (${bowlA.overs} ov)` : 'Did not bowl', b: bowlB ? `${bowlB.wickets}/${bowlB.runs} (${bowlB.overs} ov)` : 'Did not bowl' },
    { label: 'Career matches', a: String(playerA.careerSummary.matches), b: String(playerB.careerSummary.matches) },
    { label: 'Career runs / SR', a: `${playerA.careerSummary.runs} (${calcSR(playerA.careerSummary.runs, playerA.careerSummary.ballsFaced)})`, b: `${playerB.careerSummary.runs} (${calcSR(playerB.careerSummary.runs, playerB.careerSummary.ballsFaced)})` },
    { label: 'Career 4s / 6s', a: `${playerA.careerSummary.fours} / ${playerA.careerSummary.sixes}`, b: `${playerB.careerSummary.fours} / ${playerB.careerSummary.sixes}` },
    { label: 'Career wickets / econ', a: `${playerA.careerSummary.wickets} (${calcEcon(playerA.careerSummary.runsConceded, playerA.careerSummary.legalBallsBowled)})`, b: `${playerB.careerSummary.wickets} (${calcEcon(playerB.careerSummary.runsConceded, playerB.careerSummary.legalBallsBowled)})` },
  ];

  return (
    <div className="space-y-6">
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs text-[#56635B]">
              Persisted player profiles &amp; live match figures
            </p>
            <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">Player Comparison</h1>
          </div>

          <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EEEAE0]">
            {teams.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setTeamFilter(code)}
                className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  teamFilter === code ? 'bg-[#FFFFFF] text-[#16211C]' : 'text-[#56635B] hover:text-[#16211C]'
                }`}
              >
                {code === 'ALL' ? 'All squads' : code}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#EEEAE0]">
          <div>
            <label htmlFor="player-a" className="block text-xs font-medium text-[#173F32] mb-1.5">
              Player A
            </label>
            <select
              id="player-a"
              value={playerA.id}
              onChange={(e) => setLeftId(e.target.value)}
              className="w-full h-11 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm text-[#16211C]"
            >
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.teamCode})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="player-b" className="block text-xs font-medium text-[#A52B32] mb-1.5">
              Player B
            </label>
            <select
              id="player-b"
              value={playerB.id}
              onChange={(e) => setRightId(e.target.value)}
              className="w-full h-11 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm text-[#16211C]"
            >
              {players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.teamCode})
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Side-by-side Ledger */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
        <div className="grid grid-cols-3 bg-[#F7F5EF] border-b border-[#DCD6C8] text-sm font-semibold">
          <div className="p-4 text-[#173F32] truncate">{playerA.name}</div>
          <div className="p-4 text-center text-xs font-medium text-[#56635B] self-center">
            Metric
          </div>
          <div className="p-4 text-right text-[#A52B32] truncate">{playerB.name}</div>
        </div>
        <div className="divide-y divide-[#EEEAE0]">
          {rows.map((r) => (
            <div key={r.label} className="grid grid-cols-3 items-center px-4 py-3.5 text-sm gap-2">
              <div className="font-mono-tabular text-xs sm:text-sm text-[#16211C]">{r.a}</div>
              <div className="text-center text-xs text-[#56635B]">{r.label}</div>
              <div className="font-mono-tabular text-xs sm:text-sm text-[#16211C] text-right">
                {r.b}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Comparative Chart */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4">
        <h2 className="text-xl font-semibold text-[#16211C]">Head-to-Head Output</h2>
        <div className="h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#EEEAE0" />
              <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#56635B' }} />
              <YAxis tick={{ fontSize: 11, fill: '#56635B' }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #DCD6C8',
                  fontSize: '12px',
                }}
              />
              <Legend wrapperStyle={{ fontSize: '12px' }} />
              <Bar dataKey={playerA.name} fill="#173F32" />
              <Bar dataKey={playerB.name} fill="#A52B32" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>
    </div>
  );
};
