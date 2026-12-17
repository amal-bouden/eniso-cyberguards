'use client';

import React, { useState, useEffect } from 'react';
import { Users, UserPlus, Copy, Check, LogOut, Shield, Crown, X } from 'lucide-react';

interface TeamMember {
  id: string;
  username: string;
  role: string;
  isCaptain?: boolean;
}

interface TeamData {
  id: string;
  name: string;
  code: string;
  captainId: string;
  isCaptain: boolean;
  totalPoints: number;
  solveCount: number;
  members: TeamMember[];
}

interface TeamBarProps {
  onTeamUpdated?: () => void;
}

export default function TeamBar({ onTeamUpdated }: TeamBarProps) {
  const [team, setTeam] = useState<TeamData | null>(null);
  const [loading, setLoading] = useState(true);
  const [modalMode, setModalMode] = useState<'create' | 'join' | null>(null);
  const [inputVal, setInputVal] = useState('');
  const [error, setError] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [squadEventEnded, setSquadEventEnded] = useState(false);

  const fetchTeam = async () => {
    try {
      const res = await fetch('/api/team');
      if (res.ok) {
        const data = await res.json();
        setTeam(data.team || null);
        setSquadEventEnded(!!data.squadEvent?.ended);
      }
    } catch {
      setTeam(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTeam();
  }, []);

  const handleCopyCode = () => {
    if (!team) return;
    navigator.clipboard.writeText(team.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputVal.trim()) return;

    setError('');
    setActionLoading(true);

    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          modalMode === 'create'
            ? { action: 'create', name: inputVal }
            : { action: 'join', code: inputVal }
        ),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Operation failed');
        return;
      }

      setModalMode(null);
      setInputVal('');
      await fetchTeam();
      onTeamUpdated?.();
    } catch {
      setError('An error occurred. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleLeave = async () => {
    if (!confirm('Are you sure you want to leave your team?')) return;
    try {
      const res = await fetch('/api/team', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'leave' }),
      });
      if (res.ok) {
        await fetchTeam();
        onTeamUpdated?.();
      }
    } catch (e) {
      console.error(e);
    }
  };

  if (loading) return null;

  return (
    <div className="w-full">
      {team ? (
        // Active Team Bar
        <div className="p-4 rounded-xl bg-[#0c1427] border border-blue-900/40 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-lg">
          <div className="flex flex-wrap items-center gap-3">
            <div className="p-2 rounded-lg bg-blue-950/80 border border-blue-700/50 text-blue-400">
              <Shield className="w-5 h-5" />
            </div>

            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono-code font-bold uppercase tracking-wider text-blue-400 px-2 py-0.5 rounded bg-blue-950/80 border border-blue-800/60">
                  OPERATION GH0ST MEDAL SQUAD
                </span>
                {squadEventEnded && (
                  <span className="text-[10px] font-mono-code text-slate-300 px-1.5 py-0.5 rounded bg-slate-800/80 border border-slate-600/60">
                    EVENT ENDED: SCORES FROZEN
                  </span>
                )}
                {team.isCaptain && (
                  <span className="text-[10px] font-mono-code text-amber-300 flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-800/60">
                    <Crown className="w-3 h-3 text-amber-400" /> SQUAD CAPTAIN
                  </span>
                )}
              </div>
              <h3 className="text-base font-mono-code font-bold text-white tracking-tight mt-0.5">
                {team.name}
              </h3>
            </div>

            {/* Team Join Passcode badge with one-click copy */}
            <div className="flex items-center gap-1.5 ml-0 md:ml-4 px-3 py-1.5 rounded-lg bg-[#070b14] border border-[#1e293b]">
              <span className="text-[11px] font-mono-code text-slate-400">SQUAD CODE:</span>
              <span className="text-xs font-mono-code font-bold text-emerald-400 tracking-wider">
                {team.code}
              </span>
              <button
                onClick={handleCopyCode}
                title="Copy Team Passcode for your squad"
                className="p-1 hover:text-white text-slate-400 transition-colors cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Roster of members */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-mono-code text-slate-400">OPERATIVES:</span>
              <div className="flex flex-wrap items-center gap-1">
                {team.members.map((m) => (
                  <span
                    key={m.id}
                    className="text-[11px] font-mono-code px-2 py-0.5 rounded bg-[#131d33] border border-slate-700/60 text-slate-200 inline-flex items-center gap-1"
                  >
                    {m.isCaptain && <Crown className="w-3 h-3 text-amber-400 shrink-0" />}
                    @{m.username}
                  </span>
                ))}
              </div>
            </div>

            <button
              onClick={handleLeave}
              className="text-xs font-mono-code px-3 py-1 rounded bg-rose-950/40 hover:bg-rose-900/60 border border-rose-800/60 text-rose-300 flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <LogOut className="w-3 h-3" /> Leave Squad
            </button>
          </div>
        </div>
      ) : (
        // No Team Banner
        <div className="p-4 rounded-xl bg-[#0c1427]/90 border border-blue-900/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-md">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-lg bg-blue-950/80 border border-blue-800/40 text-blue-400 shrink-0">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-mono-code font-bold text-white tracking-tight flex items-center gap-2">
                <span>OPERATION GH0ST MEDAL: TEAM MODE</span>
                {squadEventEnded ? (
                  <span className="text-[10px] text-slate-300 font-medium px-2 py-0.5 rounded bg-slate-800/80 border border-slate-600/60">
                    EVENT ENDED
                  </span>
                ) : (
                  <span className="text-[10px] text-emerald-400 font-medium px-2 py-0.5 rounded bg-emerald-950/60 border border-emerald-800/60">
                    ACTIVE COMPETITION
                  </span>
                )}
              </h3>
              <p className="text-xs font-mono-code text-slate-400 mt-0.5">
                {squadEventEnded
                  ? 'The squad event is over and the Team Scoreboard is frozen. Its challenges are now open for solo practice.'
                  : 'Form a squad with up to 5 operatives to play. Shared solves count toward the Team Scoreboard. Solo play opens when the event ends.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => {
                setModalMode('create');
                setError('');
                setInputVal('');
              }}
              className="px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-mono-code font-bold text-xs tracking-wide transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5" /> CREATE SQUAD
            </button>
            <button
              onClick={() => {
                setModalMode('join');
                setError('');
                setInputVal('');
              }}
              className="px-3.5 py-1.5 rounded-lg bg-[#131d33] hover:bg-[#1a2744] border border-[#27375c] text-blue-300 font-mono-code font-bold text-xs tracking-wide transition-all shadow-sm flex items-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" /> JOIN SQUAD
            </button>
          </div>
        </div>
      )}

      {/* Team Creation / Joining Modal */}
      {modalMode && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md surface-card p-6 space-y-4 rounded-xl border border-blue-900/60">
            <div className="flex items-center justify-between border-b border-[#1e293b] pb-3">
              <h3 className="text-sm font-mono-code font-bold text-white uppercase tracking-wider flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-400" />
                {modalMode === 'create' ? 'Create a Competition Squad' : 'Join an Existing Squad'}
              </h3>
              <button
                onClick={() => setModalMode(null)}
                aria-label="Close modal"
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="p-2.5 rounded bg-rose-950/80 border border-rose-800 text-rose-300 text-xs font-mono-code">
                {error}
              </div>
            )}

            <form onSubmit={handleAction} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-mono-code text-slate-300 font-medium">
                  {modalMode === 'create' ? 'SQUAD / TEAM NAME' : 'SQUAD PASSCODE (FROM CAPTAIN)'}
                </label>
                <input
                  type="text"
                  value={inputVal}
                  onChange={(e) => setInputVal(e.target.value)}
                  placeholder={modalMode === 'create' ? 'e.g. SpartanGhosts' : 'e.g. GHOST-7A9K'}
                  className="w-full bg-[#0b0f19] border border-[#1e293b] focus:border-blue-500 rounded-lg px-3.5 py-2 text-xs font-mono-code text-white placeholder:text-slate-500 outline-none transition-all"
                  autoFocus
                />
                <p className="text-[11px] font-mono-code text-slate-400">
                  {modalMode === 'create'
                    ? 'As captain, you will receive a unique squad passcode to share with your teammates.'
                    : 'Enter the code given to you by your squad captain.'}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalMode(null)}
                  className="px-3 py-1.5 text-xs font-mono-code text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionLoading}
                  className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-mono-code font-bold text-xs tracking-wide transition-all disabled:opacity-50"
                >
                  {actionLoading ? 'PROCESSING...' : modalMode === 'create' ? 'CREATE SQUAD' : 'JOIN SQUAD'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
