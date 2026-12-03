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
import { StudioView } from './modes/StudioView';
import { TournamentView } from './modes/TournamentView';
import {
  CameraZoomMode,
  CustomTournamentSpec,
  DifficultyId,
  FormationId,
  MatchConfig,
  MatchResult,
  MentalityId,
  PlayerSpec,
  SquadFormat,
  TeamSpec,
  WeatherId
} from './types';

type Screen = 'HOME' | 'QUICK' | 'CAREER' | 'TOURNAMENT' | 'ONLINE' | 'STUDIO' | 'PLAYING' | 'RESULT';
type HomeTab = 'INICIO' | 'MODOS' | 'ONLINE' | 'AJUSTES';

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

    const crowd = Array.from({ length: 140 }, (_, idx) => ({
      x: (idx / 140) + Math.random() * 0.005,
      row: idx % 4,
      color: ['#10b981', '#facc15', '#f8fafc', '#ef4444', '#38bdf8'][idx % 5],
      phase: Math.random() * Math.PI * 2
    }));

    const flashes = Array.from({ length: 14 }, () => ({
      x: 0.06 + Math.random() * 0.88,
      y: 0.1 + Math.random() * 0.14,
      t: Math.random() * 4
    }));

    const motes = Array.from({ length: 28 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 1.5,
      vy: 0.012 + Math.random() * 0.016,
      vx: (Math.random() - 0.5) * 0.006,
      a: 0.1 + Math.random() * 0.18
    }));

    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = (canvas.width = window.innerWidth);
      const h = (canvas.height = window.innerHeight);

      // Pixel Cup 16-bit deep stadium night gradient
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#05131c');
      bg.addColorStop(0.32, '#08261e');
      bg.addColorStop(0.68, '#071b15');
      bg.addColorStop(1, '#040a09');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Pixel stadium grandstands silhouette
      const standTop = Math.floor(h * 0.11);
      const standBot = Math.floor(h * 0.25);
      ctx.fillStyle = 'rgba(10, 22, 30, 0.72)';
      ctx.fillRect(0, standTop, w, standBot - standTop);

      // Animated pixel crowd dots + cheering wave
      const waveT = now * 0.004;
      for (const fan of crowd) {
        const fx = Math.floor(fan.x * w);
        const bounce = Math.sin(waveT + fan.phase + fan.x * 12) > 0.35 ? -2 : 0;
        const fy = Math.floor(standTop + 8 + fan.row * ((standBot - standTop - 16) / 4)) + bounce;
        ctx.fillStyle = fan.color;
        ctx.globalAlpha = 0.28;
        ctx.fillRect(fx, fy, 4, 4);
      }
      ctx.globalAlpha = 1;

      // Camera flashbulbs in stands
      for (const fl of flashes) {
        fl.t -= dt;
        if (fl.t <= 0) {
          fl.t = 1.6 + Math.random() * 3.8;
          fl.x = 0.05 + Math.random() * 0.9;
        }
        if (fl.t > 1.48 && fl.t < 1.62) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
          ctx.fillRect(Math.floor(fl.x * w), Math.floor(fl.y * h), 4, 4);
        }
      }

      // LED perimeter strip
      ctx.fillStyle = 'rgba(16, 185, 129, 0.14)';
      ctx.fillRect(0, standBot, w, 4);
      ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
      const ledOffset = Math.floor((now * 0.04) % 90);
      for (let lx = -ledOffset; lx < w; lx += 90) {
        ctx.fillRect(lx, standBot, 38, 4);
      }

      // Crisp Pixel Floodlight beams
      const t = now * 0.00035;
      const drawBeam = (ox: number, oy: number, angle: number, spread: number, col: string) => {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        const len = Math.max(w, h) * 1.1;
        ctx.lineTo(ox + Math.cos(angle - spread) * len, oy + Math.sin(angle - spread) * len);
        ctx.lineTo(ox + Math.cos(angle + spread) * len, oy + Math.sin(angle + spread) * len);
        ctx.closePath();
        const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(angle) * len * 0.7, oy + Math.sin(angle) * len * 0.7);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
      };
      drawBeam(w * 0.12, -16, Math.PI * 0.36 + Math.sin(t) * 0.035, 0.12, 'rgba(16, 185, 129, 0.14)');
      drawBeam(w * 0.88, -16, Math.PI * 0.64 + Math.cos(t * 0.9) * 0.035, 0.12, 'rgba(250, 204, 21, 0.08)');

      // Mowed pitch horizon bands
      const pitchY = Math.floor(h * 0.74);
      ctx.fillStyle = 'rgba(16, 185, 129, 0.04)';
      for (let i = 0; i < 6; i += 2) {
        const stripeX = (w / 6) * i;
        ctx.fillRect(stripeX, pitchY, w / 6, h - pitchY);
      }
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, pitchY);
      ctx.lineTo(w, pitchY);
      ctx.stroke();

      for (const m of motes) {
        m.y -= m.vy * dt;
        m.x += m.vx * dt;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        ctx.fillStyle = `rgba(110, 231, 183, ${m.a})`;
        ctx.fillRect(Math.floor(m.x * w), Math.floor(m.y * h), 3, 3);
      }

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
    });
  }, []);

  const allTeams = useMemo(() => getAllTeams(), [studioTick]);
  const allLeagues = useMemo(() => getAllLeagues(), [studioTick]);

  // Quick Match / 2P / Solo Training state
  const [quickMode, setQuickMode] = useState<'quick' | 'two_player' | 'training'>('quick');
  const [difficulty, setDifficulty] = useState<DifficultyId>('amador');
  const [weather, setWeather] = useState<WeatherId>('night');
  const [formation, setFormation] = useState<FormationId>('4-3-3');
  const [mentality, setMentality] = useState<MentalityId>('equilibrado');
  const [matchMinutes, setMatchMinutes] = useState<3 | 5 | 8>(3);
  const [squadSize, setSquadSizeState] = useState<SquadFormat>(() => getGameSettings().squadSize);
  const [cameraZoom, setCameraZoomState] = useState<CameraZoomMode>(() => getGameSettings().cameraZoom);
  const [pendingCustomTournament, setPendingCustomTournament] = useState<CustomTournamentSpec | null>(null);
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
    mode: quickMode,
    homeTeam,
    awayTeam,
    homeUseAway: homeKitReserve,
    awayUseAway: awayKitReserve || autoClash,
    difficulty,
    weather,
    formation,
    mentality,
    matchDurationSec: matchMinutes * 60,
    squadSize: quickMode === 'training' ? 5 : squadSize,
    cameraZoom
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
            {/* ==================== REDESIGNED STADIUM BROADCAST HOME ==================== */}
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
                    className="font-display text-2xl sm:text-3xl font-black tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    BR<span className="text-emerald-400">FC</span>
                  </button>

                  {/* Zone 2: Clean Nav Links (No Pill Boxes) */}
                  <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto" aria-label="Menu principal">
                    {(
                      [
                        ['INICIO', 'Início'],
                        ['MODOS', 'Modos'],
                        ['ONLINE', 'Online'],
                        ['AJUSTES', 'Ajustes']
                      ] as [HomeTab, string][]
                    ).map(([tId, tLabel]) => {
                      const active = homeTab === tId;
                      return (
                        <button
                          key={tId}
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(false);
                            setHomeTab(tId);
                          }}
                          className={`pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 transition whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'text-white border-amber-400'
                              : 'text-slate-400 hover:text-white border-transparent'
                          }`}
                        >
                          {tLabel}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        setScreen('STUDIO');
                      }}
                      className="pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 border-transparent text-amber-300 hover:text-white hover:border-amber-400 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Estúdio
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        setOnlineInitialTab('account');
                        setOnlineTabNonce((n) => n + 1);
                        setScreen('ONLINE');
                      }}
                      className="pb-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider border-b-2 border-transparent text-cyan-300 hover:text-white hover:border-cyan-400 transition whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Minha Conta
                    </button>
                  </nav>

                  {/* Zone 3: Single Primary CTA */}
                  <button
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(true);
                      setQuickMode('quick');
                      setScreen('QUICK');
                    }}
                    className="min-h-[42px] px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs sm:text-sm font-black uppercase tracking-wider text-slate-950 whitespace-nowrap shrink-0 cursor-pointer shadow-lg transition"
                  >
                    Jogar Agora
                  </button>
                </header>

                {/* Main Content Area */}
                <main className="flex-1 flex flex-col justify-center">
                  {homeTab === 'INICIO' && (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                      {/* Left Hero Showcase (Pixel Cup Stadium Focal Anchor) */}
                      <section className="lg:col-span-7 bg-[#0c181f]/90 border border-white/10 rounded-xl p-6 sm:p-8 flex flex-col justify-between gap-6 shadow-2xl">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <ClubCrest team={spotlightTeam} className="w-10 h-10 shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-bold uppercase tracking-widest text-amber-400">
                                Pixel Cup 16-Bit · {squadSize}v{squadSize}
                              </div>
                              <div className="font-display text-base sm:text-lg font-black text-white truncate">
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
                            className="min-h-[34px] px-3.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer transition"
                          >
                            Trocar Craque
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                          <div className="sm:col-span-5 flex flex-col items-center justify-center relative py-2">
                            <div className="absolute inset-4 bg-emerald-500/15 blur-2xl rounded-full pointer-events-none" />
                            <PlayerSpritePreview
                              player={spotlightStar}
                              team={spotlightTeam}
                              className="w-36 h-40 sm:w-44 sm:h-48 relative z-10"
                              spriteScale={3.2}
                              action="bicycle"
                            />
                            <div className="mt-2 text-center tabular-nums">
                              <div className="font-display text-sm font-black uppercase text-white">
                                #{spotlightStar.num} {spotlightStar.name}
                              </div>
                              <div className="text-xs font-mono text-slate-400">
                                {spotlightStar.role} · <strong className="text-amber-400">OVR {spotlightStar.ovr}</strong>
                              </div>
                            </div>
                          </div>

                          <div className="sm:col-span-7 space-y-4">
                            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-black uppercase tracking-tight leading-[1.04] text-white [text-wrap:balance]">
                              Futebol 16-Bit Acrobático
                            </h1>
                            <p className="text-sm text-slate-300 leading-relaxed [text-wrap:pretty]">
                              Bicicletas, peixinhos, câmera lenta nos lances, carreira com diretoria e editor completo de clubes e torneios.
                            </p>

                            <div className="flex flex-wrap items-center gap-3 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setQuickMode('quick');
                                  setScreen('QUICK');
                                }}
                                className="min-h-[48px] px-6 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-sm font-black uppercase tracking-wider text-slate-950 whitespace-nowrap cursor-pointer shadow-xl transition"
                              >
                                Partida Rápida →
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setScreen('STUDIO');
                                }}
                                className="min-h-[48px] px-5 rounded-lg bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/50 text-sm font-bold text-amber-300 whitespace-nowrap cursor-pointer transition"
                              >
                                Estúdio de Clubes →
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
                            <button
                              type="button"
                              onClick={() => updateSquadSize(squadSize === 5 ? 6 : 5)}
                              className="font-mono font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
                            >
                              {squadSize}v{squadSize}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={openTeamMgmt}
                            className="text-xs font-bold text-emerald-400 hover:text-emerald-300 cursor-pointer"
                          >
                            Ajustar Elenco ({formation}) →
                          </button>
                        </div>
                      </section>

                      {/* Right Architectural Stadium Mode List */}
                      <aside className="lg:col-span-5 bg-[#0c181f]/90 border border-white/10 rounded-xl divide-y divide-white/10 flex flex-col justify-between shadow-2xl overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('CAREER');
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <ClubCrest team={careerDisplayClub} className="w-10 h-10 shrink-0" />
                            <div className="min-w-0">
                              <div className="font-display text-base font-black uppercase text-white group-hover:text-amber-400 transition">
                                {careerSummary ? 'Continuar Carreira' : 'Modo Carreira'}
                              </div>
                              <div className="text-xs text-slate-400 truncate tabular-nums">
                                {careerSummary
                                  ? `${careerSummary.club.name} · ${careerSummary.position}º lugar · Rodada ${careerSummary.round}`
                                  : 'Diretoria, contratos, CT/Estádio e Peneira'}
                              </div>
                            </div>
                          </div>
                          <span className="text-sm font-black text-amber-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('STUDIO');
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0">
                            <div className="font-display text-base font-black uppercase text-white group-hover:text-amber-400 transition">
                              Estúdio de Clubes &amp; Copas
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              Crie escudos, camisas, elencos e torneios próprios
                            </div>
                          </div>
                          <span className="text-sm font-black text-amber-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setPendingCustomTournament(null);
                            setScreen('TOURNAMENT');
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0">
                            <div className="font-display text-base font-black uppercase text-white group-hover:text-amber-400 transition">
                              Copas &amp; Ligas
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              Libertadores, Copa do Brasil, Mundial e Ligas Próprias
                            </div>
                          </div>
                          <span className="text-sm font-black text-slate-300 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setOnlineInitialTab('lobby');
                            setOnlineTabNonce((n) => n + 1);
                            setScreen('ONLINE');
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0">
                            <div className="font-display text-base font-black uppercase text-white group-hover:text-emerald-400 transition">
                              Multiplayer Online 1v1
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              {onlineSession
                                ? `Conectado como ${onlineSession.player.nickname} · ELO ${onlineSession.player.elo}`
                                : 'Salas privadas, chat ao vivo e ranking ELO'}
                            </div>
                          </div>
                          <span className="text-sm font-black text-emerald-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            launchMatch(
                              {
                                mode: 'training',
                                homeTeam,
                                awayTeam: homeTeam,
                                homeUseAway: homeKitReserve,
                                awayUseAway: false,
                                difficulty,
                                weather,
                                formation,
                                mentality,
                                squadSize: 5,
                                cameraZoom,
                                matchDurationSec: 90
                              },
                              'HOME'
                            );
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0">
                            <div className="font-display text-base font-black uppercase text-white group-hover:text-emerald-400 transition">
                              Arena de Treino (Solo)
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              Treine bicicletas, peixinhos, cavadinhas e faltas livre
                            </div>
                          </div>
                          <span className="text-sm font-black text-emerald-400 shrink-0">→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setQuickMode('two_player');
                            setScreen('QUICK');
                          }}
                          className="flex-1 px-5 py-3.5 text-left flex items-center justify-between gap-4 hover:bg-white/5 cursor-pointer transition group"
                        >
                          <div className="min-w-0">
                            <div className="font-display text-base font-black uppercase text-white group-hover:text-amber-400 transition">
                              2 Jogadores Local
                            </div>
                            <div className="text-xs text-slate-400 truncate">
                              Disputa {squadSize}v{squadSize} no mesmo teclado (P1 vs P2)
                            </div>
                          </div>
                          <span className="text-sm font-black text-slate-300 shrink-0">→</span>
                        </button>
                      </aside>
                    </div>
                  )}

                  {/* TAB 2: MODOS */}
                  {homeTab === 'MODOS' && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                      {[
                        {
                          title: 'Partida Clássica (1P)',
                          sub: `Escolha entre ${allLeagues.length} ligas e gerencie seus ${squadSize} titulares`,
                          tag: '1 JOGADOR',
                          onClick: () => {
                            setQuickMode('quick');
                            setScreen('QUICK');
                          }
                        },
                        {
                          title: 'Estúdio de Clubes & Torneios',
                          sub: 'Crie clubes, camisas, escudos, jogadores e campeonatos próprios',
                          tag: 'EDITOR',
                          onClick: () => setScreen('STUDIO')
                        },
                        {
                          title: 'Modo Carreira',
                          sub: 'Peneira oficial, diretoria com demissão, contratos e evolução',
                          tag: 'TEMPORADA',
                          onClick: () => setScreen('CAREER')
                        },
                        {
                          title: 'Torneios & Copas',
                          sub: 'Séries A/B/C/D, Ligas Europeias, Copa do Mundo e copas próprias',
                          tag: 'COPAS',
                          onClick: () => {
                            setPendingCustomTournament(null);
                            setScreen('TOURNAMENT');
                          }
                        },
                        {
                          title: 'Arena de Treino (Solo)',
                          sub: 'Só você e a bola no gramado para treinar bicicletas e chutes',
                          tag: 'TREINO SOLO',
                          onClick: () =>
                            launchMatch(
                              {
                                mode: 'training',
                                homeTeam,
                                awayTeam: homeTeam,
                                homeUseAway: homeKitReserve,
                                awayUseAway: false,
                                difficulty,
                                weather,
                                formation,
                                mentality,
                                squadSize: 5,
                                cameraZoom,
                                matchDurationSec: 90
                              },
                              'HOME'
                            )
                        },
                        {
                          title: '2 Jogadores Local',
                          sub: `Disputa ${squadSize}v${squadSize} no mesmo teclado com controles P1 e P2`,
                          tag: '2P LOCAL',
                          onClick: () => {
                            setQuickMode('two_player');
                            setScreen('QUICK');
                          }
                        }
                      ].map((card) => (
                        <button
                          key={card.title}
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            card.onClick();
                          }}
                          className="p-6 rounded-xl bg-[#0c181f]/90 hover:bg-[#11222b] border border-white/10 hover:border-emerald-400/60 text-left flex flex-col justify-between gap-5 shadow-xl cursor-pointer transition min-h-[160px]"
                        >
                          <span className="text-[11px] font-mono font-bold uppercase tracking-widest text-amber-400">
                            {card.tag}
                          </span>
                          <div>
                            <div className="font-display text-xl font-black uppercase tracking-tight text-white">
                              {card.title}
                            </div>
                            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{card.sub}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* TAB 3: ONLINE */}
                  {homeTab === 'ONLINE' && (
                    <div className="bg-[#0c181f]/90 border border-white/10 rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-center justify-between gap-8 shadow-2xl">
                      <div className="space-y-4 max-w-xl">
                        <div className="text-xs font-mono font-bold uppercase tracking-wider text-emerald-400">
                          {onlineSession ? `Conectado · ${onlineSession.player.nickname}` : 'Multiplayer Multiplataforma'}
                        </div>
                        <h2 className="font-display text-3xl sm:text-4xl font-black uppercase tracking-tight text-white [text-wrap:balance]">
                          Salas 1v1 &amp; Ranking ELO
                        </h2>
                        <p className="text-sm text-slate-300 leading-relaxed">
                          Crie uma sala privada com código curto, convide amigos em qualquer celular ou PC, ou entre na fila rápida para enfrentar outros jogadores ao vivo.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setOnlineInitialTab('lobby');
                            setOnlineTabNonce((n) => n + 1);
                            setScreen('ONLINE');
                          }}
                          className="min-h-[48px] px-7 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-sm font-black uppercase tracking-wider cursor-pointer shadow-lg transition"
                        >
                          Entrar no Lobby Online →
                        </button>
                      </div>
                      <div className="flex items-center gap-4 shrink-0 bg-slate-950/75 border border-white/10 rounded-xl px-7 py-6">
                        <ClubCrest team={homeTeam} className="w-16 h-16" />
                        <span className="font-display text-xl font-black text-slate-400">VS</span>
                        <ClubCrest team={awayTeam} className="w-16 h-16" />
                      </div>
                    </div>
                  )}

                  {/* TAB 4: AJUSTES */}
                  {homeTab === 'AJUSTES' && (
                    <div className="bg-[#0c181f]/90 border border-white/10 rounded-xl p-6 space-y-5 shadow-2xl">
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
                              Formato de Jogadores em Campo
                            </div>
                            <div className="grid grid-cols-2 gap-2">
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
                          <strong className="text-white">Teclado:</strong> WASD/Setas Mover · Shift/Q Trocar/Correr · J Passe · H Enfiada · L Cruzamento · Espaço/K Chute/Acrobacia · C Cortar · P/Esc Pausar
                        </div>
                        <div>
                          <strong className="text-white">Acrobacias:</strong> Chute no ar ou após cruzamento (L) ativa Bicicleta, Peixinho ou Voleio com câmera lenta automática!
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

            {/* ==================== TEAM SELECT & ARENA SETUP ==================== */}
            {screen === 'QUICK' && (
              <div className="relative w-full rounded-2xl border border-emerald-400/25 bg-[#0a161b]/85 backdrop-blur-xl shadow-2xl overflow-hidden">
                {/* Vertical Side Labels CASA / FORA */}
                <div className="hidden lg:flex pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 -rotate-90 text-3xl font-display font-black tracking-[0.28em] text-white/15 select-none">
                  CASA
                </div>
                <div className="hidden lg:flex pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rotate-90 text-3xl font-display font-black tracking-[0.28em] text-white/15 select-none">
                  FORA
                </div>

                <div className="p-4 sm:p-6 lg:px-12 space-y-5">
                  {/* Top Breadcrumb Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="font-display text-lg font-black italic tracking-tighter px-2 py-0.5 bg-emerald-500 text-slate-950 rounded">
                        KO
                      </span>
                      <span className="font-display text-base sm:text-lg font-extrabold text-white">
                        Partida Clássica
                      </span>
                      <span className="text-white/30">|</span>
                      <span className="text-xs sm:text-sm font-semibold text-emerald-300">
                        Selecionar Times
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['quick', 'two_player', 'training'] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(false);
                            setQuickMode(m);
                          }}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-extrabold cursor-pointer transition ${
                            quickMode === m
                              ? 'bg-emerald-500 text-slate-950 shadow'
                              : 'bg-slate-900/80 text-slate-300 hover:text-white border border-white/10'
                          }`}
                        >
                          {m === 'quick' ? '1 Jogador' : m === 'two_player' ? '2P Local' : 'Treino Solo'}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={toggleFullscreen}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {isFullscreen ? 'Sair Cheia' : 'Tela Cheia'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setScreen('HOME')}
                        className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white cursor-pointer"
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
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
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
                          className="w-full min-h-[50px] rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 hover:from-emerald-300 hover:to-emerald-400 text-sm font-black uppercase tracking-wider text-slate-950 shadow-xl cursor-pointer transition"
                        >
                          {quickMode === 'training' ? 'Entrar na Arena Solo →' : 'Iniciar Partida →'}
                        </button>
                      </div>
                    </div>

                    {/* RIGHT: FORA (Away) */}
                    <div className={`lg:col-span-4 flex flex-col gap-2.5 ${quickMode === 'training' ? 'opacity-45 pointer-events-none select-none' : ''}`}>
                      <div className="flex items-center justify-between gap-2 bg-slate-900/80 border border-white/10 rounded-xl px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                          <span className="text-xs font-extrabold uppercase tracking-wider text-rose-300">
                            {quickMode === 'training' ? 'Treino Solo (Sem Adversário)' : quickMode === 'two_player' ? 'Fora (P2)' : 'Fora (CPU)'}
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
            initialCustomTournament={pendingCustomTournament}
            onOpenStudio={() => setScreen('STUDIO')}
            onBack={() => setScreen('HOME')}
            onStartMatch={(cfg, cb) => launchMatch(cfg, 'TOURNAMENT', cb)}
          />
        </div>
      )}

      {screen === 'STUDIO' && (
        <div className="fixed inset-0 z-20 w-screen h-[100dvh] bg-[#06110e]/95 overflow-y-auto pointer-events-auto p-3 sm:p-6">
          <StudioView
            onBack={() => setScreen('HOME')}
            onPlayCustomClub={(club) => {
              setHomeTeamId(club.id);
              setCustomHomeLineup(null);
              setQuickMode('quick');
              setScreen('QUICK');
            }}
            onPlayCustomTournament={(tournament) => {
              setPendingCustomTournament(tournament);
              setScreen('TOURNAMENT');
            }}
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
