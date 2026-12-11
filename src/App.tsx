import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AudioFX } from './audio/sound';
import { ClubCrest, KitSwatch, PlayerSpritePreview } from './components/ClubPreview';
import { OfflineIndicator, PWAInstallButton } from './components/PWAPrompt';
import { TeamManagementModal } from './components/TeamManagementModal';
import { TeamPickerModal } from './components/TeamPickerModal';
import { DIFFICULTIES, getTeamBench, isKitClash } from './data/leagues';
import {
  findAnyTeamById,
  getAllLeagues,
  getAllTeams,
  getGameSettings,
  saveGameSettings,
  subscribeCustomStudio
} from './data/customStudio';
import { MatchCanvas } from './game/MatchCanvas';
import { CareerView } from './modes/CareerView';
import { OnlineAuthSession, OnlineView, OnlineViewTab } from './modes/OnlineView';
import { TournamentView } from './modes/TournamentView';
import {
  CameraZoomMode,
  DifficultyId,
  FormationId,
  MatchConfig,
  MatchPlayFormat,
  MatchResult,
  MentalityId,
  PlayerSpec,
  SquadFormat,
  TeamSpec,
  WeatherId
} from './types';

type Screen = 'HOME' | 'QUICK' | 'CAREER' | 'TOURNAMENT' | 'ONLINE' | 'PLAYING' | 'RESULT';
type HomeTab = 'INICIO' | 'AJUSTES';

function calcTeamRatings(team: TeamSpec) {
  const gk = team.players.find((p) => p.role === 'GOL')?.ovr || team.ovr;
  const defList = team.players.filter((p) => p.role === 'ZAG');
  const midList = team.players.filter((p) => p.role === 'MEI');
  const atkList = team.players.filter((p) => p.role === 'ATA');

  const avg = (arr: typeof team.players, fallback: number) =>
    arr.length ? Math.round(arr.reduce((s, p) => s + p.ovr, 0) / arr.length) : fallback;

  return {
    atk: avg(atkList, team.ovr),
    mid: avg(midList, team.ovr),
    def: Math.round((avg(defList, team.ovr) + gk) / 2)
  };
}

function getTeamStars(ovr: number): number {
  if (ovr >= 82) return 5;
  if (ovr >= 78) return 4.5;
  if (ovr >= 73) return 4;
  if (ovr >= 67) return 3.5;
  if (ovr >= 60) return 3;
  if (ovr >= 52) return 2.5;
  return 2;
}

