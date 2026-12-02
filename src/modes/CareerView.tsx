import React, { useEffect, useMemo, useState } from 'react';
import { ChampionshipTrophy, ClubCrest, KitSwatch, PlayerSpritePreview, ScoutPortrait } from '../components/ClubPreview';
import { SigningPresentationModal } from '../components/SigningPresentationModal';
import { TeamPickerModal } from '../components/TeamPickerModal';
import { DIFFICULTIES, LEAGUES, TEAMS, getTeamBench, isKitClash } from '../data/leagues';
import { AudioFX } from '../audio/sound';
import { Narrator } from '../audio/narrator';
import {
  DifficultyId,
  FormationId,
  HairStyleId,
  MatchConfig,
  MatchResult,
  PlayerRole,
  PlayerSpec,
  SkinToneId,
  TacticId,
  TeamSpec
} from '../types';

const STORAGE_MANAGER_KEY = 'brfc_career_manager_v2';
const STORAGE_PLAYER_KEY = 'brfc_career_player_v2';

const PENEIRA_TEAM_LARANJA: TeamSpec = {
  id: 'peneira_laranja',
  leagueId: 'br_d',
  name: 'Time Laranja',
  abbr: 'LAR',
  ovr: 57,
  kit: {
    pattern: 'solid_trim',
    c1: '#f97316',
    c2: '#111827',
    shorts: '#111827',
    socks: '#f97316',
    gk: '#38bdf8',
    gk2: '#0284c7',
    awayC1: '#fb923c',
    awayC2: '#ffffff',
    awayShorts: '#111827',
    awaySocks: '#f97316'
  },
  crest: { pattern: 'shield_circle', primary: '#f97316', secondary: '#111827', accent: '#fef08a', stars: 0 },
  players: [
    { num: 1, name: 'Lucas Dida', role: 'GOL', skin: 'brown', hair: 'short_fade', hairColor: '#181412', boots: '#f8fafc', ovr: 56 },
    { num: 4, name: 'Bruno Rocha', role: 'ZAG', skin: 'olive', hair: 'short_parted', hairColor: '#2c1f19', boots: '#f97316', ovr: 57 },
    { num: 8, name: 'Matheus Vila', role: 'MEI', skin: 'fair', hair: 'curly_afro', hairColor: '#3b281e', boots: '#facc15', ovr: 58 },
    { num: 11, name: 'Kauã Ribeiro', role: 'MEI', skin: 'tan', hair: 'dreads', hairColor: '#181412', boots: '#22c55e', ovr: 57 },
    { num: 9, name: 'Pedro Souza', role: 'ATA', skin: 'dark', hair: 'platinum_fade', hairColor: '#f5f5f4', boots: '#f97316', ovr: 58 }
  ]
};

const PENEIRA_TEAM_ROSA: TeamSpec = {
  id: 'peneira_rosa',
  leagueId: 'br_d',
  name: 'Time Rosa',
  abbr: 'ROS',
  ovr: 57,
  kit: {
    pattern: 'solid_trim',
    c1: '#ec4899',
    c2: '#111827',
    shorts: '#111827',
    socks: '#ec4899',
    gk: '#facc15',
    gk2: '#eab308',
    awayC1: '#f472b6',
    awayC2: '#ffffff',
    awayShorts: '#111827',
    awaySocks: '#ec4899'
  },
  crest: { pattern: 'shield_circle', primary: '#ec4899', secondary: '#111827', accent: '#fef08a', stars: 0 },
  players: [
    { num: 1, name: 'Thiago Nery', role: 'GOL', skin: 'fair', hair: 'short_fade', hairColor: '#3b281e', boots: '#f8fafc', ovr: 56 },
    { num: 3, name: 'Vitor Prado', role: 'ZAG', skin: 'dark', hair: 'bald', hairColor: '#181412', boots: '#ec4899', ovr: 57 },
    { num: 5, name: 'Gabriel Lins', role: 'MEI', skin: 'olive', hair: 'mohawk', hairColor: '#1f1713', boots: '#38bdf8', ovr: 58 },
    { num: 7, name: 'Danilo Cruz', role: 'MEI', skin: 'brown', hair: 'shaggy', hairColor: '#181412', boots: '#facc15', ovr: 57 },
    { num: 19, name: 'Enzo Tavares', role: 'ATA', skin: 'tan', hair: 'curly_tips', hairColor: '#181412', boots: '#ec4899', ovr: 58 }
  ]
};

interface PeneiraOffer {
  club: TeamSpec;
  divisionLabel: 'Série C' | 'Série D';
  salary: number;
}

interface PeneiraOutcome {
  side: 'laranja' | 'rosa';
  result: MatchResult;
  tier: 'excelente' | 'bom' | 'discreto';
  scoutComment: string;
  offers: PeneiraOffer[];
  prospectPlayer: PlayerSpec;
}

export interface CareerPlayer extends PlayerSpec {
  fatigue: number;
  injuredRounds: number;
  salary: number; // R$ mil / semana
  value: number; // R$ M
  goals: number;
}

interface FixtureEntry {
  homeId: string;
  awayId: string;
  homeGoals?: number;
  awayGoals?: number;
}

interface ManagerSave {
  leagueId?: string;
  teamId: string;
  difficulty: DifficultyId;
  round: number;
  season: number;
  budget: number;
  morale: number;
  tactic: TacticId;
  formation: FormationId;
  squad: CareerPlayer[];
  bench: CareerPlayer[];
  points: Record<string, { p: number; j: number; v: number; e: number; d: number; gp: number; gc: number }>;
  schedule: FixtureEntry[][];
  scorers: Record<string, { name: string; clubId: string; goals: number }>;
}

interface PlayerSave {
  leagueId?: string;
  clubId: string;
  difficulty: DifficultyId;
  round: number;
  season: number;
  xp: number;
  goals: number;
  assists: number;
  salary: number;
  ratings: number[];
  tactic: TacticId;
  custom: PlayerSpec;
  points: Record<string, { p: number; j: number; v: number; e: number; d: number; gp: number; gc: number }>;
  schedule: FixtureEntry[][];
}

interface MarketCandidate {
  id: string;
  name: string;
  originClub: string;
  role: PlayerRole;
  ovr: number;
  price: number;
  wageDemand: number;
  skin: SkinToneId;
  hair: HairStyleId;
  hairColor: string;
  boots: string;
  beard?: boolean;
}

const MARKET_STARS: MarketCandidate[] = [
  { id: 'mkt_pec', name: 'Gabriel Pec', originClub: 'LA Galaxy', role: 'ATA', ovr: 82, price: 320, wageDemand: 180, skin: 'fair', hair: 'short_fade', hairColor: '#3b281e', boots: '#22c55e' },
  { id: 'mkt_mh', name: 'Matheus Henrique', originClub: 'Cruzeiro', role: 'MEI', ovr: 83, price: 380, wageDemand: 210, skin: 'tan', hair: 'curly_afro', hairColor: '#181412', boots: '#facc15' },
  { id: 'mkt_jk', name: 'John Kennedy', originClub: 'Fluminense', role: 'ATA', ovr: 81, price: 290, wageDemand: 155, skin: 'brown', hair: 'dreads', hairColor: '#181412', boots: '#ef4444' },
  { id: 'mkt_almada', name: 'Thiago Almada', originClub: 'Lyon', role: 'MEI', ovr: 85, price: 520, wageDemand: 290, skin: 'olive', hair: 'short_fade', hairColor: '#211915', boots: '#ec4899' },
  { id: 'mkt_nino', name: 'Nino', originClub: 'Zenit', role: 'ZAG', ovr: 84, price: 440, wageDemand: 230, skin: 'fair', hair: 'short_parted', hairColor: '#3a271c', boots: '#38bdf8' },
  { id: 'mkt_andreas', name: 'Andreas Pereira', originClub: 'Fulham', role: 'MEI', ovr: 84, price: 460, wageDemand: 260, skin: 'fair', hair: 'short_parted', hairColor: '#4c3425', boots: '#f97316' },
  { id: 'mkt_luke_promessa', name: 'Caio Paulista', originClub: 'Série C Livre', role: 'ATA', ovr: 62, price: 11, wageDemand: 18, skin: 'brown', hair: 'short_fade', hairColor: '#181412', boots: '#22c55e' },
  { id: 'mkt_varzea_1', name: 'Renan Moura', originClub: 'Várzea Paulista', role: 'MEI', ovr: 55, price: 5, wageDemand: 9, skin: 'olive', hair: 'short_parted', hairColor: '#211915', boots: '#38bdf8' },
  { id: 'mkt_varzea_2', name: 'Lucas Feitosa', originClub: 'Nordeste FC', role: 'ZAG', ovr: 52, price: 3, wageDemand: 7, skin: 'tan', hair: 'bald', hairColor: '#181412', boots: '#facc15' }
];

function getClubTierScale(club: TeamSpec): number {
  const lid = club.leagueId;
  if (['premier', 'laliga', 'seriea', 'bundesliga', 'ligue1', 'brasileirao'].includes(lid)) return 1.0;
  if (['championship', 'primeira', 'eredivisie', 'proleague', 'superlig', 'argentina'].includes(lid)) return 0.45;
  if (['br_b', 'colombia', 'chile', 'uruguay', 'scotland', 'greece', 'switzerland', 'austria'].includes(lid)) return 0.18;
  if (['br_c', 'ecuador', 'peru', 'paraguay'].includes(lid)) return 0.065;
  if (['br_d', 'bolivia', 'venezuela'].includes(lid)) return 0.025;
  return 0.25;
}

function calcClubInitialBudget(club: TeamSpec): number {
  const tier = getClubTierScale(club);
  const ovrFactor = Math.max(0.35, (club.ovr - 38) / 48);
  return Math.max(6, Math.round(920 * tier * ovrFactor));
}

function calcClubEconomy(club: TeamSpec) {
  const tier = getClubTierScale(club);
  const ovrFactor = Math.max(0.4, (club.ovr - 38) / 48);
  const scale = Math.max(0.025, Math.min(1.2, tier * (0.6 + ovrFactor * 0.6)));
  return {
    winPrize: Math.max(2, Math.round(280 * scale)),
    drawPrize: Math.max(1, Math.round(135 * scale)),
    lossPrize: Math.max(1, Math.round(70 * scale)),
    medicalCost: Math.max(2, Math.round(45 * scale)),
    trainCost: Math.max(4, Math.round(150 * scale)),
    seasonTopBonus: Math.max(6, Math.round(300 * scale)),
    seasonBaseBonus: Math.max(3, Math.round(120 * scale)),
    minBudget: Math.max(3, Math.round(50 * scale)),
    upgradeValAdd: Math.max(2, Math.round(35 * scale))
  };
}

function calcPlayerPrice(ovr: number): number {
  if (ovr >= 78) return Math.round(165 + (ovr - 78) * 42);
  if (ovr >= 68) return Math.round(35 + (ovr - 68) * 13);
  if (ovr >= 58) return Math.round(9 + (ovr - 58) * 2.6);
  return Math.max(2, Math.round(2 + Math.max(0, ovr - 40) * 0.38));
}

function calcPlayerSalary(ovr: number): number {
  if (ovr >= 78) return Math.round(95 + (ovr - 78) * 22);
  if (ovr >= 68) return Math.round(28 + (ovr - 68) * 6.7);
  if (ovr >= 58) return Math.round(11 + (ovr - 58) * 1.7);
  return Math.max(4, Math.round(4 + Math.max(0, ovr - 40) * 0.38));
}

function toCareerPlayer(p: PlayerSpec, startFatigue = 8): CareerPlayer {
  const val = calcPlayerPrice(p.ovr);
  const sal = calcPlayerSalary(p.ovr);
  return {
    ...p,
    pace: p.pace || p.ovr,
    shooting: p.shooting || p.ovr,
    passing: p.passing || p.ovr,
    dribbling: p.dribbling || p.ovr,
    fatigue: startFatigue,
    injuredRounds: 0,
    salary: sal,
    value: val,
    goals: 0
  };
}

