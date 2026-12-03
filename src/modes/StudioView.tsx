import React, { useEffect, useMemo, useState } from 'react';
import { AudioFX } from '../audio/sound';
import { ClubCrest, KitSwatch, PlayerSpritePreview } from '../components/ClubPreview';
import {
  CUSTOM_LEAGUE_ID,
  deleteCustomClub,
  deleteCustomTournament,
  getAllTeams,
  getCustomClubs,
  getCustomTournaments,
  saveCustomClub,
  saveCustomTournament,
  subscribeCustomStudio
} from '../data/customStudio';
import { TEAMS } from '../data/leagues';
import {
  CrestPattern,
  CustomTournamentSpec,
  HairStyleId,
  KitPattern,
  PlayerRole,
  PlayerSpec,
  SkinToneId,
  SquadFormat,
  TeamSpec
} from '../types';

interface Props {
  onBack: () => void;
  onPlayCustomClub?: (club: TeamSpec) => void;
  onPlayCustomTournament?: (tournament: CustomTournamentSpec) => void;
}

const CREST_PATTERNS: { id: CrestPattern; label: string }[] = [
  { id: 'shield_hoops', label: 'Faixas Horizontais' },
  { id: 'shield_stripes', label: 'Listras Verticais' },
  { id: 'shield_sash', label: 'Faixa Diagonal' },
  { id: 'shield_tricolor', label: 'Tricolor' },
  { id: 'shield_star', label: 'Estrela Central' },
  { id: 'shield_circle', label: 'Escudo Circular' },
  { id: 'shield_cross', label: 'Cruz de Malta' },
  { id: 'flag_national', label: 'Bandeira' }
];

const KIT_PATTERNS: { id: KitPattern; label: string }[] = [
  { id: 'solid_trim', label: 'Lisa c/ Gola' },
  { id: 'stripes_v', label: 'Listras Verticais' },
  { id: 'hoops', label: 'Listras Horizontais' },
  { id: 'tricolor_v', label: 'Tricolor Vertical' },
  { id: 'chest_band', label: 'Faixa no Peito' },
  { id: 'sash', label: 'Faixa Diagonal' }
];

const COLOR_SWATCHES = [
  '#dc2626',
  '#10b981',
  '#0e6b38',
  '#1d4ed8',
  '#0284c7',
  '#facc15',
  '#f97316',
  '#7c1d34',
  '#7e22ce',
  '#ec4899',
  '#111827',
  '#f8fafc'
];

const SKIN_OPTIONS: { id: SkinToneId; label: string }[] = [
  { id: 'fair', label: 'Clara' },
  { id: 'olive', label: 'Oliva' },
  { id: 'tan', label: 'Parda' },
  { id: 'brown', label: 'Morena' },
  { id: 'dark', label: 'Negra' }
];

const HAIR_OPTIONS: { id: HairStyleId; label: string }[] = [
  { id: 'short_fade', label: 'Degradê' },
  { id: 'short_parted', label: 'Clássico' },
  { id: 'curly_afro', label: 'Black Power' },
  { id: 'curly_tips', label: 'Platinado Pontas' },
  { id: 'platinum_fade', label: 'Nevou' },
  { id: 'dreads', label: 'Dreads' },
  { id: 'mohawk', label: 'Moicano' },
  { id: 'shaggy', label: 'Longo' },
  { id: 'bald', label: 'Careca' }
];

