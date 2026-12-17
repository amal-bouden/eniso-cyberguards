'use client';

import React from 'react';
import { Trophy, Shield, Users, Medal, Crown } from 'lucide-react';

export interface LeaderboardTeam {
  rank: number;
  id: string;
  name: string;
  code?: string;
  captainId: string;
  solvedCount: number;
  totalPoints: number;
  members: Array<{ id: string; username: string; isCaptain?: boolean }>;
  lastSolveTime: string;
}

interface TeamScoreboardTableProps {
  teams: LeaderboardTeam[];
}

export default function TeamScoreboardTable({ teams }: TeamScoreboardTableProps) {
  if (teams.length === 0) {
    return (
      <div className="surface-card p-12 text-center space-y-3">
        <Users className="w-8 h-8 text-slate-500 mx-auto" />
        <h4 className="text-sm font-mono-code font-bold text-slate-300">NO SQUADS REGISTERED YET</h4>
        <p className="text-xs font-mono-code text-slate-500 max-w-sm mx-auto">
          Form a squad on the Challenges page to compete in Operation Gh0st Medal!
        </p>
      </div>
    );
  }

  const getRankBadge = (rank: number) => {
    if (rank === 1) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono-code font-bold bg-amber-950/80 text-amber-300 border border-amber-600/60 shadow-sm shadow-amber-950/50">
          <Medal className="w-3 h-3 text-amber-400" /> 1ST
        </span>
      );
    }
    if (rank === 2) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono-code font-bold bg-slate-800 text-slate-200 border border-slate-500/50">
          <Medal className="w-3 h-3 text-slate-300" /> 2ND
        </span>
      );
    }
    if (rank === 3) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-mono-code font-bold bg-amber-950/50 text-amber-600 border border-amber-800/40">
          <Medal className="w-3 h-3 text-amber-600" /> 3RD
        </span>
      );
    }
    return (
      <span className="text-xs font-mono-code text-slate-400 font-bold px-2">
        #{rank}
      </span>
    );
  };

  return (
    <div className="surface-card overflow-hidden">
      <div className="p-4 border-b border-[#1e293b] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          <h2 className="text-xs font-mono-code font-bold text-white uppercase tracking-wider">
            OPERATION GH0ST MEDAL — SQUAD STANDINGS
          </h2>
        </div>
        <span className="text-[11px] font-mono-code text-slate-400">
          {teams.length} Squad{teams.length !== 1 ? 's' : ''} Competing
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead>
            <tr className="border-b border-[#1e293b] text-[10px] font-mono-code text-slate-400 uppercase tracking-wider bg-[#0b101e]/60">
              <th className="py-3 px-4 w-16">RANK</th>
              <th className="py-3 px-4">SQUAD</th>
              <th className="py-3 px-4">OPERATIVES</th>
              <th className="py-3 px-4 text-center">SOLVES</th>
              <th className="py-3 px-4 text-right">POINTS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#1e293b] text-xs font-mono-code">
            {teams.map((t) => (
              <tr
                key={t.id}
                className={`transition-colors hover:bg-[#131d33]/50 ${
                  t.rank === 1
                    ? 'bg-amber-950/10'
                    : t.rank === 2
                    ? 'bg-slate-800/10'
                    : t.rank === 3
                    ? 'bg-amber-950/5'
                    : ''
                }`}
              >
                <td className="py-3.5 px-4">{getRankBadge(t.rank)}</td>

                <td className="py-3.5 px-4 font-bold text-white flex items-center gap-2">
                  <Shield className="w-4 h-4 text-blue-400 shrink-0" />
                  <span>{t.name}</span>
                </td>

                <td className="py-3.5 px-4">
                  <div className="flex flex-wrap gap-1">
                    {t.members.map((m) => (
                      <span
                        key={m.id}
                        className="text-[10px] px-1.5 py-0.2 rounded bg-[#0b0f19] border border-slate-700/60 text-slate-300 flex items-center gap-0.5"
                      >
                        {m.isCaptain && <Crown className="w-2.5 h-2.5 text-amber-400" />}
                        @{m.username}
                      </span>
                    ))}
                  </div>
                </td>

                <td className="py-3.5 px-4 text-center text-slate-300">
                  <span className="px-2 py-0.5 rounded bg-[#070b14] border border-[#1e293b] font-bold">
                    {t.solvedCount} / 15
                  </span>
                </td>

                <td className="py-3.5 px-4 text-right">
                  <span className="text-sm font-bold text-amber-400">{t.totalPoints.toLocaleString()}</span>
                  <span className="text-[10px] text-slate-500 ml-1">pts</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
