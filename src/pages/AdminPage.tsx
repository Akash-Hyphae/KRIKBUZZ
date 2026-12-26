import React, { useEffect, useState } from 'react';
import { ShieldBan } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useMatchStore } from '../store/useMatchStore.ts';
import type { AuditLogRecord, ChatReportRecord } from '../types.ts';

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

export const AdminPage: React.FC = () => {
  const { selectedMatchId, authToken, user, openAuth, health, apiStatus, syncingReal, syncRealData, loadAllMatchData } = useMatchStore();
  const simMatchId = selectedMatchId || 'demo';
  const [audit, setAudit] = useState<AdminAuditResponse | null>(null);
  const [reports, setReports] = useState<ChatReportRecord[]>([]);
  const [intervalMs, setIntervalMs] = useState(health?.simulator.intervalMs || 2600);
  const [customRuns, setCustomRuns] = useState(4);
  const [customExtra, setCustomExtra] = useState<'none' | 'wide' | 'noball' | 'bye' | 'legbye'>('none');
  const [customWicket, setCustomWicket] = useState(false);
  const [customNote, setCustomNote] = useState('');
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const isAdmin = user?.role === 'admin';

  const loadAdminData = async () => {
    if (!authToken || !isAdmin) return;
    try {
      const [auditRes, reportRes] = await Promise.all([
        apiRequest<AdminAuditResponse>('/api/admin/audit', {}, authToken),
        apiRequest<{ reports: ChatReportRecord[] }>('/api/admin/reports', {}, authToken).catch(() => ({
          reports: [] as ChatReportRecord[],
        })),
      ]);
      setAudit(auditRes);
      setReports(reportRes.reports || []);
      setIntervalMs(auditRes.simulator.intervalMs);
    } catch (err) {
      setStatusMsg({ type: 'err', text: (err as Error).message });
    }
  };

  useEffect(() => {
    void loadAdminData();
  }, [authToken, isAdmin]);

  const sendSimAction = async (payload: Record<string, unknown>, label: string) => {
    if (!authToken) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      await apiRequest(
        `/api/matches/demo/simulate`,
        { method: 'POST', body: JSON.stringify(payload) },
        authToken
      );
      setStatusMsg({ type: 'ok', text: label });
      await loadAdminData();
      await loadAllMatchData('demo', false);
    } catch (err) {
      setStatusMsg({ type: 'err', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const applyAdminMute = async (targetUserId: string, targetUserName: string) => {
    if (!authToken) return;
    try {
      await apiRequest(
        `/api/matches/${simMatchId}/chat/mute`,
        {
          method: 'POST',
          body: JSON.stringify({
            targetUserId,
            targetUserName,
            scope: 'admin',
            durationMinutes: 30,
            reason: 'Actioned from moderation reports queue',
          }),
        },
        authToken
      );
      setStatusMsg({ type: 'ok', text: `Globally muted ${targetUserName} for 30 minutes.` });
      await loadAdminData();
    } catch (err) {
      setStatusMsg({ type: 'err', text: (err as Error).message });
    }
  };

  if (!isAdmin) {
    return (
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-8 sm:p-10 max-w-2xl mx-auto space-y-5">
        <p className="text-xs font-medium text-[#A52B32]">
          Protected route · Administrator privileges required
        </p>
        <h1 className="text-3xl font-semibold text-[#16211C]">Admin Dashboard</h1>
        <p className="text-sm text-[#56635B] leading-relaxed">
          Simulator controls, custom delivery injection, moderation report review, and system audit logs are strictly enforced server-side for verified administrator accounts.
        </p>

        <div className="p-4 bg-[#F7F5EF] border border-[#DCD6C8] grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <p className="text-[#56635B]">Storage mode</p>
            <p className="font-mono-tabular font-semibold text-[#16211C] mt-0.5">
              {health?.storageMode || 'loading'}
            </p>
          </div>
          <div>
            <p className="text-[#56635B]">Redis adapter</p>
            <p className="font-mono-tabular font-semibold text-[#16211C] mt-0.5">
              {health?.redisAdapter || 'standalone'}
            </p>
          </div>
          <div>
            <p className="text-[#56635B]">Simulator</p>
            <p className="font-mono-tabular font-semibold text-[#173F32] mt-0.5">
              {health?.simulator.running ? `Running (${health.simulator.intervalMs}ms)` : 'Stopped'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAuth(health?.adminClaimed ? 'login' : 'setup-admin')}
          className="h-11 px-5 bg-[#173F32] hover:bg-[#102D25] text-[#F7F5EF] text-xs font-medium cursor-pointer"
        >
          {health?.adminClaimed ? 'Sign in as Administrator' : 'Claim First Admin Account'}
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[#56635B]">
            Signed in as {user.email} · Server-verified administrator
          </p>
          <h1 className="text-3xl font-semibold text-[#16211C] mt-0.5">Admin Dashboard</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy || audit?.simulator.running}
            onClick={() => sendSimAction({ action: 'start' }, 'Simulator loop started.')}
            className="h-10 px-4 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-45 text-[#F7F5EF] text-xs font-medium cursor-pointer"
          >
            Start Loop
          </button>
          <button
            type="button"
            disabled={busy || !audit?.simulator.running}
            onClick={() => sendSimAction({ action: 'stop' }, 'Simulator loop paused.')}
            className="h-10 px-4 border border-[#A52B32] text-[#A52B32] hover:bg-[#A52B32]/8 disabled:opacity-45 text-xs font-medium cursor-pointer"
          >
            Pause Loop
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => sendSimAction({ action: 'reset' }, 'Demo fixture reset.')}
            className="h-10 px-4 border border-[#DCD6C8] text-[#16211C] hover:bg-[#EEEAE0] disabled:opacity-45 text-xs font-medium cursor-pointer"
          >
            Reset Demo
          </button>
        </div>
      </section>

      {statusMsg && (
        <p
          role="status"
          className={`text-xs font-medium px-4 py-3 ${
            statusMsg.type === 'ok'
              ? 'bg-[#173F32]/10 text-[#173F32]'
              : 'bg-[#A52B32]/10 text-[#A52B32]'
          }`}
        >
          {statusMsg.text}
        </p>
      )}

      {/* Infrastructure Overview */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-[#FFFFFF] border border-[#DCD6C8] divide-y lg:divide-y-0 lg:divide-x divide-[#EEEAE0]">
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Storage &amp; Instance</p>
          <p className="font-mono-tabular text-sm font-semibold text-[#16211C] mt-1">
            {audit?.storageMode || health?.storageMode}
          </p>
          <p className="font-mono-tabular text-[11px] text-[#56635B] mt-0.5 truncate">
            {audit?.instanceId}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Redis Adapter</p>
          <p className="font-mono-tabular text-sm font-semibold text-[#16211C] mt-1">
            {audit?.redisAdapter || 'standalone'}
          </p>
          <p className="text-[11px] text-[#56635B] mt-0.5">Multi-node pub/sub</p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Connected Sockets</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#173F32] mt-1">
            {audit?.connectedSockets ?? 0}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-[#56635B]">Registered Users</p>
          <p className="font-mono-tabular text-2xl font-semibold text-[#16211C] mt-1">
            {audit?.userCount ?? 0}
          </p>
        </div>
      </section>

      {/* Real-World Cricket API Status */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-semibold text-[#16211C]">
            Real-World Cricket API Status:{' '}
            <span className={apiStatus?.status === 'ok' ? 'text-[#173F32]' : 'text-[#A52B32]'}>
              {apiStatus?.status || 'unknown'}
            </span>
          </p>
          <p className="text-xs text-[#56635B]">
            {apiStatus?.message || 'Status unavailable.'}
          </p>
        </div>
        <button
          type="button"
          disabled={syncingReal}
          onClick={() => void syncRealData()}
          className="h-9 px-4 border border-[#173F32] text-[#173F32] hover:bg-[#EEEAE0] text-xs font-medium shrink-0 cursor-pointer disabled:opacity-50"
        >
          {syncingReal ? 'Syncing...' : 'Sync Real Feed'}
        </button>
      </section>

      {/* Simulator Pace & Manual Ball Injector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-5">
          <h2 className="text-xl font-semibold text-[#16211C]">Simulator Cadence</h2>
          <div className="space-y-2">
            <div className="flex justify-between text-xs">
              <span className="text-[#56635B]">Interval between balls (max 3000ms)</span>
              <span className="font-mono-tabular font-semibold text-[#16211C]">{intervalMs} ms</span>
            </div>
            <input
              type="range"
              min={800}
              max={3000}
              step={100}
              value={intervalMs}
              onChange={(e) => setIntervalMs(Number(e.target.value))}
              className="w-full accent-[#173F32]"
            />
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              sendSimAction({ action: 'interval', intervalMs }, `Interval set to ${intervalMs}ms.`)
            }
            className="h-10 px-4 border border-[#173F32] text-[#173F32] hover:bg-[#173F32] hover:text-[#F7F5EF] text-xs font-medium transition-colors cursor-pointer"
          >
            Apply Cadence
          </button>
          <p className="text-xs font-mono-tabular text-[#56635B]">
            Ticks processed: {audit?.simulator.tickCount ?? 0}
          </p>
        </section>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendSimAction(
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
          className="lg:col-span-7 bg-[#FFFFFF] border border-[#DCD6C8] p-6 space-y-4"
        >
          <h2 className="text-xl font-semibold text-[#16211C]">Inject Delivery</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="adm-runs" className="block text-xs text-[#56635B] mb-1">
                Runs off bat
              </label>
              <select
                id="adm-runs"
                value={customRuns}
                onChange={(e) => setCustomRuns(Number(e.target.value))}
                className="w-full h-10 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm"
              >
                {[0, 1, 2, 3, 4, 6].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="adm-extra" className="block text-xs text-[#56635B] mb-1">
                Extra type
              </label>
              <select
                id="adm-extra"
                value={customExtra}
                onChange={(e) =>
                  setCustomExtra(e.target.value as 'none' | 'wide' | 'noball' | 'bye' | 'legbye')
                }
                className="w-full h-10 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm"
              >
                <option value="none">None (legal)</option>
                <option value="wide">Wide (+1)</option>
                <option value="noball">No Ball (+1)</option>
                <option value="bye">Bye (+1)</option>
                <option value="legbye">Leg Bye (+1)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 text-sm text-[#A52B32] font-medium pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={customWicket}
                onChange={(e) => setCustomWicket(e.target.checked)}
                className="accent-[#A52B32]"
              />
              Record Wicket
            </label>
          </div>
          <input
            type="text"
            value={customNote}
            onChange={(e) => setCustomNote(e.target.value)}
            maxLength={200}
            placeholder="Optional factual commentary line"
            className="w-full h-10 px-3 bg-[#F7F5EF] border border-[#DCD6C8] text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="h-10 px-5 bg-[#173F32] hover:bg-[#102D25] disabled:opacity-55 text-[#F7F5EF] text-xs font-medium cursor-pointer"
          >
            Persist &amp; Broadcast Delivery
          </button>
        </form>
      </div>

      {/* Chat Reports Queue */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DCD6C8] bg-[#F7F5EF] flex items-center justify-between">
          <h2 className="font-sans text-sm font-semibold text-[#16211C]">
            Moderation Reports Queue ({reports.length})
          </h2>
          <button
            type="button"
            onClick={loadAdminData}
            className="text-xs font-medium text-[#173F32] hover:underline cursor-pointer"
          >
            Refresh
          </button>
        </div>
        <div className="divide-y divide-[#EEEAE0] max-h-60 overflow-y-auto">
          {reports.length === 0 ? (
            <p className="p-6 text-xs text-[#56635B]">No open chat reports.</p>
          ) : (
            reports.map((r) => (
              <div
                key={r.id}
                className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <p className="font-medium text-[#16211C]">
                    {r.reportedUserName} <span className="text-[#A52B32]">({r.reason})</span>
                  </p>
                  <p className="text-[#56635B] truncate">&ldquo;{r.messageSnapshot}&rdquo;</p>
                </div>
                <button
                  type="button"
                  onClick={() => applyAdminMute(r.reportedUserId, r.reportedUserName)}
                  className="h-8 px-3 border border-[#A52B32] text-[#A52B32] hover:bg-[#A52B32]/8 inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <ShieldBan className="w-3.5 h-3.5" />
                  Mute 30m
                </button>
              </div>
            ))
          )}
        </div>
      </section>

      {/* Audit Logs */}
      <section className="bg-[#FFFFFF] border border-[#DCD6C8] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#DCD6C8] bg-[#F7F5EF]">
          <h2 className="font-sans text-sm font-semibold text-[#16211C]">
            Security &amp; Match Audit Log
          </h2>
        </div>
        <div className="divide-y divide-[#EEEAE0] max-h-64 overflow-y-auto">
          {(audit?.logs || []).length === 0 ? (
            <p className="p-6 text-xs text-[#56635B]">No audit entries logged yet.</p>
          ) : (
            (audit?.logs || []).map((log) => (
              <div
                key={log.id}
                className="px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium text-[#16211C]">{log.type.replace('_', ' ')}</span>
                  <span aria-hidden="true" className="text-[#DCD6C8]">·</span>
                  <span className="text-[#56635B]">{log.actor}</span>
                  <span aria-hidden="true" className="text-[#DCD6C8]">·</span>
                  <span className="text-[#16211C]">{log.detail}</span>
                </div>
                <span className="font-mono-tabular text-[#56635B] shrink-0">
                  {new Date(log.createdAt).toLocaleTimeString()}
                </span>
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