function createDefaultPlayers(abbr: string, baseOvr: number): PlayerSpec[] {
  const roles: { num: number; name: string; role: PlayerRole; hair: HairStyleId; skin: SkinToneId }[] = [
    { num: 1, name: `${abbr} Muralha`, role: 'GOL', hair: 'short_fade', skin: 'olive' },
    { num: 4, name: `${abbr} Xerife`, role: 'ZAG', hair: 'bald', skin: 'brown' },
    { num: 8, name: `${abbr} Maestro`, role: 'MEI', hair: 'short_parted', skin: 'fair' },
    { num: 10, name: `${abbr} Camisa 10`, role: 'MEI', hair: 'platinum_fade', skin: 'tan' },
    { num: 9, name: `${abbr} Artilheiro`, role: 'ATA', hair: 'mohawk', skin: 'brown' },
    { num: 11, name: `${abbr} Raio`, role: 'ATA', hair: 'dreads', skin: 'dark' }
  ];
  return roles.map((r, i) => ({
    num: r.num,
    name: r.name,
    role: r.role,
    skin: r.skin,
    hair: r.hair,
    hairColor: r.hair === 'platinum_fade' ? '#f5f5f4' : '#1b1512',
    boots: i % 2 === 0 ? '#facc15' : '#22d3ee',
    ovr: Math.min(94, Math.max(55, baseOvr + (i === 3 || i === 4 ? 2 : 0))),
    pace: Math.min(95, baseOvr + 2),
    shooting: Math.min(95, baseOvr + (r.role === 'ATA' ? 3 : 0)),
    passing: Math.min(95, baseOvr + (r.role === 'MEI' ? 3 : 0)),
    dribbling: Math.min(95, baseOvr + 1)
  }));
}

function createEmptyClubDraft(): TeamSpec {
  const id = `custom_club_${Date.now()}`;
  return {
    id,
    leagueId: CUSTOM_LEAGUE_ID,
    name: 'Atlético Pixel',
    abbr: 'APX',
    ovr: 81,
    crest: {
      pattern: 'shield_stripes',
      primary: '#10b981',
      secondary: '#111827',
      accent: '#facc15',
      stars: 2
    },
    kit: {
      pattern: 'stripes_v',
      c1: '#10b981',
      c2: '#111827',
      c3: '#f8fafc',
      shorts: '#111827',
      socks: '#10b981',
      gk: '#facc15',
      gk2: '#a16207',
      awayC1: '#f8fafc',
      awayC2: '#10b981',
      awayShorts: '#f8fafc',
      awaySocks: '#10b981'
    },
    players: createDefaultPlayers('APX', 81)
  };
}