const StarRating: React.FC<{ ovr: number }> = ({ ovr }) => {
  const stars = getTeamStars(ovr);
  return (
    <div className="flex items-center justify-center gap-0.5 text-amber-400 text-xs" aria-label={`${stars} estrelas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className={stars >= n ? 'opacity-100' : stars >= n - 0.5 ? 'opacity-65' : 'opacity-20'}>
          ★
        </span>
      ))}
    </div>
  );
};

interface SavedCareerSummary {
  club: TeamSpec;
  nextOpp: TeamSpec | null;
  isHomeNext: boolean;
  round: number;
  position: number;
}

function readSavedCareerSummary(): SavedCareerSummary | null {
  try {
    const rawMgr = localStorage.getItem('brfc_career_manager_v2');
    if (rawMgr) {
      const parsed = JSON.parse(rawMgr);
      const club = findAnyTeamById(parsed.teamId);
      if (club) {
        const roundIdx = Number(parsed.round || 0);
        const roundFixtures = Array.isArray(parsed.schedule) ? parsed.schedule[roundIdx] : null;
        let nextOpp: TeamSpec | null = null;
        let isHomeNext = true;
        if (Array.isArray(roundFixtures)) {
          const fx = roundFixtures.find(
            (f: { homeId: string; awayId: string }) => f.homeId === club.id || f.awayId === club.id
          );
          if (fx) {
            isHomeNext = fx.homeId === club.id;
            const oppId = isHomeNext ? fx.awayId : fx.homeId;
            nextOpp = findAnyTeamById(oppId) || null;
          }
        }
        let position = 1;
        if (parsed.points && typeof parsed.points === 'object') {
          const sorted = Object.entries(parsed.points as Record<string, { p: number; gp: number; gc: number }>).sort(
            (a, b) => b[1].p - a[1].p || b[1].gp - b[1].gc - (a[1].gp - a[1].gc)
          );
          const idx = sorted.findIndex(([id]) => id === club.id);
          if (idx >= 0) position = idx + 1;
        }
        return { club, nextOpp, isHomeNext, round: roundIdx + 1, position };
      }
    }
    const rawPlayer = localStorage.getItem('brfc_career_player_v2');
    if (rawPlayer) {
      const parsed = JSON.parse(rawPlayer);
      const club = findAnyTeamById(parsed.clubId);
      if (club) {
        return { club, nextOpp: null, isHomeNext: true, round: Number(parsed.round || 0) + 1, position: 1 };
      }
    }
  } catch {
    return null;
  }
  return null;
}

const BroadcastBackdrop: React.FC = () => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let raf = 0;

    const draw = (now: number) => {
      const w = (canvas.width = window.innerWidth);
      const h = (canvas.height = window.innerHeight);

      // EA FC / FIFA sleek dark obsidian studio & pitch night atmosphere
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#070a10');
      bg.addColorStop(0.55, '#0c131d');
      bg.addColorStop(1, '#070b11');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural EA FC diagonal stadium truss planes
      ctx.save();
      ctx.fillStyle = 'rgba(16, 185, 129, 0.035)';
      ctx.beginPath();
      ctx.moveTo(w * 0.42, 0);
      ctx.lineTo(w * 0.78, 0);
      ctx.lineTo(w * 0.56, h);
      ctx.lineTo(w * 0.22, h);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.018)';
      ctx.beginPath();
      ctx.moveTo(w * 0.68, 0);
      ctx.lineTo(w * 0.96, 0);
      ctx.lineTo(w * 0.74, h);
      ctx.lineTo(w * 0.5, h);
      ctx.closePath();
      ctx.fill();
      ctx.restore();

      // Stadium floodlight volumetric glow
      const t = now * 0.0003;
      const drawSpot = (ox: number, oy: number, angle: number, spread: number, col: string) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        const len = Math.max(w, h) * 1.15;
        ctx.lineTo(ox + Math.cos(angle - spread) * len, oy + Math.sin(angle - spread) * len);
        ctx.lineTo(ox + Math.cos(angle + spread) * len, oy + Math.sin(angle + spread) * len);
        ctx.closePath();
        const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(angle) * len * 0.65, oy + Math.sin(angle) * len * 0.65);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
      };
      drawSpot(w * 0.14, -20, Math.PI * 0.36 + Math.sin(t) * 0.025, 0.14, 'rgba(16, 185, 129, 0.11)');
      drawSpot(w * 0.86, -20, Math.PI * 0.64 + Math.cos(t * 0.85) * 0.025, 0.14, 'rgba(248, 250, 252, 0.055)');

      // Crisp stadium pitch perspective lines at lower horizon
      const pitchY = Math.floor(h * 0.77);
      const pitchGrad = ctx.createLinearGradient(0, pitchY, 0, h);
      pitchGrad.addColorStop(0, 'rgba(16, 185, 129, 0.06)');
      pitchGrad.addColorStop(1, 'rgba(6, 14, 18, 0.3)');
      ctx.fillStyle = pitchGrad;
      ctx.fillRect(0, pitchY, w, h - pitchY);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, pitchY);
      ctx.lineTo(w, pitchY);
      ctx.stroke();

      // Subtle center-circle broadcast ellipse on turf horizon
      ctx.beginPath();
      ctx.ellipse(w * 0.5, pitchY + (h - pitchY) * 0.55, w * 0.18, (h - pitchY) * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <canvas ref={ref} className="fixed inset-0 pointer-events-none w-full h-full" />;
};

export default function App() {
  const [screen, setScreen] = useState<Screen>(() => {
    try {
      if (typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('sala')?.trim()) {
        return 'ONLINE';
      }
    } catch {
      // ignore URL parsing errors
    }
    return 'HOME';
  });
  const [homeTab, setHomeTab] = useState<HomeTab>('INICIO');
  const [muted, setMuted] = useState(AudioFX.isMuted());
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const [onlineSession, setOnlineSession] = useState<OnlineAuthSession | null>(null);
  const [onlineInitialTab, setOnlineInitialTab] = useState<OnlineViewTab>('lobby');
  const [onlineTabNonce, setOnlineTabNonce] = useState(0);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement?.requestFullscreen?.();
        const orient = (window.screen as typeof window.screen & { orientation?: { lock?: (o: string) => Promise<void> } })
          .orientation;
        await orient?.lock?.('landscape').catch(() => {});
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore fullscreen denial inside restricted iframes
    }
  }, []);

  const [studioTick, setStudioTick] = useState(0);
  useEffect(() => {
    return subscribeCustomStudio(() => {
      setStudioTick((n) => n + 1);
      const gs = getGameSettings();
      setSquadSizeState(gs.squadSize);
      setCameraZoomState(gs.cameraZoom);
      setMatchFormatState(gs.matchFormat);
    });
  }, []);

  const allTeams = useMemo(() => getAllTeams(), [studioTick]);
  const allLeagues = useMemo(() => getAllLeagues(), [studioTick]);

  // Kick Off match state
  const [difficulty, setDifficulty] = useState<DifficultyId>('amador');
  const [weather, setWeather] = useState<WeatherId>('night');
  const [formation, setFormation] = useState<FormationId>('4-3-3');
  const [mentality, setMentality] = useState<MentalityId>('equilibrado');
  const [matchMinutes, setMatchMinutes] = useState<3 | 5 | 8>(3);
  const [squadSize, setSquadSizeState] = useState<SquadFormat>(() => getGameSettings().squadSize);
  const [cameraZoom, setCameraZoomState] = useState<CameraZoomMode>(() => getGameSettings().cameraZoom);
  const [matchFormat, setMatchFormatState] = useState<MatchPlayFormat>(() => getGameSettings().matchFormat);
  const [homeTeamId, setHomeTeamId] = useState('flamengo');
  const [awayTeamId, setAwayTeamId] = useState('palmeiras');
  const [homeKitReserve, setHomeKitReserve] = useState(false);
  const [awayKitReserve, setAwayKitReserve] = useState(false);

  const updateSquadSize = (next: SquadFormat) => {
    saveGameSettings({ squadSize: next });
    setSquadSizeState(next);
    setCustomHomeLineup(null);
  };

  const updateCameraZoom = (next: CameraZoomMode) => {
    saveGameSettings({ cameraZoom: next });
    setCameraZoomState(next);
  };

  const updateMatchFormat = (next: MatchPlayFormat) => {
    saveGameSettings({ matchFormat: next });
    setMatchFormatState(next);
  };

  // Custom lineup override for Quick Match Team Management
  const [customHomeLineup, setCustomHomeLineup] = useState<{
    teamId: string;
    starters: PlayerSpec[];
    bench: PlayerSpec[];
    captainIdx: number;
  } | null>(null);
  const [teamMgmtOpen, setTeamMgmtOpen] = useState(false);

  const [activeMatch, setActiveMatch] = useState<MatchConfig | null>(null);
  const [lastResult, setLastResult] = useState<MatchResult | null>(null);
  const [returnScreen, setReturnScreen] = useState<Screen>('QUICK');
  const [crestPickerTarget, setCrestPickerTarget] = useState<'home' | 'away' | null>(null);
  const returnScreenRef = useRef<Screen>('QUICK');
  const matchCallbackRef = useRef<((res: MatchResult) => void) | null>(null);

  const baseHomeTeam = findAnyTeamById(homeTeamId) || allTeams[0];
  const homeTeam: TeamSpec = useMemo(() => {
    if (customHomeLineup && customHomeLineup.teamId === baseHomeTeam.id) {
      return {
        ...baseHomeTeam,
        players: customHomeLineup.starters,
        bench: customHomeLineup.bench
      };
    }
    return baseHomeTeam;
  }, [baseHomeTeam, customHomeLineup]);

  const awayTeam = findAnyTeamById(awayTeamId) || allTeams[1];
  const autoClash = isKitClash(homeTeam, awayTeam) && !homeKitReserve && !awayKitReserve;

  const homeRatings = useMemo(() => calcTeamRatings(homeTeam), [homeTeam]);
  const awayRatings = useMemo(() => calcTeamRatings(awayTeam), [awayTeam]);

  const DERBY_MATCHUPS: [string, string, string][] = [
    ['flamengo', 'palmeiras', 'Clássico Nacional'],
    ['corinthians', 'sao_paulo', 'Majestoso'],
    ['real_madrid', 'barcelona', 'El Clásico'],
    ['brasil', 'argentina', 'Superclássico das Américas'],
    ['man_city', 'arsenal', 'Derby Inglês'],
    ['boca_juniors', 'river_plate', 'Superclásico Argentino']
  ];
  const [derbyIdx, setDerbyIdx] = useState(0);
  const [derbyHomeId] = DERBY_MATCHUPS[derbyIdx % DERBY_MATCHUPS.length];
  const spotlightTeam = findAnyTeamById(derbyHomeId) || allTeams[0];
  const spotlightStar = spotlightTeam.players[4] || spotlightTeam.players[spotlightTeam.players.length - 1];

  const careerSummary = useMemo(() => readSavedCareerSummary(), [screen, studioTick]);
  const careerDisplayClub = careerSummary?.club || spotlightTeam;

  const cycleTeamInLeague = (side: 'home' | 'away', dir: -1 | 1) => {
    AudioFX.playSelectBeep(false);
    const current = side === 'home' ? baseHomeTeam : awayTeam;
    const sameLeague = allTeams.filter((t) => t.leagueId === current.leagueId);
    const pool = sameLeague.length > 1 ? sameLeague : allTeams;
    const curIdx = pool.findIndex((t) => t.id === current.id);
    const next = pool[(curIdx + dir + pool.length) % pool.length];
    if (side === 'home') {
      setHomeTeamId(next.id);
      setCustomHomeLineup(null);
    } else {
      setAwayTeamId(next.id);
    }
  };

  const handleSelectHomeTeam = (team: TeamSpec) => {
    setHomeTeamId(team.id);
    setCustomHomeLineup(null);
  };

  const openTeamMgmt = () => {
    AudioFX.playSelectBeep(true);
    if (!customHomeLineup || customHomeLineup.teamId !== baseHomeTeam.id) {
      const benchPool = [...getTeamBench(baseHomeTeam)];
      const baseStarters = [...baseHomeTeam.players];
      while (baseStarters.length < squadSize && benchPool.length > 0) {
        baseStarters.push(benchPool.shift()!);
      }
      setCustomHomeLineup({
        teamId: baseHomeTeam.id,
        starters: baseStarters.slice(0, squadSize),
        bench: benchPool,
        captainIdx: Math.min(4, squadSize - 1)
      });
    }
    setTeamMgmtOpen(true);
  };

  const launchMatch = useCallback((cfg: MatchConfig, fromScreen: Screen, cb?: (res: MatchResult) => void) => {
    returnScreenRef.current = fromScreen;
    setReturnScreen(fromScreen);
    matchCallbackRef.current = cb || null;
    setActiveMatch(cfg);
    setScreen('PLAYING');
  }, []);

  const handleMatchFinish = useCallback((res: MatchResult) => {
    setLastResult(res);
    if (matchCallbackRef.current) {
      matchCallbackRef.current(res);
    }
    if (returnScreenRef.current === 'CAREER') {
      setScreen('CAREER');
      return;
    }
    setScreen('RESULT');
  }, []);

  const handleMatchExit = useCallback(() => {
    setScreen(returnScreenRef.current);
  }, []);

  const toggleMute = () => setMuted(AudioFX.setMuted(!AudioFX.isMuted()));

  const isOnlineMatch =
    activeMatch?.mode === 'online_host' || activeMatch?.mode === 'online_guest';
  const keepOnlineAlive =
    screen === 'ONLINE' ||
    ((screen === 'PLAYING' || screen === 'RESULT') && isOnlineMatch);
  const keepCareerAlive =
    screen === 'CAREER' ||
    ((screen === 'PLAYING' || screen === 'RESULT') && returnScreen === 'CAREER');
  const keepTournamentAlive =
    screen === 'TOURNAMENT' ||
    ((screen === 'PLAYING' || screen === 'RESULT') && returnScreen === 'TOURNAMENT');

  const quickLaunchConfig = (): MatchConfig => ({
    mode: 'quick',
    homeTeam,
    awayTeam,
    homeUseAway: homeKitReserve,
    awayUseAway: awayKitReserve || autoClash,
    difficulty,
    weather,
    formation,
    mentality,
    matchDurationSec: matchMinutes * 60,
    squadSize,
    cameraZoom,
    matchFormat
  });

  return (
    <>
      {screen === 'PLAYING' && activeMatch && (
        <div className="w-screen h-[100dvh] bg-[#06110e] overflow-hidden">
          <MatchCanvas
            config={activeMatch}
            onFinish={handleMatchFinish}
            onExit={handleMatchExit}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
        </div>
      )}

      {screen !== 'PLAYING' && (
        <div className="w-screen min-h-[100dvh] bg-[#06110e] text-slate-100 flex flex-col justify-between px-4 sm:px-8 lg:px-12 py-4 sm:py-6 overflow-y-auto relative">
          <BroadcastBackdrop />

          <div className="relative z-10 w-full max-w-7xl mx-auto flex-1 flex flex-col justify-between gap-6">
            {/* ==================== EA FC / FIFA BROADCAST HOME HUB ==================== */}
            {screen === 'HOME' && (
              <>
                {/* Exact 3-Zone Top Navigation Bar */}
                <header className="flex flex-wrap items-center justify-between gap-8 border-b border-white/10 pb-4">
                  {/* Zone 1: Clean Single Wordmark */}
                  <button
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(false);
                      setHomeTab('INICIO');
                    }}
                    className="font-display italic text-3xl sm:text-4xl font-black tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    BRFC <span className="text-emerald-400">26</span>
                  </button>

                  {/* Zone 2: 5 Clean Single-Line FIFA Nav Links (No Pill Boxes) */}
                  <nav className="flex items-center gap-6 sm:gap-8 overflow-x-auto" aria-label="Menu principal">
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(false);
                        setHomeTab('INICIO');
                      }}
                      className={`pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                        homeTab === 'INICIO'
                          ? 'text-white border-emerald-400'
                          : 'text-slate-400 hover:text-white border-transparent'
                      }`}
                    >
                      Início
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        setScreen('CAREER');
                      }}
                      className="pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 border-transparent text-slate-400 hover:text-white hover:border-emerald-400/60 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Carreira
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        setScreen('TOURNAMENT');
                      }}
                      className="pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 border-transparent text-slate-400 hover:text-white hover:border-emerald-400/60 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Torneios
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        setOnlineInitialTab('lobby');
                        setOnlineTabNonce((n) => n + 1);
                        setScreen('ONLINE');
                      }}
                      className="pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 border-transparent text-slate-400 hover:text-white hover:border-emerald-400/60 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Online
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(false);
                        setHomeTab('AJUSTES');
                      }}
                      className={`pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                        homeTab === 'AJUSTES'
                          ? 'text-white border-emerald-400'
                          : 'text-slate-400 hover:text-white border-transparent'
                      }`}
                    >
                      Ajustes
                    </button>
                  </nav>

                  {/* Zone 3: Single Primary Action */}
                  <button
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(true);
                      setScreen('QUICK');
                    }}
                    className="min-h-[42px] px-6 rounded bg-emerald-500 hover:bg-emerald-400 text-xs sm:text-sm font-display italic font-black uppercase tracking-wider text-slate-950 whitespace-nowrap shrink-0 cursor-pointer shadow-lg transition"
                  >
                    Kick Off →
                  </button>
                </header>

                {/* Main Content Area */}
                <main className="flex-1 flex flex-col justify-center">
                  {homeTab === 'INICIO' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                      {/* Left Hero Showcase: FIFA Ultimate-Style Player Card & Matchday */}
                      <section className="lg:col-span-7 bg-[#101622]/92 border border-white/10 rounded-lg p-6 sm:p-8 flex flex-col justify-between gap-6 shadow-2xl">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <ClubCrest team={spotlightTeam} className="w-9 h-9 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-emerald-400">
                                Temporada 2026 · Destaque da Rodada
                              </div>
                              <div className="font-display italic text-lg font-black uppercase text-white truncate">
                                {spotlightTeam.name}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(false);
                              setDerbyIdx((v) => (v + 1) % DERBY_MATCHUPS.length);
                            }}
                            className="min-h-[34px] px-3.5 rounded bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition"
                          >
                            Trocar Craque
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                          {/* Authentic FUT-Style Gold Rare Player Card */}
                          <div className="sm:col-span-5 flex justify-center">
                            <div className="w-full max-w-[232px] bg-gradient-to-b from-[#3b2f15] via-[#1c202c] to-[#10141d] border border-amber-400/55 rounded-lg p-4 shadow-2xl">
                              <div className="flex items-start justify-between gap-2">
                                <div className="leading-none tabular-nums">
                                  <div className="font-display italic text-4xl font-black text-amber-300">
                                    {spotlightStar.ovr}
                                  </div>
                                  <div className="font-display text-sm font-bold uppercase text-amber-100 mt-0.5">
                                    {spotlightStar.role}
                                  </div>
                                  <div className="mt-2 pt-2 border-t border-amber-300/25">
                                    <ClubCrest team={spotlightTeam} className="w-6 h-6" />
                                  </div>
                                </div>
                                <div className="flex-1 flex justify-center pt-1">
                                  <PlayerSpritePreview
                                    player={spotlightStar}
                                    team={spotlightTeam}
                                    className="w-24 h-28"
                                    spriteScale={2.6}
                                    action="celebrate"
                                  />
                                </div>
                              </div>

                              <div className="mt-2 pt-2 border-t border-amber-300/25 text-center">
                                <div className="font-display italic text-lg font-black uppercase tracking-wide text-white truncate">
                                  {spotlightStar.name}
                                </div>
                              </div>

                              <div className="mt-2 pt-2 border-t border-white/10 grid grid-cols-2 gap-x-4 gap-y-1 text-xs font-mono tabular-nums">
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">{spotlightStar.pace ?? spotlightStar.ovr}</span>
                                  <span>RIT</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">{spotlightStar.dribbling ?? spotlightStar.ovr}</span>
                                  <span>DRI</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">{spotlightStar.shooting ?? spotlightStar.ovr}</span>
                                  <span>FIN</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">
                                    {spotlightStar.role === 'ZAG' || spotlightStar.role === 'GOL'
                                      ? spotlightStar.ovr
                                      : Math.round(spotlightStar.ovr * 0.64)}
                                  </span>
                                  <span>DEF</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">{spotlightStar.passing ?? spotlightStar.ovr}</span>
                                  <span>PAS</span>
                                </div>
                                <div className="flex justify-between text-slate-300">
                                  <span className="font-bold text-amber-200">
                                    {Math.min(94, Math.round((spotlightStar.ovr + (spotlightStar.pace ?? spotlightStar.ovr)) / 2))}
                                  </span>
                                  <span>FÍS</span>
                                </div>
                              </div>
                            </div>
                          </div>

                          <div className="sm:col-span-7 space-y-4">
                            <h1 className="font-display italic text-4xl sm:text-5xl font-black uppercase tracking-tight leading-[0.98] text-white [text-wrap:balance]">
                              O Mundo Todo Joga Aqui
                            </h1>
                            <p className="text-sm text-slate-300 leading-relaxed [text-wrap:pretty]">
                              Partidas com placar e câmeras de transmissão, Modo Carreira com diretoria e transferências, ligas nacionais, copas continentais e Temporadas Online 1v1.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setScreen('QUICK');
                                }}
                                className="min-h-[48px] px-7 rounded bg-emerald-500 hover:bg-emerald-400 font-display italic text-base font-black uppercase tracking-wider text-slate-950 whitespace-nowrap cursor-pointer shadow-xl transition"
                              >
                                Kick Off →
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setScreen('CAREER');
                                }}
                                className="min-h-[48px] px-5 rounded bg-white/5 hover:bg-white/10 border border-white/15 text-sm font-bold text-white whitespace-nowrap cursor-pointer transition"
                              >
                                {careerSummary ? 'Continuar Carreira →' : 'Modo Carreira →'}
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="pt-4 border-t border-white/10 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400 tabular-nums">
                          <div className="flex items-center gap-2.5">
                            <ClubCrest team={homeTeam} className="w-6 h-6" />
                            <span className="font-bold text-white">{homeTeam.abbr}</span>
                            <span className="text-slate-500">vs</span>
                            <span className="font-bold text-white">{awayTeam.abbr}</span>
                            <ClubCrest team={awayTeam} className="w-6 h-6" />
                            <span className="text-slate-500">·</span>
                            <span className="font-mono text-slate-300">{formation}</span>
                          </div>
                          <button
                            type="button"
                            onClick={openTeamMgmt}
                            className="text-xs font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                          >
                            Gerenciamento de Elenco →
                          </button>
                        </div>
                      </section>

                      {/* Right Architectural Menu: 4 Core FIFA Game Modes */}
                      <aside className="lg:col-span-5 bg-[#101622]/92 border border-white/10 rounded-lg divide-y divide-white/10 flex flex-col justify-between shadow-2xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('QUICK');
                          }}
                          className="flex-1 px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="font-display italic text-2xl font-black uppercase text-white group-hover:text-emerald-400 transition">
                              Kick Off
                            </div>
                            <div className="text-xs text-slate-400">
                              Partida clássica contra a IA com escalação, táticas e estádio
                            </div>
                          </div>
                          <span className="text-base font-black text-emerald-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('CAREER');
                          }}
                          className="flex-1 px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <ClubCrest team={careerDisplayClub} className="w-10 h-10 shrink-0" />
                            <div className="min-w-0 space-y-1">
                              <div className="font-display italic text-2xl font-black uppercase text-white group-hover:text-amber-400 transition">
                                {careerSummary ? 'Continuar Carreira' : 'Modo Carreira'}
                              </div>
                              <div className="text-xs text-slate-400 truncate tabular-nums">
                                {careerSummary
                                  ? `${careerSummary.club.name} · ${careerSummary.position}º lugar · Rodada ${careerSummary.round}`
                                  : 'Treinador (diretoria, mercado e finanças) ou Jogador'}
                              </div>
                            </div>
                          </div>
                          <span className="text-base font-black text-amber-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('TOURNAMENT');
                          }}
                          className="flex-1 px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="font-display italic text-2xl font-black uppercase text-white group-hover:text-amber-400 transition">
                              Torneios &amp; Copas
                            </div>
                            <div className="text-xs text-slate-400">
                              {allLeagues.length} ligas nacionais, Libertadores, Copa do Brasil e Mundial
                            </div>
                          </div>
                          <span className="text-base font-black text-slate-300 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setOnlineInitialTab('lobby');
                            setOnlineTabNonce((n) => n + 1);
                            setScreen('ONLINE');
                          }}
                          className="flex-1 px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="font-display italic text-2xl font-black uppercase text-white group-hover:text-emerald-400 transition">
                              Temporadas Online
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              {onlineSession
                                ? `Conectado como ${onlineSession.player.nickname} · ELO ${onlineSession.player.elo}`
                                : 'Partidas 1v1 ao vivo, salas privadas e ranking ELO'}
                            </div>
                          </div>
                          <span className="text-base font-black text-emerald-400 shrink-0">→</span>
                        </button>
                      </aside>
                    </div>
                  )}

                  {/* TAB 4: AJUSTES */}
                  {homeTab === 'AJUSTES' && (
                    <div className="bg-[#101622]/92 border border-white/10 rounded-lg p-6 space-y-5 shadow-2xl">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                        <div className="space-y-3">
                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                              Nível de Dificuldade da IA
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => {
                                    AudioFX.playSelectBeep(true);
                                    setDifficulty(d);
                                  }}
                                  className={`min-h-[40px] px-3 rounded-lg text-xs font-extrabold uppercase cursor-pointer border transition ${
                                    difficulty === d
                                      ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                                      : 'bg-slate-950/70 text-slate-200 border-white/10 hover:border-white/25'
                                  }`}
                                >
                                  {DIFFICULTIES[d].label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                              Formato de Jogadores &amp; Simulação
                            </div>
                            <div className="grid grid-cols-2 gap-2 mb-2">
                              {([5, 6] as SquadFormat[]).map((sz) => (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() => {
                                    AudioFX.playSelectBeep(true);
                                    updateSquadSize(sz);
                                  }}
                                  className={`min-h-[40px] px-3 rounded-lg text-xs font-extrabold uppercase cursor-pointer border transition ${
                                    squadSize === sz
                                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                                      : 'bg-slate-950/70 text-slate-200 border-white/10 hover:border-white/25'
                                  }`}
                                >
                                  {sz}v{sz} {sz === 5 ? 'Ágil' : 'Completo'}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {(
                                [
                                  ['highlights', 'Melhores Momentos'],
                                  ['full', 'Partida Completa']
                                ] as [MatchPlayFormat, string][]
                              ).map(([mfId, mfLbl]) => (
                                <button
                                  key={mfId}
                                  type="button"
                                  onClick={() => {
                                    AudioFX.playSelectBeep(true);
                                    updateMatchFormat(mfId);
                                  }}
                                  className={`min-h-[38px] px-2.5 rounded-lg text-[11px] font-extrabold uppercase cursor-pointer border transition ${
                                    matchFormat === mfId
                                      ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                                      : 'bg-slate-950/70 text-slate-200 border-white/10 hover:border-white/25'
                                  }`}
                                >
                                  {mfLbl}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                              Tela Cheia, Áudio &amp; Estádio
                            </div>
                            <div className="grid grid-cols-3 gap-2">
                              <button
                                type="button"
                                onClick={toggleFullscreen}
                                className="min-h-[40px] px-3 rounded-lg bg-slate-950/70 hover:bg-slate-900 border border-white/10 text-xs font-extrabold uppercase text-white cursor-pointer"
                              >
                                {isFullscreen ? 'Sair Cheia' : 'Tela Cheia'}
                              </button>
                              <button
                                type="button"
                                onClick={toggleMute}
                                className="min-h-[40px] px-3 rounded-lg bg-slate-950/70 hover:bg-slate-900 border border-white/10 text-xs font-extrabold uppercase text-white cursor-pointer"
                              >
                                {muted ? 'Som: Mudo' : 'Som: Ligado'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const order: WeatherId[] = ['sunny', 'night', 'rain'];
                                  setWeather(order[(order.indexOf(weather) + 1) % order.length]);
                                }}
                                className="min-h-[40px] px-3 rounded-lg bg-slate-950/70 hover:bg-slate-900 border border-white/10 text-xs font-extrabold uppercase text-white cursor-pointer"
                              >
                                {weather === 'sunny' ? 'Dia' : weather === 'night' ? 'Noite' : 'Chuva'}
                              </button>
                            </div>
                          </div>

                          <div>
                            <div className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                              Zoom da Câmera &amp; Duração
                            </div>
                            <div className="grid grid-cols-3 gap-2 mb-2">
                              {(
                                [
                                  ['close', 'Perto'],
                                  ['normal', 'Padrão'],
                                  ['wide', 'Aberto']
                                ] as [CameraZoomMode, string][]
                              ).map(([zId, zLbl]) => (
                                <button
                                  key={zId}
                                  type="button"
                                  onClick={() => {
                                    AudioFX.playSelectBeep(false);
                                    updateCameraZoom(zId);
                                  }}
                                  className={`min-h-[38px] rounded-lg text-xs font-extrabold border cursor-pointer ${
                                    cameraZoom === zId
                                      ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                                      : 'bg-slate-950/70 text-slate-200 border-white/10'
                                  }`}
                                >
                                  Zoom: {zLbl}
                                </button>
                              ))}
                            </div>

                            <div className="grid grid-cols-3 gap-2">
                              {([3, 5, 8] as const).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setMatchMinutes(m)}
                                  className={`min-h-[38px] rounded-lg text-xs font-extrabold border cursor-pointer tabular-nums ${
                                    matchMinutes === m
                                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                                      : 'bg-slate-950/70 text-slate-200 border-white/10'
                                  }`}
                                >
                                  {m} min
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="bg-slate-950/65 border border-white/10 rounded-lg p-4 text-xs text-slate-300 space-y-1.5">
                        <div className="font-extrabold uppercase text-emerald-400">Comandos do Jogo</div>
                        <div>
                          <strong className="text-cyan-300">Mouse / Toque (WSC):</strong> Clique/toque para passar na direção · Arraste para cima rumo ao gol para finalizar com curva!
                        </div>
                        <div>
                          <strong className="text-white">Teclado:</strong> WASD/Setas Mover (Cima = rumo ao gol) · Shift/Q Trocar/Correr · J Passe · H Enfiada · L Cruzamento · Espaço/K Chute · C Cortar
                        </div>
                      </div>
                    </div>
                  )}
                </main>

                {/* Quiet Unboxed Footer Metadata + Action Controls */}
                <footer className="border-t border-white/10 pt-3.5 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-4 tabular-nums">
                    <span className="font-semibold text-slate-200">{allLeagues.length} Ligas · {allTeams.length} Clubes · {squadSize}v{squadSize}</span>
                    <span>
                      Dificuldade: <strong className="text-amber-400">{DIFFICULTIES[difficulty].label}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <OfflineIndicator />
                    <PWAInstallButton />
                    <button
                      type="button"
                      onClick={toggleFullscreen}
                      className="min-h-[32px] px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
                    </button>
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="min-h-[32px] px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/15 text-[11px] font-bold text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {muted ? 'Som: Mudo' : 'Som: Ligado'}
                    </button>
                  </div>
                </footer>
              </>
            )}

            {/* ==================== FIFA KICK OFF TEAM SELECT ==================== */}
            {screen === 'QUICK' && (
              <div className="relative w-full rounded-lg border border-white/10 bg-[#0d131d]/92 backdrop-blur-xl shadow-2xl overflow-hidden">
                {/* Vertical Side Labels CASA / FORA */}
                <div className="hidden lg:flex pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 -rotate-90 text-3xl font-display italic font-black tracking-[0.28em] text-white/10 select-none">
                  CASA
                </div>
                <div className="hidden lg:flex pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rotate-90 text-3xl font-display italic font-black tracking-[0.28em] text-white/10 select-none">
                  FORA
                </div>

                <div className="p-4 sm:p-6 lg:px-12 space-y-5">
                  {/* Top Breadcrumb Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="font-display text-lg font-black italic tracking-tighter px-2 py-0.5 bg-emerald-500 text-slate-950 rounded">
                        KO
                      </span>
                      <span className="font-display italic text-lg sm:text-xl font-black uppercase text-white">
                        Kick Off · Selecionar Times
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="min-h-[36px] px-3 rounded bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isFullscreen ? 'Sair Cheia' : 'Tela Cheia'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreen('HOME')}
                        className="min-h-[36px] px-3.5 rounded bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white cursor-pointer"
                      >
                        Voltar
                      </button>
                    </div>
                  </div>

                  {/* Main 3-Column Arena Stage: CASA | CENTER OPTIONS | FORA */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    {/* LEFT: CASA (Home) */}
                    <div className="lg:col-span-4 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2 bg-slate-900/80 border border-white/10 rounded-xl px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                            Casa (P1)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setHomeKitReserve((v) => !v)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-white/15 text-[11px] font-bold text-slate-200 cursor-pointer hover:border-emerald-400"
                        >
                          <KitSwatch team={homeTeam} useAway={homeKitReserve} className="w-4 h-4" />
                          <span>{homeKitReserve ? 'Reserva' : 'Titular'}</span>
                        </button>
                      </div>

                      <div className="flex-1 bg-gradient-to-b from-slate-800/55 via-slate-900/75 to-slate-950/90 border border-emerald-400/35 rounded-2xl p-4 flex flex-col items-center justify-between gap-3 shadow-2xl">
                        <div className="text-center space-y-1">
                          <div className="font-display text-xl sm:text-2xl font-black text-white leading-tight">
                            {homeTeam.name}
                          </div>
                          <StarRating ovr={homeTeam.ovr} />
                        </div>

                        <div className="w-full flex items-center justify-between gap-2 my-1">
                          <button
                            type="button"
                            aria-label="Time anterior da casa"
                            onClick={() => cycleTeamInLeague('home', -1)}
                            className="w-10 h-14 rounded-xl bg-slate-950/70 hover:bg-emerald-500/20 border border-white/15 flex items-center justify-center text-lg font-black text-white cursor-pointer transition"
                          >
                            ◀
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              setCrestPickerTarget('home');
                            }}
                            className="group flex flex-col items-center gap-1.5 cursor-pointer"
                            title="Abrir galeria completa de escudos"
                          >
                            <ClubCrest
                              team={homeTeam}
                              className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_10px_25px_rgba(0,0,0,0.7)] group-hover:scale-105 transition-transform"
                            />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300 group-hover:text-amber-300">
                              Trocar Escudo
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Próximo time da casa"
                            onClick={() => cycleTeamInLeague('home', 1)}
                            className="w-10 h-14 rounded-xl bg-slate-950/70 hover:bg-emerald-500/20 border border-white/15 flex items-center justify-center text-lg font-black text-white cursor-pointer transition"
                          >
                            ▶
                          </button>
                        </div>

                        <div className="w-full grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center tabular-nums">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">ATA</div>
                            <div className="font-mono text-xl font-black text-white">
                              {homeRatings.atk}
                              <span className="text-emerald-400 text-xs ml-0.5">▲</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">MEI</div>
                            <div className="font-mono text-xl font-black text-white">{homeRatings.mid}</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">DEF</div>
                            <div className="font-mono text-xl font-black text-white">{homeRatings.def}</div>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          AudioFX.playSelectBeep(true);
                          setCrestPickerTarget('home');
                        }}
                        className="bg-slate-900/80 hover:bg-slate-800 border border-white/10 rounded-xl px-3 py-2 text-center cursor-pointer transition"
                      >
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">Liga</div>
                        <div className="text-xs font-bold text-white truncate">
                          {allLeagues.find((l) => l.id === homeTeam.leagueId)?.name}
                        </div>
                      </button>
                    </div>

                    {/* CENTER: Match Options, 5v5/6v6 Team Management & Kickoff */}
                    <div className="lg:col-span-4 flex flex-col justify-between gap-3 bg-slate-900/50 border border-white/10 rounded-2xl p-4">
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <div className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 text-center">
                            Dificuldade
                          </div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => (
                              <button
                                key={d}
                                type="button"
                                onClick={() => setDifficulty(d)}
                                className={`min-h-[34px] px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                                  difficulty === d
                                    ? 'bg-emerald-500 text-slate-950 border-white'
                                    : 'bg-slate-950/80 text-slate-300 border-white/10'
                                }`}
                              >
                                {DIFFICULTIES[d].label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase text-slate-400 text-center">Estádio</div>
                            <div className="flex gap-1">
                              {(
                                [
                                  ['sunny', 'Dia'],
                                  ['night', 'Noite'],
                                  ['rain', 'Chuva']
                                ] as const
                              ).map(([wId, wLbl]) => (
                                <button
                                  key={wId}
                                  type="button"
                                  onClick={() => setWeather(wId)}
                                  className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                    weather === wId
                                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                                      : 'bg-slate-950 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {wLbl}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase text-slate-400 text-center">Duração</div>
                            <div className="flex gap-1">
                              {([3, 5, 8] as const).map((mins) => (
                                <button
                                  key={mins}
                                  type="button"
                                  onClick={() => setMatchMinutes(mins)}
                                  className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                    matchMinutes === mins
                                      ? 'bg-amber-400 text-slate-950 border-amber-300'
                                      : 'bg-slate-950 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {mins}m
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase text-slate-400 text-center">Formato</div>
                            <div className="flex gap-1">
                              {([5, 6] as SquadFormat[]).map((sz) => (
                                <button
                                  key={sz}
                                  type="button"
                                  onClick={() => updateSquadSize(sz)}
                                  className={`flex-1 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                    squadSize === sz
                                      ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                                      : 'bg-slate-950 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {sz}v{sz}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1">
                            <div className="text-[10px] font-bold uppercase text-slate-400 text-center">Câmera</div>
                            <div className="flex gap-1">
                              {(
                                [
                                  ['close', 'Perto'],
                                  ['normal', 'Pad.'],
                                  ['wide', 'Aber.']
                                ] as [CameraZoomMode, string][]
                              ).map(([zId, zLbl]) => (
                                <button
                                  key={zId}
                                  type="button"
                                  onClick={() => updateCameraZoom(zId)}
                                  className={`flex-1 py-1.5 rounded-lg border text-[10px] font-bold cursor-pointer ${
                                    cameraZoom === zId
                                      ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                                      : 'bg-slate-950 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {zLbl}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="text-[10px] font-bold uppercase text-slate-400 text-center">Modo da Partida</div>
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                ['highlights', 'Melhores Momentos'],
                                ['full', 'Partida Completa']
                              ] as [MatchPlayFormat, string][]
                            ).map(([mfId, mfLbl]) => (
                              <button
                                key={mfId}
                                type="button"
                                onClick={() => updateMatchFormat(mfId)}
                                className={`py-1.5 px-2 rounded-lg border text-[11px] font-bold cursor-pointer ${
                                  matchFormat === mfId
                                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                                    : 'bg-slate-950 text-slate-300 border-white/10'
                                }`}
                              >
                                {mfLbl}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(false);
                              setHomeTeamId(awayTeamId);
                              setAwayTeamId(homeTeamId);
                              setHomeKitReserve(awayKitReserve);
                              setAwayKitReserve(homeKitReserve);
                              setCustomHomeLineup(null);
                            }}
                            className="min-h-[36px] rounded-lg bg-slate-950 hover:bg-slate-800 border border-white/15 text-[11px] font-bold text-slate-200 cursor-pointer"
                          >
                            ⇄ Inverter Lados
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              const h = allTeams[Math.floor(Math.random() * allTeams.length)];
                              const sameLeague = allTeams.filter((t) => t.leagueId === h.leagueId && t.id !== h.id);
                              const awayPool = sameLeague.length > 0 && Math.random() < 0.7 ? sameLeague : allTeams.filter((t) => t.id !== h.id);
                              const a = awayPool[Math.floor(Math.random() * awayPool.length)] || allTeams[0];
                              setHomeTeamId(h.id);
                              setAwayTeamId(a.id);
                              setHomeKitReserve(false);
                              setAwayKitReserve(false);
                              setCustomHomeLineup(null);
                            }}
                            className="min-h-[36px] rounded-lg bg-slate-950 hover:bg-slate-800 border border-emerald-400/35 text-[11px] font-bold text-emerald-300 cursor-pointer"
                          >
                            Aleatório
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <button
                          type="button"
                          onClick={openTeamMgmt}
                          className="w-full min-h-[42px] rounded-xl bg-gradient-to-r from-[#0d35b8] to-[#1346e8] hover:from-[#1242db] hover:to-[#1a52fa] border border-cyan-300/40 text-xs font-extrabold uppercase tracking-wider text-white shadow-lg cursor-pointer transition"
                        >
                          Gerenciamento de Elenco ({squadSize}v{squadSize}) · {formation}
                        </button>

                        <button
                          type="button"
                          onClick={() => launchMatch(quickLaunchConfig(), 'QUICK')}
                          className="w-full min-h-[50px] rounded bg-emerald-500 hover:bg-emerald-400 font-display italic text-base font-black uppercase tracking-wider text-slate-950 shadow-xl cursor-pointer transition"
                        >
                          Iniciar Partida →
                        </button>
                      </div>
                    </div>

                    {/* RIGHT: FORA (Away) */}
                    <div className="lg:col-span-4 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2 bg-slate-900/80 border border-white/10 rounded-xl px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-extrabold uppercase tracking-wider text-rose-300">
                            Fora (CPU)
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAwayKitReserve((v) => !v)}
                          className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950 border border-white/15 text-[11px] font-bold text-slate-200 cursor-pointer hover:border-rose-400"
                        >
                          <KitSwatch team={awayTeam} useAway={awayKitReserve || autoClash} className="w-4 h-4" />
                          <span>{awayKitReserve || autoClash ? 'Reserva' : 'Titular'}</span>
                        </button>
                      </div>

                      <div className="flex-1 bg-gradient-to-b from-slate-800/55 via-slate-900/75 to-slate-950/90 border border-rose-400/35 rounded-2xl p-4 flex flex-col items-center justify-between gap-3 shadow-2xl">
                        <div className="text-center space-y-1">
                          <div className="font-display text-xl sm:text-2xl font-black text-white leading-tight">
                            {awayTeam.name}
                          </div>
                          <StarRating ovr={awayTeam.ovr} />
                        </div>

                        <div className="w-full flex items-center justify-between gap-2 my-1">
                          <button
                            type="button"
                            aria-label="Time anterior visitante"
                            onClick={() => cycleTeamInLeague('away', -1)}
                            className="w-10 h-14 rounded-xl bg-slate-950/70 hover:bg-rose-500/20 border border-white/15 flex items-center justify-center text-lg font-black text-white cursor-pointer transition"
                          >
                            ◀
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              setCrestPickerTarget('away');
                            }}
                            className="group flex flex-col items-center gap-1.5 cursor-pointer"
                            title="Abrir galeria completa de escudos"
                          >
                            <ClubCrest
                              team={awayTeam}
                              className="w-24 h-24 sm:w-28 sm:h-28 drop-shadow-[0_10px_25px_rgba(0,0,0,0.7)] group-hover:scale-105 transition-transform"
                            />
                            <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300 group-hover:text-amber-300">
                              Trocar Escudo
                            </span>
                          </button>

                          <button
                            type="button"
                            aria-label="Próximo time visitante"
                            onClick={() => cycleTeamInLeague('away', 1)}
                            className="w-10 h-14 rounded-xl bg-slate-950/70 hover:bg-rose-500/20 border border-white/15 flex items-center justify-center text-lg font-black text-white cursor-pointer transition"
                          >
                            ▶
                          </button>
                        </div>

                        <div className="w-full grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-center tabular-nums">
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">ATA</div>
                            <div className="font-mono text-xl font-black text-white">{awayRatings.atk}</div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">MEI</div>
                            <div className="font-mono text-xl font-black text-white">
                              {awayRatings.mid}
                              <span className="text-emerald-400 text-xs ml-0.5">▲</span>
                            </div>
                          </div>
                          <div>
                            <div className="text-[10px] font-bold uppercase text-slate-400">DEF</div>
                            <div className="font-mono text-xl font-black text-white">
                              {awayRatings.def}
                              <span className="text-emerald-400 text-xs ml-0.5">▲</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          AudioFX.playSelectBeep(true);
                          setCrestPickerTarget('away');
                        }}
                        className="bg-slate-900/80 hover:bg-slate-800 border border-white/10 rounded-xl px-3 py-2 text-center cursor-pointer transition"
                      >
                        <div className="text-[10px] uppercase tracking-wider text-slate-400">Liga</div>
                        <div className="text-xs font-bold text-white truncate">
                          {allLeagues.find((l) => l.id === awayTeam.leagueId)?.name}
                        </div>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MATCH RESULT SUMMARY MODAL */}
            {screen === 'RESULT' && activeMatch && lastResult && (
              <div className="w-full max-w-md mx-auto bg-slate-950/95 backdrop-blur-xl border border-white/15 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
                <h2 className="font-display text-2xl font-black text-amber-400">
                  {lastResult.homeScore > lastResult.awayScore
                    ? `Vitória: ${activeMatch.homeTeam.name}!`
                    : lastResult.awayScore > lastResult.homeScore
                    ? `Vitória: ${activeMatch.awayTeam.name}!`
                    : 'Fim de Jogo · Empate'}
                </h2>

                <div className="flex items-center justify-center gap-5 bg-slate-900 rounded-xl p-4 tabular-nums">
                  <div className="flex flex-col items-center gap-1 min-w-[90px]">
                    <ClubCrest team={activeMatch.homeTeam} className="w-9 h-9" />
                    <strong className="text-xs">{activeMatch.homeTeam.name}</strong>
                  </div>
                  <div className="font-mono text-3xl font-extrabold text-white">
                    {lastResult.homeScore} - {lastResult.awayScore}
                  </div>
                  <div className="flex flex-col items-center gap-1 min-w-[90px]">
                    <ClubCrest team={activeMatch.awayTeam} className="w-9 h-9" />
                    <strong className="text-xs">{activeMatch.awayTeam.name}</strong>
                  </div>
                </div>

                <div className="flex justify-around text-xs text-slate-400 tabular-nums">
                  <span>Chutes: {lastResult.homeShots} x {lastResult.awayShots}</span>
                  <span>Posse: {lastResult.homePossPct}% x {lastResult.awayPossPct}%</span>
                </div>

                {activeMatch.mode === 'career_player' && (
                  <div className="bg-sky-950/60 border border-sky-500/30 rounded-xl p-3 text-xs text-sky-200 tabular-nums">
                    Nota de Atuação: <strong className="text-amber-400">{lastResult.playerRating}</strong> · Gols: {lastResult.userGoals} · Assistências: {lastResult.userAssists}
                  </div>
                )}

                <div className="flex justify-center gap-3 pt-2">
                  {returnScreenRef.current === 'QUICK' && (
                    <button
                      type="button"
                      onClick={() => setScreen('PLAYING')}
                      className="min-h-[42px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white cursor-pointer"
                    >
                      Jogar Novamente
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setScreen(returnScreenRef.current)}
                    className="min-h-[42px] px-5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-sm font-bold text-white cursor-pointer"
                  >
                    Continuar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {keepCareerAlive && (
        <div
          className={
            screen === 'CAREER'
              ? 'fixed inset-0 z-20 w-screen h-[100dvh] bg-[#06110e] overflow-y-auto pointer-events-auto'
              : 'hidden'
          }
        >
          <CareerView
            defaultDifficulty={difficulty}
            onBack={() => setScreen('HOME')}
            onStartMatch={(cfg, cb) => launchMatch(cfg, 'CAREER', cb)}
            isFullscreen={isFullscreen}
            onToggleFullscreen={toggleFullscreen}
          />
        </div>
      )}

      {keepTournamentAlive && (
        <div
          className={
            screen === 'TOURNAMENT'
              ? 'fixed inset-0 z-20 w-screen h-[100dvh] bg-[#06110e]/95 flex items-center justify-center p-3 sm:p-6 overflow-y-auto pointer-events-auto'
              : 'hidden'
          }
        >
          <TournamentView
            defaultDifficulty={difficulty}
            onBack={() => setScreen('HOME')}
            onStartMatch={(cfg, cb) => launchMatch(cfg, 'TOURNAMENT', cb)}
          />
        </div>
      )}

      {keepOnlineAlive && (
        <div
          className={
            screen === 'ONLINE'
              ? 'fixed inset-0 z-20 w-screen h-[100dvh] bg-[#06110e]/95 flex items-center justify-center p-3 sm:p-6 overflow-y-auto pointer-events-auto'
              : 'hidden'
          }
        >
          <OnlineView
            session={onlineSession}
            onSessionChange={setOnlineSession}
            onBack={() => setScreen('HOME')}
            onStartOnlineMatch={(cfg, cb) => launchMatch(cfg, 'ONLINE', cb)}
            initialTab={onlineInitialTab}
            tabRequestKey={onlineTabNonce}
          />
        </div>
      )}

      <TeamPickerModal
        open={crestPickerTarget !== null}
        title={crestPickerTarget === 'home' ? 'Escolher Mandante (Escudos)' : 'Escolher Adversário (Escudos)'}
        selectedTeamId={crestPickerTarget === 'home' ? homeTeam.id : awayTeam.id}
        initialLeagueId={crestPickerTarget === 'home' ? homeTeam.leagueId : awayTeam.leagueId}
        onSelect={(team) => {
          if (crestPickerTarget === 'home') {
            handleSelectHomeTeam(team);
          } else if (crestPickerTarget === 'away') {
            setAwayTeamId(team.id);
          }
        }}
        onClose={() => setCrestPickerTarget(null)}
      />

      <TeamManagementModal
        open={teamMgmtOpen}
        team={homeTeam}
        useAway={homeKitReserve}
        starters={customHomeLineup?.teamId === homeTeam.id ? customHomeLineup.starters : homeTeam.players}
        bench={customHomeLineup?.teamId === homeTeam.id ? customHomeLineup.bench : getTeamBench(homeTeam)}
        formation={formation}
        mentality={mentality}
        squadSize={squadSize}
        captainIdx={customHomeLineup?.captainIdx ?? Math.min(4, squadSize - 1)}
        onChangeFormation={setFormation}
        onChangeMentality={setMentality}
        onChangeCaptain={(idx) =>
          setCustomHomeLineup((prev) =>
            prev
              ? { ...prev, captainIdx: idx }
              : {
                  teamId: baseHomeTeam.id,
                  starters: [...baseHomeTeam.players],
                  bench: [...getTeamBench(baseHomeTeam)],
                  captainIdx: idx
                }
          )
        }
        onSwapStarterWithBench={(starterIdx, benchIdx) => {
          setCustomHomeLineup((prev) => {
            const cur =
              prev && prev.teamId === baseHomeTeam.id
                ? prev
                : {
                    teamId: baseHomeTeam.id,
                    starters: [...baseHomeTeam.players],
                    bench: [...getTeamBench(baseHomeTeam)],
                    captainIdx: 4
                  };
            const nextStarters = [...cur.starters];
            const nextBench = [...cur.bench];
            const incoming = nextBench[benchIdx];
            const outgoing = nextStarters[starterIdx];
            if (!incoming || !outgoing) return cur;
            nextStarters[starterIdx] = incoming;
            nextBench[benchIdx] = outgoing;
            return { ...cur, starters: nextStarters, bench: nextBench };
          });
        }}
        onSwapStarters={(idxA, idxB) => {
          setCustomHomeLineup((prev) => {
            const cur =
              prev && prev.teamId === baseHomeTeam.id
                ? prev
                : {
                    teamId: baseHomeTeam.id,
                    starters: [...baseHomeTeam.players],
                    bench: [...getTeamBench(baseHomeTeam)],
                    captainIdx: 4
                  };
            const nextStarters = [...cur.starters];
            const tmp = nextStarters[idxA];
            nextStarters[idxA] = nextStarters[idxB];
            nextStarters[idxB] = tmp;
            return { ...cur, starters: nextStarters };
          });
        }}
        onClose={() => setTeamMgmtOpen(false)}
        confirmLabel="Salvar Elenco"
      />
    </>
  );
}