function buildLeagueSchedule(teams: TeamSpec[]): FixtureEntry[][] {
  const ids = teams.map((t) => t.id);
  const n = ids.length;
  const arr = [...ids];
  const rounds: FixtureEntry[][] = [];
  for (let r = 0; r < n - 1; r++) {
    const rd: FixtureEntry[] = [];
    for (let i = 0; i < n / 2; i++) {
      rd.push(r % 2 === 0 ? { homeId: arr[i], awayId: arr[n - 1 - i] } : { homeId: arr[n - 1 - i], awayId: arr[i] });
    }
    rounds.push(rd);
    const last = arr.pop()!;
    arr.splice(1, 0, last);
  }
  return rounds;
}

function initTable(teams: TeamSpec[]) {
  const rec: Record<string, { p: number; j: number; v: number; e: number; d: number; gp: number; gc: number }> = {};
  teams.forEach((t) => (rec[t.id] = { p: 0, j: 0, v: 0, e: 0, d: 0, gp: 0, gc: 0 }));
  return rec;
}

function sanitizeManagerSave(raw: unknown): ManagerSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<ManagerSave>;
  const club = TEAMS.find((t) => t.id === r.teamId);
  if (!club) return null;
  const leagueId = r.leagueId || club.leagueId || 'brasileirao';
  const leagueClubs = TEAMS.filter((t) => t.leagueId === leagueId);
  const pool = leagueClubs.length >= 2 ? leagueClubs : TEAMS.filter((t) => t.leagueId === club.leagueId);
  const validSquad =
    Array.isArray(r.squad) && r.squad.length >= 5
      ? r.squad.slice(0, 5).map((p, idx) => ({
          ...club.players[Math.min(idx, club.players.length - 1)],
          ...p,
          fatigue: Number.isFinite(p?.fatigue) ? p.fatigue : 8,
          injuredRounds: Number.isFinite(p?.injuredRounds) ? p.injuredRounds : 0,
          salary: Number.isFinite(p?.salary) ? p.salary : calcPlayerSalary(p?.ovr || club.ovr),
          value: Number.isFinite(p?.value) ? p.value : calcPlayerPrice(p?.ovr || club.ovr),
          goals: Number.isFinite(p?.goals) ? p.goals : 0
        }))
      : club.players.map((p) => toCareerPlayer(p, 8));
  const validBench =
    Array.isArray(r.bench) && r.bench.length > 0
      ? r.bench.map((b) => toCareerPlayer(b, Number.isFinite(b?.fatigue) ? b.fatigue : 4))
      : getTeamBench(club).map((p) => toCareerPlayer(p, 4));
  const schedule =
    Array.isArray(r.schedule) && r.schedule.length > 0 ? r.schedule : buildLeagueSchedule(pool);
  const points = r.points && typeof r.points === 'object' ? r.points : initTable(pool);
  const formation: FormationId =
    r.formation && ['4-3-3', '4-4-2', '4-2-3-1', '3-5-2'].includes(r.formation) ? r.formation : '4-3-3';
  const difficulty: DifficultyId =
    r.difficulty && r.difficulty in DIFFICULTIES ? r.difficulty : 'amador';

  return {
    leagueId,
    teamId: club.id,
    difficulty,
    round: Math.max(0, Number(r.round || 0)),
    season: Math.max(1, Number(r.season || 1)),
    budget: Number.isFinite(r.budget) ? Number(r.budget) : calcClubInitialBudget(club),
    morale: Number.isFinite(r.morale) ? Number(r.morale) : 84,
    tactic: r.tactic || 'equilibrado',
    formation,
    squad: validSquad,
    bench: validBench,
    points,
    schedule,
    scorers: r.scorers && typeof r.scorers === 'object' ? r.scorers : {}
  };
}

function sanitizePlayerSave(raw: unknown): PlayerSave | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<PlayerSave>;
  const club = TEAMS.find((t) => t.id === r.clubId);
  if (!club || !r.custom || typeof r.custom !== 'object') return null;
  const leagueId = r.leagueId || club.leagueId || 'br_d';
  const leagueClubs = TEAMS.filter((t) => t.leagueId === leagueId);
  const pool = leagueClubs.length >= 2 ? leagueClubs : TEAMS.filter((t) => t.leagueId === club.leagueId);
  const schedule =
    Array.isArray(r.schedule) && r.schedule.length > 0 ? r.schedule : buildLeagueSchedule(pool);
  const points = r.points && typeof r.points === 'object' ? r.points : initTable(pool);
  const difficulty: DifficultyId =
    r.difficulty && r.difficulty in DIFFICULTIES ? r.difficulty : 'amador';

  return {
    leagueId,
    clubId: club.id,
    difficulty,
    round: Math.max(0, Number(r.round || 0)),
    season: Math.max(1, Number(r.season || 1)),
    xp: Number.isFinite(r.xp) ? Number(r.xp) : 150,
    goals: Number.isFinite(r.goals) ? Number(r.goals) : 0,
    assists: Number.isFinite(r.assists) ? Number(r.assists) : 0,
    salary: Number.isFinite(r.salary) ? Number(r.salary) : calcPlayerSalary(club.ovr),
    ratings: Array.isArray(r.ratings) ? r.ratings : [],
    tactic: r.tactic || 'equilibrado',
    custom: {
      ...r.custom,
      ovr: Number.isFinite(r.custom.ovr) ? r.custom.ovr : 58,
      num: Number.isFinite(r.custom.num) ? r.custom.num : 10,
      name: r.custom.name || 'Craque'
    },
    points,
    schedule
  };
}

