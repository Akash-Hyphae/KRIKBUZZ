import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api.ts';
import type { AuditLogRecord, HealthResponse, SafeUser } from '../types.ts';

interface AdminConsoleProps {
  matchId: string;
  token: string | null;
  user: SafeUser | null;
  onOpenAuth: (mode?: 'login' | 'signup' | 'setup-admin') => void;
  health: HealthResponse | null;
  onMatchMutated: () => void;
}

interface AdminAuditResponse {
  userCount: number;
  connectedSockets: number;
  storageMode: string;
  redisAdapter: string;
  geminiConfigured: boolean;
  simulator: {
    running: boolean;
    intervalMs: number;
    tickCount: number;
    lastTickAt: string | null;
  };
  instanceId: string;
  logs: AuditLogRecord[];
}

export const AdminConsole: React.FC<AdminConsoleProps> = ({
  matchId,
  token,
  user,
  onOpenAuth,
  health,
  onMatchMutated,
}) => {
  const [audit, setAudit] = useState<AdminAuditResponse | null>(null);
  const [intervalMs, setIntervalMs] = useState(health?.simulator.intervalMs || 2600);
  const [customRuns, setCustomRuns] = useState(4);
  const [customExtra, setCustomExtra] = useState<'none' | 'wide' | 'noball' | 'bye' | 'legbye'>('none');
  const [customWicket, setCustomWicket] = useState(false);
  const [customNote, setCustomNote] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const isAdmin = user?.role === 'admin';

  const loadAudit = async () => {
    if (!token || !isAdmin) return;
    try {
      const data = await apiRequest<AdminAuditResponse>('/api/admin/audit', {}, token);
      setAudit(data);
      setIntervalMs(data.simulator.intervalMs);
    } catch (err) {
      setStatusMsg({ type: 'err', text: (err as Error).message });
    }
  };

  useEffect(() => {
    loadAudit();
  }, [token, isAdmin]);

  const sendSimAction = async (payload: Record<string, unknown>, label: string) => {
    if (!token) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/matches/${matchId}/simulate`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }, token);
      setStatusMsg({ type: 'ok', text: label });
      await loadAudit();
      onMatchMutated();
    } catch (err) {
      setStatusMsg({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  if (!isAdmin) {
    return (
      <section className="bg-[#FFFFFF] border border-[#DDD6C7] p-8 sm:p-10 max-w-2xl mx-auto space-y-5">
        <p className="text-xs font-medium text-[#9E2A2B]">Protected route · Administrator role required</p>
        <h2 className="text-3xl font-semibold text-[#16241B]">Match Control Console</h2>
        <p className="text-sm text-[#526056] leading-relaxed">
          Simulator controls, custom delivery injection, match resets, and moderation audit logs are enforced server-side and restricted to authenticated administrators.
        </p>

        <div className="p-4 bg-[#F7F4EC] border border-[#DDD6C7] grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <p className="text-[#526056]">Storage mode</p>
            <p className="font-mono-tabular font-semibold text-[#16241B] mt-0.5">
              {health?.storageMode || 'loading'}
            </p>
          </div>
          <div>
            <p className="text-[#526056]">Redis adapter</p>
            <p className="font-mono-tabular font-semibold text-[#16241B] mt-0.5">
              {health?.redisAdapter || 'standalone'}
            </p>
          </div>
          <div>
            <p className="text-[#526056]">Simulator</p>
            <p className="font-mono-tabular font-semibold text-[#1B4332] mt-0.5">
              {health?.simulator.running ? `Running (${health.simulator.intervalMs}ms)` : 'Stopped'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          {!health?.adminClaimed ? (
            <button
              type="button"
              onClick={() => onOpenAuth('setup-admin')}
              className="h-11 px-5 bg-[#1B4332] hover:bg-[#0F291E] text-[#F7F4EC] text-xs font-medium cursor-pointer"
            >
              Claim First Admin Account
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="h-11 px-5 bg-[#1B4332] hover:bg-[#0F291E] text-[#F7F4EC] text-xs font-medium cursor-pointer"
            >
              Sign in as Administrator
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6" aria-label="Administrator Match Console">
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#526056]">Authenticated as {user.email} · Server-verified admin</p>
          <h2 className="text-2xl sm:text-3xl font-semibold text-[#16241B] mt-0.5">Match Control Console</h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={busy || audit?.simulator.running}
            onClick={() => sendSimAction({ action: 'start' }, 'Simulator started.')}
            className="h-10 px-4 bg-[#1B4332] hover:bg-[#0F291E] disabled:opacity-45 text-[#F7F4EC] text-xs font-medium cursor-pointer"
          >
            Start Loop
          </button>
          <button
            type="button"
            disabled={busy || !audit?.simulator.running}
            onClick={() => sendSimAction({ action: 'stop' }, 'Simulator paused.')}
            className="h-10 px-4 border border-[#9E2A2B] text-[#9E2A2B] hover:bg-[#9E2A2B]/8 disabled:opacity-45 text-xs font-medium cursor-pointer"
          >
            Pause Loop
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendSimAction({ action: 'reset' }, 'Demo fixture reset to starting state.')}
            className="h-10 px-4 border border-[#DDD6C7] text-[#16241B] hover:bg-[#EFECE2] disabled:opacity-45 text-xs font-medium cursor-pointer"
          >
            Reset Demo
          </button>
        </div>
      </div>

      {statusMsg && (
        <p
          role="status"
          className={`text-xs px-4 py-2.5 font-medium ${
            statusMsg.type === 'ok'
              ? 'bg-[#1B4332]/10 text-[#1B4332]'
              : 'bg-[#9E2A2B]/10 text-[#9E2A2B]'
          }`}
        >
          {statusMsg.text}
        </p>
      )}

      {/* Runtime Infrastructure Snapshot */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DDD6C7] divide-y lg:divide-y-0 lg:divide-x divide-[#EFECE2]">
        <div className="p-5">
          <p className="text-xs text-[#526056]">Instance &amp; Storage</p>
          <p className="font-mono-tabular text-sm font-semibold text-[#16241B] mt-1">
            {audit?.storageMode || health?.storageMode}
          </p>
          <p className="text-[11px] font-mono-tabular text-[#526056] mt-0.5">{audit?.instanceId}</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#526056]">Redis Adapter</p>
          <p className="font-mono-tabular text-sm font-semibold text-[#16241B] mt-1">
            {audit?.redisAdapter || 'standalone'}
          </p>
          <p className="text-[11px] text-[#526056] mt-0.5">Multi-instance pub/sub</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#526056]">Connected Sockets</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#1B4332] mt-1">
            {audit?.connectedSockets ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#526056]">Registered Users</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#16241B] mt-1">
            {audit?.userCount ?? 0}
          </p>
        </div>
      </div>

      {/* Pace & Manual Delivery Injection */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-5">
          <h3 className="text-xl font-semibold text-[#16241B]">Simulator Cadence</h3>
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-[#526056]">Interval between balls (spec max 3000ms)</span>
              <span className="font-mono-tabular font-semibold text-[#16241B]">{intervalMs} ms</span>
            </div>
            <input
              type="range"
              min={800}
              max={3000}
              step={100}
              value={intervalMs}
              onChange={(e) => setIntervalMs(Number(e.target.value))}
              className="w-full accent-[#1B4332]"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendSimAction({ action: 'interval', intervalMs }, `Interval updated to ${intervalMs}ms.`)}
            className="h-10 px-4 border border-[#1B4332] text-[#1B4332] hover:bg-[#1B4332] hover:text-[#F7F4EC] text-xs font-medium transition-colors cursor-pointer"
          >
            Apply Cadence
          </button>
          <p className="text-xs text-[#526056] font-mono-tabular">
            Ticks processed: {audit?.simulator.tickCount ?? 0}
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendSimAction(
              {
                action: 'step',
                ball: {
                  runsOffBat: customRuns,
                  extraType: customExtra,
                  extras: customExtra === 'none' ? 0 : 1,
                  isWicket: customWicket,
                  commentary: customNote || undefined,
                },
              },
              'Custom delivery persisted and broadcast.'
            );
            setCustomNote('');
          }}
          className="lg:col-span-7 bg-[#FFFFFF] border border-[#DDD6C7] p-6 space-y-4"
        >
          <h3 className="text-xl font-semibold text-[#16241B]">Inject Delivery</h3>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="inj-runs" className="block text-xs text-[#526056] mb-1">Runs off bat</label>
              <select
                id="inj-runs"
                value={customRuns}
                onChange={(e) => setCustomRuns(Number(e.target.value))}
                className="w-full h-10 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm"
              >
                {[0, 1, 2, 3, 4, 6].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="inj-extra" className="block text-xs text-[#526056] mb-1">Extra type</label>
              <select
                id="inj-extra"
                value={customExtra}
                onChange={(e) => setCustomExtra(e.target.value as 'none' | 'wide' | 'noball' | 'bye' | 'legbye')}
                className="w-full h-10 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm"
              >
                <option value="none">None (legal)</option>
                <option value="wide">Wide (+1 extra)</option>
                <option value="noball">No Ball (+1 extra)</option>
                <option value="bye">Bye (+1 extra)</option>
                <option value="legbye">Leg Bye (+1 extra)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-[#9E2A2B] font-medium pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={customWicket}
                onChange={(e) => setCustomWicket(e.target.checked)}
                className="accent-[#9E2A2B]"
              />
              Record Wicket
            </label>
          </div>
          <input
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            maxLength={200}
            placeholder="Optional commentary note (ball-data factual description)"
            className="w-full h-10 px-3 bg-[#F7F4EC] border border-[#DDD6C7] text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-10 px-5 bg-[#1B4332] hover:bg-[#0F291E] disabled:opacity-55 text-[#F7F4EC] text-xs font-medium cursor-pointer"
          >
            Persist &amp; Broadcast Delivery
          </button>
        </form>
      </div>

      {/* Audit Log */}
      <div className="bg-[#FFFFFF] border border-[#DDD6C7] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DDD6C7] bg-[#F7F4EC] flex items-center justify-between">
          <h3 className="font-sans text-sm font-semibold text-[#16241B]">Recent Security &amp; Match Events</h3>
          <button
            type="button"
            onClick={loadAudit}
            className="text-xs font-medium text-[#1B4332] hover:underline cursor-pointer"
          >
            Refresh
          </button>
        </div>
        <div className="divide-y divide-[#EFECE2] max-h-[280px] overflow-y-auto">
          {(audit?.logs || []).length === 0 ? (
            <p className="p-6 text-xs text-[#526056]">No audit entries logged yet.</p>
          ) : (
            (audit?.logs || []).map((log) => (
              <div key={log.id} className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#16241B]">{log.type.replace('_', ' ')}</span>
                  <span aria-hidden="true" className="text-[#526056]">·</span>
                  <span className="text-[#526056]">{log.actor}</span>
                  <span aria-hidden="true" className="text-[#526056]">·</span>
                  <span className="text-[#16241B]">{log.detail}</span>
                </div>
                <span className="font-mono-tabular text-[#526056] shrink-0">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </section>
  );
};
