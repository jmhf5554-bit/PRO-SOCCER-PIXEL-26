import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AudioFX } from './audio/sound';
import { ClubCrest, KitSwatch, PlayerSpritePreview } from './components/ClubPreview';
import { OfflineIndicator, PWAInstallButton } from './components/PWAPrompt';
import { TeamManagementModal } from './components/TeamManagementModal';
import { TeamPickerModal } from './components/TeamPickerModal';
import { DIFFICULTIES, LEAGUES, TEAMS, getTeamBench, isKitClash } from './data/leagues';
import { MatchCanvas } from './game/MatchCanvas';
import { CareerView } from './modes/CareerView';
import { OnlineAuthSession, OnlineView } from './modes/OnlineView';
import { TournamentView } from './modes/TournamentView';
import {
  DifficultyId,
  FormationId,
  MatchConfig,
  MatchResult,
  MentalityId,
  PlayerSpec,
  TeamSpec,
  TrainingChallengeId,
  WeatherId
} from './types';

type Screen = 'HOME' | 'QUICK' | 'CAREER' | 'TOURNAMENT' | 'ONLINE' | 'PLAYING' | 'RESULT';
type HomeTab = 'INICIO' | 'JOGAR' | 'ONLINE' | 'PERSONALIZAR';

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
      const club = TEAMS.find((t) => t.id === parsed.teamId);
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
            nextOpp = TEAMS.find((t) => t.id === oppId) || null;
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
      const club = TEAMS.find((t) => t.id === parsed.clubId);
      if (club) {
        return { club, nextOpp: null, isHomeNext: true, round: Number(parsed.round || 0) + 1, position: 1 };
      }
    }
  } catch {
    return null;
  }
  return null;
}

const BroadcastBackdrop: React.FC<{ variant: 'blue' | 'green' }> = ({ variant }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const motes = Array.from({ length: 40 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.9 + Math.random() * 1.8,
      vy: 0.01 + Math.random() * 0.022,
      vx: (Math.random() - 0.5) * 0.008,
      a: 0.12 + Math.random() * 0.28
    }));

    let raf = 0;
    let last = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const w = (canvas.width = window.innerWidth);
      const h = (canvas.height = window.innerHeight);

      if (variant === 'blue') {
        const bg = ctx.createRadialGradient(w * 0.62, h * 0.2, 40, w * 0.5, h * 0.5, Math.max(w, h) * 0.9);
        bg.addColorStop(0, '#3b82f6');
        bg.addColorStop(0.38, '#1d4ed8');
        bg.addColorStop(0.75, '#0c276e');
        bg.addColorStop(1, '#051033');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // Soft broadcast horizon & stadium roof beam
        const t = now * 0.0003;
        ctx.fillStyle = 'rgba(191, 219, 254, 0.14)';
        ctx.beginPath();
        ctx.moveTo(0, h * 0.14);
        ctx.lineTo(w, h * 0.11 + Math.sin(t) * 14);
        ctx.lineTo(w, h * 0.24 + Math.sin(t) * 14);
        ctx.lineTo(0, h * 0.28);
        ctx.closePath();
        ctx.fill();

        // Subtle stadium stand rings in background
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(w * 0.52, h * 0.45, w * 0.58, h * 0.34, 0, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        const bg = ctx.createRadialGradient(w * 0.5, h * 0.42, 40, w * 0.5, h * 0.52, Math.max(w, h) * 0.85);
        bg.addColorStop(0, '#14533c');
        bg.addColorStop(0.45, '#082218');
        bg.addColorStop(1, '#040a08');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, w, h);

        // Diagonal neon emerald arena beams
        const t = now * 0.00035;
        const drawBeam = (ox: number, oy: number, angle: number, spread: number, col: string) => {
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(ox, oy);
          const len = Math.max(w, h) * 1.15;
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
        drawBeam(w * 0.16, -20, Math.PI * 0.35 + Math.sin(t) * 0.05, 0.14, 'rgba(16, 185, 129, 0.15)');
        drawBeam(w * 0.84, -20, Math.PI * 0.65 + Math.cos(t * 0.85) * 0.05, 0.14, 'rgba(52, 211, 153, 0.13)');
      }

      for (const m of motes) {
        m.y -= m.vy * dt;
        m.x += m.vx * dt;
        if (m.y < -0.02) {
          m.y = 1.02;
          m.x = Math.random();
        }
        ctx.fillStyle = variant === 'blue' ? `rgba(224, 242, 254, ${m.a})` : `rgba(110, 231, 183, ${m.a})`;
        ctx.beginPath();
        ctx.arc(m.x * w, m.y * h, m.r, 0, Math.PI * 2);
        ctx.fill();
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [variant]);

  return <canvas ref={ref} className="fixed inset-0 pointer-events-none w-full h-full" />;
};

