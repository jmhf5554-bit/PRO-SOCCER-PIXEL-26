import React, { useEffect, useMemo, useState } from 'react';
import { AudioFX } from '../audio/sound';
import { getAllLeagues, getAllTeams, subscribeCustomStudio } from '../data/customStudio';
import { LeagueSpec, TeamSpec } from '../types';
import { ClubCrest, KitSwatch } from './ClubPreview';

interface TeamPickerModalProps {
  open: boolean;
  title: string;
  selectedTeamId: string;
  leagues?: LeagueSpec[];
  teams?: TeamSpec[];
  initialLeagueId?: string;
  onSelect: (team: TeamSpec, leagueId: string) => void;
  onClose: () => void;
}

export const TeamPickerModal: React.FC<TeamPickerModalProps> = ({
  open,
  title,
  selectedTeamId,
  leagues,
  teams,
  initialLeagueId,
  onSelect,
  onClose
}) => {
  const [studioTick, setStudioTick] = useState(0);
  useEffect(() => subscribeCustomStudio(() => setStudioTick((v) => v + 1)), []);

  const availableLeagues = useMemo(() => leagues || getAllLeagues(), [leagues, studioTick]);
  const availableTeams = useMemo(() => teams || getAllTeams(), [teams, studioTick]);

  const [leagueId, setLeagueId] = useState<string>(
    initialLeagueId || availableLeagues[0]?.id || 'brasileirao'
  );
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (open) {
      if (initialLeagueId) setLeagueId(initialLeagueId);
      setQuery('');
    }
  }, [open, initialLeagueId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const filteredTeams = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return availableTeams.filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.abbr.toLowerCase().includes(q)
      );
    }
    if (teams) return teams;
    return availableTeams.filter((t) => t.leagueId === leagueId);
  }, [availableTeams, teams, leagueId, query]);

  const handleRandomPick = () => {
    const pool = filteredTeams.length > 0 ? filteredTeams : availableTeams;
    if (pool.length === 0) return;
    const pick = pool[Math.floor(Math.random() * pool.length)];
    AudioFX.playSelectBeep(true);
    onSelect(pick, pick.leagueId);
    onClose();
  };

  if (!open) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl bg-slate-950 border border-amber-400/35 rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5 shadow-2xl max-h-[92dvh]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3">
          <div>
            <h3 className="font-display text-lg sm:text-xl font-black text-amber-400 uppercase tracking-tight">
              {title}
            </h3>
            <p className="text-xs text-slate-400">
              Toque ou clique no escudo para escolher ({filteredTeams.length} clubes visíveis)
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleRandomPick}
              className="min-h-[44px] px-3.5 rounded-xl bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/45 text-xs font-extrabold text-emerald-200 cursor-pointer transition"
            >
              Sortear Clube
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-bold text-white cursor-pointer"
            >
              Fechar
            </button>
          </div>
        </div>

        {/* Search + League Filter */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="relative">
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar clube pelo nome ou sigla (ex: FLA, PAL, Real)..."
              className="w-full min-h-[44px] bg-slate-900 border border-white/15 rounded-xl pl-3.5 pr-9 text-xs font-semibold text-white placeholder:text-slate-500"
            />
            {query && (
              <button
                type="button"
                aria-label="Limpar busca"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 cursor-pointer"
              >
                ×
              </button>
            )}
          </div>

          {!teams && (
            <select
              value={leagueId}
              onChange={(e) => setLeagueId(e.target.value)}
              disabled={Boolean(query.trim())}
              className="w-full min-h-[44px] bg-slate-900 border border-white/15 rounded-xl px-3.5 text-xs font-bold text-white disabled:opacity-50"
            >
              {availableLeagues.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Visual FIFA-Style Club Crest Gallery */}
        <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-3 overflow-y-auto pr-1 py-1">
          {filteredTeams.length === 0 ? (
            <div className="col-span-full py-10 text-center text-xs text-slate-400">
              Nenhum clube encontrado para "{query}".
            </div>
          ) : (
            filteredTeams.map((t) => {
              const selected = t.id === selectedTeamId;
              const lgName = availableLeagues.find((l) => l.id === t.leagueId)?.name;
              const topStars = t.players.slice(2, 5).map((p) => p.name).join(' · ');
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    AudioFX.playSelectBeep(true);
                    onSelect(t, t.leagueId);
                    onClose();
                  }}
                  className={`relative min-h-[146px] p-3 rounded-2xl border flex flex-col items-center justify-between gap-2 text-center transition cursor-pointer ${
                    selected
                      ? 'bg-gradient-to-b from-emerald-950/90 to-slate-900 border-amber-400 ring-2 ring-amber-400/45 shadow-xl'
                      : 'bg-slate-900/80 border-white/10 hover:border-cyan-400/75 hover:bg-slate-900'
                  }`}
                >
                  <div className="absolute top-2 right-2">
                    <KitSwatch team={t} className="w-5 h-5" />
                  </div>
                  <div className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-slate-950/90 border border-amber-400/40 font-mono text-[10px] font-black text-amber-300">
                    {t.ovr}
                  </div>
                  <ClubCrest team={t} className="w-16 h-16 mt-2 drop-shadow-lg" />
                  <div className="w-full space-y-0.5">
                    <div className="text-xs font-extrabold text-white truncate">{t.name}</div>
                    <div className="text-[10px] text-slate-400 font-mono truncate">
                      {t.abbr}
                      {query.trim() && lgName ? ` · ${lgName.split('(')[0].trim()}` : ''}
                    </div>
                    <div className="text-[9px] text-cyan-300/80 truncate">{topStars}</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