export const StudioView: React.FC<Props> = ({
  onBack,
  onPlayCustomClub,
  onPlayCustomTournament
}) => {
  const [tab, setTab] = useState<'clubs' | 'tournaments'>('clubs');
  const [customClubs, setCustomClubs] = useState<TeamSpec[]>(() => getCustomClubs());
  const [customTournaments, setCustomTournaments] = useState<CustomTournamentSpec[]>(() =>
    getCustomTournaments()
  );

  useEffect(() => {
    return subscribeCustomStudio(() => {
      setCustomClubs(getCustomClubs());
      setCustomTournaments(getCustomTournaments());
    });
  }, []);

  // Club editor state
  const [clubDraft, setClubDraft] = useState<TeamSpec>(() => createEmptyClubDraft());
  const [previewAway, setPreviewAway] = useState(false);
  const [editingPlayerIdx, setEditingPlayerIdx] = useState(4);
  const [clubNotice, setClubNotice] = useState('');

  // Tournament editor state
  const [tourId, setTourId] = useState<string>(() => `custom_tour_${Date.now()}`);
  const [tourName, setTourName] = useState('Copa Pixel dos Campeões');
  const [tourFormat, setTourFormat] = useState<'league' | 'knockout'>('knockout');
  const [tourSquadSize, setTourSquadSize] = useState<SquadFormat>(5);
  const [tourTeamIds, setTourTeamIds] = useState<string[]>(() => {
    const seededCustom = getCustomClubs().map((c) => c.id);
    const official = TEAMS.filter((t) => t.leagueId === 'brasileirao').slice(0, Math.max(0, 8 - seededCustom.length)).map((t) => t.id);
    return [...seededCustom, ...official].slice(0, 8);
  });
  const [tourSearch, setTourSearch] = useState('');
  const [tourNotice, setTourNotice] = useState('');

  const allTeams = useMemo(() => getAllTeams(), [customClubs]);

  const activePlayer = clubDraft.players[editingPlayerIdx] || clubDraft.players[0];

  const handleSaveClub = () => {
    if (!clubDraft.name.trim()) {
      setClubNotice('Informe o nome do clube.');
      return;
    }
    const cleanAbbr = (clubDraft.abbr || clubDraft.name.slice(0, 3)).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'CLB';
    const avgOvr = Math.round(
      clubDraft.players.reduce((sum, p) => sum + p.ovr, 0) / Math.max(1, clubDraft.players.length)
    );
    const saved: TeamSpec = {
      ...clubDraft,
      name: clubDraft.name.trim(),
      abbr: cleanAbbr,
      ovr: avgOvr,
      leagueId: CUSTOM_LEAGUE_ID
    };
    saveCustomClub(saved);
    AudioFX.playSelectBeep(true);
    setClubDraft(saved);
    setClubNotice(`Clube "${saved.name}" salvo e disponível em todos os modos!`);
  };

  const handleEditExistingClub = (c: TeamSpec) => {
    AudioFX.playSelectBeep(false);
    const sixPlayers = c.players.length >= 6 ? c.players : [...c.players, createDefaultPlayers(c.abbr, c.ovr)[5]];
    setClubDraft({ ...c, players: sixPlayers });
    setClubNotice('');
  };

  const handleSaveTournament = (launchAfter = false) => {
    if (!tourName.trim()) {
      setTourNotice('Informe um nome para o torneio.');
      return;
    }
    if (tourTeamIds.length < 4) {
      setTourNotice('Selecione pelo menos 4 clubes para criar o torneio.');
      return;
    }
    const finalCount =
      tourFormat === 'knockout'
        ? tourTeamIds.length >= 16
          ? 16
          : tourTeamIds.length >= 8
          ? 8
          : 4
        : tourTeamIds.length;
    const trimmedIds = tourTeamIds.slice(0, finalCount);
    const spec: CustomTournamentSpec = {
      id: tourId,
      name: tourName.trim(),
      format: tourFormat,
      squadSize: tourSquadSize,
      teamIds: trimmedIds,
      createdAt: Date.now()
    };
    saveCustomTournament(spec);
    AudioFX.playSelectBeep(true);
    setTourNotice(`Torneio "${spec.name}" salvo com ${trimmedIds.length} clubes (${tourSquadSize}v${tourSquadSize})!`);
    if (launchAfter && onPlayCustomTournament) {
      onPlayCustomTournament(spec);
    }
  };

  const filteredPoolTeams = useMemo(() => {
    const q = tourSearch.trim().toLowerCase();
    if (!q) return allTeams.slice(0, 48);
    return allTeams
      .filter(
        (t) =>
          t.name.toLowerCase().includes(q) ||
          t.abbr.toLowerCase().includes(q) ||
          t.leagueId.toLowerCase().includes(q)
      )
      .slice(0, 48);
  }, [allTeams, tourSearch]);

  const toggleTeamInTournament = (teamId: string) => {
    AudioFX.playSelectBeep(false);
    setTourTeamIds((prev) => {
      if (prev.includes(teamId)) return prev.filter((id) => id !== teamId);
      if (prev.length >= 16) return prev;
      return [...prev, teamId];
    });
  };

  const updatePlayer = (idx: number, patch: Partial<PlayerSpec>) => {
    setClubDraft((prev) => ({
      ...prev,
      players: prev.players.map((p, i) => (i === idx ? { ...p, ...patch } : p))
    }));
  };

  return (
    <div className="w-full min-h-[100dvh] bg-[#06110e]/95 backdrop-blur-xl p-4 sm:p-6 lg:p-8 text-slate-100 overflow-y-auto">
      <div className="max-w-7xl mx-auto space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="space-y-0.5">
            <div className="text-[11px] font-mono font-bold uppercase tracking-widest text-amber-400">
              Estúdio BRFC 16-Bit
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-black uppercase tracking-tight text-white">
              Editor de Clubes, Camisas &amp; Torneios
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                AudioFX.playSelectBeep(false);
                setTab('clubs');
              }}
              className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold uppercase tracking-wider cursor-pointer transition ${
                tab === 'clubs'
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'bg-slate-900 text-slate-300 border border-white/10 hover:text-white'
              }`}
            >
              Clubes &amp; Camisas ({customClubs.length})
            </button>
            <button
              type="button"
              onClick={() => {
                AudioFX.playSelectBeep(false);
                setTab('tournaments');
              }}
              className={`min-h-[40px] px-4 rounded-lg text-xs font-extrabold uppercase tracking-wider cursor-pointer transition ${
                tab === 'tournaments'
                  ? 'bg-amber-400 text-slate-950 shadow'
                  : 'bg-slate-900 text-slate-300 border border-white/10 hover:text-white'
              }`}
            >
              Torneios Próprios ({customTournaments.length})
            </button>
            <button
              type="button"
              onClick={onBack}
              className="min-h-[40px] px-4 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-bold text-white cursor-pointer"
            >
              Voltar ao Estádio
            </button>
          </div>
        </div>

        {/* ==================== TAB 1: CLUBS & KITS ==================== */}
        {tab === 'clubs' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Left Live Pixel Preview & Saved Clubs List */}
            <div className="lg:col-span-4 space-y-4">
              <div className="bg-[#0c181f] border border-emerald-400/30 rounded-xl p-5 space-y-4 shadow-xl">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-emerald-400 font-bold">
                    Prévia Pixel 16-Bit
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewAway((v) => !v)}
                    className="px-2.5 py-1 rounded bg-slate-900 border border-white/15 text-[11px] font-bold text-slate-200 cursor-pointer hover:border-amber-400"
                  >
                    Uniforme: {previewAway ? 'Reserva' : 'Titular'}
                  </button>
                </div>

                <div className="flex items-center justify-around bg-slate-950/80 border border-white/10 rounded-xl py-4 px-3">
                  <div className="flex flex-col items-center gap-1.5">
                    <ClubCrest team={clubDraft} className="w-20 h-20 drop-shadow-lg" />
                    <span className="font-mono text-xs font-black text-amber-300">{clubDraft.abbr || 'APX'}</span>
                  </div>
                  <div className="flex flex-col items-center gap-1">
                    <PlayerSpritePreview
                      player={activePlayer}
                      team={clubDraft}
                      useAway={previewAway}
                      className="w-24 h-28"
                      spriteScale={2.2}
                      action="celebrate"
                    />
                    <span className="text-[11px] font-bold text-white truncate max-w-[120px]">
                      #{activePlayer.num} {activePlayer.name}
                    </span>
                  </div>
                  <div className="flex flex-col items-center gap-2">
                    <KitSwatch team={clubDraft} useAway={false} className="w-8 h-8" />
                    <span className="text-[9px] text-slate-400 uppercase font-bold">1</span>
                    <KitSwatch team={clubDraft} useAway={true} className="w-8 h-8" />
                    <span className="text-[9px] text-slate-400 uppercase font-bold">2</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleSaveClub}
                    className="flex-1 min-h-[42px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-black uppercase tracking-wider text-slate-950 cursor-pointer shadow"
                  >
                    Salvar Clube
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(false);
                      setClubDraft(createEmptyClubDraft());
                      setClubNotice('');
                    }}
                    className="min-h-[42px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 cursor-pointer"
                  >
                    Novo
                  </button>
                </div>

                {onPlayCustomClub && customClubs.some((c) => c.id === clubDraft.id) && (
                  <button
                    type="button"
                    onClick={() => onPlayCustomClub(clubDraft)}
                    className="w-full min-h-[40px] rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-black uppercase tracking-wider text-slate-950 cursor-pointer"
                  >
                    Jogar Partida com {clubDraft.abbr} →
                  </button>
                )}

                {clubNotice && (
                  <div className="text-xs font-semibold text-emerald-300 bg-emerald-950/60 border border-emerald-500/35 rounded-lg px-3 py-2">
                    {clubNotice}
                  </div>
                )}
              </div>

              {/* Saved Custom Clubs */}
              <div className="bg-[#0c181f] border border-white/10 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                  Clubes Criados ({customClubs.length})
                </div>
                {customClubs.length === 0 ? (
                  <p className="text-xs text-slate-400">
                    Nenhum clube customizado salvo ainda. Edite ao lado e clique em Salvar Clube.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {customClubs.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 bg-slate-950/80 border border-white/10 rounded-lg px-3 py-2"
                      >
                        <button
                          type="button"
                          onClick={() => handleEditExistingClub(c)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <ClubCrest team={c} className="w-7 h-7" />
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-white truncate">{c.name}</div>
                            <div className="text-[10px] font-mono text-amber-300">
                              {c.abbr} · OVR {c.ovr}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteCustomClub(c.id)}
                          className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-800 text-[10px] font-bold text-rose-200 cursor-pointer"
                        >
                          Excluir
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Club Form: Identity, Crest, Kits, Roster */}
            <div className="lg:col-span-8 space-y-4">
              {/* Identity & Crest */}
              <div className="bg-[#0c181f] border border-white/10 rounded-xl p-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-[11px] font-bold uppercase text-slate-400">Nome do Clube</label>
                    <input
                      type="text"
                      maxLength={24}
                      value={clubDraft.name}
                      onChange={(e) => setClubDraft({ ...clubDraft, name: e.target.value })}
                      className="w-full min-h-[40px] bg-slate-950 border border-white/15 rounded-lg px-3 text-sm font-bold text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold uppercase text-slate-400">Sigla (3 Letras)</label>
                    <input
                      type="text"
                      maxLength={3}
                      value={clubDraft.abbr}
                      onChange={(e) =>
                        setClubDraft({ ...clubDraft, abbr: e.target.value.toUpperCase().slice(0, 3) })
                      }
                      className="w-full min-h-[40px] bg-slate-950 border border-white/15 rounded-lg px-3 text-sm font-mono font-black uppercase text-amber-300"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-white/10">
                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Desenho do Escudo</div>
                    <select
                      value={clubDraft.crest?.pattern || 'shield_stripes'}
                      onChange={(e) =>
                        setClubDraft({
                          ...clubDraft,
                          crest: {
                            pattern: e.target.value as CrestPattern,
                            primary: clubDraft.crest?.primary || clubDraft.kit.c1,
                            secondary: clubDraft.crest?.secondary || clubDraft.kit.c2,
                            accent: clubDraft.crest?.accent || '#facc15',
                            stars: clubDraft.crest?.stars ?? 1
                          }
                        })
                      }
                      className="w-full min-h-[38px] bg-slate-950 border border-white/15 rounded-lg px-3 text-xs font-bold text-white"
                    >
                      {CREST_PATTERNS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center justify-between gap-2 text-xs text-slate-300 pt-1">
                      <span>Estrelas no Escudo:</span>
                      <div className="flex gap-1">
                        {[0, 1, 2, 3, 5].map((st) => (
                          <button
                            key={st}
                            type="button"
                            onClick={() =>
                              setClubDraft({
                                ...clubDraft,
                                crest: {
                                  pattern: clubDraft.crest?.pattern || 'shield_stripes',
                                  primary: clubDraft.crest?.primary || clubDraft.kit.c1,
                                  secondary: clubDraft.crest?.secondary || clubDraft.kit.c2,
                                  accent: clubDraft.crest?.accent || '#facc15',
                                  stars: st
                                }
                              })
                            }
                            className={`px-2 py-1 rounded text-[11px] font-bold cursor-pointer ${
                              (clubDraft.crest?.stars ?? 1) === st
                                ? 'bg-amber-400 text-slate-950'
                                : 'bg-slate-900 text-slate-300 border border-white/10'
                            }`}
                          >
                            {st}★
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Modelo da Camisa Titular</div>
                    <select
                      value={clubDraft.kit.pattern}
                      onChange={(e) =>
                        setClubDraft({
                          ...clubDraft,
                          kit: { ...clubDraft.kit, pattern: e.target.value as KitPattern }
                        })
                      }
                      className="w-full min-h-[38px] bg-slate-950 border border-white/15 rounded-lg px-3 text-xs font-bold text-white"
                    >
                      {KIT_PATTERNS.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                    </select>

                    <div className="grid grid-cols-2 gap-2 pt-1 text-[11px]">
                      <label className="flex items-center justify-between bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5">
                        <span className="text-slate-300 font-bold">Cor 1 (Titular)</span>
                        <input
                          type="color"
                          value={clubDraft.kit.c1}
                          onChange={(e) =>
                            setClubDraft({
                              ...clubDraft,
                              kit: { ...clubDraft.kit, c1: e.target.value },
                              crest: clubDraft.crest ? { ...clubDraft.crest, primary: e.target.value } : undefined
                            })
                          }
                          className="w-7 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5">
                        <span className="text-slate-300 font-bold">Cor 2 (Detalhe)</span>
                        <input
                          type="color"
                          value={clubDraft.kit.c2}
                          onChange={(e) =>
                            setClubDraft({
                              ...clubDraft,
                              kit: { ...clubDraft.kit, c2: e.target.value },
                              crest: clubDraft.crest ? { ...clubDraft.crest, secondary: e.target.value } : undefined
                            })
                          }
                          className="w-7 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5">
                        <span className="text-slate-300 font-bold">Calção</span>
                        <input
                          type="color"
                          value={clubDraft.kit.shorts}
                          onChange={(e) =>
                            setClubDraft({
                              ...clubDraft,
                              kit: { ...clubDraft.kit, shorts: e.target.value }
                            })
                          }
                          className="w-7 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between bg-slate-950 border border-white/10 rounded-lg px-2.5 py-1.5">
                        <span className="text-slate-300 font-bold">Reserva</span>
                        <input
                          type="color"
                          value={clubDraft.kit.awayC1}
                          onChange={(e) =>
                            setClubDraft({
                              ...clubDraft,
                              kit: { ...clubDraft.kit, awayC1: e.target.value }
                            })
                          }
                          className="w-7 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                </div>

                {/* Quick Color Swatches for Primary Color */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[10px] font-bold uppercase text-slate-400 mr-1">Paleta Rápida:</span>
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Cor ${hex}`}
                      onClick={() =>
                        setClubDraft({
                          ...clubDraft,
                          kit: { ...clubDraft.kit, c1: hex, socks: hex },
                          crest: clubDraft.crest ? { ...clubDraft.crest, primary: hex } : undefined
                        })
                      }
                      style={{ backgroundColor: hex }}
                      className={`w-6 h-6 rounded border cursor-pointer ${
                        clubDraft.kit.c1.toLowerCase() === hex ? 'border-amber-400 scale-110' : 'border-white/25'
                      }`}
                    />
                  ))}
                </div>
              </div>

              {/* 6-Player Roster Editor (Supports 5v5 + 6v6!) */}
              <div className="bg-[#0c181f] border border-white/10 rounded-xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-extrabold uppercase tracking-wider text-white">
                      Elenco do Clube (5v5 &amp; 6v6)
                    </div>
                    <p className="text-[11px] text-slate-400">
                      O 6º jogador entra automaticamente quando o formato 6v6 estiver ativado.
                    </p>
                  </div>
                  <span className="font-mono text-xs font-black text-amber-300">
                    OVR Médio:{' '}
                    {Math.round(
                      clubDraft.players.reduce((s, p) => s + p.ovr, 0) / Math.max(1, clubDraft.players.length)
                    )}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  {clubDraft.players.slice(0, 6).map((pl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setEditingPlayerIdx(idx)}
                      className={`p-2.5 rounded-lg border text-left cursor-pointer transition ${
                        editingPlayerIdx === idx
                          ? 'bg-emerald-950/80 border-amber-400 ring-1 ring-amber-400/50'
                          : 'bg-slate-950/75 border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono">
                        <span className="text-cyan-300 font-bold">{pl.role}</span>
                        <span className="text-amber-300 font-black">{pl.ovr}</span>
                      </div>
                      <div className="text-xs font-bold text-white truncate mt-0.5">
                        #{pl.num} {pl.name}
                      </div>
                      {idx === 5 && (
                        <div className="text-[9px] text-emerald-300 font-bold mt-0.5">Slot 6v6</div>
                      )}
                    </button>
                  ))}
                </div>

                {/* Selected Player Detail Editor */}
                {activePlayer && (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-white/10">
                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">Nome do Atleta</label>
                      <input
                        type="text"
                        maxLength={18}
                        value={activePlayer.name}
                        onChange={(e) => updatePlayer(editingPlayerIdx, { name: e.target.value })}
                        className="w-full min-h-[36px] bg-slate-950 border border-white/15 rounded-lg px-2.5 text-xs font-bold text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">Camisa #</label>
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={activePlayer.num}
                        onChange={(e) =>
                          updatePlayer(editingPlayerIdx, {
                            num: Math.max(1, Math.min(99, Number(e.target.value) || 10))
                          })
                        }
                        className="w-full min-h-[36px] bg-slate-950 border border-white/15 rounded-lg px-2.5 text-xs font-mono font-bold text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">
                        OVR ({activePlayer.ovr})
                      </label>
                      <input
                        type="range"
                        min={52}
                        max={95}
                        value={activePlayer.ovr}
                        onChange={(e) => {
                          const ov = Number(e.target.value);
                          updatePlayer(editingPlayerIdx, {
                            ovr: ov,
                            pace: ov,
                            shooting: ov,
                            passing: ov,
                            dribbling: ov
                          });
                        }}
                        className="w-full accent-emerald-400 mt-2"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">Pele</label>
                      <select
                        value={activePlayer.skin}
                        onChange={(e) => updatePlayer(editingPlayerIdx, { skin: e.target.value as SkinToneId })}
                        className="w-full min-h-[36px] bg-slate-950 border border-white/15 rounded-lg px-2 text-xs text-white"
                      >
                        {SKIN_OPTIONS.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">Cabelo</label>
                      <select
                        value={activePlayer.hair}
                        onChange={(e) => {
                          const h = e.target.value as HairStyleId;
                          updatePlayer(editingPlayerIdx, {
                            hair: h,
                            hairColor: h === 'platinum_fade' || h === 'curly_tips' ? '#f5f5f4' : activePlayer.hairColor
                          });
                        }}
                        className="w-full min-h-[36px] bg-slate-950 border border-white/15 rounded-lg px-2 text-xs text-white"
                      >
                        {HAIR_OPTIONS.map((h) => (
                          <option key={h.id} value={h.id}>
                            {h.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10px] font-bold uppercase text-slate-400">Chuteira</label>
                      <input
                        type="color"
                        value={activePlayer.boots}
                        onChange={(e) => updatePlayer(editingPlayerIdx, { boots: e.target.value })}
                        className="w-full h-[36px] bg-slate-950 border border-white/15 rounded-lg px-1 cursor-pointer"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={() => updatePlayer(editingPlayerIdx, { beard: !activePlayer.beard })}
                        className={`w-full min-h-[36px] rounded-lg border text-xs font-bold cursor-pointer ${
                          activePlayer.beard
                            ? 'bg-amber-400 text-slate-950 border-amber-300'
                            : 'bg-slate-950 text-slate-300 border-white/15'
                        }`}
                      >
                        Barba: {activePlayer.beard ? 'Sim' : 'Não'}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 2: CUSTOM TOURNAMENTS ==================== */}
        {tab === 'tournaments' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="bg-[#0c181f] border border-amber-400/30 rounded-xl p-5 space-y-4">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                  Configurar Torneio Próprio
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-bold uppercase text-slate-400">Nome da Competição</label>
                  <input
                    type="text"
                    maxLength={32}
                    value={tourName}
                    onChange={(e) => setTourName(e.target.value)}
                    className="w-full min-h-[40px] bg-slate-950 border border-white/15 rounded-lg px-3 text-sm font-bold text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Formato</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ['knockout', 'Mata-Mata'],
                          ['league', 'Pontos']
                        ] as const
                      ).map(([fId, fLbl]) => (
                        <button
                          key={fId}
                          type="button"
                          onClick={() => setTourFormat(fId)}
                          className={`min-h-[36px] rounded-lg border text-xs font-bold cursor-pointer ${
                            tourFormat === fId
                              ? 'bg-amber-400 text-slate-950 border-amber-300'
                              : 'bg-slate-950 text-slate-300 border-white/10'
                          }`}
                        >
                          {fLbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[11px] font-bold uppercase text-slate-400">Em Campo</div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {([5, 6] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => setTourSquadSize(sz)}
                          className={`min-h-[36px] rounded-lg border text-xs font-bold cursor-pointer ${
                            tourSquadSize === sz
                              ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                              : 'bg-slate-950 text-slate-300 border-white/10'
                          }`}
                        >
                          {sz}v{sz}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSaveTournament(false)}
                    className="flex-1 min-h-[42px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-black uppercase text-slate-950 cursor-pointer"
                  >
                    Salvar Torneio
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveTournament(true)}
                    className="flex-1 min-h-[42px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-black uppercase text-slate-950 cursor-pointer"
                  >
                    Salvar e Jogar →
                  </button>
                </div>

                {tourNotice && (
                  <div className="text-xs font-semibold text-emerald-300 bg-emerald-950/60 border border-emerald-500/35 rounded-lg px-3 py-2">
                    {tourNotice}
                  </div>
                )}
              </div>

              {/* Saved Custom Tournaments List */}
              <div className="bg-[#0c181f] border border-white/10 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
                  Meus Torneios Salvos ({customTournaments.length})
                </div>
                {customTournaments.length === 0 ? (
                  <p className="text-xs text-slate-400">Crie seu primeiro campeonato personalizado ao lado.</p>
                ) : (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {customTournaments.map((ct) => (
                      <div
                        key={ct.id}
                        className="flex items-center justify-between gap-2 bg-slate-950/80 border border-white/10 rounded-lg px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-white truncate">{ct.name}</div>
                          <div className="text-[10px] font-mono text-amber-300">
                            {ct.format === 'knockout' ? 'Mata-Mata' : 'Pontos Corridos'} · {ct.teamIds.length} clubes · {ct.squadSize}v{ct.squadSize}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {onPlayCustomTournament && (
                            <button
                              type="button"
                              onClick={() => onPlayCustomTournament(ct)}
                              className="px-2.5 py-1 rounded bg-emerald-500 hover:bg-emerald-400 text-[10px] font-black text-slate-950 cursor-pointer"
                            >
                              Jogar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => deleteCustomTournament(ct.id)}
                            className="px-2 py-1 rounded bg-rose-950/70 hover:bg-rose-800 text-[10px] font-bold text-rose-200 cursor-pointer"
                          >
                            Excluir
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right: Team Pool Builder */}
            <div className="lg:col-span-7 bg-[#0c181f] border border-white/10 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-extrabold uppercase tracking-wider text-white">
                    Participantes ({tourTeamIds.length}/16 clubes)
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Para Mata-Mata selecione 4, 8 ou 16 times. Misture clubes reais e do seu Estúdio.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setTourId(`custom_tour_${Date.now()}`);
                      const top8 = [...customClubs, ...TEAMS.filter((t) => t.leagueId === 'brasileirao')]
                        .slice(0, 8)
                        .map((t) => t.id);
                      setTourTeamIds(top8);
                    }}
                    className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-white/10 text-[11px] font-bold text-emerald-300 cursor-pointer"
                  >
                    Completar c/ Série A (8)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTourTeamIds([])}
                    className="px-2.5 py-1.5 rounded bg-slate-900 hover:bg-slate-800 border border-white/10 text-[11px] font-bold text-slate-300 cursor-pointer"
                  >
                    Limpar
                  </button>
                </div>
              </div>

              <input
                type="text"
                value={tourSearch}
                onChange={(e) => setTourSearch(e.target.value)}
                placeholder="Buscar clube oficial ou do Estúdio..."
                className="w-full min-h-[38px] bg-slate-950 border border-white/15 rounded-lg px-3 text-xs font-semibold text-white placeholder:text-slate-500"
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-[400px] overflow-y-auto pr-1">
                {filteredPoolTeams.map((t) => {
                  const picked = tourTeamIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTeamInTournament(t.id)}
                      className={`p-2.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition ${
                        picked
                          ? 'bg-emerald-950/85 border-emerald-400 text-white shadow'
                          : 'bg-slate-950/75 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <ClubCrest team={t} className="w-7 h-7" />
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{t.name}</div>
                        <div className="text-[10px] font-mono text-amber-300">
                          {t.abbr} · {t.ovr}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