export default function App() {
  const [screen, setScreen] = useState<Screen>('HOME');
  const [homeTab, setHomeTab] = useState<HomeTab>('INICIO');
  const [muted, setMuted] = useState(AudioFX.isMuted());
  const [onlineSession, setOnlineSession] = useState<OnlineAuthSession | null>(null);

  // Quick Match / 2P / Training state
  const [quickMode, setQuickMode] = useState<'quick' | 'two_player' | 'training'>('quick');
  const [trainingChallenge, setTrainingChallenge] = useState<TrainingChallengeId>('free');
  const [difficulty, setDifficulty] = useState<DifficultyId>('amador');
  const [weather, setWeather] = useState<WeatherId>('night');
  const [formation, setFormation] = useState<FormationId>('4-3-3');
  const [mentality, setMentality] = useState<MentalityId>('equilibrado');
  const [matchMinutes, setMatchMinutes] = useState<3 | 5 | 8>(3);
  const [homeTeamId, setHomeTeamId] = useState('flamengo');
  const [awayTeamId, setAwayTeamId] = useState('palmeiras');
  const [homeKitReserve, setHomeKitReserve] = useState(false);
  const [awayKitReserve, setAwayKitReserve] = useState(false);

  // 5-player custom lineup override for Quick Match Team Management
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

  const baseHomeTeam = TEAMS.find((t) => t.id === homeTeamId) || TEAMS[0];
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

  const awayTeam = TEAMS.find((t) => t.id === awayTeamId) || TEAMS[1];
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
  const spotlightTeam = TEAMS.find((t) => t.id === derbyHomeId) || TEAMS[0];
  const spotlightStar = spotlightTeam.players[4] || spotlightTeam.players[spotlightTeam.players.length - 1];

  const careerSummary = useMemo(() => readSavedCareerSummary(), [screen]);
  const careerDisplayClub = careerSummary?.club || spotlightTeam;

  const cycleTeamInLeague = (side: 'home' | 'away', dir: -1 | 1) => {
    AudioFX.playSelectBeep(false);
    const current = side === 'home' ? baseHomeTeam : awayTeam;
    const sameLeague = TEAMS.filter((t) => t.leagueId === current.leagueId);
    const pool = sameLeague.length > 1 ? sameLeague : TEAMS;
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
      setCustomHomeLineup({
        teamId: baseHomeTeam.id,
        starters: [...baseHomeTeam.players],
        bench: [...getTeamBench(baseHomeTeam)],
        captainIdx: 4
      });
    }
    setTeamMgmtOpen(true);
  };

  const launchMatch = (cfg: MatchConfig, fromScreen: Screen, cb?: (res: MatchResult) => void) => {
    returnScreenRef.current = fromScreen;
    setReturnScreen(fromScreen);
    matchCallbackRef.current = cb || null;
    setActiveMatch(cfg);
    setScreen('PLAYING');
  };

  const handleMatchFinish = (res: MatchResult) => {
    setLastResult(res);
    if (matchCallbackRef.current) {
      matchCallbackRef.current(res);
    }
    if (returnScreenRef.current === 'CAREER') {
      setScreen('CAREER');
      return;
    }
    setScreen('RESULT');
  };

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
    trainingChallenge: quickMode === 'training' ? trainingChallenge : undefined,
    homeTeam,
    awayTeam,
    homeUseAway: homeKitReserve,
    awayUseAway: awayKitReserve || autoClash,
    difficulty,
    weather,
    formation,
    mentality,
    matchDurationSec: matchMinutes * 60
  });

  return (
    <>
      {screen === 'PLAYING' && activeMatch && (
        <div className="w-screen h-[100dvh] bg-[#07130d] overflow-hidden">
          <MatchCanvas
            config={activeMatch}
            onFinish={handleMatchFinish}
            onExit={() => setScreen(returnScreenRef.current)}
          />
        </div>
      )}

      {screen !== 'PLAYING' && (
        <div className="w-screen min-h-[100dvh] bg-[#051033] text-slate-100 flex items-center justify-center p-3 sm:p-6 overflow-y-auto relative">
          <BroadcastBackdrop variant={screen === 'QUICK' ? 'green' : 'blue'} />

          <div className="relative z-10 w-full max-w-6xl">
            {/* ==================== FIFA 19 INSPIRED BROADCAST HOME HUB ==================== */}
            {screen === 'HOME' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                  {/* Left Hero Star Showcase Column */}
                  <div className="lg:col-span-3 flex lg:flex-col items-center justify-between bg-gradient-to-b from-white/10 via-[#0a236b]/65 to-[#061547]/90 border border-white/20 rounded-sm p-4 shadow-2xl relative overflow-hidden">
                    <div className="w-full flex items-center justify-between gap-2 z-10">
                      <div className="flex items-center gap-2">
                        <ClubCrest team={spotlightTeam} className="w-8 h-8" />
                        <div>
                          <div className="font-display text-lg font-black tracking-tight leading-none text-white">
                            BR<span className="text-cyan-300">FC</span>
                          </div>
                          <div className="text-[10px] font-bold uppercase tracking-widest text-blue-200">
                            Edição 5v5
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          AudioFX.playSelectBeep(false);
                          setDerbyIdx((v) => (v + 1) % DERBY_MATCHUPS.length);
                        }}
                        className="px-2 py-1 bg-white/10 hover:bg-white/20 border border-white/20 text-[10px] font-extrabold uppercase tracking-wider text-cyan-200 cursor-pointer transition"
                      >
                        Trocar Craque
                      </button>
                    </div>

                    <div className="my-2 lg:my-4 flex flex-col items-center justify-center relative z-10">
                      <div className="absolute -inset-4 bg-cyan-400/15 blur-2xl rounded-full pointer-events-none" />
                      <PlayerSpritePreview
                        player={spotlightStar}
                        team={spotlightTeam}
                        className="w-28 h-32 sm:w-36 sm:h-40 lg:w-44 lg:h-48"
                        spriteScale={3}
                        action="celebrate"
                      />
                    </div>

                    <div className="w-full bg-[#05123d]/85 border-t border-white/15 px-3 py-2.5 flex items-center justify-between gap-2 z-10">
                      <div className="min-w-0">
                        <div className="font-display text-sm sm:text-base font-black uppercase text-white truncate">
                          #{spotlightStar.num} {spotlightStar.name}
                        </div>
                        <div className="text-[11px] font-semibold text-blue-200 truncate">
                          {spotlightTeam.name} · {spotlightStar.role}
                        </div>
                      </div>
                      <div className="px-2 py-1 bg-cyan-400 text-[#05123d] font-mono text-xs font-black shrink-0">
                        {spotlightStar.ovr}
                      </div>
                    </div>
                  </div>

                  {/* Right Broadcast Tabs + Mosaic Tiles */}
                  <div className="lg:col-span-9 flex flex-col gap-3">
                    {/* Top FIFA-Style Rectangular Navigation Tabs */}
                    <nav className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 shadow-xl" aria-label="Menu principal">
                      {(
                        [
                          ['INICIO', 'Início'],
                          ['JOGAR', 'Jogar'],
                          ['ONLINE', 'Online'],
                          ['PERSONALIZAR', 'Personalizar']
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
                            className={`min-h-[42px] px-4 py-2 text-xs sm:text-sm font-extrabold uppercase tracking-wider transition cursor-pointer border-b-2 ${
                              active
                                ? 'bg-[#091d5e] text-white border-cyan-300 shadow-inner'
                                : 'bg-white/92 hover:bg-white text-[#0b1f5c] border-transparent'
                            }`}
                          >
                            {tLabel}
                          </button>
                        );
                      })}
                    </nav>

                    {/* TAB 1: INÍCIO — FIFA 19 3-Column Mosaic */}
                    {homeTab === 'INICIO' && (
                      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-1 min-h-[340px]">
                        {/* Left Tall Royal Blue Tile: KICK OFF / JOGO RÁPIDO */}
                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setQuickMode('quick');
                            setScreen('QUICK');
                          }}
                          className="md:col-span-4 relative overflow-hidden bg-gradient-to-b from-[#0b52db] via-[#0943b8] to-[#07318f] hover:from-[#1260f0] hover:to-[#093ca8] border border-cyan-300/35 hover:border-amber-300 p-5 text-left flex flex-col justify-between shadow-2xl cursor-pointer transition group min-h-[260px]"
                        >
                          {/* Corner NOVO ribbon */}
                          <div className="absolute top-3 -right-8 w-28 rotate-45 bg-gradient-to-r from-cyan-400 to-emerald-400 text-[#041236] text-[10px] font-black uppercase tracking-widest text-center py-0.5 shadow">
                            NOVO
                          </div>

                          <div>
                            <div className="font-display text-2xl sm:text-3xl font-black uppercase tracking-tight text-white group-hover:text-amber-300 transition">
                              Jogo Rápido
                            </div>
                            <div className="text-[11px] font-bold uppercase tracking-wider text-cyan-200 mt-0.5">
                              Partida Clássica · 5v5
                            </div>
                          </div>

                          <div className="my-6 flex items-center justify-center gap-3">
                            <div className="flex flex-col items-center gap-1.5 w-20">
                              <ClubCrest team={homeTeam} className="w-14 h-14 drop-shadow-xl group-hover:scale-105 transition-transform" />
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-white truncate max-w-full">
                                {homeTeam.abbr}
                              </span>
                            </div>

                            <div className="relative w-9 h-9 flex items-center justify-center shrink-0">
                              <div className="w-8 h-8 rounded-full border-2 border-cyan-200/70" />
                              <div className="absolute w-12 h-0.5 bg-cyan-200/80 -rotate-45" />
                            </div>

                            <div className="flex flex-col items-center gap-1.5 w-20">
                              <ClubCrest team={awayTeam} className="w-14 h-14 drop-shadow-xl group-hover:scale-105 transition-transform" />
                              <span className="text-[11px] font-extrabold uppercase tracking-wider text-white truncate max-w-full">
                                {awayTeam.abbr}
                              </span>
                            </div>
                          </div>

                          <div className="text-xs font-bold text-blue-100 flex items-center justify-between border-t border-white/15 pt-2.5">
                            <span>Selecionar Times &amp; Elenco</span>
                            <span className="text-cyan-300 font-black">→</span>
                          </div>
                        </button>

                        {/* Middle Tall Crisp Light Tile: CONTINUAR CARREIRA */}
                        <button
                          type="button"
                          onClick={() => {
                            AudioFX.playSelectBeep(true);
                            setScreen('CAREER');
                          }}
                          className="md:col-span-4 relative overflow-hidden bg-gradient-to-b from-[#f8fafc] via-[#eef2f7] to-[#dbe4f0] hover:to-[#e2e8f0] border border-white/60 hover:border-amber-400 p-5 text-left flex flex-col justify-between text-[#0a1d54] shadow-2xl cursor-pointer transition group min-h-[260px]"
                        >
                          <div className="space-y-1.5">
                            <div className="font-display text-2xl sm:text-3xl font-black uppercase tracking-tight leading-none text-[#0a1d54] group-hover:text-blue-700 transition">
                              {careerSummary ? 'Continuar Carreira' : 'Modo Carreira'}
                            </div>
                            {careerSummary?.nextOpp ? (
                              <div className="flex items-center gap-1.5 pt-1">
                                <ClubCrest team={careerSummary.nextOpp} className="w-5 h-5" />
                                <div className="text-[11px] font-bold text-slate-600 uppercase leading-tight">
                                  Próx: <strong className="text-[#0a1d54]">{careerSummary.nextOpp.abbr}</strong>{' '}
                                  ({careerSummary.isHomeNext ? 'C' : 'F'})
                                </div>
                              </div>
                            ) : (
                              <div className="text-[11px] font-bold uppercase text-slate-500">
                                Treinador ou Jogador · 28 Ligas
                              </div>
                            )}
                          </div>

                          <div className="my-4 flex items-center justify-center">
                            <ClubCrest
                              team={careerDisplayClub}
                              className="w-24 h-24 drop-shadow-lg group-hover:scale-105 transition-transform"
                            />
                          </div>

                          <div className="flex items-center justify-between border-t border-slate-300 pt-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-700">
                            <span>
                              {careerSummary
                                ? `${careerSummary.position}º Lugar · Rod. ${careerSummary.round}`
                                : 'Iniciar Temporada'}
                            </span>
                            <span className="text-blue-700 font-black">→</span>
                          </div>
                        </button>

                        {/* Right Column: 2 Stacked Crisp White Tiles */}
                        <div className="md:col-span-4 flex flex-col gap-3">
                          {/* Top-Right Tile: PLAY WITH FRIENDS ONLINE */}
                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              setScreen('ONLINE');
                            }}
                            className="flex-1 relative overflow-hidden bg-white hover:bg-slate-50 border border-white/70 hover:border-cyan-400 p-4 text-left flex items-center justify-between gap-3 text-[#0a1d54] shadow-2xl cursor-pointer transition group min-h-[145px]"
                          >
                            <div className="space-y-1.5 z-10 max-w-[62%]">
                              <div className="font-display text-lg sm:text-xl font-black uppercase leading-tight tracking-tight text-[#0a1d54] group-hover:text-blue-700 transition">
                                Jogue Online Com Amigos
                              </div>
                              <p className="text-[11px] font-medium text-slate-600 leading-snug">
                                Salas 1v1 em tempo real, chat no vestiário e ranking ELO em qualquer dispositivo.
                              </p>
                              <span className="inline-block text-[10px] font-mono font-black uppercase px-2 py-0.5 bg-blue-600 text-white">
                                {onlineSession ? onlineSession.player.nickname : 'ONLINE 1v1'}
                              </span>
                            </div>

                            {/* Vibrant FIFA-style graphic badge */}
                            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                              <div className="absolute inset-1 rotate-12 bg-gradient-to-tr from-pink-500 via-cyan-400 to-blue-600 opacity-90" />
                              <div className="relative bg-white/95 px-2.5 py-2 shadow-md border border-slate-200 text-center">
                                <div className="font-display text-sm font-black text-[#0a1d54] leading-none">BRFC</div>
                                <div className="text-[9px] font-extrabold uppercase tracking-widest text-pink-600 mt-0.5">
                                  1v1 LIVE
                                </div>
                              </div>
                            </div>
                          </button>

                          {/* Bottom-Right Tile: TORNEIOS & ARENA DE TREINO */}
                          <div className="flex-1 relative overflow-hidden bg-[#f8fafc] border border-white/70 p-4 text-left flex flex-col justify-between gap-2.5 text-[#0a1d54] shadow-2xl min-h-[145px]">
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="font-display text-lg font-black uppercase leading-tight text-[#0a1d54]">
                                  Copas &amp; Arena de Treino
                                </div>
                                <p className="text-[11px] font-medium text-slate-600 leading-snug">
                                  Libertadores, Copa do Mundo e treinos de falta, pênalti e voleio.
                                </p>
                              </div>
                              <div className="flex -space-x-2 shrink-0 pt-1">
                                {spotlightTeam.players.slice(2, 5).map((pl) => (
                                  <PlayerSpritePreview
                                    key={pl.num + pl.name}
                                    player={pl}
                                    team={spotlightTeam}
                                    className="w-9 h-11"
                                    spriteScale={1.35}
                                    action="celebrate"
                                  />
                                ))}
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-1">
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setScreen('TOURNAMENT');
                                }}
                                className="min-h-[36px] px-2.5 bg-[#0a236b] hover:bg-[#10349c] text-white text-[11px] font-extrabold uppercase tracking-wide cursor-pointer transition"
                              >
                                Torneios →
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  AudioFX.playSelectBeep(true);
                                  setQuickMode('training');
                                  setScreen('QUICK');
                                }}
                                className="min-h-[36px] px-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold uppercase tracking-wide cursor-pointer transition"
                              >
                                Treino →
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: JOGAR — Full Game Modes Grid */}
                    {homeTab === 'JOGAR' && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 flex-1">
                        {[
                          {
                            title: 'Partida Clássica (1P)',
                            sub: 'Escolha entre 28 ligas e gerencie seus 5 titulares',
                            tag: '1 JOGADOR',
                            accent: 'bg-[#0b49cf] text-white',
                            onClick: () => {
                              setQuickMode('quick');
                              setScreen('QUICK');
                            }
                          },
                          {
                            title: '2 Jogadores Local',
                            sub: 'Disputa no mesmo teclado com controles P1 e P2',
                            tag: '2P LOCAL',
                            accent: 'bg-white text-[#0a1d54]',
                            onClick: () => {
                              setQuickMode('two_player');
                              setScreen('QUICK');
                            }
                          },
                          {
                            title: 'Modo Carreira',
                            sub: 'Temporada completa de Treinador ou Jogador',
                            tag: 'TEMPORADA',
                            accent: 'bg-white text-[#0a1d54]',
                            onClick: () => setScreen('CAREER')
                          },
                          {
                            title: 'Torneios & Copas',
                            sub: 'Séries A/B/C/D, Ligas Europeias e Copa do Mundo',
                            tag: 'COPAS',
                            accent: 'bg-white text-[#0a1d54]',
                            onClick: () => setScreen('TOURNAMENT')
                          },
                          {
                            title: 'Arena de Treino',
                            sub: 'Treino livre, faltas com alvos, pênaltis e cruzamentos',
                            tag: '4 DESAFIOS',
                            accent: 'bg-white text-[#0a1d54]',
                            onClick: () => {
                              setQuickMode('training');
                              setScreen('QUICK');
                            }
                          },
                          {
                            title: 'Elenco Tático (5v5)',
                            sub: 'Edite os 5 titulares, reservas e tática do seu time',
                            tag: 'ELENCO',
                            accent: 'bg-[#0a236b] text-white border-cyan-400/50',
                            onClick: () => openTeamMgmt()
                          }
                        ].map((card) => (
                          <button
                            key={card.title}
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              card.onClick();
                            }}
                            className={`p-5 border border-white/30 hover:border-amber-400 text-left flex flex-col justify-between gap-4 shadow-xl cursor-pointer transition min-h-[155px] ${card.accent}`}
                          >
                            <span className="text-[10px] font-mono font-black uppercase tracking-widest opacity-80">
                              {card.tag}
                            </span>
                            <div>
                              <div className="font-display text-xl font-black uppercase tracking-tight">
                                {card.title}
                              </div>
                              <p className="text-xs opacity-80 mt-1">{card.sub}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* TAB 3: ONLINE */}
                    {homeTab === 'ONLINE' && (
                      <div className="bg-white text-[#0a1d54] border border-white/60 p-6 flex flex-col sm:flex-row items-center justify-between gap-6 shadow-2xl flex-1 min-h-[300px]">
                        <div className="space-y-3 max-w-lg">
                          <span className="inline-block px-2.5 py-1 bg-blue-700 text-white font-mono text-[11px] font-black uppercase">
                            {onlineSession ? `CONECTADO: ${onlineSession.player.nickname}` : 'MULTIPLAYER MULTIPLATAFORMA'}
                          </span>
                          <h2 className="font-display text-3xl font-black uppercase tracking-tight">
                            Salas 1v1 &amp; Ranking ELO
                          </h2>
                          <p className="text-sm text-slate-600">
                            Crie uma sala privada com código curto, convide amigos em qualquer celular ou PC, ou entre na fila rápida para enfrentar outros jogadores ao vivo.
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              AudioFX.playSelectBeep(true);
                              setScreen('ONLINE');
                            }}
                            className="min-h-[46px] px-7 bg-[#0b49cf] hover:bg-[#093bb0] text-white font-display text-sm font-black uppercase tracking-wider cursor-pointer shadow-lg transition"
                          >
                            Entrar no Lobby Online →
                          </button>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 bg-slate-100 border border-slate-200 p-4">
                          <ClubCrest team={homeTeam} className="w-16 h-16" />
                          <span className="font-display text-xl font-black text-slate-400">VS</span>
                          <ClubCrest team={awayTeam} className="w-16 h-16" />
                        </div>
                      </div>
                    )}

                    {/* TAB 4: PERSONALIZAR */}
                    {homeTab === 'PERSONALIZAR' && (
                      <div className="bg-white text-[#0a1d54] border border-white/60 p-5 space-y-4 shadow-2xl flex-1">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-2">
                            <div className="text-xs font-black uppercase tracking-wider text-slate-500">
                              Nível de Dificuldade da IA
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(Object.keys(DIFFICULTIES) as DifficultyId[]).map((d) => (
                                <button
                                  key={d}
                                  type="button"
                                  onClick={() => {
                                    AudioFX.playSelectBeep(true);
                                    setDifficulty(d);
                                  }}
                                  className={`min-h-[38px] px-3 text-xs font-extrabold uppercase cursor-pointer border transition ${
                                    difficulty === d
                                      ? 'bg-[#0b49cf] text-white border-[#0b49cf]'
                                      : 'bg-slate-100 text-slate-800 border-slate-200 hover:bg-slate-200'
                                  }`}
                                >
                                  {DIFFICULTIES[d].label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-2">
                            <div className="text-xs font-black uppercase tracking-wider text-slate-500">
                              Áudio &amp; Clima Padrão
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={toggleMute}
                                className="min-h-[38px] px-3 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-extrabold uppercase cursor-pointer"
                              >
                                {muted ? 'Som: Mudo' : 'Som: Ligado'}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const order: WeatherId[] = ['sunny', 'night', 'rain'];
                                  setWeather(order[(order.indexOf(weather) + 1) % order.length]);
                                }}
                                className="min-h-[38px] px-3 bg-slate-100 hover:bg-slate-200 border border-slate-200 text-xs font-extrabold uppercase cursor-pointer"
                              >
                                Estádio: {weather === 'sunny' ? 'Dia' : weather === 'night' ? 'Noite' : 'Chuva'}
                              </button>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 pt-1">
                              {([3, 5, 8] as const).map((m) => (
                                <button
                                  key={m}
                                  type="button"
                                  onClick={() => setMatchMinutes(m)}
                                  className={`min-h-[34px] text-xs font-extrabold border cursor-pointer ${
                                    matchMinutes === m
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-slate-100 text-slate-800 border-slate-200'
                                  }`}
                                >
                                  {m} min
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>

                        <div className="bg-slate-100 border border-slate-200 p-3.5 text-xs text-slate-700 space-y-1">
                          <div className="font-extrabold uppercase text-[#0a1d54]">Comandos do Jogo</div>
                          <div>
                            <strong>Teclado:</strong> WASD/Setas Mover · Shift/Q Trocar/Correr · J Passe · H Enfiada · L Cruzamento · Espaço/K Chute/Bote · C Cortar · P/Esc Pausar
                          </div>
                          <div>
                            <strong>Mobile:</strong> Analógico esquerdo + botões ergonômicos na tela
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Bottom FIFA-Style Action & App Status Bar */}
                <footer className="bg-[#061547]/85 backdrop-blur-md border border-white/15 px-4 py-2 text-xs text-blue-100 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="font-bold text-white">28 Ligas · 560 Clubes · 5v5</span>
                    <span className="hidden sm:inline text-blue-200/80">
                      Dificuldade: <strong className="text-amber-300">{DIFFICULTIES[difficulty].label}</strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <OfflineIndicator />
                    <PWAInstallButton />
                    <button
                      type="button"
                      onClick={toggleMute}
                      className="px-2.5 py-1 bg-white/10 hover:bg-white/20 border border-white/15 text-[11px] font-bold text-white cursor-pointer"
                    >
                      {muted ? 'Som: Mudo' : 'Som: Ligado'}
                    </button>
                  </div>
                </footer>
              </div>
            )}

            {/* ==================== EA FC GREEN ARENA TEAM SELECT (IMAGE 2) ==================== */}
            {screen === 'QUICK' && (
              <div className="relative w-full max-w-6xl mx-auto rounded-2xl border border-emerald-400/30 bg-slate-950/70 backdrop-blur-xl shadow-2xl overflow-hidden">
                {/* Vertical Side Labels CASA / FORA */}
                <div className="hidden lg:flex pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 -rotate-90 text-3xl font-display font-black tracking-[0.28em] text-white/20 select-none">
                  CASA
                </div>
                <div className="hidden lg:flex pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rotate-90 text-3xl font-display font-black tracking-[0.28em] text-white/20 select-none">
                  FORA
                </div>

                <div className="p-4 sm:p-6 lg:px-12 space-y-5 max-h-[94dvh] overflow-y-auto">
                  {/* Top Breadcrumb Bar matching Image 2 */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                    <div className="flex items-center gap-2.5">
                      <span className="font-display text-lg font-black italic tracking-tighter px-2 py-0.5 bg-emerald-500 text-slate-950 rounded">
                        KO
                      </span>
                      <span className="font-display text-base sm:text-lg font-extrabold text-white">
                        {quickMode === 'training' ? 'Arena de Treino' : 'Partida Clássica'}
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
                          {m === 'quick' ? '1 Jogador' : m === 'two_player' ? '2P Local' : 'Treino'}
                        </button>
                      ))}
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
                          {LEAGUES.find((l) => l.id === homeTeam.leagueId)?.name}
                        </div>
                      </button>
                    </div>

                    {/* CENTER: Match Options, 5v5 Team Management & Kickoff */}
                    <div className="lg:col-span-4 flex flex-col justify-between gap-3 bg-slate-900/50 border border-white/10 rounded-2xl p-4">
                      <div className="space-y-3">
                        {quickMode === 'training' ? (
                          <div className="space-y-1.5">
                            <div className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-300 text-center">
                              Modo da Arena de Treino
                            </div>
                            <div className="grid grid-cols-2 gap-1.5">
                              {(
                                [
                                  ['free', 'Treino Livre'],
                                  ['free_kicks', 'Faltas'],
                                  ['penalties', 'Pênaltis'],
                                  ['finishing_cross', 'Cruzamentos']
                                ] as const
                              ).map(([cId, cLbl]) => (
                                <button
                                  key={cId}
                                  type="button"
                                  onClick={() => setTrainingChallenge(cId)}
                                  className={`min-h-[36px] px-2 rounded-lg border text-xs font-bold cursor-pointer ${
                                    trainingChallenge === cId
                                      ? 'bg-emerald-500 text-slate-950 border-white'
                                      : 'bg-slate-950/80 text-slate-300 border-white/10'
                                  }`}
                                >
                                  {cLbl}
                                </button>
                              ))}
                            </div>
                          </div>
                        ) : (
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
                        )}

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
                              const h = TEAMS[Math.floor(Math.random() * TEAMS.length)];
                              const sameLeague = TEAMS.filter((t) => t.leagueId === h.leagueId && t.id !== h.id);
                              const awayPool = sameLeague.length > 0 && Math.random() < 0.7 ? sameLeague : TEAMS.filter((t) => t.id !== h.id);
                              const a = awayPool[Math.floor(Math.random() * awayPool.length)] || TEAMS[0];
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
                          Gerenciamento de Elenco (5v5) · {formation}
                        </button>

                        <button
                          type="button"
                          onClick={() => launchMatch(quickLaunchConfig(), 'QUICK')}
                          className="w-full min-h-[50px] rounded-xl bg-gradient-to-r from-emerald-400 to-emerald-500 hover:from-emerald-300 hover:to-emerald-400 text-sm font-black uppercase tracking-wider text-slate-950 shadow-xl cursor-pointer transition"
                        >
                          {quickMode === 'training' ? 'Entrar na Arena →' : 'Iniciar Partida →'}
                        </button>
                      </div>
                    </div>

                    {/* RIGHT: FORA (Away) */}
                    <div className="lg:col-span-4 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2 bg-slate-900/80 border border-white/10 rounded-xl px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                          <span className="text-xs font-extrabold uppercase tracking-wider text-rose-300">
                            {quickMode === 'two_player' ? 'Fora (P2)' : 'Fora (CPU)'}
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
                          {LEAGUES.find((l) => l.id === awayTeam.leagueId)?.name}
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
              ? 'fixed inset-0 z-20 flex items-center justify-center p-3 sm:p-6 overflow-y-auto pointer-events-auto'
              : 'hidden'
          }
        >
          <CareerView
            defaultDifficulty={difficulty}
            onBack={() => setScreen('HOME')}
            onStartMatch={(cfg, cb) => launchMatch(cfg, 'CAREER', cb)}
          />
        </div>
      )}

      {keepTournamentAlive && (
        <div
          className={
            screen === 'TOURNAMENT'
              ? 'fixed inset-0 z-20 flex items-center justify-center p-3 sm:p-6 overflow-y-auto pointer-events-auto'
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
              ? 'fixed inset-0 z-20 flex items-center justify-center p-4 sm:p-6 overflow-y-auto pointer-events-auto'
              : 'hidden'
          }
        >
          <OnlineView
            session={onlineSession}
            onSessionChange={setOnlineSession}
            onBack={() => setScreen('HOME')}
            onStartOnlineMatch={(cfg, cb) => launchMatch(cfg, 'ONLINE', cb)}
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
        captainIdx={customHomeLineup?.captainIdx ?? 4}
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