interface Props {
  defaultDifficulty?: DifficultyId;
  onStartMatch: (cfg: MatchConfig, onComplete: (res: MatchResult) => void) => void;
  onBack: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const CareerView: React.FC<Props> = ({
  defaultDifficulty = 'amador',
  onStartMatch,
  onBack,
  isFullscreen = false,
  onToggleFullscreen
}) => {
  const clubLeagues = useMemo(() => LEAGUES.filter((l) => !l.isNational), []);
  const transferClubs = useMemo(() => TEAMS.filter((t) => t.leagueId !== 'selecoes'), []);

  const [careerKind, setCareerKind] = useState<'select' | 'manager' | 'player' | 'peneira' | 'peneira_result'>('select');
  const [managerSave, setManagerSave] = useState<ManagerSave | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_MANAGER_KEY);
      return raw ? sanitizeManagerSave(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });
  const [playerSave, setPlayerSave] = useState<PlayerSave | null>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_PLAYER_KEY);
      return raw ? sanitizePlayerSave(JSON.parse(raw)) : null;
    } catch {
      return null;
    }
  });

  // Setup & Hub State
  const [setupLeagueId, setSetupLeagueId] = useState<string>('brasileirao');
  const [setupClubId, setSetupClubId] = useState<string>('flamengo');
  const [setupDiff, setSetupDiff] = useState<DifficultyId>(defaultDifficulty);
  useEffect(() => {
    setSetupDiff(defaultDifficulty);
  }, [defaultDifficulty]);
  const setupLeagueClubs = useMemo(() => TEAMS.filter((t) => t.leagueId === setupLeagueId), [setupLeagueId]);
  const [hubTab, setHubTab] = useState<'hub' | 'squad' | 'market' | 'table'>('hub');
  const [statusNote, setStatusNote] = useState<string>('');
  const [swapStarterIdx, setSwapStarterIdx] = useState<number | null>(null);
  const [crestPickerOpen, setCrestPickerOpen] = useState(false);
  const [lastMatchBanner, setLastMatchBanner] = useState<{
    homeName: string;
    awayName: string;
    homeAbbr: string;
    awayAbbr: string;
    homeScore: number;
    awayScore: number;
    homeShots: number;
    awayShots: number;
    homePossPct: number;
    won: boolean;
    draw: boolean;
    subtitle: string;
  } | null>(null);

  // Market & Negotiation state
  const [marketQuery, setMarketQuery] = useState('');
  const [marketRoleFilter, setMarketRoleFilter] = useState<'ALL' | PlayerRole>('ALL');
  const [negotiating, setNegotiating] = useState<MarketCandidate | null>(null);
  const [offerFee, setOfferFee] = useState(0);
  const [offerWage, setOfferWage] = useState(0);
  const [negFeedback, setNegFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Custom player builder state
  const [pName, setPName] = useState('Silva Jr.');
  const [pNum, setPNum] = useState(10);
  const [pRole, setPRole] = useState<PlayerRole>('ATA');
  const [pSkin, setPSkin] = useState<SkinToneId>('brown');
  const [pHair, setPHair] = useState<HairStyleId>('platinum_fade');
  const [pHairCol, setPHairCol] = useState('#f5f5f4');
  const [pBoots, setPBoots] = useState('#facc15');
  const [pBeard, setPBeard] = useState(false);

  // Peneira & Signing Ceremony state
  const [peneiraSide, setPeneiraSide] = useState<'laranja' | 'rosa'>('laranja');
  const [peneiraOutcome, setPeneiraOutcome] = useState<PeneiraOutcome | null>(null);
  const [signingCeremony, setSigningCeremony] = useState<{
    club: TeamSpec;
    player: PlayerSpec;
    salary: number;
    mode: 'peneira' | 'transfer';
  } | null>(null);

  useEffect(() => {
    if (managerSave) localStorage.setItem(STORAGE_MANAGER_KEY, JSON.stringify(managerSave));
  }, [managerSave]);

  useEffect(() => {
    if (playerSave) localStorage.setItem(STORAGE_PLAYER_KEY, JSON.stringify(playerSave));
  }, [playerSave]);

  const activeMgrClubId = managerSave?.teamId || '';
  const activeMgrBudget = managerSave?.budget || 0;
  const activeMgrOwnedNames = useMemo(() => {
    if (!managerSave) return new Set<string>();
    return new Set([...managerSave.squad, ...managerSave.bench].map((s) => s.name));
  }, [managerSave?.squad, managerSave?.bench]);

  const memoizedMarketPool = useMemo<MarketCandidate[]>(() => {
    if (careerKind !== 'manager' || hubTab !== 'market' || !managerSave) return [];
    const q = marketQuery.trim().toLowerCase();
    return [
      ...MARKET_STARS,
      ...TEAMS.filter((t) => t.id !== activeMgrClubId && t.leagueId !== 'selecoes').flatMap((t) =>
        t.players
          .filter((p) => p.role !== 'GOL')
          .map((p) => ({
            id: `${t.id}_${p.num}_${p.name}`,
            name: p.name,
            originClub: t.name,
            role: p.role,
            ovr: p.ovr,
            price: calcPlayerPrice(p.ovr),
            wageDemand: calcPlayerSalary(p.ovr),
            skin: p.skin,
            hair: p.hair,
            hairColor: p.hairColor,
            boots: p.boots,
            beard: p.beard
          }))
      )
    ]
      .filter((cand) => {
        if (activeMgrOwnedNames.has(cand.name)) return false;
        const matchesRole = marketRoleFilter === 'ALL' || cand.role === marketRoleFilter;
        const matchesQ = !q || cand.name.toLowerCase().includes(q) || cand.originClub.toLowerCase().includes(q);
        return matchesRole && matchesQ;
      })
      .sort((a, b) => Math.abs(a.price - activeMgrBudget * 0.65) - Math.abs(b.price - activeMgrBudget * 0.65));
  }, [careerKind, hubTab, activeMgrClubId, activeMgrBudget, activeMgrOwnedNames, marketRoleFilter, marketQuery, managerSave]);

  const startManagerCareer = () => {
    const club = setupLeagueClubs.find((t) => t.id === setupClubId) || setupLeagueClubs[0];
    const save: ManagerSave = {
      leagueId: setupLeagueId,
      teamId: club.id,
      difficulty: setupDiff,
      round: 0,
      season: 1,
      budget: calcClubInitialBudget(club),
      morale: 84,
      tactic: 'equilibrado',
      formation: '4-3-3',
      squad: club.players.map((p) => toCareerPlayer(p, 8)),
      bench: getTeamBench(club).map((p) => toCareerPlayer(p, 4)),
      points: initTable(setupLeagueClubs),
      schedule: buildLeagueSchedule(setupLeagueClubs),
      scorers: {}
    };
    try {
      localStorage.setItem(STORAGE_MANAGER_KEY, JSON.stringify(save));
    } catch {
      /* ignore quota */
    }
    setManagerSave(save);
    setLastMatchBanner(null);
    setCareerKind('manager');
    setHubTab('hub');
    setStatusNote('');
  };

  const buildCustomProspect = (ovrValue = 58): PlayerSpec => ({
    num: pNum,
    name: pName.trim() || 'Craque',
    role: pRole,
    skin: pSkin,
    hair: pHair,
    hairColor: pHairCol,
    beard: pBeard,
    boots: pBoots,
    ovr: ovrValue,
    pace: ovrValue + 2,
    shooting: ovrValue + (pRole === 'ATA' ? 2 : 0),
    passing: ovrValue + (pRole === 'MEI' ? 2 : 0),
    dribbling: ovrValue + 1
  });

  const enterPeneira = () => {
    const side: 'laranja' | 'rosa' = Math.random() < 0.5 ? 'laranja' : 'rosa';
    AudioFX.playSelectBeep(true);
    Narrator.speak(
      `Atenção! Joguem bem para serem contratados! Você está no Time ${side === 'laranja' ? 'Laranja' : 'Rosa'}!`,
      true
    );
    setPeneiraSide(side);
    setPeneiraOutcome(null);
    setCareerKind('peneira');
  };

  const launchPeneiraMatch = () => {
    const custom = buildCustomProspect(58);
    const slotIdx = custom.role === 'ZAG' ? 1 : custom.role === 'MEI' ? 2 : 4;
    const userTeamBase = peneiraSide === 'laranja' ? PENEIRA_TEAM_LARANJA : PENEIRA_TEAM_ROSA;
    const oppTeamBase = peneiraSide === 'laranja' ? PENEIRA_TEAM_ROSA : PENEIRA_TEAM_LARANJA;
    const userTeam: TeamSpec = {
      ...userTeamBase,
      players: userTeamBase.players.map((pl, i) => (i === slotIdx ? custom : pl))
    };

    AudioFX.playWhistle('kickoff');
    onStartMatch(
      {
        mode: 'career_player',
        homeTeam: userTeam,
        awayTeam: oppTeamBase,
        homeUseAway: false,
        awayUseAway: false,
        difficulty: setupDiff,
        matchDurationSec: 90,
        weather: 'sunny',
        lockedPlayerSlot: slotIdx,
        customPlayer: custom
      },
      (res) => {
        const won = res.homeScore > res.awayScore;
        const greatPlay =
          res.playerRating >= 7.4 ||
          res.userGoals >= 2 ||
          (won && (res.userGoals >= 1 || res.userAssists >= 1));
        const goodPlay =
          greatPlay ||
          res.playerRating >= 6.5 ||
          res.userGoals >= 1 ||
          res.userAssists >= 1 ||
          res.userPasses >= 4 ||
          won;

        const serieC = TEAMS.filter((t) => t.leagueId === 'br_c').sort(() => Math.random() - 0.5);
        const serieD = TEAMS.filter((t) => t.leagueId === 'br_d').sort(() => Math.random() - 0.5);

        const makeOffer = (club: TeamSpec, divisionLabel: 'Série C' | 'Série D'): PeneiraOffer => ({
          club,
          divisionLabel,
          salary: calcPlayerSalary(Math.max(52, club.ovr + (greatPlay ? 4 : 0)))
        });

        let tier: PeneiraOutcome['tier'] = 'discreto';
        let scoutComment =
          'Olheiro Marcos: Você ficou muito apagado na peneira hoje. Mesmo assim, times da Série D querem apostar no seu potencial — ou você pode refazer o teste!';
        let offers: PeneiraOffer[] = serieD.slice(0, 2).map((c) => makeOffer(c, 'Série D'));
        let finalOvr = 57;

        if (greatPlay) {
          tier = 'excelente';
          scoutComment =
            'Olheiro Marcos: Espetacular! Você chamou a atenção de todo mundo na arquibancada. Chegaram propostas fortes da Série C e da Série D!';
          offers = [
            ...serieC.slice(0, 2).map((c) => makeOffer(c, 'Série C')),
            ...serieD.slice(0, 2).map((c) => makeOffer(c, 'Série D'))
          ];
          finalOvr = 62;
        } else if (goodPlay) {
          tier = 'bom';
          scoutComment =
            'Olheiro Marcos: Boa exibição na peneira! Clubes da Série C e da Série D aprovaram sua atuação e enviaram contrato oficial.';
          offers = [
            ...serieC.slice(0, 1).map((c) => makeOffer(c, 'Série C')),
            ...serieD.slice(0, 2).map((c) => makeOffer(c, 'Série D'))
          ];
          finalOvr = 59;
        }

        const prospectPlayer = buildCustomProspect(finalOvr);
        setPeneiraOutcome({
          side: peneiraSide,
          result: res,
          tier,
          scoutComment,
          offers,
          prospectPlayer
        });
        setCareerKind('peneira_result');
      }
    );
  };

  const finalizeSignedClub = (club: TeamSpec, custom: PlayerSpec, salary: number) => {
    const clubLeagueId = club.leagueId || 'br_d';
    const leagueClubs = TEAMS.filter((t) => t.leagueId === clubLeagueId);
    const save: PlayerSave = {
      leagueId: clubLeagueId,
      clubId: club.id,
      difficulty: setupDiff,
      round: 0,
      season: 1,
      xp: 150,
      goals: 0,
      assists: 0,
      salary,
      ratings: [],
      tactic: 'equilibrado',
      custom,
      points: initTable(leagueClubs),
      schedule: buildLeagueSchedule(leagueClubs)
    };
    try {
      localStorage.setItem(STORAGE_PLAYER_KEY, JSON.stringify(save));
    } catch {
      /* ignore quota */
    }
    setPlayerSave(save);
    setSigningCeremony(null);
    setPeneiraOutcome(null);
    setLastMatchBanner(null);
    setCareerKind('player');
    setHubTab('hub');
    setStatusNote('');
  };

  const advanceRoundTable = (
    leagueClubs: TeamSpec[],
    pts: ManagerSave['points'],
    schedule: FixtureEntry[][],
    round: number,
    userClubId: string,
    userHomeGoals: number,
    userAwayGoals: number,
    userIsHome: boolean,
    scorers?: ManagerSave['scorers'],
    userScorersPool?: CareerPlayer[]
  ) => {
    const nextPts = JSON.parse(JSON.stringify(pts)) as ManagerSave['points'];
    const nextSchedule = schedule.map((rd, rI) =>
      rI !== round
        ? rd
        : rd.map((fx) => {
            let hg = 0;
            let ag = 0;
            const isUserMatch = fx.homeId === userClubId || fx.awayId === userClubId;
            if (isUserMatch) {
              hg = userIsHome ? userHomeGoals : userAwayGoals;
              ag = userIsHome ? userAwayGoals : userHomeGoals;
            } else {
              const th = leagueClubs.find((t) => t.id === fx.homeId) || leagueClubs[0];
              const ta = leagueClubs.find((t) => t.id === fx.awayId) || leagueClubs[1] || leagueClubs[0];
              const diff = (th.ovr - ta.ovr) * 0.04;
              hg = Math.max(0, Math.round(Math.random() * 2.3 + diff));
              ag = Math.max(0, Math.round(Math.random() * 2.0 - diff));
            }
            const rh = nextPts[fx.homeId];
            const ra = nextPts[fx.awayId];
            if (rh && ra) {
              rh.j++;
              ra.j++;
              rh.gp += hg;
              rh.gc += ag;
              ra.gp += ag;
              ra.gc += hg;
              if (hg > ag) {
                rh.v++;
                rh.p += 3;
                ra.d++;
              } else if (ag > hg) {
                ra.v++;
                ra.p += 3;
                rh.d++;
              } else {
                rh.e++;
                ra.e++;
                rh.p++;
                ra.p++;
              }
            }

            // Record Artilharia goals
            if (scorers) {
              const addGoal = (clubId: string, count: number, customPool?: CareerPlayer[]) => {
                const club = leagueClubs.find((t) => t.id === clubId);
                if (!club || count <= 0) return;
                const pool = customPool && customPool.length ? customPool : club.players;
                const attackers = pool.filter((p) => p.role === 'ATA' || p.role === 'MEI');
                for (let g = 0; g < count; g++) {
                  const chosen = attackers[g % attackers.length] || pool[pool.length - 1];
                  const key = `${clubId}_${chosen.name}`;
                  if (!scorers[key]) scorers[key] = { name: chosen.name, clubId, goals: 0 };
                  scorers[key].goals += 1;
                }
              };
              addGoal(fx.homeId, hg, fx.homeId === userClubId ? userScorersPool : undefined);
              addGoal(fx.awayId, ag, fx.awayId === userClubId ? userScorersPool : undefined);
            }

            return { ...fx, homeGoals: hg, awayGoals: ag };
          })
    );
    return { nextPts, nextSchedule };
  };

  // ==================== CAREER SELECTOR SCREEN ====================
  if (careerKind === 'select') {
    const previewClub = setupLeagueClubs.find((t) => t.id === setupClubId) || setupLeagueClubs[0];
    const customPreview: PlayerSpec = buildCustomProspect(58);

    return (
      <div className="w-full min-h-full bg-[#071117]/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col justify-start">
        <div className="w-full max-w-7xl mx-auto space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-2xl sm:text-3xl font-black text-amber-400 tracking-tight uppercase">Modo Carreira</h2>
              <p className="text-xs sm:text-sm text-slate-400">Gerencie elenco, salários e contratações como Treinador ou evolua seu próprio Craque</p>
            </div>
            <div className="flex items-center gap-2">
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                </button>
              )}
              <button
                type="button"
                onClick={onBack}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Voltar
              </button>
            </div>
          </div>

        {(managerSave || playerSave) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {managerSave && (
              <button
                type="button"
                onClick={() => {
                  setLastMatchBanner(null);
                  setStatusNote('');
                  setCareerKind('manager');
                  setHubTab('hub');
                }}
                className="p-4 rounded-xl bg-gradient-to-r from-emerald-950/80 to-slate-900/90 border border-emerald-500/40 hover:border-amber-400 text-left flex items-center justify-between gap-3 cursor-pointer transition"
              >
                <div className="flex items-center gap-3">
                  <ClubCrest team={transferClubs.find((t) => t.id === managerSave.teamId) || transferClubs[0]} className="w-9 h-9" />
                  <div>
                    <div className="text-[11px] font-bold text-emerald-300 uppercase tracking-wider">Continuar Treinador</div>
                    <div className="text-sm font-extrabold text-white mt-0.5">
                      {transferClubs.find((t) => t.id === managerSave.teamId)?.name} · T{managerSave.season} · Rodada{' '}
                      {Math.min(managerSave.schedule.length, managerSave.round + 1)}/{managerSave.schedule.length}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-amber-400 whitespace-nowrap shrink-0">Continuar →</span>
              </button>
            )}
            {playerSave && (
              <button
                type="button"
                onClick={() => {
                  setLastMatchBanner(null);
                  setStatusNote('');
                  setCareerKind('player');
                  setHubTab('hub');
                }}
                className="p-4 rounded-xl bg-gradient-to-r from-sky-950/80 to-slate-900/90 border border-sky-500/40 hover:border-amber-400 text-left flex items-center justify-between gap-3 cursor-pointer transition"
              >
                <div className="flex items-center gap-3">
                  <ClubCrest team={transferClubs.find((t) => t.id === playerSave.clubId) || transferClubs[0]} className="w-9 h-9" />
                  <div>
                    <div className="text-[11px] font-bold text-sky-300 uppercase tracking-wider">Continuar Jogador</div>
                    <div className="text-sm font-extrabold text-white mt-0.5">
                      {playerSave.custom.name} (OVR {playerSave.custom.ovr}) · {transferClubs.find((t) => t.id === playerSave.clubId)?.name}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-extrabold text-amber-400 whitespace-nowrap shrink-0">Continuar →</span>
              </button>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Shared FIFA-Style Crest & Difficulty Setup */}
          <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-300">1. Clube Inicial (Escudos FIFA) &amp; Dificuldade</div>
              <span className="text-[11px] font-mono text-emerald-300 font-bold">
                Caixa Inicial: R$ {calcClubInitialBudget(previewClub)}M
              </span>
            </div>

            <button
              type="button"
              onClick={() => setCrestPickerOpen(true)}
              className="w-full p-4 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950/35 border-2 border-emerald-400/40 hover:border-amber-400 flex items-center gap-4 text-left cursor-pointer transition group shadow-lg"
            >
              <ClubCrest team={previewClub} className="w-16 h-16 shrink-0 drop-shadow-xl group-hover:scale-105 transition-transform" />
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-black px-1.5 py-0.5 rounded bg-amber-400 text-slate-950">
                    OVR {previewClub.ovr}
                  </span>
                  <span className="text-[11px] font-mono text-slate-300">{previewClub.abbr}</span>
                </div>
                <div className="font-display text-lg font-black text-white truncate">{previewClub.name}</div>
                <div className="text-[11px] text-slate-400 truncate">
                  {clubLeagues.find((l) => l.id === setupLeagueId)?.name}
                </div>
                <div className="text-[10px] text-cyan-300/85 truncate">
                  Destaques: {previewClub.players.slice(2, 5).map((p) => p.name).join(' · ')}
                </div>
              </div>
              <span className="px-3 py-2 rounded-xl bg-amber-400/20 border border-amber-400/50 text-[11px] font-black text-amber-300 shrink-0">
                Trocar Escudo
              </span>
            </button>
            <div>
              <div className="text-[11px] font-bold text-slate-400 mb-1.5">Dificuldade</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSetupDiff(d)}
                    className={`min-h-[36px] rounded-lg border text-xs font-bold cursor-pointer ${
                      setupDiff === d ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-950 text-slate-300 border-white/10'
                    }`}
                  >
                    {DIFFICULTIES[d].label}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={startManagerCareer}
              className="w-full min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-extrabold text-white cursor-pointer shadow-lg transition"
            >
              Nova Carreira de Treinador ({previewClub.abbr})
            </button>
          </div>

          {/* Player Creator for Peneira + Player Career */}
          <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold uppercase tracking-wider text-sky-300">2. Editar Meu Jogador · Peneira</div>
                <div className="text-[11px] text-slate-400">Personalize seu craque antes do teste no Time Laranja ou Rosa</div>
              </div>
              <div className="bg-slate-950/80 border border-white/10 rounded-xl px-3 py-1">
                <PlayerSpritePreview player={customPreview} team={PENEIRA_TEAM_LARANJA} className="w-12 h-14" spriteScale={1.55} />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <input
                type="text"
                maxLength={14}
                value={pName}
                onChange={(e) => setPName(e.target.value)}
                placeholder="Nome"
                className="col-span-2 bg-slate-950 border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white"
              />
              <input
                type="number"
                min={1}
                max={99}
                value={pNum}
                onChange={(e) => setPNum(Math.max(1, Math.min(99, Number(e.target.value) || 10)))}
                className="bg-slate-950 border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white font-mono"
              />
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <select value={pRole} onChange={(e) => setPRole(e.target.value as PlayerRole)} className="bg-slate-950 border border-white/15 rounded-lg px-2 py-2 text-white font-bold">
                <option value="ATA">Atacante</option>
                <option value="MEI">Meia</option>
                <option value="ZAG">Zagueiro</option>
              </select>
              <select value={pSkin} onChange={(e) => setPSkin(e.target.value as SkinToneId)} className="bg-slate-950 border border-white/15 rounded-lg px-2 py-2 text-white font-bold">
                <option value="fair">Pele Clara</option>
                <option value="olive">Pele Morena</option>
                <option value="tan">Pele Bronze</option>
                <option value="brown">Pele Negra</option>
                <option value="dark">Pele Retinta</option>
              </select>
              <select value={pHair} onChange={(e) => setPHair(e.target.value as HairStyleId)} className="bg-slate-950 border border-white/15 rounded-lg px-2 py-2 text-white font-bold">
                <option value="platinum_fade">Platinado</option>
                <option value="short_fade">Degradê Curto</option>
                <option value="short_parted">Clássico</option>
                <option value="curly_afro">Cacheado</option>
                <option value="curly_tips">Luzes Cacheado</option>
                <option value="dreads">Dreads</option>
                <option value="mohawk">Moicano</option>
                <option value="shaggy">Longo</option>
                <option value="bald">Careca</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2 text-xs">
              <label className="flex items-center justify-between bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5">
                <span className="text-slate-300 font-bold">Cabelo</span>
                <input type="color" value={pHairCol} onChange={(e) => setPHairCol(e.target.value)} className="w-6 h-6 bg-transparent border-0 cursor-pointer" />
              </label>
              <label className="flex items-center justify-between bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5">
                <span className="text-slate-300 font-bold">Chuteira</span>
                <input type="color" value={pBoots} onChange={(e) => setPBoots(e.target.value)} className="w-6 h-6 bg-transparent border-0 cursor-pointer" />
              </label>
              <button
                type="button"
                onClick={() => setPBeard((v) => !v)}
                className={`rounded-lg border px-2.5 py-1.5 font-bold cursor-pointer transition ${
                  pBeard ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-950 text-slate-300 border-white/15'
                }`}
              >
                Barba: {pBeard ? 'Sim' : 'Não'}
              </button>
            </div>

            <div className="bg-slate-950/75 border border-white/10 rounded-lg px-3 py-2 text-[11px] text-slate-300">
              Você começará na <strong className="text-amber-300">Peneira Oficial</strong> (Time Laranja vs Time Rosa). Jogue bem para receber contrato da <strong className="text-emerald-300">Série C</strong> ou <strong className="text-emerald-300">Série D</strong>!
            </div>

            <button
              type="button"
              onClick={enterPeneira}
              className="w-full min-h-[46px] rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-extrabold text-white cursor-pointer shadow-lg transition"
            >
              Ir para a Peneira →
            </button>
          </div>
        </div>

        <TeamPickerModal
          open={crestPickerOpen}
          title="Escolher Clube com Escudos"
          selectedTeamId={setupClubId}
          leagues={clubLeagues}
          initialLeagueId={setupLeagueId}
          onSelect={(team, lid) => {
            setSetupLeagueId(lid);
            setSetupClubId(team.id);
          }}
          onClose={() => setCrestPickerOpen(false)}
        />
      </div>
      </div>
    );
  }

  // ==================== PENEIRA TRYOUT BRIEFING (LARANJA vs ROSA) ====================
  if (careerKind === 'peneira') {
    const isLaranja = peneiraSide === 'laranja';
    const userTryoutTeam = isLaranja ? PENEIRA_TEAM_LARANJA : PENEIRA_TEAM_ROSA;
    const oppTryoutTeam = isLaranja ? PENEIRA_TEAM_ROSA : PENEIRA_TEAM_LARANJA;
    const customProspect = buildCustomProspect(58);
    const slotIdx = customProspect.role === 'ZAG' ? 1 : customProspect.role === 'MEI' ? 2 : 4;
    const lineUp = userTryoutTeam.players.map((pl, idx) => (idx === slotIdx ? customProspect : pl));

    return (
      <div className="w-full min-h-full bg-[#071117]/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col justify-start">
        <div className="w-full max-w-6xl mx-auto space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-xl sm:text-3xl font-black text-amber-400 tracking-tight uppercase">
                Peneira de Avaliação · Base Brasileira
              </h2>
              <p className="text-xs sm:text-sm text-slate-400">
                Olheiros da Série C e da Série D estão na arquibancada observando você em campo
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCareerKind('select')}
                className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Editar Jogador
              </button>
            </div>
          </div>

        {/* Olheiro Dialogue Box */}
        <div className="bg-slate-900/90 border border-amber-400/40 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4">
          <div className="bg-slate-950 border border-white/10 rounded-xl p-2 shrink-0">
            <ScoutPortrait speaking className="w-24 h-28" />
          </div>
          <div className="space-y-2.5 text-center sm:text-left flex-1">
            <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
              Olheiro Marcos · Observador Técnico
            </div>
            <p className="font-display text-lg sm:text-xl font-black text-white leading-snug">
              &ldquo;Atenção, molecada! Joguem bem para serem contratados!&rdquo;
            </p>
            <p className="text-sm text-slate-200">
              &ldquo;#{customProspect.num} {customProspect.name}, vista o colete agora: você vai jogar no{' '}
              <strong
                className={
                  isLaranja
                    ? 'text-orange-400 font-black uppercase'
                    : 'text-pink-400 font-black uppercase'
                }
              >
                {isLaranja ? 'TIME LARANJA' : 'TIME ROSA'}
              </strong>
              !&rdquo;
            </p>
          </div>
        </div>

        {/* Assigned Team Card vs Opponent */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div
            className={`rounded-2xl border p-4 space-y-3 ${
              isLaranja
                ? 'bg-gradient-to-b from-orange-950/60 to-slate-900 border-orange-400/60'
                : 'bg-gradient-to-b from-pink-950/60 to-slate-900 border-pink-400/60'
            }`}
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-bold uppercase tracking-wider text-slate-300">
                  Seu Time na Peneira
                </div>
                <div className="font-display text-lg font-black text-white flex items-center gap-2">
                  <span>{userTryoutTeam.name}</span>
                  <KitSwatch team={userTryoutTeam} className="w-6 h-6" />
                </div>
              </div>
              <PlayerSpritePreview player={customProspect} team={userTryoutTeam} className="w-12 h-14" spriteScale={1.65} />
            </div>

            <div className="space-y-1.5">
              {lineUp.map((pl, i) => {
                const isMe = i === slotIdx;
                return (
                  <div
                    key={pl.num + pl.name + i}
                    className={`flex items-center justify-between px-3 py-1.5 rounded-lg text-xs ${
                      isMe
                        ? 'bg-white text-slate-950 font-black'
                        : 'bg-slate-950/70 text-slate-200 font-semibold'
                    }`}
                  >
                    <span>
                      #{pl.num} {pl.name} ({pl.role}) {isMe ? '· VOCÊ' : ''}
                    </span>
                    <span className="font-mono">OVR {pl.ovr}</span>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-900/75 p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Adversário do Teste
                  </div>
                  <div className="font-display text-lg font-black text-white flex items-center gap-2">
                    <span>{oppTryoutTeam.name}</span>
                    <KitSwatch team={oppTryoutTeam} className="w-6 h-6" />
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-slate-300">5v5 · 90s</span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Faça gols, dê assistências, acerte passes e vença o jogo para impressionar os olheiros. Notas altas garantem propostas melhores na <strong className="text-amber-300">Série C</strong> e na <strong className="text-emerald-300">Série D</strong>!
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-400">Dificuldade da Peneira</div>
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setSetupDiff(d)}
                    className={`min-h-[34px] rounded-lg border text-xs font-bold cursor-pointer ${
                      setupDiff === d
                        ? 'bg-amber-400 text-slate-950 border-amber-300'
                        : 'bg-slate-950 text-slate-300 border-white/10'
                    }`}
                  >
                    {DIFFICULTIES[d].label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={launchPeneiraMatch}
                className={`w-full min-h-[48px] rounded-xl text-sm font-black uppercase tracking-wide text-slate-950 shadow-xl cursor-pointer transition mt-2 ${
                  isLaranja
                    ? 'bg-gradient-to-r from-orange-400 to-amber-400 hover:from-orange-300 hover:to-amber-300'
                    : 'bg-gradient-to-r from-pink-400 to-rose-400 hover:from-pink-300 hover:to-rose-300'
                }`}
              >
                Entrar em Campo ({userTryoutTeam.name}) →
              </button>
            </div>
          </div>
        </div>
        </div>
      </div>
    );
  }

  // ==================== PENEIRA SCOUT EVALUATION & SERIE C / D OFFERS ====================
  if (careerKind === 'peneira_result' && peneiraOutcome) {
    const isLaranja = peneiraOutcome.side === 'laranja';
    const userTryoutTeam = isLaranja ? PENEIRA_TEAM_LARANJA : PENEIRA_TEAM_ROSA;
    const oppTryoutTeam = isLaranja ? PENEIRA_TEAM_ROSA : PENEIRA_TEAM_LARANJA;
    const { result, scoutComment, offers, prospectPlayer, tier } = peneiraOutcome;

    return (
      <div className="w-full min-h-full bg-[#071117]/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col justify-start">
        <div className="w-full max-w-6xl mx-auto space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="font-display text-xl sm:text-3xl font-black text-amber-400 uppercase">
                Resultado da Peneira
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 tabular-nums">
                {userTryoutTeam.name} {result.homeScore} x {result.awayScore} {oppTryoutTeam.name} · Sua Nota: <strong className="text-white">{result.playerRating}</strong> · Gols: {result.userGoals} · Assistências: {result.userAssists}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                </button>
              )}
              <button
                type="button"
                onClick={enterPeneira}
                className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Refazer Peneira
              </button>
            </div>
          </div>

        {/* Scout Evaluation Speech */}
        <div
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row items-center gap-4 ${
            tier === 'excelente'
              ? 'bg-emerald-950/55 border-emerald-400/50'
              : tier === 'bom'
              ? 'bg-sky-950/55 border-sky-400/50'
              : 'bg-amber-950/45 border-amber-400/45'
          }`}
        >
          <div className="bg-slate-950 border border-white/10 rounded-xl p-2 shrink-0">
            <ScoutPortrait speaking className="w-20 h-24" />
          </div>
          <div className="space-y-1.5 text-center sm:text-left">
            <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
              Avaliação Final do Olheiro · OVR Inicial {prospectPlayer.ovr}
            </div>
            <p className="text-sm sm:text-base font-bold text-white leading-snug">{scoutComment}</p>
          </div>
        </div>

        {/* Contract Offers from Série C and Série D */}
        <div className="space-y-2.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-slate-300">
            Propostas de Contrato Recebidas ({offers.length})
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {offers.map((offer) => (
              <div
                key={offer.club.id}
                className="bg-slate-900 border border-white/15 hover:border-amber-400 rounded-xl p-4 flex items-center justify-between gap-3 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ClubCrest team={offer.club} className="w-11 h-11 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-extrabold text-emerald-300">
                      Brasileirão {offer.divisionLabel}
                    </div>
                    <div className="font-display text-base font-black text-white truncate">
                      {offer.club.name}
                    </div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      OVR {offer.club.ovr} · R$ {offer.salary}k/sem
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setSigningCeremony({
                      club: offer.club,
                      player: prospectPlayer,
                      salary: offer.salary,
                      mode: 'peneira'
                    })
                  }
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-xs font-black text-slate-950 whitespace-nowrap shrink-0 cursor-pointer shadow"
                >
                  Assinar Contrato
                </button>
              </div>
            ))}
          </div>
        </div>

        <SigningPresentationModal
          open={signingCeremony !== null}
          player={signingCeremony?.player || prospectPlayer}
          club={signingCeremony?.club || offers[0]?.club || PENEIRA_TEAM_LARANJA}
          salary={signingCeremony?.salary || offers[0]?.salary || 10}
          headline={
            signingCeremony
              ? `${signingCeremony.player.name} fecha com o ${signingCeremony.club.name}!`
              : undefined
          }
          confirmLabel="Iniciar Carreira no Clube →"
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onConfirm={() => {
            if (!signingCeremony) return;
            finalizeSignedClub(signingCeremony.club, signingCeremony.player, signingCeremony.salary);
          }}
        />
        </div>
      </div>
    );
  }

  // ==================== MANAGER CAREER HUB ====================
  if (careerKind === 'manager' && managerSave) {
    const club = transferClubs.find((t) => t.id === managerSave.teamId) || transferClubs[0];
    const mgrLeagueId = managerSave.leagueId || club.leagueId || 'brasileirao';
    const mgrLeagueClubs = TEAMS.filter((t) => t.leagueId === mgrLeagueId);
    const mgrLeagueMeta = clubLeagues.find((l) => l.id === mgrLeagueId);
    const customClub: TeamSpec = {
      ...club,
      players: managerSave.squad.map((p) => ({
        ...p,
        // Injured or exhausted players perform slightly slower on pitch
        ovr: p.injuredRounds > 0 ? Math.max(60, p.ovr - 12) : p.fatigue > 75 ? Math.max(66, p.ovr - 5) : p.ovr
      })),
      bench: managerSave.bench
    };
    const seasonFinished = managerSave.round >= managerSave.schedule.length;
    const roundSchedule = !seasonFinished ? managerSave.schedule[managerSave.round] || [] : [];
    const nextFx = roundSchedule.find((f) => f.homeId === club.id || f.awayId === club.id) || null;
    const nextOppId = nextFx ? (nextFx.homeId === club.id ? nextFx.awayId : nextFx.homeId) : null;
    const nextOpp = nextOppId
      ? mgrLeagueClubs.find((t) => t.id === nextOppId) || TEAMS.find((t) => t.id === nextOppId) || null
      : null;

    const sortedTable = Object.entries(managerSave.points)
      .map(([id, st]) => {
        const tm = mgrLeagueClubs.find((t) => t.id === id) || transferClubs.find((t) => t.id === id);
        return tm ? { team: tm, ...st } : null;
      })
      .filter((r): r is NonNullable<typeof r> => r !== null)
      .sort((a, b) => b.p - a.p || b.gp - b.gc - (a.gp - a.gc) || b.gp - a.gp);
    const rank = Math.max(1, sortedTable.findIndex((r) => r.team.id === club.id) + 1);
    const avgFatigue = Math.round(managerSave.squad.reduce((acc, p) => acc + p.fatigue, 0) / managerSave.squad.length);
    const injuredCount = [...managerSave.squad, ...managerSave.bench].filter((p) => p.injuredRounds > 0).length;

    const econ = calcClubEconomy(club);
    const marketPool = memoizedMarketPool;

    const playManagerMatch = () => {
      if (!nextFx || !nextOpp) return;
      const isHome = nextFx.homeId === club.id;
      const playedRound = managerSave.round;
      onStartMatch(
        {
          mode: 'career_manager',
          homeTeam: customClub,
          awayTeam: nextOpp,
          homeUseAway: false,
          awayUseAway: isKitClash(customClub, nextOpp),
          difficulty: managerSave.difficulty,
          tactic: managerSave.tactic,
          formation: managerSave.formation
        },
        (res) => {
          const won = res.homeScore > res.awayScore;
          const draw = res.homeScore === res.awayScore;
          const prize = won ? econ.winPrize : draw ? econ.drawPrize : econ.lossPrize;
          const prev = managerSave;
          const totalWages = Math.round(
            [...prev.squad, ...prev.bench].reduce((s, p) => s + p.salary, 0) * 0.04
          );
          const nextScorers = { ...(prev.scorers || {}) };
          const { nextPts, nextSchedule } = advanceRoundTable(
            mgrLeagueClubs,
            prev.points,
            prev.schedule,
            playedRound,
            club.id,
            res.homeScore,
            res.awayScore,
            isHome,
            nextScorers,
            prev.squad
          );

          let newInjuryMsg = '';
          const nextSquad = prev.squad.map((p) => {
            const newFatigue = Math.min(100, p.fatigue + 16 + Math.floor(Math.random() * 8));
            let inj = Math.max(0, p.injuredRounds - 1);
            if (inj === 0 && newFatigue > 78 && Math.random() < 0.28) {
              inj = 1;
              if (!newInjuryMsg) newInjuryMsg = `${p.name} sentiu fadiga muscular (1 rodada).`;
            }
            return { ...p, fatigue: newFatigue, injuredRounds: inj };
          });
          const nextBench = prev.bench.map((b) => ({
            ...b,
            fatigue: Math.max(0, b.fatigue - 18),
            injuredRounds: Math.max(0, b.injuredRounds - 1)
          }));

          const updated: ManagerSave = {
            ...prev,
            round: Math.max(prev.round, playedRound + 1),
            budget: Math.max(econ.minBudget, prev.budget + prize - totalWages),
            morale: Math.max(40, Math.min(100, prev.morale + (won ? 7 : draw ? 1 : -5))),
            squad: nextSquad,
            bench: nextBench,
            points: nextPts,
            schedule: nextSchedule,
            scorers: nextScorers
          };
          try {
            localStorage.setItem(STORAGE_MANAGER_KEY, JSON.stringify(updated));
          } catch {
            /* ignore quota */
          }
          setManagerSave(updated);

          setLastMatchBanner({
            homeName: club.name,
            awayName: nextOpp.name,
            homeAbbr: club.abbr,
            awayAbbr: nextOpp.abbr,
            homeScore: res.homeScore,
            awayScore: res.awayScore,
            homeShots: res.homeShots,
            awayShots: res.awayShots,
            homePossPct: res.homePossPct,
            won,
            draw,
            subtitle: `${won ? '+3 pontos na tabela!' : draw ? '+1 ponto na tabela.' : 'Sem pontos nesta rodada.'} · Premiação +R$ ${prize}M`
          });
          setHubTab('hub');
          if (newInjuryMsg) setStatusNote(newInjuryMsg);
        }
      );
    };

    const handleMedicalRecovery = () => {
      if (managerSave.budget < econ.medicalCost) return;
      setManagerSave({
        ...managerSave,
        budget: managerSave.budget - econ.medicalCost,
        morale: Math.min(100, managerSave.morale + 3),
        squad: managerSave.squad.map((p) => ({
          ...p,
          fatigue: Math.max(0, p.fatigue - 28),
          injuredRounds: Math.max(0, p.injuredRounds - 1)
        })),
        bench: managerSave.bench.map((b) => ({
          ...b,
          fatigue: Math.max(0, b.fatigue - 28),
          injuredRounds: Math.max(0, b.injuredRounds - 1)
        }))
      });
      setStatusNote('Departamento médico recuperou o fôlego e tratou lesões do elenco!');
    };

    const upgradePlayer = (idx: number) => {
      if (managerSave.budget < econ.trainCost) return;
      const nextSquad = managerSave.squad.map((p, i) =>
        i === idx
          ? {
              ...p,
              ovr: Math.min(96, p.ovr + 2),
              pace: Math.min(97, (p.pace || p.ovr) + 2),
              shooting: Math.min(97, (p.shooting || p.ovr) + 2),
              passing: Math.min(97, (p.passing || p.ovr) + 2),
              dribbling: Math.min(97, (p.dribbling || p.ovr) + 2),
              fatigue: Math.min(100, p.fatigue + 6),
              value: p.value + econ.upgradeValAdd
            }
          : p
      );
      setManagerSave({ ...managerSave, budget: managerSave.budget - econ.trainCost, squad: nextSquad });
      setStatusNote(`${managerSave.squad[idx].name} evoluiu +2 OVR nos treinos!`);
    };

    const restSinglePlayer = (idx: number) => {
      const nextSquad = managerSave.squad.map((p, i) =>
        i === idx ? { ...p, fatigue: Math.max(0, p.fatigue - 24), injuredRounds: 0 } : p
      );
      setManagerSave({ ...managerSave, squad: nextSquad });
      setStatusNote(`${managerSave.squad[idx].name} realizou sessão de recuperação.`);
    };

    const swapWithBench = (benchIdx: number) => {
      if (swapStarterIdx === null) return;
      const starter = managerSave.squad[swapStarterIdx];
      const sub = managerSave.bench[benchIdx];
      if (!starter || !sub) return;
      const nextSquad = managerSave.squad.map((p, i) => (i === swapStarterIdx ? sub : p));
      const nextBench = managerSave.bench.map((b, i) => (i === benchIdx ? starter : b));
      setManagerSave({ ...managerSave, squad: nextSquad, bench: nextBench });
      setSwapStarterIdx(null);
      setStatusNote(`${sub.name} assumiu a titularidade no lugar de ${starter.name}.`);
    };

    const sellBenchPlayer = (benchIdx: number) => {
      if (managerSave.bench.length <= 1) {
        setStatusNote('Você precisa manter pelo menos 1 reserva no banco.');
        return;
      }
      const target = managerSave.bench[benchIdx];
      const nextBench = managerSave.bench.filter((_, i) => i !== benchIdx);
      setManagerSave({
        ...managerSave,
        budget: managerSave.budget + target.value,
        bench: nextBench
      });
      setStatusNote(`${target.name} vendido por R$ ${target.value}M!`);
    };

    const openNegotiation = (cand: MarketCandidate) => {
      setNegotiating(cand);
      setOfferFee(cand.price);
      setOfferWage(cand.wageDemand);
      setNegFeedback(null);
    };

    const submitNegotiation = () => {
      if (!negotiating) return;
      if (managerSave.budget < offerFee) {
        setNegFeedback({ ok: false, text: 'Orçamento insuficiente para essa proposta.' });
        return;
      }
      const feeRatio = offerFee / negotiating.price;
      const wageRatio = offerWage / negotiating.wageDemand;
      if (feeRatio < 0.88) {
        setNegFeedback({
          ok: false,
          text: `${negotiating.originClub} recusou. Eles exigem pelo menos R$ ${Math.round(negotiating.price * 0.9)}M pelo passe.`
        });
        return;
      }
      if (wageRatio < 0.92) {
        setNegFeedback({
          ok: false,
          text: `O empresário de ${negotiating.name} recusou o salário. Peça perto de R$ ${negotiating.wageDemand} mil/sem.`
        });
        return;
      }

      const usedNums = new Set([...managerSave.squad, ...managerSave.bench].map((p) => p.num));
      let shirtNum = Math.floor(11 + Math.random() * 80);
      while (usedNums.has(shirtNum)) shirtNum = ((shirtNum % 98) + 1);

      const newPlayer: CareerPlayer = {
        num: shirtNum,
        name: negotiating.name,
        role: negotiating.role,
        skin: negotiating.skin,
        hair: negotiating.hair,
        hairColor: negotiating.hairColor,
        beard: negotiating.beard,
        boots: negotiating.boots,
        ovr: negotiating.ovr,
        pace: negotiating.ovr,
        shooting: negotiating.ovr,
        passing: negotiating.ovr,
        dribbling: negotiating.ovr,
        fatigue: 5,
        injuredRounds: 0,
        salary: offerWage,
        value: offerFee,
        goals: 0
      };

      const targetSlot = negotiating.role === 'ZAG' ? 1 : negotiating.role === 'MEI' ? 2 : 4;
      const displaced = managerSave.squad[targetSlot];
      const nextSquad = managerSave.squad.map((p, i) => (i === targetSlot ? newPlayer : p));
      const nextBench = [displaced, ...managerSave.bench].slice(0, 7);

      setManagerSave({
        ...managerSave,
        budget: managerSave.budget - offerFee,
        morale: Math.min(100, managerSave.morale + 5),
        squad: nextSquad,
        bench: nextBench
      });
      setStatusNote(`CONTRATADO! ${negotiating.name} assinou com salário de R$ ${offerWage} mil/sem e assumiu a camisa titular!`);
      setNegotiating(null);
    };

    const topScorersList = Object.values(managerSave.scorers || {})
      .sort((a, b) => b.goals - a.goals)
      .slice(0, 8);

    return (
      <div className="w-full min-h-full bg-[#071117]/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col justify-start">
        <div className="w-full max-w-7xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div className="flex items-center gap-3">
              <ClubCrest team={club} className="w-9 h-9" />
              <div>
                <h2 className="font-display text-lg sm:text-xl font-black text-white tracking-tight">
                  Carreira Treinador · {club.name} <span className="text-amber-400">T{managerSave.season}</span>
                </h2>
                <p className="text-xs text-slate-400 tabular-nums">
                  Caixa: <strong className="text-emerald-400">R$ {managerSave.budget}M</strong> · Moral: {managerSave.morale}% · Fadiga Média: {avgFatigue}%{injuredCount > 0 ? ` · Lesionados: ${injuredCount}` : ''} · Posição: #{rank}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['hub', 'Central'],
                  ['squad', 'Elenco & Treino'],
                  ['market', 'Mercado & Salários'],
                  ['table', 'Tabela & Artilharia']
                ] as const
              ).map(([tId, tLbl]) => (
                <button
                  key={tId}
                  type="button"
                  onClick={() => setHubTab(tId)}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer transition ${
                    hubTab === tId ? 'bg-amber-400 text-slate-950' : 'bg-slate-900 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {tLbl}
                </button>
              ))}
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCareerKind('select')}
                className="min-h-[36px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-300 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sair
              </button>
            </div>
          </div>

        {statusNote && (
          <div className="bg-emerald-950/70 border border-emerald-500/40 rounded-xl px-3.5 py-2 text-xs font-semibold text-emerald-200 flex items-center justify-between gap-2">
            <span>{statusNote}</span>
            <button type="button" onClick={() => setStatusNote('')} className="text-[11px] font-bold text-emerald-300 cursor-pointer">
              Fechar
            </button>
          </div>
        )}

        {lastMatchBanner && (
          <div
            className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              lastMatchBanner.won
                ? 'bg-gradient-to-r from-emerald-950/90 to-slate-900 border-emerald-400/60'
                : lastMatchBanner.draw
                ? 'bg-gradient-to-r from-amber-950/60 to-slate-900 border-amber-400/50'
                : 'bg-gradient-to-r from-rose-950/60 to-slate-900 border-rose-400/50'
            }`}
          >
            <div className="space-y-0.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                {lastMatchBanner.won ? 'Vitória Salva na Carreira!' : lastMatchBanner.draw ? 'Empate Salvo na Carreira' : 'Fim da Partida'}
              </div>
              <div className="text-sm sm:text-base font-black text-white tabular-nums">
                {lastMatchBanner.homeAbbr} {lastMatchBanner.homeScore} x {lastMatchBanner.awayScore} {lastMatchBanner.awayAbbr}{' '}
                <span className="text-xs font-semibold text-slate-300 ml-2">
                  Chutes {lastMatchBanner.homeShots}-{lastMatchBanner.awayShots} · Posse {lastMatchBanner.homePossPct}%
                </span>
              </div>
              <div className="text-xs text-emerald-300 font-semibold">{lastMatchBanner.subtitle}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setHubTab('table')}
                className="min-h-[34px] px-3 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold cursor-pointer"
              >
                Ver Classificação
              </button>
              <button
                type="button"
                onClick={() => setLastMatchBanner(null)}
                className="min-h-[34px] px-3 rounded-lg bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {hubTab === 'hub' && (
          <div className="space-y-4">
            {seasonFinished ? (
              <div className="bg-slate-900 border border-amber-400/50 rounded-xl p-6 text-center space-y-3">
                <ChampionshipTrophy gold={rank === 1} label={rank === 1 ? `Campeão! ${club.name}` : `Temporada ${managerSave.season} Concluída · ${rank}º Lugar`} />
                <p className="text-xs text-slate-300">
                  {rank <= 3
                    ? `Diretoria satisfeita! Bônus de R$ ${econ.seasonTopBonus}M creditado para a próxima temporada.`
                    : 'A diretoria espera brigar pelo Top 3 na próxima temporada.'}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setManagerSave({
                      ...managerSave,
                      round: 0,
                      season: managerSave.season + 1,
                      budget: managerSave.budget + (rank <= 3 ? econ.seasonTopBonus : econ.seasonBaseBonus),
                      points: initTable(mgrLeagueClubs),
                      schedule: buildLeagueSchedule(mgrLeagueClubs),
                      scorers: {}
                    })
                  }
                  className="min-h-[42px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white cursor-pointer"
                >
                  Iniciar Temporada {managerSave.season + 1}
                </button>
              </div>
            ) : nextOpp ? (
              <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/50 border border-white/15 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="text-xs font-extrabold uppercase tracking-wider text-amber-400">
                    Próximo Confronto · Rodada {managerSave.round + 1} de {managerSave.schedule.length}
                  </div>
                  <div className="flex items-center gap-3 text-base font-extrabold text-white">
                    <ClubCrest team={club} className="w-7 h-7" />
                    <span>{club.name}</span>
                    <span className="text-slate-400 text-xs">VS</span>
                    <ClubCrest team={nextOpp} className="w-7 h-7" />
                    <span>{nextOpp.name}</span>
                    <span className="text-xs font-mono text-amber-300">(OVR {nextOpp.ovr})</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={managerSave.budget < econ.medicalCost}
                    onClick={handleMedicalRecovery}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-40 border border-white/10 text-xs font-bold text-cyan-200 cursor-pointer"
                  >
                    Dept. Médico (R$ {econ.medicalCost}M · -Fadiga)
                  </button>
                  <button
                    type="button"
                    onClick={playManagerMatch}
                    className="min-h-[42px] px-7 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-extrabold text-white shadow-lg cursor-pointer"
                  >
                    Jogar Partida
                  </button>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-3">
                <div className="text-xs font-extrabold text-slate-300 uppercase">Esquema & Postura Tática</div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['4-3-3', '4-4-2', '4-2-3-1', '3-5-2'] as FormationId[]).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setManagerSave({ ...managerSave, formation: f })}
                      className={`min-h-[34px] rounded-lg border text-[11px] font-bold cursor-pointer ${
                        managerSave.formation === f ? 'bg-emerald-600 text-white border-amber-400' : 'bg-slate-950 text-slate-300 border-white/10'
                      }`}
                    >
                      {f}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['retranca', 'equilibrado', 'ofensivo'] as TacticId[]).map((tac) => (
                    <button
                      key={tac}
                      type="button"
                      onClick={() => setManagerSave({ ...managerSave, tactic: tac })}
                      className={`min-h-[34px] rounded-lg border text-[11px] font-bold capitalize cursor-pointer ${
                        managerSave.tactic === tac ? 'bg-amber-400 text-slate-950 border-amber-300' : 'bg-slate-950 text-slate-300 border-white/10'
                      }`}
                    >
                      {tac}
                    </button>
                  ))}
                </div>
              </div>

              <div className="lg:col-span-2 bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold text-slate-300 uppercase">Calendário do Clube na Temporada</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto pr-1">
                  {managerSave.schedule.map((rd, rIdx) => {
                    const fx = rd.find((f) => f.homeId === club.id || f.awayId === club.id);
                    if (!fx) return null;
                    const home = mgrLeagueClubs.find((t) => t.id === fx.homeId) || transferClubs.find((t) => t.id === fx.homeId);
                    const away = mgrLeagueClubs.find((t) => t.id === fx.awayId) || transferClubs.find((t) => t.id === fx.awayId);
                    if (!home || !away) return null;
                    const played = fx.homeGoals !== undefined && fx.awayGoals !== undefined;
                    return (
                      <div
                        key={rIdx}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs tabular-nums ${
                          rIdx === managerSave.round
                            ? 'bg-emerald-950/60 border-amber-400/70 text-white font-bold'
                            : 'bg-slate-950/80 border-white/10 text-slate-300'
                        }`}
                      >
                        <span className="font-mono text-[10px] text-slate-400">R{rIdx + 1}</span>
                        <span className="flex items-center gap-1.5">
                          <ClubCrest team={home} className="w-4 h-4" />
                          <span>{home.abbr}</span>
                          <span className="text-slate-500">x</span>
                          <span>{away.abbr}</span>
                          <ClubCrest team={away} className="w-4 h-4" />
                        </span>
                        <span className="font-mono font-bold text-amber-300">
                          {played ? `${fx.homeGoals}-${fx.awayGoals}` : rIdx === managerSave.round ? 'PRÓX' : '—'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {hubTab === 'squad' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                <strong className="text-amber-300">Titulares (5)</strong> · Clique em &quot;Trocar&quot; e depois selecione um reserva abaixo para rodar o elenco
              </span>
              {swapStarterIdx !== null && (
                <button
                  type="button"
                  onClick={() => setSwapStarterIdx(null)}
                  className="px-3 py-1 rounded bg-slate-800 text-amber-300 font-bold cursor-pointer"
                >
                  Cancelar Troca (#{managerSave.squad[swapStarterIdx]?.name || ''})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              {managerSave.squad.map((pl, idx) => (
                <div
                  key={idx}
                  className={`bg-slate-900 border rounded-xl p-3 flex flex-col items-center gap-2 text-center ${
                    swapStarterIdx === idx ? 'border-amber-400 ring-1 ring-amber-400/50' : 'border-white/10'
                  }`}
                >
                  <PlayerSpritePreview player={pl} team={club} className="w-12 h-14" />
                  <div className="text-xs font-extrabold text-white truncate max-w-full">{pl.name}</div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    #{pl.num} · {pl.role} · <strong className="text-amber-300">OVR {pl.ovr}</strong>
                  </div>
                  <div className="w-full space-y-1 text-[10px]">
                    <div className="flex justify-between text-slate-400 tabular-nums">
                      <span>Fadiga</span>
                      <span className={pl.fatigue > 70 ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>{pl.fatigue}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full ${pl.fatigue > 70 ? 'bg-rose-500' : pl.fatigue > 40 ? 'bg-amber-400' : 'bg-emerald-400'}`}
                        style={{ width: `${pl.fatigue}%` }}
                      />
                    </div>
                    {pl.injuredRounds > 0 && (
                      <div className="text-rose-400 font-extrabold">Lesionado ({pl.injuredRounds} rod.)</div>
                    )}
                  </div>
                  <div className="w-full grid grid-cols-2 gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={managerSave.budget < econ.trainCost}
                      onClick={() => upgradePlayer(idx)}
                      className="min-h-[30px] rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[10px] font-bold text-white cursor-pointer"
                    >
                      Treinar +2 (R${econ.trainCost}M)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSwapStarterIdx(idx)}
                      className="min-h-[30px] rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-bold text-amber-300 cursor-pointer"
                    >
                      Trocar
                    </button>
                  </div>
                  {(pl.fatigue > 25 || pl.injuredRounds > 0) && (
                    <button
                      type="button"
                      onClick={() => restSinglePlayer(idx)}
                      className="w-full min-h-[28px] rounded-lg bg-sky-900/60 hover:bg-sky-800/70 text-[10px] font-bold text-sky-200 cursor-pointer"
                    >
                      Recuperar Físico
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase text-slate-300">Banco de Reservas (Escalar ou Vender)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {managerSave.bench.map((b, bi) => (
                  <div key={b.name + bi} className="bg-slate-950 border border-white/10 rounded-xl p-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-white truncate">#{b.num} {b.name}</div>
                      <div className="text-[10px] text-slate-400 font-mono tabular-nums">
                        {b.role} · OVR {b.ovr} · Fadiga {b.fatigue}% · Passe R${b.value}M
                      </div>
                    </div>
                    <div className="flex gap-1.5 shrink-0">
                      {swapStarterIdx !== null && (
                        <button
                          type="button"
                          onClick={() => swapWithBench(bi)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-[10px] font-extrabold cursor-pointer"
                        >
                          Escalar
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => sellBenchPlayer(bi)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-900/70 hover:bg-rose-800 text-[10px] font-bold text-rose-100 cursor-pointer"
                      >
                        Vender
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {hubTab === 'market' && (
          <div className="space-y-4">
            {/* Inline Salary & Transfer Negotiation Panel */}
            {negotiating && (
              <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-amber-950/35 border border-amber-400/50 rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold uppercase text-amber-400">Mesa de Negociação</div>
                    <div className="text-sm font-extrabold text-white">
                      {negotiating.name} ({negotiating.role} · OVR {negotiating.ovr}) · {negotiating.originClub}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setNegotiating(null)}
                    className="px-3 py-1 rounded-lg bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
                  >
                    Fechar
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-slate-950/80 border border-white/10 rounded-xl p-3 space-y-1.5">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-slate-300">Proposta ao Clube (Passe)</span>
                      <span className="font-mono text-emerald-400">R$ {offerFee}M</span>
                    </div>
                    <input
                      type="range"
                      min={Math.max(1, Math.round(negotiating.price * 0.7))}
                      max={Math.max(2, Math.round(negotiating.price * 1.4))}
                      step={negotiating.price >= 50 ? 5 : 1}
                      value={offerFee}
                      onChange={(e) => setOfferFee(Number(e.target.value))}
                      className="w-full accent-emerald-500"
                    />
                    <div className="text-[10px] text-slate-400">Valor pedido: R$ {negotiating.price}M</div>
                  </div>

                  <div className="bg-slate-950/80 border border-white/10 rounded-xl p-3 space-y-1.5">
                    <div className="flex justify-between text-xs font-bold">
                      <span className="text-slate-300">Oferta Salarial Semanal</span>
                      <span className="font-mono text-amber-300">R$ {offerWage} mil/sem</span>
                    </div>
                    <input
                      type="range"
                      min={Math.round(negotiating.wageDemand * 0.7)}
                      max={Math.round(negotiating.wageDemand * 1.5)}
                      step={5}
                      value={offerWage}
                      onChange={(e) => setOfferWage(Number(e.target.value))}
                      className="w-full accent-amber-400"
                    />
                    <div className="text-[10px] text-slate-400">Pedida salarial: R$ {negotiating.wageDemand} mil/sem</div>
                  </div>
                </div>

                {negFeedback && (
                  <div className={`text-xs font-bold px-3 py-2 rounded-lg ${negFeedback.ok ? 'bg-emerald-950 text-emerald-300' : 'bg-rose-950/80 text-rose-300'}`}>
                    {negFeedback.text}
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={submitNegotiation}
                    className="min-h-[40px] px-6 rounded-xl bg-amber-400 hover:bg-amber-300 text-xs font-black text-slate-950 cursor-pointer"
                  >
                    Enviar Proposta Oficial (R$ {offerFee}M)
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={marketQuery}
                onChange={(e) => setMarketQuery(e.target.value)}
                placeholder="Buscar jogador ou clube no mercado..."
                className="flex-1 min-w-[220px] bg-slate-900 border border-white/15 rounded-xl px-3.5 py-2 text-xs font-bold text-white"
              />
              <div className="flex gap-1.5">
                {(['ALL', 'ZAG', 'MEI', 'ATA'] as const).map((rf) => (
                  <button
                    key={rf}
                    type="button"
                    onClick={() => setMarketRoleFilter(rf)}
                    className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                      marketRoleFilter === rf ? 'bg-amber-400 text-slate-950' : 'bg-slate-900 text-slate-300 border border-white/10'
                    }`}
                  >
                    {rf === 'ALL' ? 'Todos' : rf}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 max-h-[380px] overflow-y-auto pr-1">
              {marketPool.slice(0, 24).map((cand) => (
                <div key={cand.id} className="bg-slate-900 border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-extrabold text-white truncate">{cand.name}</div>
                    <div className="text-[11px] text-slate-400">
                      {cand.originClub} · {cand.role} · <strong className="text-amber-300">OVR {cand.ovr}</strong>
                    </div>
                    <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                      Passe R${cand.price}M · Salário R${cand.wageDemand}k/sem
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openNegotiation(cand)}
                    className="min-h-[36px] px-3 rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-extrabold text-slate-950 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Negociar
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {hubTab === 'table' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-slate-900/70 border border-white/10 rounded-xl p-4 overflow-x-auto max-h-[420px] overflow-y-auto">
              <div className="text-xs font-extrabold uppercase text-slate-300 mb-2">
                Classificação · {mgrLeagueMeta?.name || 'Campeonato'}
              </div>
              <table className="w-full text-xs tabular-nums">
                <thead>
                  <tr className="text-slate-400 border-b border-white/10 text-left">
                    <th className="py-1.5">#</th>
                    <th className="py-1.5">Clube</th>
                    <th className="py-1.5 text-center">P</th>
                    <th className="py-1.5 text-center">J</th>
                    <th className="py-1.5 text-center">V</th>
                    <th className="py-1.5 text-center">E</th>
                    <th className="py-1.5 text-center">D</th>
                    <th className="py-1.5 text-center">SG</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedTable.map((r, i) => (
                    <tr key={r.team.id} className={`border-b border-white/5 ${r.team.id === club.id ? 'bg-emerald-950/60 text-amber-300 font-bold' : 'text-slate-200'}`}>
                      <td className="py-1.5">{i + 1}</td>
                      <td className="py-1.5 flex items-center gap-2"><ClubCrest team={r.team} className="w-4 h-4" />{r.team.name}</td>
                      <td className="py-1.5 text-center font-extrabold">{r.p}</td>
                      <td className="py-1.5 text-center">{r.j}</td>
                      <td className="py-1.5 text-center">{r.v}</td>
                      <td className="py-1.5 text-center">{r.e}</td>
                      <td className="py-1.5 text-center">{r.d}</td>
                      <td className="py-1.5 text-center">{r.gp - r.gc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-2.5">
              <div className="text-xs font-extrabold uppercase text-amber-400">Artilharia da Liga</div>
              {topScorersList.length === 0 ? (
                <p className="text-xs text-slate-400">Jogue a primeira rodada para acompanhar os artilheiros.</p>
              ) : (
                <div className="space-y-1.5">
                  {topScorersList.map((sc, i) => {
                    const c = mgrLeagueClubs.find((t) => t.id === sc.clubId) || transferClubs.find((t) => t.id === sc.clubId);
                    return (
                      <div key={sc.name + sc.clubId} className="flex items-center justify-between bg-slate-950/80 border border-white/10 rounded-lg px-3 py-2 text-xs tabular-nums">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-slate-400">{i + 1}.</span>
                          {c && <ClubCrest team={c} className="w-4 h-4" />}
                          <span className="font-bold text-white truncate">{sc.name}</span>
                        </div>
                        <span className="font-mono font-extrabold text-amber-300">{sc.goals} gols</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
        </div>
      </div>
    );
  }

  // ==================== PLAYER CAREER HUB ====================
  if (careerKind === 'player' && playerSave) {
    const club = transferClubs.find((t) => t.id === playerSave.clubId) || transferClubs[0];
    const pLeagueId = playerSave.leagueId || club.leagueId || 'brasileirao';
    const pLeagueClubs = TEAMS.filter((t) => t.leagueId === pLeagueId);
    const slotIdx = playerSave.custom.role === 'ZAG' ? 1 : playerSave.custom.role === 'MEI' ? 2 : 4;
    const seasonFinished = playerSave.round >= playerSave.schedule.length;
    const activeScheduleClub = pLeagueClubs.some((t) => t.id === club.id) ? club.id : pLeagueClubs[0]?.id || club.id;
    const roundSchedule = !seasonFinished ? playerSave.schedule[playerSave.round] || [] : [];
    const nextFx = roundSchedule.find((f) => f.homeId === activeScheduleClub || f.awayId === activeScheduleClub) || null;
    const nextOppId = nextFx ? (nextFx.homeId === activeScheduleClub ? nextFx.awayId : nextFx.homeId) : null;
    const nextOpp = nextOppId
      ? pLeagueClubs.find((t) => t.id === nextOppId) || TEAMS.find((t) => t.id === nextOppId) || null
      : null;

    const avgRating = playerSave.ratings.length
      ? (playerSave.ratings.reduce((a, b) => a + b, 0) / playerSave.ratings.length).toFixed(1)
      : '—';

    const playPlayerMatch = () => {
      if (!nextFx || !nextOpp) return;
      const isHome = nextFx.homeId === activeScheduleClub;
      const playedRound = playerSave.round;
      onStartMatch(
        {
          mode: 'career_player',
          homeTeam: club,
          awayTeam: nextOpp,
          homeUseAway: false,
          awayUseAway: isKitClash(club, nextOpp),
          difficulty: playerSave.difficulty,
          lockedPlayerSlot: slotIdx,
          customPlayer: playerSave.custom
        },
        (res) => {
          const won = res.homeScore > res.awayScore;
          const draw = res.homeScore === res.awayScore;
          const earnedXp = Math.round(res.playerRating * 16 + res.userGoals * 40 + res.userAssists * 24);
          setPlayerSave((prev) => {
            if (!prev) return prev;
            const { nextPts, nextSchedule } = advanceRoundTable(
              pLeagueClubs,
              prev.points,
              prev.schedule,
              playedRound,
              activeScheduleClub,
              res.homeScore,
              res.awayScore,
              isHome
            );
            const updated: PlayerSave = {
              ...prev,
              round: Math.max(prev.round, playedRound + 1),
              xp: prev.xp + earnedXp,
              goals: prev.goals + res.userGoals,
              assists: prev.assists + res.userAssists,
              ratings: [...prev.ratings, res.playerRating],
              points: nextPts,
              schedule: nextSchedule
            };
            try {
              localStorage.setItem(STORAGE_PLAYER_KEY, JSON.stringify(updated));
            } catch {
              /* ignore quota */
            }
            return updated;
          });
          setLastMatchBanner({
            homeName: club.name,
            awayName: nextOpp.name,
            homeAbbr: club.abbr,
            awayAbbr: nextOpp.abbr,
            homeScore: res.homeScore,
            awayScore: res.awayScore,
            homeShots: res.homeShots,
            awayShots: res.awayShots,
            homePossPct: res.homePossPct,
            won,
            draw,
            subtitle: `Nota ${res.playerRating} · +${earnedXp} XP · Gols: ${res.userGoals} · Assistências: ${res.userAssists}`
          });
        }
      );
    };

    const trainAttr = (attr: 'pace' | 'shooting' | 'passing' | 'dribbling') => {
      if (playerSave.xp < 100) return;
      const c = { ...playerSave.custom };
      c[attr] = Math.min(97, (c[attr] || 75) + 2);
      c.ovr = Math.round(((c.pace || 75) + (c.shooting || 75) + (c.passing || 75) + (c.dribbling || 75)) / 4);
      setPlayerSave({ ...playerSave, xp: playerSave.xp - 100, custom: c });
    };

    const transferOffers = transferClubs
      .filter((t) => t.id !== club.id && t.ovr >= Math.min(86, playerSave.custom.ovr + 4))
      .slice(0, 4);

    return (
      <div className="w-full min-h-full bg-[#071117]/95 backdrop-blur-xl p-4 sm:p-8 flex flex-col justify-start">
        <div className="w-full max-w-7xl mx-auto space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div className="flex items-center gap-3">
              <PlayerSpritePreview player={playerSave.custom} team={club} className="w-12 h-14" spriteScale={1.55} />
              <div>
                <h2 className="font-display text-lg sm:text-xl font-black text-white">
                  #{playerSave.custom.num} {playerSave.custom.name} · {club.name}
                </h2>
                <p className="text-xs text-slate-400 tabular-nums">
                  OVR <strong className="text-amber-300">{playerSave.custom.ovr}</strong> · XP <strong className="text-emerald-400">{playerSave.xp}</strong> · Gols: {playerSave.goals} · Assist: {playerSave.assists} · Nota Média: {avgRating} · Salário: R${playerSave.salary}k/sem
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {onToggleFullscreen && (
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setCareerKind('select')}
                className="min-h-[38px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
              >
                Sair
              </button>
            </div>
          </div>

        {lastMatchBanner && (
          <div
            className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
              lastMatchBanner.won
                ? 'bg-gradient-to-r from-emerald-950/90 to-slate-900 border-emerald-400/60'
                : lastMatchBanner.draw
                ? 'bg-gradient-to-r from-amber-950/60 to-slate-900 border-amber-400/50'
                : 'bg-gradient-to-r from-rose-950/60 to-slate-900 border-rose-400/50'
            }`}
          >
            <div className="space-y-0.5">
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-amber-300">
                {lastMatchBanner.won ? 'Vitória Salva na Carreira!' : lastMatchBanner.draw ? 'Empate Salvo na Carreira' : 'Partida Finalizada'}
              </div>
              <div className="text-sm sm:text-base font-black text-white tabular-nums">
                {lastMatchBanner.homeAbbr} {lastMatchBanner.homeScore} x {lastMatchBanner.awayScore} {lastMatchBanner.awayAbbr}
              </div>
              <div className="text-xs text-sky-300 font-semibold">{lastMatchBanner.subtitle}</div>
            </div>
            <button
              type="button"
              onClick={() => setLastMatchBanner(null)}
              className="min-h-[34px] px-3 rounded-lg bg-slate-800 text-xs font-bold text-slate-300 cursor-pointer"
            >
              Fechar
            </button>
          </div>
        )}

        {seasonFinished ? (
          <div className="bg-slate-900 border border-amber-400/50 rounded-xl p-6 text-center space-y-3">
            <ChampionshipTrophy label={`Temporada ${playerSave.season} Finalizada · Nota Média ${avgRating}`} />
            <button
              type="button"
              onClick={() =>
                setPlayerSave({
                  ...playerSave,
                  round: 0,
                  season: playerSave.season + 1,
                  points: initTable(pLeagueClubs),
                  schedule: buildLeagueSchedule(pLeagueClubs)
                })
              }
              className="min-h-[42px] px-6 rounded-xl bg-emerald-600 text-sm font-bold text-white cursor-pointer"
            >
              Iniciar Temporada {playerSave.season + 1}
            </button>
          </div>
        ) : nextOpp ? (
          <div className="bg-gradient-to-r from-slate-900 to-sky-950/50 border border-white/15 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-xs font-extrabold uppercase text-amber-400">
                Temporada {playerSave.season} · Rodada {playerSave.round + 1} de {playerSave.schedule.length}
              </div>
              <div className="flex items-center gap-3 text-base font-extrabold text-white mt-0.5">
                <ClubCrest team={club} className="w-7 h-7" />
                <span>{club.name}</span>
                <span className="text-slate-400 text-xs">VS</span>
                <ClubCrest team={nextOpp} className="w-7 h-7" />
                <span>{nextOpp.name}</span>
              </div>
              <div className="text-[11px] text-sky-300 mt-1">
                Câmera focada no seu craque + indicador tático de posicionamento em campo
              </div>
            </div>
            <button
              type="button"
              onClick={playPlayerMatch}
              className="min-h-[44px] px-7 rounded-xl bg-sky-600 hover:bg-sky-500 text-sm font-extrabold text-white cursor-pointer shadow-lg"
            >
              Entrar em Campo
            </button>
          </div>
        ) : null}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-extrabold uppercase text-slate-300">Evolução com XP (100 XP por treino)</div>
            {(
              [
                ['pace', 'Velocidade'],
                ['shooting', 'Chute'],
                ['passing', 'Passe'],
                ['dribbling', 'Drible']
              ] as const
            ).map(([k, lbl]) => {
              const val = playerSave.custom[k] || 75;
              return (
                <div key={k} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-200">
                      {lbl}: <strong className="text-amber-400 font-mono">{val}</strong>
                    </span>
                    <button
                      type="button"
                      disabled={playerSave.xp < 100}
                      onClick={() => trainAttr(k)}
                      className="min-h-[30px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 disabled:opacity-40 text-[11px] font-bold text-white cursor-pointer"
                    >
                      +2 {lbl}
                    </button>
                  </div>
                  <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-amber-400" style={{ width: `${val}%` }} />
                  </div>
                </div>
              );
            })}
          </div>

          <div className="bg-slate-900/70 border border-white/10 rounded-xl p-4 space-y-2.5">
            <div className="text-xs font-extrabold uppercase text-slate-300">Propostas de Transferência</div>
            {playerSave.ratings.length === 0 ? (
              <p className="text-xs text-slate-400">Jogue ao menos 1 partida para despertar interesse de clubes do Brasil e da Europa.</p>
            ) : (
              transferOffers.map((offer) => {
                const salaryOffer = Math.max(playerSave.salary + 25, Math.round((offer.ovr - 65) * 16));
                return (
                  <div key={offer.id} className="flex items-center justify-between bg-slate-950 border border-white/10 rounded-xl px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2.5 font-bold text-white">
                      <ClubCrest team={offer} className="w-6 h-6" />
                      <div>
                        <div>{offer.name} (OVR {offer.ovr})</div>
                        <div className="text-[10px] text-emerald-400 font-mono">Salário: R${salaryOffer}k/sem</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSigningCeremony({
                          club: offer,
                          player: playerSave.custom,
                          salary: salaryOffer,
                          mode: 'transfer'
                        })
                      }
                      className="px-3.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 font-extrabold cursor-pointer"
                    >
                      Assinar
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <SigningPresentationModal
          open={signingCeremony !== null}
          player={signingCeremony?.player || playerSave.custom}
          club={signingCeremony?.club || club}
          salary={signingCeremony?.salary || playerSave.salary}
          headline={
            signingCeremony
              ? `${signingCeremony.player.name} é apresentado no ${signingCeremony.club.name}!`
              : undefined
          }
          confirmLabel="Vestir a Camisa →"
          isFullscreen={isFullscreen}
          onToggleFullscreen={onToggleFullscreen}
          onConfirm={() => {
            if (!signingCeremony) return;
            const targetClub = signingCeremony.club;
            const nextLeagueId = targetClub.leagueId || playerSave.leagueId || 'br_d';
            const sameLeague = nextLeagueId === (playerSave.leagueId || club.leagueId);
            const nextLeagueClubs = TEAMS.filter((t) => t.leagueId === nextLeagueId);
            setPlayerSave({
              ...playerSave,
              clubId: targetClub.id,
              leagueId: nextLeagueId,
              salary: signingCeremony.salary,
              ...(sameLeague
                ? {}
                : {
                    round: 0,
                    points: initTable(nextLeagueClubs),
                    schedule: buildLeagueSchedule(nextLeagueClubs)
                  })
            });
            setLastMatchBanner(null);
            setStatusNote(`Bem-vindo ao ${targetClub.name}! Contrato de R$ ${signingCeremony.salary}k/sem assinado.`);
            setSigningCeremony(null);
          }}
        />
        </div>
      </div>
    );
  }

  return null;
};
