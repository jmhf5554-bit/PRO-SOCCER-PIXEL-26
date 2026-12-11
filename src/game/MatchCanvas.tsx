import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Narrator } from '../audio/narrator';
import { AudioFX } from '../audio/sound';
import { ClubCrest } from '../components/ClubPreview';
import { MobileControls, TouchInputState, createEmptyTouchInput } from '../components/MobileControls';
import { ManageablePlayer, TeamManagementModal } from '../components/TeamManagementModal';
import { DIFFICULTIES } from '../data/leagues';
import { buildMatchStarters, getGameSettings, saveGameSettings } from '../data/customStudio';
import { getTeamBench } from '../data/leagues';
import {
  CameraZoomMode,
  CelebrateVariant,
  FormationId,
  MatchConfig,
  MatchResult,
  MentalityId,
  OnlineGuestInput,
  OnlineSyncedState,
  PlayerAction,
  PlayerSpec,
  SquadFormat,
  TeamSpec,
  WeatherId
} from '../types';
import {
  drawClubCrest,
  drawHDPlayerSprite,
  drawMiniJerseyIcon,
  drawSoccerBallHD
} from './sprites';

type HighlightKind =
  | 'attack_build'
  | 'counter_attack'
  | 'wing_cross'
  | 'free_kick'
  | 'corner'
  | 'penalty'
  | 'defend_danger';

interface SimEventItem {
  id: number;
  minute: number;
  icon: string;
  text: string;
  side: 'home' | 'away' | 'neutral';
}

interface SimUiState {
  active: boolean;
  minute: number;
  halftimePaused: boolean;
  speed: 1 | 2;
  fastSim: boolean;
  homeMomentum: number;
  events: SimEventItem[];
  highlightBanner: { title: string; subtitle: string; isDefense?: boolean } | null;
}

interface Props {
  config: MatchConfig;
  onFinish: (result: MatchResult) => void;
  onExit: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

interface PlayerEntity {
  id: string;
  side: 'home' | 'away';
  team: TeamSpec;
  useAway: boolean;
  data: PlayerSpec;
  slot: string;
  slotIdx: number;
  x: number;
  y: number;
  homeX: number;
  homeY: number;
  vx: number;
  vy: number;
  dirX: number;
  dirY: number;
  animTime: number;
  frame: number;
  action: PlayerAction;
  actionTimer: number;
  tackleCooldown: number;
  stunTimer: number;
  diveDir: number;
  speed: number;
  stamina: number;
  aiPassCooldown: number;
  yellowCards: number;
  ejected: boolean;
  shieldTimer: number;
  feintCooldown: number;
  offsideFlagged: boolean;
  celebrateVariant?: CelebrateVariant;
}

const GOAL_CELEBRATIONS: { label: string; variant: CelebrateVariant; iconic?: boolean }[] = [
  { label: 'SIUUU! (Salto Clássico)', variant: 'siuuu', iconic: true },
  { label: 'Aviãozinho da Torcida', variant: 'airplane', iconic: true },
  { label: 'Deslizada de Joelho', variant: 'slide', iconic: true },
  { label: 'Coração pra Arquibancada', variant: 'heart', iconic: true },
  { label: 'Samba & Passinho do Gol', variant: 'dance', iconic: true },
  { label: 'Continência do Capitão', variant: 'salute', iconic: true },
  { label: 'Mostrando o Músculo!', variant: 'flex', iconic: true },
  { label: 'Reverência ao Estádio', variant: 'bow', iconic: true },
  { label: 'Giro no Ar + Soco no Vento', variant: 'siuuu' },
  { label: 'Voo do Artilheiro', variant: 'airplane' },
  { label: 'Carrinho na Bandeirinha', variant: 'slide' },
  { label: 'Dancinha do Vestiário', variant: 'dance' },
  { label: 'Coração Duplo ao Vivo', variant: 'heart' },
  { label: 'Pose de Gigante', variant: 'flex' },
  { label: 'Bateu Continência!', variant: 'salute' },
  { label: 'Aplauso pra Galera', variant: 'bow' },
  { label: 'Explosão de Alegria!', variant: 'siuuu' },
  { label: 'Passinho do Hexa', variant: 'dance' },
  { label: 'Asas Abertas no Gramado', variant: 'airplane' },
  { label: 'Deslizou na Grama Molhada', variant: 'slide' }
];

function distToSeg(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 0.0001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface SkidMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
  maxLife: number;
}

interface ReplayFrame {
  camX: number;
  camY: number;
  ball: { x: number; y: number; z: number; spin: number; ownerId: string | null };
  players: {
    id: string;
    x: number;
    y: number;
    dirX: number;
    frame: number;
    animTime: number;
    action: PlayerEntity['action'];
    diveDir: number;
    ejected: boolean;
    celebrateVariant?: CelebrateVariant;
  }[];
  refX: number;
  refY: number;
  refDir: number;
  refFrame: number;
  refAnimTime: number;
}

const CANVAS_W = 640;
const CANVAS_H = 360;

const PITCH = {
  halfW: 480,
  halfH: 250,
  goalHalfW: 54,
  goalHeight: 38,
  goalDepth: 30,
  boxW: 118,
  boxHalfH: 108,
  sixW: 46,
  sixHalfH: 66
};

const FORMATION_COORDS: Record<FormationId, { key: string; x: number; y: number }[]> = {
  '4-3-3': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -290, y: 0 },
    { key: 'MEI1', x: -135, y: -90 },
    { key: 'MEI2', x: -135, y: 90 },
    { key: 'ATA', x: -35, y: 0 }
  ],
  '4-4-2': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -305, y: 0 },
    { key: 'MEI1', x: -165, y: -110 },
    { key: 'MEI2', x: -120, y: 85 },
    { key: 'ATA', x: -45, y: -32 }
  ],
  '4-2-3-1': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -295, y: 0 },
    { key: 'MEI1', x: -185, y: -70 },
    { key: 'MEI2', x: -95, y: 78 },
    { key: 'ATA', x: -32, y: 0 }
  ],
  '3-5-2': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -275, y: 0 },
    { key: 'MEI1', x: -115, y: -125 },
    { key: 'MEI2', x: -115, y: 125 },
    { key: 'ATA', x: -48, y: 0 }
  ]
};

const FORMATION_COORDS_6V6: Record<FormationId, { key: string; x: number; y: number }[]> = {
  '4-3-3': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -295, y: 0 },
    { key: 'MEI1', x: -145, y: -102 },
    { key: 'MEI2', x: -145, y: 102 },
    { key: 'ATA', x: -44, y: -42 },
    { key: 'ATA2', x: -44, y: 42 }
  ],
  '4-4-2': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -315, y: -62 },
    { key: 'MEI1', x: -155, y: -112 },
    { key: 'MEI2', x: -145, y: 112 },
    { key: 'ATA', x: -42, y: 0 },
    { key: 'ZAG2', x: -315, y: 62 }
  ],
  '4-2-3-1': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -305, y: 0 },
    { key: 'MEI1', x: -190, y: -76 },
    { key: 'MEI2', x: -140, y: 88 },
    { key: 'ATA', x: -32, y: 0 },
    { key: 'MEI3', x: -108, y: 0 }
  ],
  '3-5-2': [
    { key: 'GOL', x: -455, y: 0 },
    { key: 'ZAG', x: -285, y: 0 },
    { key: 'MEI1', x: -125, y: -128 },
    { key: 'MEI2', x: -125, y: 128 },
    { key: 'ATA', x: -42, y: -46 },
    { key: 'ATA2', x: -42, y: 46 }
  ]
};

const ZOOM_LABELS: Record<CameraZoomMode, string> = {
  close: 'Perto',
  normal: 'Padrão',
  wide: 'Aberto'
};

const REFEREE_SPEC: PlayerSpec = {
  num: 0,
  name: 'Árbitro',
  role: 'MEI',
  skin: 'olive',
  hair: 'short_parted',
  hairColor: '#1f1713',
  boots: '#f8fafc',
  ovr: 80
};

const LED_ADS = [
  'BRFC 26  ·  TRANSMISSÃO OFICIAL AO VIVO',
  'TEMPORADA OFICIAL  ·  FAIR PLAY  ·  AO VIVO',
  'COPA DO BRASIL  ·  ESTÁDIO NACIONAL  ·  HD'
];

const WEATHER_LABELS: Record<WeatherId, string> = {
  sunny: 'Dia Ensolarado',
  night: 'Noite c/ Refletores',
  rain: 'Chuva Leve'
};

function createTurfPattern(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const tile = document.createElement('canvas');
  tile.width = 32;
  tile.height = 32;
  const tctx = tile.getContext('2d');
  if (!tctx) return null;
  // Hand-crafted 16-bit pixel grass tufts & subtle blade clusters
  const tufts: [number, number, string][] = [
    [3, 4, 'rgba(255, 255, 255, 0.08)'],
    [4, 3, 'rgba(255, 255, 255, 0.06)'],
    [5, 4, 'rgba(5, 26, 15, 0.09)'],
    [14, 9, 'rgba(255, 255, 255, 0.07)'],
    [15, 8, 'rgba(5, 26, 15, 0.08)'],
    [24, 5, 'rgba(255, 255, 255, 0.06)'],
    [25, 6, 'rgba(5, 26, 15, 0.09)'],
    [8, 19, 'rgba(255, 255, 255, 0.08)'],
    [9, 18, 'rgba(5, 26, 15, 0.07)'],
    [19, 22, 'rgba(255, 255, 255, 0.07)'],
    [20, 21, 'rgba(255, 255, 255, 0.05)'],
    [28, 26, 'rgba(5, 26, 15, 0.1)'],
    [29, 25, 'rgba(255, 255, 255, 0.06)'],
    [2, 28, 'rgba(5, 26, 15, 0.08)'],
    [13, 29, 'rgba(255, 255, 255, 0.06)']
  ];
  for (const [x, y, col] of tufts) {
    tctx.fillStyle = col;
    tctx.fillRect(x, y, 1, 1);
  }
  return ctx.createPattern(tile, 'repeat');
}

export const MatchCanvas: React.FC<Props> = ({
  config,
  onFinish,
  onExit,
  isFullscreen: parentFullscreen,
  onToggleFullscreen: parentToggleFullscreen
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const homeJerseyRef = useRef<HTMLCanvasElement | null>(null);
  const awayJerseyRef = useRef<HTMLCanvasElement | null>(null);
  const homeCrestRef = useRef<HTMLCanvasElement | null>(null);
  const awayCrestRef = useRef<HTMLCanvasElement | null>(null);

  const [paused, setPaused] = useState(false);
  const [pauseTab, setPauseTab] = useState<'menu' | 'squad'>('menu');
  const [muted, setMuted] = useState(() => AudioFX.isMuted());
  const [voiceOn, setVoiceOn] = useState(() => Narrator.isVoiceEnabled());
  const [commentary, setCommentary] = useState('Escalações confirmadas! Vai começar o espetáculo!');
  const [isReplay, setIsReplay] = useState(false);
  const isOnlineGuestMode = config.mode === 'online_guest';
  const isOnlineMode = config.mode === 'online_host' || isOnlineGuestMode;
  const isCareerMode = config.mode === 'career_player' || config.mode === 'career_manager';
  const isTrainingMode = config.mode === 'training';
  const isHighlightsMode =
    !isTrainingMode &&
    !isOnlineMode &&
    config.mode !== 'two_player' &&
    (config.matchFormat ?? getGameSettings().matchFormat) === 'highlights';
  const [isPreMatch, setIsPreMatch] = useState(!isOnlineMode && !isCareerMode && !isTrainingMode && !isHighlightsMode);
  const [simUi, setSimUi] = useState<SimUiState>({
    active: isHighlightsMode,
    minute: 0,
    halftimePaused: false,
    speed: 1,
    fastSim: false,
    homeMomentum: 52,
    events: [],
    highlightBanner: null
  });
  const [showTouchControls, setShowTouchControls] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(window.matchMedia?.('(pointer: coarse)')?.matches || navigator.maxTouchPoints > 0);
  });
  const [localFullscreen, setLocalFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const isFullscreen = parentFullscreen ?? localFullscreen;

  const initialMentality: MentalityId =
    config.mentality ||
    (config.tactic === 'ofensivo' ? 'pressao_alta' : config.tactic === 'retranca' ? 'retranca' : 'equilibrado');

  const squadSize: SquadFormat = config.squadSize === 6 && !isTrainingMode ? 6 : 5;
  const [formation, setFormation] = useState<FormationId>(config.formation || '4-3-3');
  const [mentality, setMentality] = useState<MentalityId>(initialMentality);
  const [cameraZoom, setCameraZoom] = useState<CameraZoomMode>(
    () => config.cameraZoom ?? getGameSettings().cameraZoom
  );
  const weather: WeatherId = config.weather || 'sunny';

  const initialBench = useMemo(() => getTeamBench(config.homeTeam), [config.homeTeam]);
  const [benchList, setBenchList] = useState<PlayerSpec[]>(initialBench);
  const [subsUsed, setSubsUsed] = useState(0);
  const [captainIdx, setCaptainIdx] = useState(4);
  const [squadSnapshot, setSquadSnapshot] = useState<(ManageablePlayer & { slotIdx: number })[]>([]);

  const homeStar =
    config.homeTeam.players[4] || config.homeTeam.players[config.homeTeam.players.length - 1] || config.homeTeam.players[0];
  const awayStar =
    config.awayTeam.players[4] || config.awayTeam.players[config.awayTeam.players.length - 1] || config.awayTeam.players[0];

  const [hudState, setHudState] = useState({
    homeScore: 0,
    awayScore: 0,
    homeShots: 0,
    clockText: '00:00',
    p1Name: homeStar?.name || config.homeTeam.abbr,
    p1Num: homeStar?.num || 10,
    p1Role: homeStar?.role || 'ATA',
    p1Power: 0,
    p1Stamina: 100,
    p1HasBall: false,
    inSetPiece: false,
    p2Name: awayStar?.name || config.awayTeam.abbr,
    p2Num: awayStar?.num || 9,
    p2Role: awayStar?.role || 'ATA',
    p2Power: 0,
    p2Stamina: 100,
    setPieceHint: ''
  });

  const containerRef = useRef<HTMLDivElement | null>(null);
  const touchInputRef = useRef<TouchInputState>(createEmptyTouchInput());
  const pausedRef = useRef(false);
  const finishedRef = useRef(false);
  const skipReplayRef = useRef(false);
  const skipPreMatchRef = useRef(false);
  const trainingModeRef = useRef<'free' | 'free_kicks' | 'penalties' | 'finishing_cross'>('free');
  const resetTrainingRef = useRef(false);
  const trainingAttackPosRef = useRef(false);
  const formationRef = useRef<FormationId>(formation);
  const mentalityRef = useRef<MentalityId>(mentality);
  const cameraZoomRef = useRef<CameraZoomMode>(cameraZoom);
  const benchListRef = useRef<PlayerSpec[]>(initialBench);
  const pendingSubRef = useRef<{ starterIdx: number; benchIdx: number } | null>(null);
  const simSpeedRef = useRef<1 | 2>(1);
  const simFastForwardRef = useRef(false);
  const simHalftimeResumeRef = useRef(false);
  const onFinishRef = useRef(onFinish);

  useEffect(() => {
    onFinishRef.current = onFinish;
  }, [onFinish]);

  useEffect(() => {
    benchListRef.current = benchList;
  }, [benchList]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    formationRef.current = formation;
  }, [formation]);

  useEffect(() => {
    mentalityRef.current = mentality;
  }, [mentality]);

  useEffect(() => {
    cameraZoomRef.current = cameraZoom;
  }, [cameraZoom]);

  const cycleCameraZoom = () => {
    const order: CameraZoomMode[] = ['close', 'normal', 'wide'];
    const next = order[(order.indexOf(cameraZoom) + 1) % order.length];
    setCameraZoom(next);
    saveGameSettings({ cameraZoom: next });
  };

  useEffect(() => {
    setMuted(AudioFX.isMuted());
    const onFsChange = () => setLocalFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = async () => {
    if (parentToggleFullscreen) {
      parentToggleFullscreen();
      return;
    }
    try {
      if (!document.fullscreenElement) {
        const target = document.documentElement || containerRef.current;
        await target?.requestFullscreen?.();
        const orient = (window.screen as Screen & { orientation?: { lock?: (o: string) => Promise<void> } }).orientation;
        await orient?.lock?.('landscape').catch(() => {});
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  useEffect(() => {
    if (homeJerseyRef.current) drawMiniJerseyIcon(homeJerseyRef.current, config.homeTeam, config.homeUseAway);
    if (awayJerseyRef.current) drawMiniJerseyIcon(awayJerseyRef.current, config.awayTeam, config.awayUseAway);
    if (homeCrestRef.current) drawClubCrest(homeCrestRef.current, config.homeTeam);
    if (awayCrestRef.current) drawClubCrest(awayCrestRef.current, config.awayTeam);
  }, [config]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    finishedRef.current = false;
    skipPreMatchRef.current = false;
    skipReplayRef.current = false;
    pausedRef.current = false;
    setPaused(false);
    setIsReplay(false);

    const turfPattern = createTurfPattern(ctx);
    const diff = DIFFICULTIES[config.difficulty] || DIFFICULTIES.amador;
    const matchDuration = config.matchDurationSec || 90;
    const isTraining = config.mode === 'training';
    const isTwoPlayer = config.mode === 'two_player';
    const isOnlineHost = config.mode === 'online_host';
    const isOnlineGuest = config.mode === 'online_guest';
    const isOnline = isOnlineHost || isOnlineGuest;
    const isCareer = config.mode === 'career_player' || config.mode === 'career_manager';
    const isHighlights =
      !isTraining &&
      !isOnline &&
      !isTwoPlayer &&
      (config.matchFormat ?? getGameSettings().matchFormat) === 'highlights';
    const skipPreMatchScreen = isTraining || isOnline || isCareer || isHighlights;
    setIsPreMatch(!skipPreMatchScreen);
    simSpeedRef.current = 1;
    simFastForwardRef.current = false;
    simHalftimeResumeRef.current = false;
    setSimUi({
      active: isHighlights,
      minute: 0,
      halftimePaused: false,
      speed: 1,
      fastSim: false,
      homeMomentum: Math.max(35, Math.min(68, 50 + Math.round((config.homeTeam.ovr - config.awayTeam.ovr) * 0.8))),
      events: isHighlights
        ? [
            {
              id: 1,
              minute: 0,
              icon: '⏱️',
              text: `Pontapé inicial! ${config.homeTeam.name} vs ${config.awayTeam.name}`,
              side: 'neutral'
            }
          ]
        : [],
      highlightBanner: null
    });
    const hasHumanAway = isTwoPlayer || isOnlineHost;
    const lockedIdx = config.lockedPlayerSlot;

    const announce = (txt: string, priority = false) => {
      setCommentary(txt);
      Narrator.speak(txt, priority);
    };
    const pickPhrase = (options: string[]) => options[Math.floor(Math.random() * options.length)];

    const getMentalityOffset = (m: MentalityId) => (m === 'pressao_alta' ? 48 : m === 'retranca' ? -45 : 0);

    const activeSquadSize: SquadFormat = config.squadSize === 6 && !isTraining ? 6 : 5;

    const buildTeam = (team: TeamSpec, side: 'home' | 'away', useAway: boolean): PlayerEntity[] => {
      const dir = side === 'home' ? 1 : -1;
      const coordsTable = activeSquadSize === 6 ? FORMATION_COORDS_6V6 : FORMATION_COORDS;
      const coords =
        side === 'home'
          ? coordsTable[formationRef.current] || coordsTable['4-3-3']
          : coordsTable['4-3-3'];
      const tacOff = side === 'home' ? getMentalityOffset(mentalityRef.current) : 0;

      const safePlayers = buildMatchStarters(team, activeSquadSize);
      const list = safePlayers.map((p, idx) => {
        const spec = side === 'home' && idx === lockedIdx && config.customPlayer ? config.customPlayer : p;
        const form = coords[idx] || coords[coords.length - 1];
        const ovrBoost = Math.max(-4, (spec.ovr - 75) * 0.22);
        const paceBoost = spec.pace ? Math.max(-4, (spec.pace - 75) * 0.24) : 0;
        const baseSpeed = Math.max(
          134,
          (spec.role === 'ATA' ? 152 : spec.role === 'MEI' ? 147 : spec.role === 'ZAG' ? 142 : 132) +
            ovrBoost +
            paceBoost
        );
        const hx = Math.max(-460, Math.min(460, form.x * dir + (idx > 0 ? tacOff : 0)));
        const hy = form.y * dir;

        return {
          id: `${side}_${idx}`,
          side,
          team,
          useAway,
          data: spec,
          slot: form.key,
          slotIdx: idx,
          x: hx,
          y: hy,
          homeX: hx,
          homeY: hy,
          vx: 0,
          vy: 0,
          dirX: dir,
          dirY: 0,
          animTime: idx * 0.7,
          frame: 0,
          action: 'idle' as const,
          actionTimer: 0,
          tackleCooldown: 0,
          stunTimer: 0,
          diveDir: 1,
          speed: baseSpeed,
          stamina: 100,
          aiPassCooldown: 0,
          yellowCards: 0,
          ejected: false,
          shieldTimer: 0,
          feintCooldown: 0,
          offsideFlagged: false
        };
      });

      if (isTraining) {
        if (side === 'away') return [];
        const starIdx = Math.min(4, list.length - 1);
        const solo = list[starIdx] || list[0];
        if (!solo) return [];
        return [
          {
            ...solo,
            slot: 'ATA',
            slotIdx: starIdx,
            x: -24,
            y: 0,
            homeX: -24,
            homeY: 0,
            dirX: 1,
            dirY: 0
          }
        ];
      }

      return list;
    };

    const g = {
      state: (isHighlights ? 'SIMULATING' : skipPreMatchScreen ? 'PLAYING' : 'PRE_MATCH') as
        | 'PRE_MATCH'
        | 'SIMULATING'
        | 'PLAYING'
        | 'SET_PIECE'
        | 'GOAL_CELEBRATION'
        | 'REPLAY'
        | 'RESTART_FREEZE'
        | 'ENDED',
      preMatchTimer: skipPreMatchScreen ? 0 : 2.9,
      homeScore: 0,
      awayScore: 0,
      homeShots: 0,
      awayShots: 0,
      homePossTime: 0,
      awayPossTime: 0,
      userGoals: 0,
      userAssists: 0,
      userPasses: 0,
      userTackles: 0,
      elapsed: 0,
      stateTimer: 0,
      hitstop: 0,
      slowMoTimer: 0,
      slowMoScale: 1,
      shakeTime: 0,
      shakeMag: 0,
      netRippleLeft: 0,
      netRippleRight: 0,
      lastGoalTeam: 'home' as 'home' | 'away',
      lastScorer: null as PlayerEntity | null,
      celebrateVariant: 'siuuu' as CelebrateVariant,
      celebrationLabel: '',
      bannerText: isTraining
        ? 'ARENA DE TREINO'
        : config.isFinal
        ? 'GRANDE FINAL!'
        : isOnline
        ? 'PARTIDA ONLINE'
        : isCareer
        ? 'BOLA ROLANDO!'
        : 'TRANSMISSÃO AO VIVO',
      bannerSub: isTraining
        ? 'Treine chutes, passes, cruzamentos e drible'
        : config.isFinal
        ? `${config.competitionLabel || 'Decisão'} · ${config.homeTeam.abbr} vs ${config.awayTeam.abbr}`
        : isOnline
        ? `${config.homeTeam.abbr} vs ${config.awayTeam.abbr} · Ao Vivo`
        : `${config.homeTeam.name} vs ${config.awayTeam.name} · ${diff.label}`,
      bannerTimer: skipPreMatchScreen ? (config.isFinal ? 2.3 : 1.8) : 0,
      cardBanner: null as { color: 'yellow' | 'red'; playerName: string; abbr: string; timer: number } | null,
      camX: 0,
      camY: 0,
      crowdExcite: config.isFinal && !isTraining ? 0.85 : 0,
      photoFlash: 0,
      lateDramaDone: false,
      nextChantAt: config.isFinal ? 9 : 16,
      ref: { x: 0, y: -70, dirX: 1, animTime: 0, frame: 0 },
      ball: {
        x: 0,
        y: 0,
        z: 12,
        vx: 0,
        vy: 0,
        vz: 0,
        spin: 0,
        curve: 0,
        owner: null as PlayerEntity | null,
        lastTouchTeam: null as 'home' | 'away' | null,
        lastTouchPlayer: null as PlayerEntity | null,
        prevTouchPlayer: null as PlayerEntity | null,
        pickupCooldown: 0.2
      },
      setPiece: {
        kind: 'free_kick' as 'free_kick' | 'penalty' | 'corner' | 'throw_in',
        side: 'home' as 'home' | 'away',
        taker: null as PlayerEntity | null,
        gk: null as PlayerEntity | null,
        aimY: 0,
        curve: 0,
        gkChoice: 0,
        aiTimer: 1.0
      },
      players: [
        ...buildTeam(config.homeTeam, 'home', config.homeUseAway),
        ...buildTeam(config.awayTeam, 'away', config.awayUseAway)
      ],
      particles: [] as Particle[],
      skidMarks: [] as SkidMark[],
      rainDrops: Array.from({ length: 120 }, () => ({
        x: Math.random() * CANVAS_W,
        y: Math.random() * CANVAS_H,
        speed: 480 + Math.random() * 220
      })),
      activeHome: null as PlayerEntity | null,
      activeAway: null as PlayerEntity | null,
      passTarget: null as PlayerEntity | null,
      halftimeDone: false,
      p1Charging: false,
      p1Power: 0,
      p1Buffer: null as { kind: 'short' | 'through' | 'cross' | 'shot'; aimX: number; aimY: number; ttl: number } | null,
      p2Charging: false,
      p2Power: 0,
      training: {
        points: 0,
        streak: 0,
        attempts: 0,
        goals: 0,
        penHistory: [] as ('goal' | 'miss')[],
        waitingReset: false,
        resetTimer: 0,
        crossTimer: 0,
        crossPending: false,
        flankSign: 1,
        shotLive: false,
        shotIdleTimer: 0,
        targetHits: [false, false] as [boolean, boolean],
        volleyScored: false
      },
      replayBuffer: [] as ReplayFrame[],
      replayFrames: [] as ReplayFrame[],
      replayIdx: 0,
      replayAcc: 0,
      sim: {
        minute: 0,
        halftimeDone: false,
        nextAmbientAt: 5 + Math.random() * 6,
        eventSeq: 2,
        events: (isHighlights
          ? [
              {
                id: 1,
                minute: 0,
                icon: '⏱️',
                text: `Pontapé inicial! ${config.homeTeam.name} vs ${config.awayTeam.name}`,
                side: 'neutral' as const
              }
            ]
          : []) as SimEventItem[],
        schedule: [] as { minute: number; kind: HighlightKind; triggered: boolean }[],
        momentum: Math.max(35, Math.min(68, 50 + Math.round((config.homeTeam.ovr - config.awayTeam.ovr) * 0.8))),
        bannerTitle: '',
        bannerSub: '',
        bannerIsDefense: false,
        bannerTtl: 0
      },
      highlightActive: null as {
        kind: HighlightKind;
        timer: number;
        maxTimer: number;
        loseBallTimer: number;
        gkHoldTimer: number;
        isDefense: boolean;
        resolved: boolean;
      } | null,
      pointerSwipe: {
        active: false,
        pointerId: -1,
        startX: 0,
        startY: 0,
        curX: 0,
        curY: 0,
        midX: 0,
        midY: 0,
        maxDist: 0,
        hasBallAtStart: false,
        steerSx: 0,
        steerSy: 0
      }
    };

    const pushSimEvent = (minute: number, icon: string, text: string, side: 'home' | 'away' | 'neutral' = 'neutral') => {
      g.sim.events = [
        { id: g.sim.eventSeq++, minute: Math.max(0, Math.min(90, Math.round(minute))), icon, text, side },
        ...g.sim.events
      ].slice(0, 18);
    };

    if (isHighlights) {
      const ovrEdge = Math.max(-10, Math.min(10, config.homeTeam.ovr - config.awayTeam.ovr));
      const tacticAttackBoost = mentalityRef.current === 'pressao_alta' ? 0.08 : mentalityRef.current === 'retranca' ? -0.07 : 0;
      const diffPenalty = config.difficulty === 'lenda' ? -0.1 : config.difficulty === 'profissional' ? -0.05 : 0.04;
      const homeAttackChance = Math.max(0.42, Math.min(0.76, 0.58 + ovrEdge * 0.012 + tacticAttackBoost + diffPenalty));
      const pickAtkKind = (allowPen: boolean): HighlightKind => {
        const r = Math.random();
        if (allowPen && r < 0.11) return 'penalty';
        if (r < 0.34) return 'attack_build';
        if (r < 0.56) return 'counter_attack';
        if (r < 0.74) return 'wing_cross';
        if (r < 0.88) return 'free_kick';
        return 'corner';
      };
      const firstHalfSlots = [
        Math.round(7 + Math.random() * 6),
        Math.round(20 + Math.random() * 7),
        Math.round(34 + Math.random() * 8)
      ];
      const secondHalfSlots = [
        Math.round(50 + Math.random() * 7),
        Math.round(64 + Math.random() * 8),
        Math.round(78 + Math.random() * 9)
      ];
      const allSlots = [...firstHalfSlots, ...secondHalfSlots];
      let penaltyUsed = false;
      g.sim.schedule = allSlots.map((min) => {
        const isAtk = Math.random() < homeAttackChance;
        const kind: HighlightKind = isAtk ? pickAtkKind(!penaltyUsed) : 'defend_danger';
        if (kind === 'penalty') penaltyUsed = true;
        return { minute: min, kind, triggered: false };
      });
    }

    const applyFormationAndMentality = () => {
      const coordsTable = activeSquadSize === 6 ? FORMATION_COORDS_6V6 : FORMATION_COORDS;
      const coords = coordsTable[formationRef.current] || coordsTable['4-3-3'];
      const tacOff = getMentalityOffset(mentalityRef.current);
      for (const pl of g.players) {
        if (pl.side !== 'home' || pl.ejected) continue;
        const form = coords[pl.slotIdx] || coords[coords.length - 1];
        pl.homeX = Math.max(-460, Math.min(460, form.x + (pl.slotIdx > 0 ? tacOff : 0)));
        pl.homeY = form.y;
      }
    };

    const resetPositions = (kickoffSide: 'home' | 'away') => {
      g.ball.x = 0;
      g.ball.y = 0;
      g.ball.z = 12;
      g.ball.vx = 0;
      g.ball.vy = 0;
      g.ball.vz = 0;
      g.ball.curve = 0;
      g.ball.owner = null;
      g.ball.pickupCooldown = 0.2;
      g.p1Charging = false;
      g.p1Power = 0;
      g.p2Charging = false;
      g.p2Power = 0;
      g.ref.x = 0;
      g.ref.y = -75;

      for (const pl of g.players) {
        if (pl.ejected) continue;
        pl.x = pl.homeX;
        pl.y = pl.homeY;
        pl.vx = 0;
        pl.vy = 0;
        pl.dirX = pl.side === 'home' ? 1 : -1;
        pl.dirY = 0;
        pl.action = 'idle';
        pl.actionTimer = 0;
        pl.stunTimer = 0;
        pl.tackleCooldown = 0;
        pl.offsideFlagged = false;
      }

      const homeFocus =
        lockedIdx !== undefined
          ? g.players.find((p) => !p.ejected && p.side === 'home' && p.slotIdx === lockedIdx)
          : g.players.find((p) => !p.ejected && p.side === 'home' && p.slot === 'ATA') ||
            g.players.find((p) => !p.ejected && p.side === 'home' && p.slot !== 'GOL');
      if (homeFocus) {
        if (kickoffSide === 'home' || isTraining) {
          homeFocus.x = isTraining ? -24 : -18;
          homeFocus.y = 0;
          homeFocus.dirX = 1;
          homeFocus.dirY = 0;
        }
        g.activeHome = homeFocus;
      }
      if (isTraining) {
        g.ball.x = 0;
        g.ball.y = 0;
        g.ball.z = 0;
        if (homeFocus) {
          g.ball.owner = homeFocus;
          g.ball.x = homeFocus.x + 10;
          g.ball.y = homeFocus.y;
        }
      }
      const awayStriker =
        g.players.find((p) => !p.ejected && p.side === 'away' && p.slot === 'ATA') ||
        g.players.find((p) => !p.ejected && p.side === 'away' && p.slot !== 'GOL');
      if (awayStriker) {
        if (kickoffSide === 'away' && !isTraining) {
          awayStriker.x = 18;
          awayStriker.y = 0;
        }
        g.activeAway = awayStriker;
      }
    };

    const setupSetPiece = (kind: 'free_kick' | 'penalty' | 'corner' | 'throw_in', side: 'home' | 'away', x: number, y: number) => {
      const attackDir = side === 'home' ? 1 : -1;
      const defSide = side === 'home' ? 'away' : 'home';
      const teamLabel = side === 'home' ? config.homeTeam.name : config.awayTeam.name;
      const teamAbbr = side === 'home' ? config.homeTeam.abbr : config.awayTeam.abbr;
      const taker =
        (side === 'home' && lockedIdx !== undefined && g.activeHome && !g.activeHome.ejected && kind === 'penalty'
          ? g.activeHome
          : null) ||
        g.players.find((p) => !p.ejected && p.side === side && p.slot === 'MEI1') ||
        g.players.find((p) => !p.ejected && p.side === side && p.slot !== 'GOL') ||
        g.players.find((p) => !p.ejected && p.side === side)!;
      const defGK = g.players.find((p) => !p.ejected && p.side === defSide && p.slot === 'GOL') || null;

      g.ball.owner = null;
      g.ball.vx = 0;
      g.ball.vy = 0;
      g.ball.vz = 0;
      g.ball.z = 0;
      g.ball.curve = 0;
      let initAimY = 0;

      if (kind === 'penalty') {
        const spotX = (PITCH.halfW - 82) * attackDir;
        g.ball.x = spotX;
        g.ball.y = 0;
        taker.x = spotX - attackDir * 24;
        taker.y = 0;
        taker.dirX = attackDir;
        taker.dirY = 0;
        if (defGK) {
          defGK.x = (PITCH.halfW - 10) * attackDir;
          defGK.y = 0;
          defGK.dirX = -attackDir;
        }
        let idx = 0;
        for (const pl of g.players) {
          if (pl.ejected || pl === taker || pl === defGK) continue;
          pl.x = spotX - attackDir * (95 + (idx % 3) * 24);
          pl.y = -110 + idx * 32;
          pl.dirX = attackDir;
          pl.action = 'idle';
          idx++;
        }
        g.bannerText = 'PÊNALTI!';
        g.bannerSub = `${teamLabel} na marca da cal`;
      } else if (kind === 'corner') {
        g.ball.x = x;
        g.ball.y = y;
        taker.x = x - attackDir * 8;
        taker.y = y;
        taker.dirX = attackDir;
        taker.dirY = y > 0 ? -0.35 : 0.35;
        initAimY = y > 0 ? -0.2 : 0.2;
        if (defGK) {
          defGK.x = (PITCH.halfW - 12) * attackDir;
          defGK.y = 0;
          defGK.dirX = -attackDir;
        }
        const atkTeammates = g.players.filter((p) => !p.ejected && p.side === side && p !== taker && p.slot !== 'GOL');
        const atkSpots = [
          { x: (PITCH.halfW - 76) * attackDir, y: y > 0 ? -24 : 24 },
          { x: (PITCH.halfW - 114) * attackDir, y: y > 0 ? 44 : -44 }
        ];
        atkTeammates.forEach((tm, idx) => {
          if (idx < 2) {
            const sp = atkSpots[idx];
            tm.x = sp.x;
            tm.y = sp.y;
          } else {
            // Keep remaining teammates back at midfield so only 3 players are in the attack
            tm.x = -40 * attackDir;
            tm.y = (idx % 2 === 0 ? -75 : 75);
          }
          tm.dirX = attackDir;
          tm.action = 'idle';
        });
        const defPlayers = g.players.filter((p) => !p.ejected && p.side === defSide && p.slot !== 'GOL');
        defPlayers.forEach((dp, idx) => {
          if (idx < 3) {
            dp.x = (PITCH.halfW - 64 - (idx % 2) * 28) * attackDir;
            dp.y = (idx - 1) * 34;
          } else {
            dp.x = 30 * attackDir;
            dp.y = (idx % 2 === 0 ? -65 : 65);
          }
          dp.dirX = -attackDir;
          dp.action = 'idle';
        });
        g.bannerText = 'ESCANTEIO!';
        g.bannerSub =
          side === 'home' || hasHumanAway
            ? `${teamAbbr} · A/D Mira · W/S Efeito · L/Espaço Cruza · J Passe`
            : `${teamLabel} na bola parada`;
      } else if (kind === 'throw_in') {
        const edgeSign = y >= 0 ? 1 : -1;
        g.ball.x = x;
        g.ball.y = edgeSign * (PITCH.halfH - 2);
        taker.x = x;
        taker.y = edgeSign * (PITCH.halfH + 4);
        taker.dirX = attackDir;
        taker.dirY = -edgeSign;
        const teammates = g.players
          .filter((p) => !p.ejected && p.side === side && p !== taker && p.slot !== 'GOL')
          .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
        if (teammates[0]) {
          teammates[0].x = Math.max(-PITCH.halfW + 45, Math.min(PITCH.halfW - 45, x + attackDir * 58));
          teammates[0].y = edgeSign * (PITCH.halfH - 66);
          teammates[0].dirX = attackDir;
          teammates[0].action = 'idle';
        }
        g.bannerText = 'LATERAL';
        g.bannerSub =
          side === 'home' || hasHumanAway
            ? `${teamAbbr} · Mire e aperte J Passe ou L/Espaço Lançamento`
            : `Cobrança lateral para ${teamAbbr}`;
      } else {
        g.ball.x = x;
        g.ball.y = y;
        taker.x = x - attackDir * 14;
        taker.y = y;
        taker.dirX = attackDir;
        taker.dirY = 0;
        const goalX = PITCH.halfW * attackDir;
        const gx = goalX - x;
        const gy = 0 - y;
        const gDist = Math.hypot(gx, gy) || 1;
        const wx = x + (gx / gDist) * Math.min(92, gDist * 0.45);
        const wy = y + (gy / gDist) * Math.min(92, gDist * 0.45);
        const wallPlayers = g.players.filter((p) => !p.ejected && p.side === defSide && p.slot !== 'GOL').slice(0, 3);
        wallPlayers.forEach((wp, wi) => {
          wp.x = wx;
          wp.y = wy + (wi - 1) * 16;
          wp.dirX = -attackDir;
          wp.action = 'idle';
        });
        g.bannerText = 'COBRANÇA DE FALTA';
        g.bannerSub = `${teamAbbr} · A/D Mira · W/S Curva · Deslize/Espaço Chuta · J Passe`;
      }

      g.bannerTimer = 1.65;
      g.setPiece = {
        kind,
        side,
        taker,
        gk: defGK,
        aimY: initAimY,
        curve: 0,
        gkChoice: 0,
        aiTimer: kind === 'corner' ? 0.85 : kind === 'throw_in' ? 0.72 : 1.15
      };
      if (side === 'home' && lockedIdx === undefined) g.activeHome = taker;
      if (side === 'away' && hasHumanAway) g.activeAway = taker;
      g.p1Charging = false;
      g.p1Power = 0;
      g.p2Charging = false;
      g.p2Power = 0;
      g.state = 'SET_PIECE';
      if (kind === 'penalty' || kind === 'free_kick') {
        AudioFX.playWhistle('foul');
      } else {
        AudioFX.playWhistle('kickoff');
      }
      if (kind === 'penalty') {
        announce(pickPhrase([`PÊNALTI MARCADO para o ${teamLabel}!`, `Penalidade máxima! Vai para a marca da cal o ${teamLabel}!`]), true);
      } else if (kind === 'corner') {
        announce(pickPhrase([`Escanteio para o ${teamLabel}! Bola na área!`, `Tiro de canto a favor do ${teamLabel}.`]));
      } else if (kind === 'throw_in') {
        announce(`Lateral para o ${teamLabel}.`);
      } else {
        announce(pickPhrase([`Falta marcada! Vai cobrar o ${teamLabel}.`, `Falta perigosa para o ${teamLabel}!`]), true);
      }
    };

    const setupTrainingDrill = (mode: 'free' | 'free_kicks' | 'penalties' | 'finishing_cross') => {
      g.training.waitingReset = false;
      g.training.resetTimer = 0;
      g.training.shotLive = false;
      g.training.shotIdleTimer = 0;
      g.training.crossPending = false;
      g.training.targetHits = [false, false];
      g.training.volleyScored = false;

      if (mode === 'free') {
        resetPositions('home');
        g.state = 'PLAYING';
        g.bannerText = 'ARENA DE TREINO SOLO';
        g.bannerSub = 'Só você em campo! Conduza, levante a bola (L) e chute livremente (Espaço/K)';
        g.bannerTimer = 1.6;
        return;
      }

      if (mode === 'penalties') {
        if (g.training.penHistory.length >= 5) {
          g.training.penHistory = [];
        }
        setupSetPiece('penalty', 'home', PITCH.halfW - 82, 0);
        g.bannerText = `PÊNALTI ${g.training.penHistory.length + 1}/5`;
        g.bannerSub = 'A/D ou Deslize p/ cima p/ bater no canto!';
        g.bannerTimer = 1.4;
        return;
      }

      if (mode === 'free_kicks') {
        const fx = 245 + Math.random() * 80;
        const fy = (Math.random() - 0.5) * 145;
        setupSetPiece('free_kick', 'home', fx, fy);
        g.bannerText = 'TREINO DE FALTAS';
        g.bannerSub = 'Deslize com curva ou use A/D + Espaço para acertar o ângulo (+250 pts)';
        g.bannerTimer = 1.5;
        return;
      }

      // finishing_cross
      resetPositions('home');
      const striker =
        g.players.find((p) => !p.ejected && p.side === 'home' && p.slot === 'ATA') ||
        g.activeHome ||
        g.players.find((p) => !p.ejected && p.side === 'home' && p.slot !== 'GOL') ||
        null;
      const winger =
        g.players.find((p) => !p.ejected && p.side === 'home' && p.slot === 'MEI1' && p !== striker) ||
        g.players.find((p) => !p.ejected && p.side === 'home' && p.slot !== 'GOL' && p !== striker) ||
        null;
      const awayGK = g.players.find((p) => !p.ejected && p.side === 'away' && p.slot === 'GOL');
      const awayCB = g.players.find((p) => !p.ejected && p.side === 'away' && p.slot !== 'GOL');
      g.training.flankSign = g.training.flankSign * -1;

      for (const pl of g.players) {
        if (pl.side === 'home' && pl !== striker && pl !== winger && pl.slot !== 'GOL') {
          pl.x = -160;
          pl.y = pl.homeY;
        }
      }
      if (striker) {
        striker.x = 325;
        striker.y = -g.training.flankSign * 22;
        striker.dirX = 1;
        g.activeHome = striker;
      }
      if (winger) {
        winger.x = 405;
        winger.y = g.training.flankSign * 195;
        winger.dirX = -1;
        g.ball.owner = winger;
        g.ball.x = winger.x;
        g.ball.y = winger.y;
      }
      if (awayGK) {
        awayGK.x = PITCH.halfW - 14;
        awayGK.y = 0;
        awayGK.dirX = -1;
      }
      if (awayCB) {
        awayCB.x = 395;
        awayCB.y = g.training.flankSign * 45;
      }
      g.training.crossPending = Boolean(winger);
      g.training.crossTimer = 0.65;
      g.state = 'PLAYING';
      g.bannerText = 'CRUZAMENTO & VOLEIO';
      g.bannerSub = 'Posicione-se na área e aperte Espaço/K com a bola no ar!';
      g.bannerTimer = 1.4;
    };

    const spawnDust = (x: number, y: number, count: number, color: string) => {
      for (let i = 0; i < count; i++) {
        g.particles.push({
          x: x + (Math.random() - 0.5) * 12,
          y: y + (Math.random() - 0.5) * 8,
          z: 1 + Math.random() * 4,
          vx: (Math.random() - 0.5) * 52,
          vy: (Math.random() - 0.5) * 34,
          vz: 18 + Math.random() * 34,
          life: 0.25 + Math.random() * 0.22,
          maxLife: 0.48,
          color,
          size: 3.4
        });
      }
    };

    const spawnConfetti = (gx: number, gy: number, team: TeamSpec) => {
      const colors = [team.kit.c1, team.kit.c2, '#facc15', '#22d3ee', '#ec4899', '#4ade80', '#f97316', '#ffffff'];
      for (let i = 0; i < 64; i++) {
        g.particles.push({
          x: gx + (Math.random() - 0.5) * 48,
          y: gy + (Math.random() - 0.5) * 96,
          z: 8 + Math.random() * 28,
          vx: (Math.random() - 0.5) * 155,
          vy: (Math.random() - 0.5) * 100,
          vz: 75 + Math.random() * 100,
          life: 1.0 + Math.random() * 0.9,
          maxLife: 1.9,
          color: colors[i % colors.length],
          size: 4.8
        });
      }
    };

    if (isTraining) {
      setupTrainingDrill(trainingModeRef.current);
      AudioFX.playWhistle('kickoff');
      announce('Arena de Treino pronta! Só você e a bola em campo!', true);
    } else {
      resetPositions('home');
      if (isOnline || isCareer) AudioFX.playWhistle('kickoff');
      if (config.isFinal && !isHighlights) {
        AudioFX.playFinalFanfare();
        spawnConfetti(0, 0, config.homeTeam);
        spawnConfetti(0, 0, config.awayTeam);
        announce(
          pickPhrase([
            `Dia de DECISÃO! Grande Final entre ${config.homeTeam.name} e ${config.awayTeam.name}!`,
            `Troféu em disputa! Tudo pronto para ${config.homeTeam.name} x ${config.awayTeam.name}!`
          ]),
          true
        );
      } else {
        announce(
          pickPhrase([
            `Transmissão ao vivo! ${config.homeTeam.name} enfrenta ${config.awayTeam.name}.`,
            `Tudo pronto no estádio para ${config.homeTeam.name} e ${config.awayTeam.name}!`
          ]),
          true
        );
      }
    }

    const keysHeld = new Set<string>();
    const keysJust = new Set<string>();
    let p1ShootReleased = false;
    let p2ShootReleased = false;

    const remoteGuestInput: OnlineGuestInput = {
      ix: 0,
      iy: 0,
      sprint: false,
      passJust: false,
      throughJust: false,
      crossJust: false,
      shootHeld: false,
      shootJust: false,
      shootReleased: false,
      switchJust: false
    };

    const unsubGuestInput =
      isOnlineHost && config.onlineBridge?.onGuestInput
        ? config.onlineBridge.onGuestInput((inp) => {
            remoteGuestInput.ix = inp.ix;
            remoteGuestInput.iy = inp.iy;
            remoteGuestInput.sprint = inp.sprint;
            remoteGuestInput.shootHeld = inp.shootHeld;
            if (inp.passJust) remoteGuestInput.passJust = true;
            if (inp.throughJust) remoteGuestInput.throughJust = true;
            if (inp.crossJust) remoteGuestInput.crossJust = true;
            if (inp.shootJust) remoteGuestInput.shootJust = true;
            if (inp.shootReleased) remoteGuestInput.shootReleased = true;
            if (inp.switchJust) remoteGuestInput.switchJust = true;
          })
        : () => {};

    const unsubRemoteState =
      isOnlineGuest && config.onlineBridge?.onRemoteState
        ? config.onlineBridge.onRemoteState((st: OnlineSyncedState) => {
            g.state = (st.state as typeof g.state) || 'PLAYING';
            g.elapsed = st.elapsed;
            g.homeScore = st.homeScore;
            g.awayScore = st.awayScore;
            g.camX = st.camX;
            g.camY = st.camY;
            if (st.bannerText && st.bannerText !== g.bannerText && st.bannerText.includes('GOOOOL')) {
              AudioFX.playGoalCelebration();
            }
            g.bannerText = st.bannerText;
            g.bannerSub = st.bannerSub;
            g.bannerTimer = st.bannerTimer;
            g.p1Power = st.p1Power;
            g.p2Power = st.p2Power;
            g.ball.x = st.ball.x;
            g.ball.y = st.ball.y;
            g.ball.z = st.ball.z;
            g.ball.spin = st.ball.spin;
            g.ball.owner = st.ball.ownerId ? g.players.find((p) => p.id === st.ball.ownerId) || null : null;
            g.ref.x = st.ref.x;
            g.ref.y = st.ref.y;
            g.ref.dirX = st.ref.dirX;
            g.ref.frame = st.ref.frame;
            g.ref.animTime = st.ref.animTime;
            if (st.activeHomeId) g.activeHome = g.players.find((p) => p.id === st.activeHomeId) || g.activeHome;
            if (st.activeAwayId) g.activeAway = g.players.find((p) => p.id === st.activeAwayId) || g.activeAway;
            for (const sp of st.players) {
              const target = g.players.find((p) => p.id === sp.id);
              if (!target) continue;
              target.x = sp.x;
              target.y = sp.y;
              target.dirX = sp.dirX;
              target.frame = sp.frame;
              target.animTime = sp.animTime;
              target.action = sp.action;
              target.diveDir = sp.diveDir;
              target.ejected = sp.ejected;
              target.stamina = sp.stamina;
              target.celebrateVariant = sp.celebrateVariant;
            }
            if (st.state === 'ENDED') {
              if (typeof st.homeShots === 'number') g.homeShots = st.homeShots;
              if (typeof st.awayShots === 'number') g.awayShots = st.awayShots;
              if (typeof st.homePossPct === 'number') {
                g.homePossTime = st.homePossPct;
                g.awayPossTime = Math.max(0, 100 - st.homePossPct);
              }
              finishGameNow();
            }
          })
        : () => {};

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) e.preventDefault();
      if (g.state === 'PRE_MATCH' && (e.code === 'Space' || e.code === 'KeyK' || e.code === 'Enter')) {
        skipPreMatchRef.current = true;
        return;
      }
      if (g.state === 'REPLAY' && (e.code === 'Space' || e.code === 'KeyJ' || e.code === 'KeyK' || e.code === 'Enter')) {
        skipReplayRef.current = true;
        return;
      }
      if (e.code === 'Escape' || e.code === 'KeyP') {
        setPaused((v) => !v);
        return;
      }
      if (e.code === 'KeyR' && isTraining) {
        resetTrainingRef.current = true;
        return;
      }
      if (e.code === 'KeyM' && !isTwoPlayer) {
        setMuted(AudioFX.setMuted(!AudioFX.isMuted()));
        return;
      }
      if (!keysHeld.has(e.code)) keysJust.add(e.code);
      keysHeld.add(e.code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'KeyK' || e.code === 'KeyZ') p1ShootReleased = true;
      if (e.code === 'KeyM' || e.code === 'Numpad2' || e.code === 'Enter') p2ShootReleased = true;
      keysHeld.delete(e.code);
    };

    const onBlur = () => {
      keysHeld.clear();
      keysJust.clear();
      g.p1Charging = false;
      g.p1Power = 0;
      g.p2Charging = false;
      g.p2Power = 0;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const toCanvasCoords = (clientX: number, clientY: number) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return { x: CANVAS_W * 0.5, y: CANVAS_H * 0.5 };
      return {
        x: ((clientX - rect.left) / rect.width) * CANVAS_W,
        y: ((clientY - rect.top) / rect.height) * CANVAS_H
      };
    };

    // 2.5D Forward-Goal Perspective Projection (640x360 crisp internal resolution):
    // +X (opponent goal) projects UPWARD toward the top of the screen; +Y projects LEFT/RIGHT.
    const worldToScreen = (wx: number, wy: number, wz = 0, camOverride?: { x: number; y: number }) => {
      const cx = camOverride ? camOverride.x : g.camX;
      const cy = camOverride ? camOverride.y : g.camY;
      const dx = wx - cx;
      const dy = wy - cy;
      const zMode = cameraZoomRef.current;
      const zoomMult = zMode === 'close' ? 1.15 : zMode === 'wide' ? 0.84 : 1.0;
      const persp = Math.max(0.54, Math.min(1.36, 1 - dx * 0.00068));
      return {
        x: Math.round(CANVAS_W * 0.5 + dy * 1.12 * persp * zoomMult),
        y: Math.round(230 - (dx * 0.56 * persp + wz * 1.05 * persp) * zoomMult),
        scale: persp * zoomMult
      };
    };

    const screenToWorld = (sx: number, sy: number) => {
      const zMode = cameraZoomRef.current;
      const zoomMult = zMode === 'close' ? 1.15 : zMode === 'wide' ? 0.84 : 1.0;
      let dx = (230 - sy) / (0.56 * zoomMult);
      for (let iter = 0; iter < 4; iter++) {
        const persp = Math.max(0.54, Math.min(1.36, 1 - dx * 0.00068));
        dx = (230 - sy) / (0.56 * persp * zoomMult);
      }
      const persp = Math.max(0.54, Math.min(1.36, 1 - dx * 0.00068));
      const dy = (sx - CANVAS_W * 0.5) / (1.12 * persp * zoomMult);
      return {
        wx: Math.max(-PITCH.halfW - 24, Math.min(PITCH.halfW + 24, g.camX + dx)),
        wy: Math.max(-PITCH.halfH - 24, Math.min(PITCH.halfH + 24, g.camY + dy))
      };
    };

    const triggerSlowMo = (scale: number, duration: number) => {
      if (isOnline) return;
      g.slowMoScale = Math.min(g.slowMoScale, scale);
      g.slowMoTimer = Math.max(g.slowMoTimer, duration);
    };

    const triggerShake = (mag: number, time: number) => {
      g.shakeMag = Math.max(g.shakeMag, mag);
      g.shakeTime = Math.max(g.shakeTime, time);
    };

    const findPassTarget = (passer: PlayerEntity, aimX: number, aimY: number) => {
      const tms = g.players.filter((p) => !p.ejected && p.side === passer.side && p !== passer);
      let best: PlayerEntity | null = null;
      let bestScore = -9999;
      const ax = aimX === 0 && aimY === 0 ? passer.dirX : aimX;
      const ay = aimX === 0 && aimY === 0 ? passer.dirY : aimY;
      const len = Math.hypot(ax, ay) || 1;
      const nx = ax / len;
      const ny = ay / len;

      for (const tm of tms) {
        const dx = tm.x - passer.x;
        const dy = tm.y - passer.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 15) continue;
        const dot = (dx / dist) * nx + (dy / dist) * ny;
        const score = dot * 2.5 - Math.abs(dist - 155) * 0.0018 - (tm.data.role === 'GOL' ? 0.45 : 0);
        if (score > bestScore) {
          bestScore = score;
          best = tm;
        }
      }
      return best;
    };

    const checkPlayerOffsideAtPass = (passer: PlayerEntity, receiver: PlayerEntity | null) => {
      if (isTraining || !receiver || receiver.slot === 'GOL') return;
      const dir = passer.side === 'home' ? 1 : -1;
      if (receiver.x * dir <= 12 || (receiver.x - passer.x) * dir <= 8) return;
      const oppFieldPlayers = g.players.filter((o) => !o.ejected && o.side !== passer.side && o.slot !== 'GOL');
      if (oppFieldPlayers.length === 0) return;
      let deepestOppX = -dir * 999;
      for (const opp of oppFieldPlayers) {
        if (opp.x * dir > deepestOppX * dir) deepestOppX = opp.x;
      }
      if (receiver.x * dir > deepestOppX * dir + 10) {
        receiver.offsideFlagged = true;
      }
    };

    const performPass = (
      passer: PlayerEntity,
      aimX: number,
      aimY: number,
      kind: 'short' | 'through' | 'cross' = 'short'
    ) => {
      for (const pl of g.players) {
        if (pl.side === passer.side) pl.offsideFlagged = false;
      }
      const target = findPassTarget(passer, aimX, aimY);
      checkPlayerOffsideAtPass(passer, target);

      g.ball.prevTouchPlayer = passer;
      g.ball.lastTouchPlayer = passer;
      g.ball.lastTouchTeam = passer.side;
      g.ball.owner = null;
      g.ball.pickupCooldown = 0.16;
      g.ball.curve = 0;
      passer.action = 'kick';
      passer.actionTimer = 0.2;
      if (passer.side === 'home') g.userPasses++;

      const dir = passer.side === 'home' ? 1 : -1;
      let tx: number;
      let ty: number;

      if (kind === 'cross') {
        if (Math.abs(passer.x - PITCH.halfW * dir) < 220 && Math.abs(passer.y) > 70) {
          tx = (PITCH.halfW - 72) * dir;
          ty = passer.y > 0 ? -38 : 38;
        } else if (target) {
          tx = target.x + dir * 48;
          ty = target.y + target.vy * 0.25;
        } else {
          tx = passer.x + dir * 185;
          ty = passer.y * 0.4;
        }
      } else if (kind === 'through') {
        if (target) {
          const lead = 68;
          tx = Math.max(-PITCH.halfW + 30, Math.min(PITCH.halfW - 30, target.x + dir * lead + target.vx * 0.28));
          ty = Math.max(-PITCH.halfH + 22, Math.min(PITCH.halfH - 22, target.y + target.vy * 0.32));
        } else {
          tx = passer.x + (aimX || dir) * 190;
          ty = passer.y + aimY * 140;
        }
      } else if (target) {
        tx = target.x + target.vx * 0.22;
        ty = target.y + target.vy * 0.22;
      } else {
        tx = passer.x + (aimX || dir) * 140;
        ty = passer.y + aimY * 140;
      }

      const passSkill = passer.data.passing ?? passer.data.ovr;
      const isHumanUser = passer === g.activeHome || (hasHumanAway && passer === g.activeAway);
      const passErrScale = passSkill < 74 ? (74 - passSkill) * (isHumanUser ? 0.75 : 1.75) : 0;
      if (passErrScale > 0 && target) {
        tx += (Math.random() - 0.5) * passErrScale * 1.85;
        ty += (Math.random() - 0.5) * passErrScale * 2.05;
      }

      if (target) {
        if (passer.side === 'home' && target.data.role !== 'GOL' && lockedIdx === undefined) g.activeHome = target;
        if (passer.side === 'away' && target.data.role !== 'GOL' && hasHumanAway) g.activeAway = target;
        if (Math.random() < 0.34) {
          announce(
            kind === 'through'
              ? pickPhrase([
                  `Belo passe em profundidade de ${passer.data.name} buscando ${target.data.name}!`,
                  `Enfiada cirúrgica de ${passer.data.name} para ${target.data.name}!`,
                  `${passer.data.name} acha um buraco na zaga para ${target.data.name}!`
                ])
              : kind === 'cross'
              ? pickPhrase([
                  `Cruzamento na área de ${passer.data.name}!`,
                  `Levantamento perigoso de ${passer.data.name} buscando ${target.data.name}!`,
                  `Bola alçada na cozinha por ${passer.data.name}!`
                ])
              : pickPhrase([
                  `${passer.data.name} toca para ${target.data.name}.`,
                  `Toque rápido de ${passer.data.name} com ${target.data.name}.`,
                  `Trabalha a bola o ${passer.team.abbr}: ${passer.data.name} aciona ${target.data.name}.`
                ])
          );
        }
      }

      if (isTraining && !target) {
        const ax = aimX === 0 && aimY === 0 ? passer.dirX : aimX;
        const ay = aimX === 0 && aimY === 0 ? passer.dirY : aimY;
        const alen = Math.hypot(ax, ay) || 1;
        const ux = ax / alen;
        const uy = ay / alen;
        g.ball.pickupCooldown = 0.22;
        if (kind === 'cross') {
          g.ball.vx = ux * 175;
          g.ball.vy = uy * 175;
          g.ball.vz = 170;
          AudioFX.playPass(true);
        } else if (kind === 'through') {
          g.ball.vx = ux * 295;
          g.ball.vy = uy * 295;
          g.ball.vz = 26;
          AudioFX.playPass(true);
        } else {
          g.ball.vx = ux * 215;
          g.ball.vy = uy * 215;
          g.ball.vz = 14;
          AudioFX.playPass(false);
        }
        spawnDust(g.ball.x, g.ball.y, 4, '#bbf7d0');
        return;
      }

      const dx = tx - g.ball.x;
      const dy = ty - g.ball.y;
      const dist = Math.hypot(dx, dy) || 1;
      const passPaceMult = passSkill < 67 ? 0.93 : 1;
      const spd =
        (kind === 'cross'
          ? Math.min(410, Math.max(265, dist * 1.56))
          : kind === 'through'
          ? Math.min(435, Math.max(285, dist * 1.85))
          : Math.min(395, Math.max(245, dist * 1.82))) * passPaceMult;

      g.ball.vx = (dx / dist) * spd;
      g.ball.vy = (dy / dist) * spd;
      g.ball.vz = kind === 'cross' ? 162 : kind === 'through' ? 28 : 16;
      AudioFX.playPass(kind !== 'short');
      spawnDust(g.ball.x, g.ball.y, 4, '#bbf7d0');
    };

    const performShot = (
      shooter: PlayerEntity,
      power: number,
      aimY: number,
      acroOrVolley: boolean | 'normal' | 'volley' | 'bicycle' | 'diving_header' | 'scorpion' = false,
      curveAmount = 0
    ) => {
      const attackDir =
        isTraining && shooter.dirX < -0.2 && shooter.x < -25 ? -1 : shooter.side === 'home' ? 1 : -1;
      const goalX = PITCH.halfW * attackDir;
      const oppGk = g.players.find((o) => !o.ejected && o.side !== shooter.side && o.slot === 'GOL');

      let acroKind: 'normal' | 'volley' | 'bicycle' | 'diving_header' | 'scorpion' = 'normal';
      if (acroOrVolley === true) {
        if (g.ball.z >= 15) {
          const roll = Math.random();
          acroKind = roll < 0.56 ? 'bicycle' : roll < 0.78 ? 'scorpion' : 'volley';
        } else if (g.ball.z >= 6) {
          acroKind = Math.random() < 0.6 ? 'diving_header' : 'volley';
        } else {
          acroKind = 'volley';
        }
      } else if (acroOrVolley && acroOrVolley !== 'normal') {
        acroKind = acroOrVolley;
      }
      const isAcro = acroKind !== 'normal';

      let targetY: number;
      if (shooter.side === 'away' && !hasHumanAway) {
        const chosenCorner = shooter.y >= 0 ? -1 : 1;
        const cornerSign = Math.random() < 0.72 ? chosenCorner : -chosenCorner;
        const cornerY = cornerSign * (PITCH.goalHalfW - 9);
        const variance = (1 - diff.shotAccuracy) * 44 * (Math.random() - 0.5);
        targetY = Math.max(-PITCH.goalHalfW + 5, Math.min(PITCH.goalHalfW - 5, cornerY + variance));
      } else {
        const openCorner = oppGk ? (oppGk.y >= 0 ? -(PITCH.goalHalfW - 10) : PITCH.goalHalfW - 10) : shooter.y * 0.35;
        const baseY = aimY !== 0 ? aimY * (PITCH.goalHalfW - 7) : openCorner * 0.72 + shooter.y * 0.16;
        targetY = Math.max(-PITCH.goalHalfW + 5, Math.min(PITCH.goalHalfW - 5, baseY + (Math.random() - 0.5) * 7));
      }

      const p = Math.max(0.22, Math.min(1, power));
      const statShoot = shooter.data.shooting ?? shooter.data.ovr;
      const shotBoost = (statShoot - 75) * 1.65;
      const weakScatter =
        statShoot < 74 ? (Math.random() - 0.5) * ((74 - statShoot) * 1.65) : 0;
      targetY = Math.max(-PITCH.goalHalfW - 14, Math.min(PITCH.goalHalfW + 14, targetY + weakScatter));
      const dx = goalX - g.ball.x;
      const dy = targetY - g.ball.y;
      const dist = Math.hypot(dx, dy) || 1;
      const acroSpeedBonus = acroKind === 'bicycle' ? 68 : acroKind === 'scorpion' ? 62 : acroKind === 'diving_header' ? 54 : isAcro ? 48 : 0;
      const spd = Math.max(305, 365 + p * 285 + shotBoost + acroSpeedBonus);
      const finCurve = curveAmount !== 0 ? curveAmount : aimY !== 0 ? -aimY * (isAcro ? 48 : 32) : 0;

      g.ball.prevTouchPlayer = g.ball.lastTouchPlayer;
      g.ball.lastTouchPlayer = shooter;
      g.ball.lastTouchTeam = shooter.side;
      g.ball.owner = null;
      g.ball.pickupCooldown = 0.18;
      g.ball.vx = (dx / dist) * spd;
      g.ball.vy = (dy / dist) * spd;
      g.ball.vz =
        acroKind === 'bicycle'
          ? 74
          : acroKind === 'scorpion'
          ? 68
          : acroKind === 'diving_header'
          ? 48
          : isAcro
          ? 65
          : 44 + p * 105;
      g.ball.curve = finCurve;

      shooter.action = acroKind !== 'normal' ? acroKind : 'kick';
      shooter.actionTimer = isAcro ? (acroKind === 'volley' ? 0.38 : 0.48) : 0.24;
      shooter.dirX = attackDir;

      if (shooter.side === 'home') g.homeShots++;
      else g.awayShots++;

      if (acroKind === 'bicycle') {
        g.bannerText = 'BICICLETA!';
        g.bannerSub = `${shooter.data.name.toUpperCase()} VOOU DE COSTAS!`;
        g.bannerTimer = 0.95;
        triggerSlowMo(0.4, 0.45);
        announce(`BICICLETA MONSTRUOSA DE ${shooter.data.name.toUpperCase()}! QUE LANCE DE CRAQUE!`, true);
      } else if (acroKind === 'diving_header') {
        g.bannerText = 'PEIXINHO!';
        g.bannerSub = `${shooter.data.name.toUpperCase()} MERGULHOU NA BOLA!`;
        g.bannerTimer = 0.95;
        triggerSlowMo(0.42, 0.42);
        announce(`PEIXINHOESPETACULAR DE ${shooter.data.name.toUpperCase()}! DE CABEÇA NO ÂNGULO!`.replace('PEIXINHOESPETACULAR', 'PEIXINHO ESPETACULAR'), true);
      } else if (acroKind === 'scorpion') {
        g.bannerText = 'ESCORPIÃO!';
        g.bannerSub = `${shooter.data.name.toUpperCase()} INVENTOU ESSA!`;
        g.bannerTimer = 0.95;
        triggerSlowMo(0.38, 0.48);
        announce(`CHUTE ESCORPIÃO ABSURDO DE ${shooter.data.name.toUpperCase()}! VIRALIZOU!`, true);
      } else if (acroKind === 'volley') {
        triggerSlowMo(0.55, 0.28);
        announce(
          pickPhrase([
            `VOLEIO ESPETACULAR DE ${shooter.data.name.toUpperCase()}!`,
            `BATEU DE PRIMEIRA ${shooter.data.name.toUpperCase()}! Que categoria!`,
            `ACERTA UM VOLEIO LINDO ${shooter.data.name.toUpperCase()}!`
          ]),
          true
        );
      } else if (p > 0.72) {
        announce(
          pickPhrase([
            `CHUTAÇO NO CANTO DE ${shooter.data.name.toUpperCase()}!`,
            `BOMBA DE ${shooter.data.name.toUpperCase()}! Soltou o pé!`,
            `SOLTOU A PATADA ${shooter.data.name.toUpperCase()}! Olho no gol!`
          ])
        );
      } else {
        announce(
          pickPhrase([
            `Finalizou ${shooter.data.name}!`,
            `Tentativa de ${shooter.data.name} buscando o canto!`,
            `Arrisca o chute ${shooter.data.name}!`
          ])
        );
      }

      g.photoFlash = isAcro ? 0.36 : 0.22;
      AudioFX.playKick(0.45 + p * 0.55);
      spawnDust(g.ball.x, g.ball.y, isAcro ? 14 : p > 0.65 ? 10 : 5, isAcro ? '#fef08a' : '#e2e8f0');
      if (p > 0.6 || isAcro) {
        g.hitstop = isAcro ? 0.045 : 0.035;
        triggerShake(isAcro ? 8 : 5.5 + p * 4.5, isAcro ? 0.28 : 0.2);
        g.crowdExcite = Math.max(g.crowdExcite, isAcro ? 0.95 : 0.75);
      }
    };

    const performTackle = (pl: PlayerEntity) => {
      if (pl.tackleCooldown > 0 || pl.action === 'tackle' || pl.ejected) return;
      const len = Math.hypot(pl.dirX, pl.dirY) || 1;
      pl.dirX /= len;
      pl.dirY /= len;
      pl.action = 'tackle';
      pl.actionTimer = 0.3;
      pl.tackleCooldown = 0.62;
      pl.vx = pl.dirX * 238;
      pl.vy = pl.dirY * 238;
      g.skidMarks.push({
        x1: pl.x,
        y1: pl.y,
        x2: pl.x + pl.dirX * 30,
        y2: pl.y + pl.dirY * 30,
        life: 6.5,
        maxLife: 6.5
      });
      if (g.skidMarks.length > 24) g.skidMarks.shift();
      AudioFX.playTackle();
      spawnDust(pl.x, pl.y, 7, weather === 'rain' ? '#94a3b8' : '#3f6212');
    };

    const switchClosest = (side: 'home' | 'away') => {
      if (side === 'home' && lockedIdx !== undefined) return;
      const current = side === 'home' ? g.activeHome : g.activeAway;
      const cands = g.players.filter((p) => !p.ejected && p.side === side && p.slot !== 'GOL');
      const attackDir = side === 'home' ? 1 : -1;
      let best = current;
      let bestScore = Infinity;
      for (const p of cands) {
        const dist = Math.hypot(p.x - g.ball.x, p.y - g.ball.y);
        // Prefer players positioned goal-side of the ball when defending
        const trailingPenalty = (p.x - g.ball.x) * attackDir > 32 ? 28 : 0;
        const currentPenalty = p === current ? 34 : 0;
        const score = dist + trailingPenalty + currentPenalty;
        if (score < bestScore) {
          bestScore = score;
          best = p;
        }
      }
      if (side === 'home') g.activeHome = best;
      else g.activeAway = best;
    };

    const onCanvasPointerDown = (e: PointerEvent) => {
      if (pausedRef.current) return;
      if (g.state === 'PRE_MATCH') {
        skipPreMatchRef.current = true;
        return;
      }
      if (g.state === 'REPLAY') {
        skipReplayRef.current = true;
        return;
      }
      if (g.state !== 'PLAYING' && g.state !== 'SET_PIECE') return;
      if (isOnlineGuest) return;
      const pt = toCanvasCoords(e.clientX, e.clientY);
      const hasBallAtStart =
        (g.state === 'PLAYING' && g.ball.owner?.side === 'home') ||
        (g.state === 'SET_PIECE' && g.setPiece.side === 'home');
      g.pointerSwipe = {
        active: true,
        pointerId: e.pointerId,
        startX: pt.x,
        startY: pt.y,
        curX: pt.x,
        curY: pt.y,
        midX: pt.x,
        midY: pt.y,
        maxDist: 0,
        hasBallAtStart,
        steerSx: 0,
        steerSy: 0
      };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {
        // ignore synthetic events without active pointer capture
      }
    };

    const onCanvasPointerMove = (e: PointerEvent) => {
      const ps = g.pointerSwipe;
      if (!ps.active || ps.pointerId !== e.pointerId) return;
      const pt = toCanvasCoords(e.clientX, e.clientY);
      ps.curX = pt.x;
      ps.curY = pt.y;
      const dx = pt.x - ps.startX;
      const dy = pt.y - ps.startY;
      const dist = Math.hypot(dx, dy);
      if (dist > ps.maxDist) ps.maxDist = dist;

      // Track midpoint deviation for curved WSC shot swipe
      const chordLen = dist || 1;
      const curMidX = (ps.startX + pt.x) * 0.5;
      const curMidY = (ps.startY + pt.y) * 0.5;
      const prevDev = Math.abs(
        ((ps.midX - ps.startX) * -dy + (ps.midY - ps.startY) * dx) / chordLen
      );
      if (dist > 14) {
        // Sample if current point forms a wider lateral bow or reset smoothly at start
        if (ps.maxDist < 22) {
          ps.midX = curMidX;
          ps.midY = curMidY;
        } else {
          // Exponentially pull midX/midY toward points near the half-way progress
          const progDist = Math.abs(dist - ps.maxDist * 0.52);
          if (progDist < 22 || prevDev < 1) {
            ps.midX = pt.x;
            ps.midY = pt.y;
          }
        }
      }

      if (!ps.hasBallAtStart && dist > 8) {
        const mag = Math.min(1, dist / 38);
        ps.steerSx = (dx / dist) * mag;
        ps.steerSy = (dy / dist) * mag;
      } else {
        ps.steerSx = 0;
        ps.steerSy = 0;
      }
    };

    const onCanvasPointerUp = (e: PointerEvent) => {
      const ps = g.pointerSwipe;
      if (!ps.active || ps.pointerId !== e.pointerId) return;
      const pt = toCanvasCoords(e.clientX, e.clientY);
      ps.curX = pt.x;
      ps.curY = pt.y;
      const dx = pt.x - ps.startX;
      const dy = pt.y - ps.startY;
      const dist = Math.hypot(dx, dy);
      const maxD = Math.max(ps.maxDist, dist);
      const hadBall = ps.hasBallAtStart;
      const midX = ps.midX;

      ps.active = false;
      ps.pointerId = -1;
      ps.steerSx = 0;
      ps.steerSy = 0;

      if (pausedRef.current) return;
      if (g.state === 'SET_PIECE' && g.setPiece.side === 'home' && g.setPiece.taker) {
        const taker = g.setPiece.taker;
        const tapWorld = screenToWorld(pt.x, pt.y);
        const chordMidX = (ps.startX + pt.x) * 0.5;
        const curveBow = midX - chordMidX;
        const aimY = Math.max(-0.98, Math.min(0.98, tapWorld.wy / PITCH.goalHalfW));
        if (g.setPiece.kind === 'corner') {
          g.state = 'PLAYING';
          const tx = PITCH.halfW - 86;
          const ty = Math.max(-68, Math.min(68, tapWorld.wy));
          const cx = tx - g.ball.x;
          const cy = ty - g.ball.y;
          const cdist = Math.hypot(cx, cy) || 1;
          const pwr = Math.max(0.45, Math.min(1, maxD / 115));
          g.ball.prevTouchPlayer = taker;
          g.ball.lastTouchPlayer = taker;
          g.ball.lastTouchTeam = taker.side;
          g.ball.owner = null;
          g.ball.pickupCooldown = 0.2;
          g.ball.vx = (cx / cdist) * (250 + pwr * 85);
          g.ball.vy = (cy / cdist) * (250 + pwr * 85);
          g.ball.vz = 155 + pwr * 45;
          g.ball.curve = -Math.sign(g.ball.y || 1) * 55;
          taker.action = 'kick';
          taker.actionTimer = 0.24;
          const targetBox = g.players
            .filter((p) => !p.ejected && p.side === 'home' && p.slot !== 'GOL' && p !== taker)
            .sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty))[0];
          if (targetBox && lockedIdx === undefined) g.activeHome = targetBox;
          AudioFX.playKick(0.75);
          return;
        }
        if (g.setPiece.kind === 'throw_in') {
          g.state = 'PLAYING';
          performPass(taker, tapWorld.wx - g.ball.x, tapWorld.wy - g.ball.y, maxD > 45 ? 'cross' : 'short');
          return;
        }
        if (dy < -16 && maxD >= 22) {
          g.state = 'PLAYING';
          const pwr = Math.max(0.36, Math.min(1, (maxD - 12) / 115));
          const curveAmt = Math.max(-220, Math.min(220, -curveBow * 4.4));
          const compAim = Math.max(-0.98, Math.min(0.98, aimY + curveBow / 145));
          if (g.setPiece.kind === 'penalty' && g.setPiece.gk) {
            const diveSign = Math.random() < 0.42 ? -1 : Math.random() < 0.72 ? 1 : 0;
            if (diveSign !== 0) {
              g.setPiece.gk.action = 'dive';
              g.setPiece.gk.actionTimer = 0.42;
              g.setPiece.gk.diveDir = diveSign;
            }
          }
          performShot(taker, pwr, compAim, false, g.setPiece.kind === 'free_kick' ? curveAmt : curveAmt * 0.4);
          return;
        }
        if (g.setPiece.kind === 'free_kick' && maxD < 20) {
          g.state = 'PLAYING';
          performPass(taker, tapWorld.wx - g.ball.x, tapWorld.wy - g.ball.y, 'short');
        }
        return;
      }

      if (g.state !== 'PLAYING') return;

      const p1 = g.activeHome;
      const tapWorld = screenToWorld(pt.x, pt.y);

      if (hadBall && p1 && g.ball.owner === p1) {
        if (dy < -20 && maxD >= 24) {
          // WSC Curved Swipe Shot toward Top Goal!
          const pwr = Math.max(0.34, Math.min(1, (maxD - 14) / 115));
          const chordMidX = (ps.startX + pt.x) * 0.5;
          const curveBow = midX - chordMidX;
          const baseAimY = Math.max(-0.98, Math.min(0.98, tapWorld.wy / PITCH.goalHalfW));
          const compAimY = Math.max(-0.98, Math.min(0.98, baseAimY + curveBow / 150));
          const curveAmt = Math.max(-220, Math.min(220, -curveBow * 4.2));
          performShot(p1, pwr, compAimY, false, curveAmt);
          if (isTraining) {
            g.training.shotLive = true;
            g.training.shotIdleTimer = 0;
            g.training.volleyScored = false;
          }
        } else if (maxD < 22) {
          // Tap on pitch or teammate -> Pass in tapped direction
          const passKind = tapWorld.wx > p1.x + 85 ? 'through' : 'short';
          performPass(p1, tapWorld.wx - p1.x, tapWorld.wy - p1.y, passKind);
        } else {
          // Lateral or downward swipe with ball -> Cross / Pass along swipe vector
          const swipeKind = Math.abs(tapWorld.wy) > 95 && Math.abs(p1.y) > 95 ? 'cross' : 'through';
          performPass(p1, tapWorld.wx - p1.x, tapWorld.wy - p1.y, swipeKind);
        }
      } else if (maxD < 18 && p1) {
        const dBall = Math.hypot(p1.x - g.ball.x, p1.y - g.ball.y);
        if (!g.ball.owner && g.ball.z > 5 && dBall < 56 && p1.slot !== 'GOL') {
          performShot(p1, 0.94, Math.max(-0.85, Math.min(0.85, tapWorld.wy / PITCH.goalHalfW)), true);
        } else if (g.ball.owner && g.ball.owner.side !== 'home' && dBall < 54) {
          performTackle(p1);
        } else {
          switchClosest('home');
        }
      }
    };

    const onCanvasPointerCancel = (e: PointerEvent) => {
      if (g.pointerSwipe.pointerId === e.pointerId) {
        g.pointerSwipe.active = false;
        g.pointerSwipe.pointerId = -1;
        g.pointerSwipe.steerSx = 0;
        g.pointerSwipe.steerSy = 0;
      }
    };

    canvas.addEventListener('pointerdown', onCanvasPointerDown);
    canvas.addEventListener('pointermove', onCanvasPointerMove);
    canvas.addEventListener('pointerup', onCanvasPointerUp);
    canvas.addEventListener('pointercancel', onCanvasPointerCancel);

    const callFoul = (offender: PlayerEntity, victim: PlayerEntity, fromBehind: boolean) => {
      if (isTraining) return;
      const foulSide = offender.side === 'home' ? 'away' : 'home';
      const attackDir = foulSide === 'home' ? 1 : -1;
      const insideBox =
        victim.x * attackDir > PITCH.halfW - PITCH.boxW && Math.abs(victim.y) < PITCH.boxHalfH;

      let cardType: 'yellow' | 'red' | null = null;
      if (fromBehind && insideBox) {
        cardType = Math.random() < 0.22 ? 'red' : 'yellow';
      } else if ((fromBehind || Math.random() < 0.22) && Math.random() < 0.35) {
        offender.yellowCards++;
        cardType = offender.yellowCards >= 2 ? 'red' : 'yellow';
      }

      if (cardType === 'red') {
        offender.ejected = true;
        offender.stunTimer = 999;
        g.cardBanner = { color: 'red', playerName: offender.data.name, abbr: offender.team.abbr, timer: 2.2 };
        triggerSlowMo(0.46, 0.35);
        announce(`CARTÃO VERMELHO! ${offender.data.name} está expulso de campo!`, true);
      } else if (cardType === 'yellow') {
        g.cardBanner = { color: 'yellow', playerName: offender.data.name, abbr: offender.team.abbr, timer: 2.0 };
        announce(`Falta dura! Cartão amarelo para ${offender.data.name}.`, true);
      }

      g.ref.x = Math.max(-380, Math.min(380, victim.x - 16));
      g.ref.y = Math.max(-200, Math.min(200, victim.y - 26));

      if (insideBox) {
        setupSetPiece('penalty', foulSide, victim.x, victim.y);
      } else {
        const fx = Math.max(-PITCH.halfW + 30, Math.min(PITCH.halfW - 30, victim.x));
        const fy = Math.max(-PITCH.halfH + 20, Math.min(PITCH.halfH - 20, victim.y));
        setupSetPiece('free_kick', foulSide, fx, fy);
      }
    };

    const finishGameNow = () => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      g.state = 'ENDED';
      const totalPoss = Math.max(1, g.homePossTime + g.awayPossTime);
      const homePossPct = Math.round((g.homePossTime / totalPoss) * 100);
      if (isOnlineHost && config.onlineBridge?.sendState) {
        config.onlineBridge.sendState({
          state: 'ENDED',
          elapsed: g.elapsed,
          homeScore: g.homeScore,
          awayScore: g.awayScore,
          camX: g.camX,
          camY: g.camY,
          bannerText: 'FIM DE JOGO',
          bannerSub: `${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr}`,
          bannerTimer: 2,
          ball: {
            x: g.ball.x,
            y: g.ball.y,
            z: g.ball.z,
            spin: g.ball.spin,
            ownerId: g.ball.owner?.id || null
          },
          ref: {
            x: g.ref.x,
            y: g.ref.y,
            dirX: g.ref.dirX,
            frame: g.ref.frame,
            animTime: g.ref.animTime
          },
          activeHomeId: g.activeHome?.id || null,
          activeAwayId: g.activeAway?.id || null,
          p1Power: g.p1Power,
          p2Power: g.p2Power,
          homeShots: g.homeShots,
          awayShots: g.awayShots,
          homePossPct,
          players: g.players.map((p) => ({
            id: p.id,
            x: p.x,
            y: p.y,
            dirX: p.dirX,
            frame: p.frame,
            animTime: p.animTime,
            action: p.action,
            diveDir: p.diveDir,
            ejected: p.ejected,
            stamina: p.stamina,
            celebrateVariant: p.celebrateVariant
          }))
        });
      }
      Narrator.stop();
      AudioFX.playWhistle('fulltime');
      const rawRating =
        6.2 +
        g.userGoals * 1.1 +
        g.userAssists * 0.7 +
        Math.min(1.0, g.userPasses * 0.08) +
        Math.min(0.8, g.userTackles * 0.2) +
        (g.homeScore > g.awayScore ? 0.5 : 0);
      onFinishRef.current({
        homeScore: g.homeScore,
        awayScore: g.awayScore,
        homeShots: g.homeShots,
        awayShots: g.awayShots,
        homePossPct,
        awayPossPct: 100 - homePossPct,
        userGoals: g.userGoals,
        userAssists: g.userAssists,
        userPasses: g.userPasses,
        userTackles: g.userTackles,
        playerRating: Number(Math.min(10, rawRating).toFixed(1))
      });
    };

    const scoreGoal = (scoringSide: 'home' | 'away') => {
      if (isTraining) {
        const mode = trainingModeRef.current;
        g.training.attempts++;
        if (mode === 'free' || scoringSide === 'home') {
          g.homeScore++;
          g.training.goals++;
          g.training.streak++;
          const hitTarget = g.training.targetHits[0] || g.training.targetHits[1];
          const bonus = mode === 'free_kicks' && hitTarget ? 250 : mode === 'finishing_cross' && g.training.volleyScored ? 200 : 100;
          g.training.points += bonus;
          if (mode === 'penalties') g.training.penHistory.push('goal');
          if (scoringSide === 'home') g.netRippleRight = 1.0;
          else g.netRippleLeft = 1.0;
          g.bannerText = hitTarget ? 'NA GAVETA! +250' : g.training.volleyScored ? 'GOLAÇO DE VOLEIO! +200' : 'GOOOOL!';
          g.bannerSub =
            mode === 'free'
              ? `Gols no treino: ${g.training.goals} · Chutes: ${g.homeShots}`
              : `Sequência: ${g.training.streak}x · Pontos: ${g.training.points}`;
          g.bannerTimer = 1.15;
          spawnConfetti(g.ball.x, g.ball.y, config.homeTeam);
          AudioFX.playNetSwish();
          AudioFX.playGoalCelebration();
          announce(`GOOOOL no treino de ${g.activeHome?.data.name || config.homeTeam.abbr}!`, true);
        } else {
          g.training.streak = 0;
          if (mode === 'penalties') g.training.penHistory.push('miss');
        }
        g.training.waitingReset = true;
        g.training.resetTimer = 1.15;
        g.training.shotLive = false;
        g.ball.vx *= 0.25;
        g.ball.vy *= 0.25;
        return;
      }

      if (isHighlights && g.highlightActive) {
        g.highlightActive.resolved = true;
      }

      const cel = GOAL_CELEBRATIONS[Math.floor(Math.random() * GOAL_CELEBRATIONS.length)];
      g.state = 'GOAL_CELEBRATION';
      g.stateTimer = 2.05;
      g.lastGoalTeam = scoringSide;
      g.celebrateVariant = cel.variant;
      g.celebrationLabel = cel.label;
      const team = scoringSide === 'home' ? config.homeTeam : config.awayTeam;
      if (scoringSide === 'home') {
        g.homeScore++;
        g.netRippleRight = 1.0;
        if (g.ball.lastTouchPlayer && g.ball.lastTouchPlayer.side === 'home') {
          if (lockedIdx === undefined || g.ball.lastTouchPlayer.slotIdx === lockedIdx) g.userGoals++;
          if (
            g.ball.prevTouchPlayer &&
            g.ball.prevTouchPlayer.side === 'home' &&
            g.ball.prevTouchPlayer !== g.ball.lastTouchPlayer
          ) {
            g.userAssists++;
          }
        }
      } else {
        g.awayScore++;
        g.netRippleLeft = 1.0;
      }
      const scorer =
        g.ball.lastTouchPlayer && g.ball.lastTouchPlayer.side === scoringSide
          ? g.ball.lastTouchPlayer
          : g.players.find((p) => !p.ejected && p.side === scoringSide && p.slot === 'ATA') || null;
      g.lastScorer = scorer;
      for (const pl of g.players) {
        if (pl.side === scoringSide) {
          pl.celebrateVariant =
            pl === scorer
              ? cel.variant
              : Math.random() < 0.65
              ? cel.variant
              : GOAL_CELEBRATIONS[Math.floor(Math.random() * GOAL_CELEBRATIONS.length)].variant;
        }
      }
      const scorerTxt = scorer ? `${scorer.data.name}` : team.name;
      g.bannerText = 'GOOOOL!';
      g.bannerSub = `${team.abbr} · ${scorerTxt} — ${cel.label}`;
      g.bannerTimer = 2.05;
      g.crowdExcite = 1.0;
      g.photoFlash = 0.42;
      triggerShake(9.5, 0.36);
      spawnConfetti(g.ball.x, g.ball.y, team);
      if (scorer) spawnConfetti(scorer.x, scorer.y, team);
      AudioFX.playNetSwish();
      AudioFX.playWhistle('goal');
      AudioFX.playGoalCelebration();
      const isEqualizer = g.homeScore === g.awayScore;
      const isLateLead = g.elapsed >= matchDuration * 0.72 && Math.abs(g.homeScore - g.awayScore) === 1;
      announce(
        isLateLead
          ? pickPhrase([
              `GOOOOOOL DRAMÁTICO NOS MINUTOS FINAIS! ${scorerTxt} coloca o ${team.name} na frente!`,
              `EXPLODE A TORCIDA! ${scorerTxt} faz um gol decisivo para o ${team.name}!`
            ])
          : isEqualizer
          ? pickPhrase([
              `GOOOOOL DE EMPATE! ${scorerTxt} deixa tudo igual para o ${team.name}!`,
              `TUDO IGUAL NO PLACAR! ${scorerTxt} marca para o ${team.name}!`
            ])
          : pickPhrase([
              `GOOOOOOOL! ${scorerTxt} marca para o ${team.name}! ${cel.label}!`,
              `É REDEEE! ${scorerTxt} guarda um golaço para o ${team.name}!`,
              `CAIXA! ${scorerTxt} amplia a festa da torcida do ${team.name}!`
            ]),
        true
      );

      g.replayFrames = g.replayBuffer.slice(-96);
      skipReplayRef.current = false;
    };

    const quickSetPiece = (side: 'home' | 'away', x: number, y: number, label: string) => {
      const taker =
        g.players.find((p) => !p.ejected && p.side === side && (label === 'TIRO DE META' ? p.slot === 'GOL' : p.slot === 'MEI1')) ||
        g.players.find((p) => !p.ejected && p.side === side && p.slot !== 'GOL') ||
        g.players.find((p) => !p.ejected && p.side === side);
      g.ball.owner = taker || null;
      g.ball.x = x;
      g.ball.y = y;
      g.ball.z = 0;
      g.ball.vx = 0;
      g.ball.vy = 0;
      g.ball.vz = 0;
      g.ball.curve = 0;
      if (taker) {
        taker.x = x;
        taker.y = y;
        taker.dirX = side === 'home' ? 1 : -1;
        if (side === 'home' && taker.slot !== 'GOL' && lockedIdx === undefined) g.activeHome = taker;
        if (side === 'away' && taker.slot !== 'GOL' && hasHumanAway) g.activeAway = taker;
        if (taker.slot === 'GOL') taker.aiPassCooldown = 0.35;
      }
      g.bannerText = label;
      g.bannerSub = side === 'home' ? config.homeTeam.abbr : config.awayTeam.abbr;
      g.bannerTimer = 0.9;
      g.state = 'RESTART_FREEZE';
      g.stateTimer = 0.42;
      announce(`${label} para ${side === 'home' ? config.homeTeam.name : config.awayTeam.name}.`);
    };

    const endHighlightToSim = (title: string, subtitle: string, icon = '⚡', side: 'home' | 'away' | 'neutral' = 'neutral') => {
      if (!isHighlights || !g.highlightActive) return;
      g.highlightActive = null;
      g.p1Charging = false;
      g.p1Power = 0;
      g.pointerSwipe.active = false;
      g.pointerSwipe.steerSx = 0;
      g.pointerSwipe.steerSy = 0;
      g.sim.bannerTitle = title;
      g.sim.bannerSub = subtitle;
      g.sim.bannerIsDefense = false;
      g.sim.bannerTtl = 1.6;
      pushSimEvent(g.sim.minute, icon, `${title}${subtitle ? ` · ${subtitle}` : ''}`, side);
      g.state = 'SIMULATING';
    };

    const startHighlightMoment = (kind: HighlightKind) => {
      g.p1Charging = false;
      g.p1Power = 0;
      g.p1Buffer = null;
      g.pointerSwipe.active = false;
      g.pointerSwipe.steerSx = 0;
      g.pointerSwipe.steerSy = 0;
      g.replayBuffer = [];

      for (const pl of g.players) {
        if (pl.ejected) continue;
        pl.vx = 0;
        pl.vy = 0;
        pl.stunTimer = 0;
        pl.tackleCooldown = 0;
        pl.aiPassCooldown = 0.28;
        pl.action = 'idle';
        pl.actionTimer = 0;
        pl.offsideFlagged = false;
        pl.stamina = Math.max(68, pl.stamina);
      }

      const isDefense = kind === 'defend_danger';
      g.highlightActive = {
        kind,
        timer: 0,
        maxTimer: isDefense ? 13.5 : 16.0,
        loseBallTimer: 0,
        gkHoldTimer: 0,
        isDefense,
        resolved: false
      };

      const homePlayers = g.players.filter((p) => !p.ejected && p.side === 'home');
      const awayPlayers = g.players.filter((p) => !p.ejected && p.side === 'away');
      const homeGK = homePlayers.find((p) => p.slot === 'GOL');
      const awayGK = awayPlayers.find((p) => p.slot === 'GOL');
      const homeField = homePlayers.filter((p) => p.slot !== 'GOL');
      const awayField = awayPlayers.filter((p) => p.slot !== 'GOL');
      const lockedStar =
        lockedIdx !== undefined ? homePlayers.find((p) => p.slotIdx === lockedIdx && p.slot !== 'GOL') || null : null;

      if (kind === 'free_kick') {
        const fx = 265 + Math.random() * 58;
        const fy = (Math.random() - 0.5) * 125;
        setupSetPiece('free_kick', 'home', fx, fy);
        g.sim.bannerTitle = 'FALTA PERIGOSA!';
        g.sim.bannerSub = 'Mire no ângulo ou deslize para bater com curva!';
        g.sim.bannerIsDefense = false;
        g.sim.bannerTtl = 2.0;
        g.camX = Math.max(-330, Math.min(300, g.ball.x - 10));
        g.camY = Math.max(-110, Math.min(110, g.ball.y * 0.45));
        return;
      }

      if (kind === 'corner') {
        const sideY = Math.random() < 0.5 ? 1 : -1;
        setupSetPiece('corner', 'home', PITCH.halfW - 10, sideY * (PITCH.halfH - 10));
        g.sim.bannerTitle = 'ESCANTEIO A FAVOR!';
        g.sim.bannerSub = 'Cruze na área (L) ou arraste para cruzar!';
        g.sim.bannerIsDefense = false;
        g.sim.bannerTtl = 2.0;
        g.camX = Math.max(-330, Math.min(300, PITCH.halfW - 185));
        g.camY = Math.max(-110, Math.min(110, sideY * 55));
        return;
      }

      if (kind === 'penalty') {
        setupSetPiece('penalty', 'home', PITCH.halfW - 82, 0);
        g.sim.bannerTitle = 'PÊNALTI!';
        g.sim.bannerSub = 'Escolha o canto (A/D) ou deslize direto pro gol!';
        g.sim.bannerIsDefense = false;
        g.sim.bannerTtl = 2.0;
        g.camX = Math.max(-330, Math.min(300, PITCH.halfW - 180));
        g.camY = 0;
        return;
      }

      if (homeGK) {
        homeGK.x = -PITCH.halfW + 16;
        homeGK.y = 0;
        homeGK.dirX = 1;
        homeGK.dirY = 0;
      }
      if (awayGK) {
        awayGK.x = PITCH.halfW - 16;
        awayGK.y = 0;
        awayGK.dirX = -1;
        awayGK.dirY = 0;
      }

      if (isDefense) {
        const atkSideY = (Math.random() - 0.5) * 110;
        const carrier = awayField[awayField.length - 1] || awayField[0];
        const sup1 = awayField[1] || awayField[0];
        const sup2 = awayField[2] || awayField[0];
        if (carrier) {
          carrier.x = -128;
          carrier.y = atkSideY;
          carrier.dirX = -1;
          carrier.dirY = 0;
        }
        if (sup1 && sup1 !== carrier) {
          sup1.x = -168;
          sup1.y = atkSideY >= 0 ? -78 : 78;
          sup1.dirX = -1;
        }
        if (sup2 && sup2 !== carrier) {
          sup2.x = -95;
          sup2.y = -atkSideY * 0.6;
          sup2.dirX = -1;
        }
        awayField.forEach((p, idx) => {
          if (p !== carrier && p !== sup1 && p !== sup2) {
            p.x = 180 + idx * 45;
            p.y = (idx - 1) * 75;
          }
        });

        const defender = lockedStar || homeField.find((p) => p.slot === 'ZAG') || homeField[0];
        if (defender) {
          defender.x = -238;
          defender.y = atkSideY * 0.45;
          defender.dirX = 1;
          defender.dirY = 0;
          g.activeHome = defender;
        }
        let placed = 0;
        for (const hp of homeField) {
          if (hp === defender) continue;
          if (placed < 2) {
            hp.x = -275 + placed * 45;
            hp.y = placed === 0 ? -88 : 88;
          } else {
            hp.x = 40 + placed * 30;
            hp.y = placed % 2 === 0 ? -90 : 90;
          }
          hp.dirX = -1;
          placed++;
        }

        if (carrier) {
          g.ball.owner = carrier;
          g.ball.lastTouchTeam = 'away';
          g.ball.lastTouchPlayer = carrier;
          g.ball.x = carrier.x - 10;
          g.ball.y = carrier.y;
          g.ball.z = 0;
          g.ball.vx = 0;
          g.ball.vy = 0;
          g.ball.vz = 0;
        }
        g.sim.bannerTitle = 'PERIGO NA DEFESA!';
        g.sim.bannerSub = `${config.awayTeam.abbr} no ataque · Desarme (C / Bote) e afaste!`;
        g.sim.bannerIsDefense = true;
        g.sim.bannerTtl = 2.1;
        g.camX = Math.max(-295, Math.min(340, g.ball.x - 15));
        g.camY = Math.max(-110, Math.min(110, g.ball.y * 0.4));
        g.state = 'PLAYING';
        AudioFX.playWhistle('kickoff');
        announce(`ATENÇÃO! Contra-ataque perigoso do ${config.awayTeam.name}!`, true);
        return;
      }

      // Attacking Highlight Scenarios ('attack_build' | 'counter_attack' | 'wing_cross')
      // Keep ONLY 3 attacking players up front (+ 2 defenders & GK) for clean WSC spacing
      const baseX = kind === 'wing_cross' ? 280 : kind === 'counter_attack' ? 115 : 185;
      const flankSign = Math.random() < 0.5 ? 1 : -1;
      const startY = kind === 'wing_cross' ? flankSign * 168 : (Math.random() - 0.5) * 90;
      const carrier =
        lockedStar ||
        (kind === 'wing_cross'
          ? homeField.find((p) => p.slot === 'MEI1' || p.slot === 'MEI2')
          : homeField.find((p) => p.slot === 'ATA')) ||
        homeField[homeField.length - 1] ||
        homeField[0];

      if (carrier) {
        carrier.x = baseX;
        carrier.y = startY;
        carrier.dirX = 1;
        carrier.dirY = 0;
        g.activeHome = carrier;
        g.ball.owner = carrier;
        g.ball.lastTouchTeam = 'home';
        g.ball.lastTouchPlayer = carrier;
        g.ball.x = carrier.x + 10;
        g.ball.y = carrier.y;
        g.ball.z = 0;
        g.ball.vx = 0;
        g.ball.vy = 0;
        g.ball.vz = 0;
      }

      const atkOffsets =
        kind === 'wing_cross'
          ? [
              { x: 350, y: -flankSign * 26 },
              { x: 265, y: flankSign * 38 }
            ]
          : kind === 'counter_attack'
          ? [
              { x: baseX + 42, y: startY > 0 ? -92 : 92 },
              { x: baseX - 24, y: startY > 0 ? 48 : -48 }
            ]
          : [
              { x: baseX + 62, y: startY > 0 ? -94 : 94 },
              { x: baseX - 18, y: startY > 0 ? 64 : -64 }
            ];

      const orderedSupport = homeField
        .filter((hp) => hp !== carrier)
        .sort((a, b) => {
          const rank = (r: PlayerEntity['data']['role']) => (r === 'ATA' ? 0 : r === 'MEI' ? 1 : 2);
          return rank(a.data.role) - rank(b.data.role);
        });

      let hIdx = 0;
      for (const hp of orderedSupport) {
        if (hIdx < 2) {
          const spot = atkOffsets[hIdx];
          hp.x = Math.min(PITCH.halfW - 55, spot.x);
          hp.y = Math.max(-PITCH.halfH + 28, Math.min(PITCH.halfH - 28, spot.y));
        } else {
          // Keep remaining defenders/midfielders well behind the attack
          hp.x = -210 - (hIdx - 2) * 55;
          hp.y = hIdx % 2 === 0 ? -96 : 96;
        }
        hp.dirX = 1;
        hIdx++;
      }

      const defSpots =
        kind === 'counter_attack'
          ? [
              { x: 268, y: -44 },
              { x: 305, y: 48 }
            ]
          : [
              { x: 342, y: -52 },
              { x: 356, y: 54 }
            ];

      awayField.forEach((ap, idx) => {
        if (idx < 2) {
          const sp = defSpots[idx];
          ap.x = sp.x;
          ap.y = sp.y;
        } else {
          // Keep remaining away players out of the box behind midfield
          ap.x = -120 - idx * 42;
          ap.y = idx % 2 === 0 ? -85 : 85;
        }
        ap.dirX = -1;
      });

      g.sim.bannerTitle =
        kind === 'wing_cross'
          ? 'JOGADA PELA PONTA!'
          : kind === 'counter_attack'
          ? 'CONTRA-ATAQUE!'
          : 'CHANCE DE GOL!';
      g.sim.bannerSub = 'Toque p/ passar · Arraste p/ cima p/ chutar com curva!';
      g.sim.bannerIsDefense = false;
      g.sim.bannerTtl = 2.1;
      g.camX = Math.max(-330, Math.min(300, g.ball.x - 15));
      g.camY = Math.max(-110, Math.min(110, g.ball.y * 0.4));
      g.state = 'PLAYING';
      AudioFX.playWhistle('kickoff');
      announce(`MOMENTO DECISIVO! ${config.homeTeam.name} chega com perigo ao ataque!`, true);
    };

    const checkGoalsAndBounds = () => {
      const b = g.ball;
      for (const sideSign of [-1, 1]) {
        const gx = PITCH.halfW * sideSign;
        if (Math.abs(b.x - gx) < 7 && b.z < PITCH.goalHeight + 5) {
          for (const postY of [-PITCH.goalHalfW, PITCH.goalHalfW]) {
            if (Math.abs(b.y - postY) < 7) {
              b.vx = -b.vx * 0.72;
              b.vy = (b.y - postY) * 14;
              b.x = gx - sideSign * 8;
              AudioFX.playPostClang();
              triggerShake(6.5, 0.18);
              triggerSlowMo(0.45, 0.32);
              spawnDust(gx, postY, 6, '#e2e8f0');
              announce(pickPhrase(['NA TRAVE! Quase o gol!', 'EXPLODIU NO POSTE! Que susto!', 'NO FERRO! A bola beijou a trave!']), true);
            }
          }
        }
      }

      if (isTraining && g.training.waitingReset) {
        b.vx *= 0.9;
        b.vy *= 0.9;
        return;
      }

      if (b.x > PITCH.halfW && Math.abs(b.y) < PITCH.goalHalfW - 2 && b.z < PITCH.goalHeight) {
        scoreGoal('home');
        return;
      }
      if (b.x < -PITCH.halfW && Math.abs(b.y) < PITCH.goalHalfW - 2 && b.z < PITCH.goalHeight) {
        scoreGoal('away');
        return;
      }

      if (Math.abs(b.y) > PITCH.halfH + 4) {
        const cy = (b.y > 0 ? 1 : -1) * (PITCH.halfH - 2);
        const cx = Math.max(-PITCH.halfW + 30, Math.min(PITCH.halfW - 30, b.x));
        if (isTraining) {
          if (trainingModeRef.current !== 'free' && !g.training.waitingReset) {
            g.training.attempts++;
            g.training.streak = 0;
            if (trainingModeRef.current === 'penalties') g.training.penHistory.push('miss');
            g.bannerText = 'PARA FORA!';
            g.bannerSub = 'Preparando próxima tentativa...';
            g.bannerTimer = 1.0;
            g.training.waitingReset = true;
            g.training.resetTimer = 1.1;
          }
          b.y = (b.y > 0 ? 1 : -1) * (PITCH.halfH - 10);
          b.vy = -b.vy * 0.55;
          b.vx *= 0.78;
        } else if (isHighlights && g.highlightActive) {
          endHighlightToSim('Bola saiu pela lateral', 'Encerrado o lance', '↩️', 'neutral');
        } else {
          setupSetPiece('throw_in', b.lastTouchTeam === 'home' ? 'away' : 'home', cx, cy);
        }
        return;
      }

      if (Math.abs(b.x) > PITCH.halfW + 6) {
        if (isTraining) {
          if (trainingModeRef.current !== 'free' && !g.training.waitingReset) {
            g.training.attempts++;
            g.training.streak = 0;
            if (trainingModeRef.current === 'penalties') g.training.penHistory.push('miss');
            g.bannerText = 'FOI PARA FORA!';
            g.bannerSub = 'Preparando próxima tentativa...';
            g.bannerTimer = 1.0;
            g.training.waitingReset = true;
            g.training.resetTimer = 1.1;
          }
          b.x = (b.x > 0 ? 1 : -1) * (PITCH.halfW - 10);
          b.vx = -b.vx * 0.55;
          b.vy *= 0.78;
          return;
        }
        const onRight = b.x > 0;
        const defending = onRight ? 'away' : 'home';
        if (b.lastTouchTeam === defending) {
          const attacking = defending === 'home' ? 'away' : 'home';
          if (isHighlights && g.highlightActive && attacking === 'away') {
            endHighlightToSim('Perigo afastado!', 'Escanteio defensivo neutralizado', '🛡️', 'home');
            return;
          }
          if (isHighlights && g.highlightActive) {
            g.highlightActive.timer = Math.max(0, g.highlightActive.timer - 4);
          }
          setupSetPiece(
            'corner',
            attacking,
            (onRight ? 1 : -1) * (PITCH.halfW - 10),
            (b.y >= 0 ? 1 : -1) * (PITCH.halfH - 10)
          );
        } else {
          if (isHighlights && g.highlightActive) {
            endHighlightToSim(
              g.highlightActive.isDefense ? 'Finalização para fora!' : 'Chute foi para fora!',
              'Tiro de meta',
              g.highlightActive.isDefense ? '🧤' : '❌',
              g.highlightActive.isDefense ? 'home' : 'neutral'
            );
            return;
          }
          quickSetPiece(defending, (onRight ? 1 : -1) * (PITCH.halfW - 42), 0, 'TIRO DE META');
        }
      }
    };

    // Rotate screen directional input into Forward-Goal world space (+X = screen UP toward opponent goal, +Y = screen RIGHT)
    const getP1Move = () => {
      let sx = touchInputRef.current.ix + g.pointerSwipe.steerSx;
      let sy = touchInputRef.current.iy + g.pointerSwipe.steerSy;
      if (keysHeld.has('KeyA') || (!isTwoPlayer && keysHeld.has('ArrowLeft'))) sx -= 1;
      if (keysHeld.has('KeyD') || (!isTwoPlayer && keysHeld.has('ArrowRight'))) sx += 1;
      if (keysHeld.has('KeyW') || (!isTwoPlayer && keysHeld.has('ArrowUp'))) sy -= 1;
      if (keysHeld.has('KeyS') || (!isTwoPlayer && keysHeld.has('ArrowDown'))) sy += 1;
      const mag = Math.hypot(sx, sy);
      if (mag > 1) {
        sx /= mag;
        sy /= mag;
      }
      return { ix: -sy, iy: sx };
    };

    const getP2Move = () => {
      let sx = 0;
      let sy = 0;
      if (keysHeld.has('ArrowLeft')) sx -= 1;
      if (keysHeld.has('ArrowRight')) sx += 1;
      if (keysHeld.has('ArrowUp')) sy -= 1;
      if (keysHeld.has('ArrowDown')) sy += 1;
      return { ix: -sy, iy: sx };
    };

    const pickBotPassOption = (pl: PlayerEntity) => {
      const dir = pl.side === 'home' ? 1 : -1;
      const opps = g.players.filter((o) => !o.ejected && o.side !== pl.side);
      let deepestOppX = -dir * 999;
      for (const opp of opps) {
        if (opp.slot !== 'GOL' && opp.x * dir > deepestOppX * dir) deepestOppX = opp.x;
      }

      let bestTm: PlayerEntity | null = null;
      let bestScore = -999;
      for (const tm of g.players) {
        if (tm.ejected || tm === pl || tm.side !== pl.side || tm.slot === 'GOL') continue;
        const dx = tm.x - pl.x;
        const dy = tm.y - pl.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 28 || dist > 330) continue;

        // Avoid passing into obvious offside positions
        if (tm.x * dir > 14 && (tm.x - pl.x) * dir > 10 && tm.x * dir > deepestOppX * dir + 6) continue;

        let nearestOppToTm = 999;
        let laneBlocked = 0;
        for (const opp of opps) {
          const dTm = Math.hypot(opp.x - tm.x, opp.y - tm.y);
          if (dTm < nearestOppToTm) nearestOppToTm = dTm;
          const segD = distToSeg(opp.x, opp.y, pl.x, pl.y, tm.x, tm.y);
          if (segD < 18) laneBlocked += 1.25;
        }

        const forwardGain = (dx * dir) / 155;
        const spaceBonus = Math.min(1.25, nearestOppToTm / 64);
        const roleBonus = tm.data.role === 'ATA' ? 0.45 : tm.data.role === 'MEI' ? 0.25 : 0;
        const careerUserBonus = lockedIdx !== undefined && tm === g.activeHome && nearestOppToTm > 26 ? 0.55 : 0;
        const distPenalty = dist > 240 ? (dist - 240) / 190 : 0;
        const score = forwardGain * 1.05 + spaceBonus + roleBonus + careerUserBonus - laneBlocked - distPenalty;

        if (score > bestScore) {
          bestScore = score;
          bestTm = tm;
        }
      }
      return { target: bestTm, score: bestScore };
    };

    const computeAI = (pl: PlayerEntity) => {
      const dir = pl.side === 'home' ? 1 : -1;
      const b = g.ball;
      const teamHas = b.owner && b.owner.side === pl.side;
      const oppHas = b.owner && b.owner.side !== pl.side;
      const opps = g.players.filter((o) => !o.ejected && o.side !== pl.side);

      let deepestOppX = -dir * 999;
      for (const opp of opps) {
        if (opp.slot !== 'GOL' && opp.x * dir > deepestOppX * dir) deepestOppX = opp.x;
      }

      if (b.owner === pl) {
        const goalX = PITCH.halfW * dir;
        const distToGoal = Math.abs(goalX - pl.x);
        const smartBoost = pl.side === 'away' ? diff.punishFactor : 0.78;
        const passFactor = pl.side === 'away' ? Math.max(0.28, diff.passRate) : Math.max(0.34, diff.passRate);

        let shotBlocked = false;
        for (const o of opps) {
          if (o.slot === 'GOL') continue;
          const ahead = (o.x - pl.x) * dir;
          if (ahead > 4 && ahead < 88 && Math.abs(o.y - pl.y) < 22) {
            shotBlocked = true;
            break;
          }
        }

        // 1. Shoot decisively when in scoring range
        const closeOpenShot = distToGoal < 148 && Math.abs(pl.y) < 105 && !shotBlocked;
        const boxShot = distToGoal < 245 && Math.abs(pl.y) < 145 && (!shotBlocked || Math.random() < 0.35);
        const longShot = distToGoal < 290 && Math.abs(pl.y) < 115 && !shotBlocked;
        if (
          (closeOpenShot && Math.random() < Math.max(0.32, diff.shotFreq * 2.5)) ||
          (boxShot && Math.random() < Math.max(0.11, diff.shotFreq * 1.45)) ||
          (longShot && Math.random() < diff.shotFreq * 0.55)
        ) {
          const openCorner = (pl.y >= 0 ? -1 : 1) * (0.72 + Math.random() * 0.26);
          performShot(pl, 0.68 + Math.random() * 0.32, openCorner);
          return { mx: 0, my: 0 };
        }

        // 2. Find nearest pressure & best open teammate
        let nearOpp = 999;
        let nearOppY = pl.y;
        for (const o of opps) {
          const od = Math.hypot(o.x - pl.x, o.y - pl.y);
          if (od < nearOpp) {
            nearOpp = od;
            nearOppY = o.y;
          }
        }

        if (pl.aiPassCooldown <= 0) {
          const { target, score } = pickBotPassOption(pl);
          const onWingCross = distToGoal < 215 && Math.abs(pl.y) > 70;
          const underTightPress = nearOpp < 76;
          const underMediumPress = nearOpp < 126;
          const isBuildUpRole = pl.data.role === 'ZAG' || pl.data.role === 'MEI';

          if (target) {
            const wantPass =
              (underTightPress && Math.random() < 0.72 + smartBoost * 0.25) ||
              (shotBlocked && distToGoal < 255 && Math.random() < 0.78) ||
              (underMediumPress && score > -0.25 && Math.random() < passFactor * 1.75) ||
              (onWingCross && Math.random() < 0.55 + passFactor * 0.85) ||
              (isBuildUpRole && score > -0.15 && Math.random() < passFactor * 1.35) ||
              (score > 0.12 && Math.random() < passFactor * 1.35);

            if (wantPass) {
              const kind: 'short' | 'through' | 'cross' = onWingCross
                ? 'cross'
                : (target.x - pl.x) * dir > 52 && target.data.role === 'ATA' && Math.random() < 0.55
                ? 'through'
                : 'short';
              const aimX = target.x - pl.x;
              const aimY = target.y - pl.y;
              pl.aiPassCooldown = Math.max(0.24, 0.56 - smartBoost * 0.24);
              performPass(pl, aimX, aimY, kind);
              return { mx: 0, my: 0 };
            }
          } else if (underTightPress && Math.random() < passFactor * 1.5) {
            pl.aiPassCooldown = 0.4;
            performPass(pl, dir, (Math.random() - 0.5) * 0.7, 'short');
            return { mx: 0, my: 0 };
          }
        }

        // 3. Dribble into space while slightly evading closest marker
        const avoidY = nearOpp < 80 ? (pl.y >= nearOppY ? 34 : -34) : 0;
        const tx = goalX - 72 * dir;
        const ty = Math.max(-125, Math.min(125, pl.y + avoidY + Math.sin(g.elapsed * 2.4 + pl.homeY) * 26));
        return { mx: tx - pl.x, my: ty - pl.y, spd: pl.speed * (pl.side === 'away' ? diff.aiSpeedMult : 0.98) };
      }

      const tms = g.players.filter(
        (p) => !p.ejected && p.side === pl.side && p.slot !== 'GOL' && p !== g.activeHome && (!hasHumanAway || p !== g.activeAway)
      );
      const ranked = [...tms].sort((a, b2) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(b2.x - b.x, b2.y - b.y));
      const closest = ranked[0] || null;
      const secondClosest = ranked[1] || null;
      const bestD = closest ? Math.hypot(closest.x - b.x, closest.y - b.y) : 9999;

      // Loose ball / incoming team pass: closest bot moves quickly to receive/collect
      const pressDistBoost = pl.side === 'home' && mentalityRef.current === 'pressao_alta' ? 175 : 135;
      const receivingPass = !b.owner && b.lastTouchTeam === pl.side && pl === closest && bestD < 260;
      const shouldPress =
        receivingPass ||
        (pl.side === 'away' &&
          !hasHumanAway &&
          ((pl === closest && bestD < diff.pressDist) ||
            (diff.punishFactor >= 0.72 && pl === secondClosest && oppHas && Math.hypot(pl.x - b.x, pl.y - b.y) < 170))) ||
        (pl.side === 'home' && !b.owner && pl === closest && bestD < pressDistBoost);

      if (shouldPress) {
        if (
          pl.side === 'away' &&
          oppHas &&
          Math.hypot(pl.x - b.x, pl.y - b.y) < 36 &&
          pl.tackleCooldown <= 0 &&
          Math.random() < diff.tackleRate
        ) {
          performTackle(pl);
          return { mx: 0, my: 0 };
        }
        const leadX = !b.owner ? b.x + b.vx * 0.14 : b.x;
        const leadY = !b.owner ? b.y + b.vy * 0.14 : b.y;
        return { mx: leadX - pl.x, my: leadY - pl.y, spd: pl.speed * (pl.side === 'away' ? diff.aiSpeedMult : 0.98) };
      }

      // Off-ball support & passing triangles: cap to ONLY 2 supporting teammates up in attack (3 total with carrier)
      let tx = pl.homeX + b.x * 0.42;
      let ty = pl.homeY + b.y * 0.34;
      if (teamHas && b.owner) {
        const nonCarrierTms = g.players
          .filter((p) => !p.ejected && p.side === pl.side && p.slot !== 'GOL' && p !== b.owner)
          .sort((a, c) => {
            const rolePri = (r: PlayerEntity['data']['role']) => (r === 'ATA' ? 0 : r === 'MEI' ? 1 : 2);
            const diffPri = rolePri(a.data.role) - rolePri(c.data.role);
            if (diffPri !== 0) return diffPri;
            return c.x * dir - a.x * dir;
          });
        const atkRank = nonCarrierTms.indexOf(pl);
        const joinsAttack = atkRank >= 0 && atkRank < 2;

        if (joinsAttack) {
          tx += 118 * dir;
          const attackPush = pl.data.role === 'ATA' ? 148 : 88;
          const targetAheadX = b.x + attackPush * dir;
          tx = dir > 0 ? Math.max(tx, targetAheadX) : Math.min(tx, targetAheadX);

          // Stay smartly onside relative to deepest opponent defender
          const maxOnsideX = deepestOppX - 10 * dir;
          if (tx * dir > maxOnsideX * dir && maxOnsideX * dir > 12) {
            tx = maxOnsideX;
          }

          const laneSpread = atkRank === 0 ? (b.owner.y >= 0 ? -92 : 92) : b.owner.y >= 0 ? 74 : -74;
          ty = Math.max(-PITCH.halfH + 34, Math.min(PITCH.halfH - 34, laneSpread + b.y * 0.18));
        } else {
          // Hold back around own half so only 3 attackers crowd the final third
          tx = dir > 0 ? Math.min(pl.homeX + 25, -45) : Math.max(pl.homeX - 25, 45);
        }
      } else if (oppHas) {
        tx -= 76 * dir;
      }
      tx = Math.max(-PITCH.halfW + 42, Math.min(PITCH.halfW - 42, tx));
      ty = Math.max(-PITCH.halfH + 26, Math.min(PITCH.halfH - 26, ty));

      const dx = tx - pl.x;
      const dy = ty - pl.y;
      if (Math.hypot(dx, dy) < 10) return { mx: 0, my: 0 };
      return { mx: dx, my: dy, spd: pl.speed * (pl.side === 'away' ? diff.aiSpeedMult * 0.96 : 0.96) };
    };

    const recordSnapshot = () => {
      g.replayBuffer.push({
        camX: g.camX,
        camY: g.camY,
        ball: { x: g.ball.x, y: g.ball.y, z: g.ball.z, spin: g.ball.spin, ownerId: g.ball.owner?.id || null },
        players: g.players.map((p) => ({
          id: p.id,
          x: p.x,
          y: p.y,
          dirX: p.dirX,
          frame: p.frame,
          animTime: p.animTime,
          action: p.action,
          diveDir: p.diveDir,
          ejected: p.ejected,
          celebrateVariant: p.celebrateVariant
        })),
        refX: g.ref.x,
        refY: g.ref.y,
        refDir: g.ref.dirX,
        refFrame: g.ref.frame,
        refAnimTime: g.ref.animTime
      });
      if (g.replayBuffer.length > 130) g.replayBuffer.shift();
    };

    const updateSim = (rawDt: number) => {
      const baseDt = Math.min(rawDt, 0.05);
      let dt = baseDt;
      if (g.slowMoTimer > 0 && !isOnline) {
        g.slowMoTimer = Math.max(0, g.slowMoTimer - baseDt);
        dt = baseDt * g.slowMoScale;
        if (g.slowMoTimer <= 0) g.slowMoScale = 1;
      }

      if (pendingSubRef.current) {
        const { starterIdx, benchIdx } = pendingSubRef.current;
        pendingSubRef.current = null;
        const target = g.players.find((p) => p.side === 'home' && p.slotIdx === starterIdx);
        const currentBench = benchListRef.current;
        const incoming = currentBench[benchIdx];
        if (target && incoming && !target.ejected) {
          const oldSpec = target.data;
          target.data = incoming;
          target.stamina = 100;
          target.yellowCards = 0;
          const ovrBoost = Math.max(-4, (incoming.ovr - 75) * 0.22);
          const paceBoost = incoming.pace ? Math.max(-4, (incoming.pace - 75) * 0.24) : 0;
          target.speed = Math.max(
            134,
            (incoming.role === 'ATA' ? 152 : incoming.role === 'MEI' ? 147 : incoming.role === 'ZAG' ? 142 : 132) +
              ovrBoost +
              paceBoost
          );
          const nextBench = currentBench.map((b, i) => (i === benchIdx ? oldSpec : b));
          benchListRef.current = nextBench;
          setBenchList(nextBench);
          setSubsUsed((c) => c + 1);
          announce(`Substituição no ${config.homeTeam.name}: entra ${incoming.name}, sai ${oldSpec.name}.`, true);
        }
      }

      if (resetTrainingRef.current) {
        resetTrainingRef.current = false;
        if (isTraining) setupTrainingDrill(trainingModeRef.current);
      }

      if (trainingAttackPosRef.current) {
        trainingAttackPosRef.current = false;
        if (isTraining && g.activeHome) {
          const p = g.activeHome;
          p.x = 185;
          p.y = 0;
          p.vx = 0;
          p.vy = 0;
          p.dirX = 1;
          p.dirY = 0;
          g.ball.owner = p;
          g.ball.x = p.x + 10;
          g.ball.y = p.y;
          g.ball.z = 0;
          g.ball.vx = 0;
          g.ball.vy = 0;
          g.ball.vz = 0;
          g.training.waitingReset = false;
          g.bannerText = 'POSICIONADO NA ÁREA!';
          g.bannerSub = 'Capriche no chute ou tente uma cavadinha';
          g.bannerTimer = 1.0;
        }
      }

      if ((pausedRef.current && !isOnline) || g.state === 'ENDED') return;

      if (isOnlineGuest) {
        if (weather === 'rain') {
          for (const rd of g.rainDrops) {
            rd.x -= rd.speed * 0.25 * dt;
            rd.y += rd.speed * dt;
            if (rd.y > CANVAS_H) {
              rd.y = -14;
              rd.x = Math.random() * (CANVAS_W + 120);
            }
            if (rd.x < -14) rd.x += CANVAS_W + 60;
          }
        }
        const mv = getP1Move();
        const t = touchInputRef.current;
        const payload: OnlineGuestInput = {
          ix: Math.round(mv.ix * 100) / 100,
          iy: Math.round(mv.iy * 100) / 100,
          sprint: keysHeld.has('ShiftLeft') || keysHeld.has('ShiftRight') || t.sprintHeld,
          passJust: keysJust.has('KeyJ') || keysJust.has('KeyX') || t.passJust,
          throughJust: keysJust.has('KeyH') || t.throughJust,
          crossJust: keysJust.has('KeyL') || t.crossJust,
          shootHeld: keysHeld.has('Space') || keysHeld.has('KeyK') || keysHeld.has('KeyZ') || t.shootHeld,
          shootJust: keysJust.has('Space') || keysJust.has('KeyK') || keysJust.has('KeyZ') || t.shootJust,
          shootReleased: p1ShootReleased || t.shootReleased,
          switchJust: keysJust.has('ShiftLeft') || keysJust.has('ShiftRight') || keysJust.has('KeyQ') || t.switchJust
        };
        guestSendAcc += dt;
        const hasEdge =
          payload.passJust ||
          payload.throughJust ||
          payload.crossJust ||
          payload.shootJust ||
          payload.shootReleased ||
          payload.switchJust;
        const stateChanged =
          payload.ix !== lastGuestSent.ix ||
          payload.iy !== lastGuestSent.iy ||
          payload.sprint !== lastGuestSent.sprint ||
          payload.shootHeld !== lastGuestSent.shootHeld;
        if (hasEdge || (stateChanged && guestSendAcc >= 0.025) || guestSendAcc >= 0.066) {
          guestSendAcc = 0;
          lastGuestSent = { ...payload };
          config.onlineBridge?.sendGuestInput?.(payload);
        }
        return;
      }

      applyFormationAndMentality();

      if (isTraining) {
        if (g.training.waitingReset) {
          g.training.resetTimer -= dt;
          if (g.training.resetTimer <= 0) {
            setupTrainingDrill(trainingModeRef.current);
            return;
          }
        }
        if (trainingModeRef.current === 'finishing_cross' && g.training.crossPending) {
          g.training.crossTimer -= dt;
          if (g.training.crossTimer <= 0) {
            g.training.crossPending = false;
            const striker = g.activeHome;
            const winger =
              g.players.find((p) => !p.ejected && p.side === 'home' && p.slot === 'MEI1' && p !== striker) ||
              g.players.find((p) => !p.ejected && p.side === 'home' && p.slot !== 'GOL' && p !== striker);
            if (winger && striker) {
              g.ball.owner = null;
              g.ball.pickupCooldown = 0.25;
              const tx = 395;
              const ty = striker.y * 0.4;
              const dx = tx - winger.x;
              const dy = ty - winger.y;
              const dist = Math.hypot(dx, dy) || 1;
              const spd = Math.min(340, Math.max(240, dist * 1.15));
              g.ball.vx = (dx / dist) * spd;
              g.ball.vy = (dy / dist) * spd;
              g.ball.vz = 175;
              winger.action = 'kick';
              winger.actionTimer = 0.25;
              g.training.shotLive = true;
              g.training.shotIdleTimer = -1.6;
              AudioFX.playKick(0.5);
              announce('Cruzamento na área! Bata de primeira!');
            }
          }
        }
      }

      if (g.shakeTime > 0) g.shakeTime = Math.max(0, g.shakeTime - dt);
      if (g.bannerTimer > 0) g.bannerTimer = Math.max(0, g.bannerTimer - dt);
      if (g.netRippleLeft > 0) g.netRippleLeft = Math.max(0, g.netRippleLeft - dt * 2.2);
      if (g.netRippleRight > 0) g.netRippleRight = Math.max(0, g.netRippleRight - dt * 2.2);
      if (g.crowdExcite > 0) g.crowdExcite = Math.max(0, g.crowdExcite - dt * 0.55);
      if (g.photoFlash > 0) g.photoFlash = Math.max(0, g.photoFlash - dt);
      if (g.cardBanner) {
        g.cardBanner.timer -= dt;
        if (g.cardBanner.timer <= 0) g.cardBanner = null;
      }

      for (let i = g.skidMarks.length - 1; i >= 0; i--) {
        g.skidMarks[i].life -= dt;
        if (g.skidMarks[i].life <= 0) g.skidMarks.splice(i, 1);
      }

      if (weather === 'rain') {
        for (const rd of g.rainDrops) {
          rd.x -= rd.speed * 0.25 * dt;
          rd.y += rd.speed * dt;
          if (rd.y > CANVAS_H) {
            rd.y = -14;
            rd.x = Math.random() * (CANVAS_W + 120);
          }
          if (rd.x < -14) rd.x += CANVAS_W + 60;
        }
      }

      for (let i = g.particles.length - 1; i >= 0; i--) {
        const pt = g.particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.z += pt.vz * dt;
        pt.vz -= 210 * dt;
        if (pt.z < 0) {
          pt.z = 0;
          pt.vz *= -0.35;
          pt.vx *= 0.65;
          pt.vy *= 0.65;
        }
        pt.life -= dt;
        if (pt.life <= 0) g.particles.splice(i, 1);
      }

      if (g.hitstop > 0) {
        g.hitstop -= dt;
        return;
      }

      if (g.sim.bannerTtl > 0) {
        g.sim.bannerTtl = Math.max(0, g.sim.bannerTtl - dt);
      }

      if (g.state === 'SIMULATING') {
        g.camX += (0 - g.camX) * Math.min(1, dt * 3);
        g.camY += (0 - g.camY) * Math.min(1, dt * 3);

        if (simHalftimeResumeRef.current) {
          simHalftimeResumeRef.current = false;
          g.sim.halftimeDone = true;
          for (const pl of g.players) {
            if (!pl.ejected) pl.stamina = Math.min(100, pl.stamina + 20);
          }
          pushSimEvent(45, '⏱️', 'Começa o 2º tempo!', 'neutral');
          AudioFX.playWhistle('kickoff');
        }

        const atHalftimePause = g.sim.minute >= 45 && !g.sim.halftimeDone && !simFastForwardRef.current;
        if (atHalftimePause) {
          return;
        }

        const simRate = simFastForwardRef.current ? 30 : simSpeedRef.current === 2 ? 7.5 : 3.8;
        g.sim.minute = Math.min(90, g.sim.minute + dt * simRate);
        g.elapsed = (g.sim.minute / 90) * matchDuration;
        if (Math.random() < 0.08) {
          g.sim.momentum = Math.max(25, Math.min(78, g.sim.momentum + (Math.random() - 0.48) * 3));
        }

        // Ambient possession & stats ticking during simulation
        const homeShare = g.sim.momentum / 100;
        g.homePossTime += dt * homeShare;
        g.awayPossTime += dt * (1 - homeShare);

        if (g.sim.minute >= 45 && !g.sim.halftimeDone && simFastForwardRef.current) {
          g.sim.halftimeDone = true;
          pushSimEvent(45, '⏸️', `Intervalo: ${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr}`, 'neutral');
        }

        if (!simFastForwardRef.current && g.sim.minute >= g.sim.nextAmbientAt && g.sim.minute < 89) {
          g.sim.nextAmbientAt = g.sim.minute + 7 + Math.random() * 6;
          const roll = Math.random();
          if (roll < 0.28) {
            const side = Math.random() < homeShare ? 'home' : 'away';
            const tm = side === 'home' ? config.homeTeam : config.awayTeam;
            const shooter = tm.players[4] || tm.players[3] || tm.players[1];
            if (side === 'home') g.homeShots++;
            else g.awayShots++;
            pushSimEvent(g.sim.minute, '🧤', `Boa defesa do goleiro após chute de ${shooter?.name || tm.abbr}!`, side);
          } else if (roll < 0.44) {
            const side = Math.random() < 0.5 ? 'home' : 'away';
            const tm = side === 'home' ? config.homeTeam : config.awayTeam;
            const carded = tm.players[1] || tm.players[2];
            pushSimEvent(g.sim.minute, '🟨', `Cartão amarelo para ${carded?.name || tm.abbr} (${tm.abbr})`, side);
          } else {
            const leadingTeam = homeShare >= 0.5 ? config.homeTeam.name : config.awayTeam.name;
            pushSimEvent(g.sim.minute, '📊', `${leadingTeam} pressiona e troca passes no meio-campo.`, 'neutral');
          }
        }

        // Check scheduled Key Moment trigger!
        const nextMoment = g.sim.schedule.find((m) => !m.triggered && g.sim.minute >= m.minute);
        if (nextMoment) {
          nextMoment.triggered = true;
          if (simFastForwardRef.current) {
            // Fast-resolve highlight probabilistically
            if (nextMoment.kind === 'defend_danger') {
              g.awayShots++;
              const concedeChance = Math.max(0.14, Math.min(0.45, 0.25 + (config.awayTeam.ovr - config.homeTeam.ovr) * 0.01));
              if (Math.random() < concedeChance) {
                g.awayScore++;
                const scorer = config.awayTeam.players[4] || config.awayTeam.players[3];
                pushSimEvent(g.sim.minute, '⚽', `GOL do ${config.awayTeam.abbr}! ${scorer?.name || ''}`, 'away');
              } else {
                pushSimEvent(g.sim.minute, '🛡️', `${config.homeTeam.abbr} segura a pressão na defesa!`, 'home');
              }
            } else {
              g.homeShots++;
              const goalChance =
                (nextMoment.kind === 'penalty' ? 0.75 : 0.34) + (config.homeTeam.ovr - config.awayTeam.ovr) * 0.012;
              if (Math.random() < Math.max(0.18, Math.min(0.82, goalChance))) {
                g.homeScore++;
                const scorer = config.homeTeam.players[4] || config.homeTeam.players[3];
                if (lockedIdx === undefined || lockedIdx === 4) g.userGoals++;
                pushSimEvent(g.sim.minute, '⚽', `GOOOOL do ${config.homeTeam.abbr}! ${scorer?.name || ''}`, 'home');
              } else {
                pushSimEvent(g.sim.minute, '🧤', `Chance clara do ${config.homeTeam.abbr} defendida!`, 'home');
              }
            }
          } else {
            startHighlightMoment(nextMoment.kind);
            return;
          }
        }

        if (g.sim.minute >= 90) {
          pushSimEvent(90, '🏁', `Fim de jogo! ${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr}`, 'neutral');
          finishGameNow();
        }
        return;
      }

      if (g.state === 'PRE_MATCH') {
        g.preMatchTimer -= dt;
        if (skipPreMatchRef.current || touchInputRef.current.anyActionJust || g.preMatchTimer <= 0) {
          skipPreMatchRef.current = false;
          setIsPreMatch(false);
          g.state = 'PLAYING';
          if (config.isFinal) {
            g.bannerText = 'GRANDE FINAL!';
            g.bannerSub = `${config.competitionLabel || 'Decisão'} · ${config.homeTeam.abbr} vs ${config.awayTeam.abbr}`;
            g.bannerTimer = 2.2;
            g.crowdExcite = 0.95;
            AudioFX.playFinalFanfare();
            AudioFX.playWhistle('kickoff');
            spawnConfetti(0, 0, config.homeTeam);
            spawnConfetti(0, 0, config.awayTeam);
            announce(
              pickPhrase([
                `COMEÇA A GRANDE FINAL! ${config.homeTeam.name} e ${config.awayTeam.name} disputam o título!`,
                `VALE A TAÇA! Apita o árbitro para a decisão entre ${config.homeTeam.name} e ${config.awayTeam.name}!`
              ]),
              true
            );
          } else {
            g.bannerText = 'BOLA ROLANDO!';
            g.bannerSub = `${config.homeTeam.abbr} vs ${config.awayTeam.abbr} · ${diff.label}`;
            g.bannerTimer = 1.5;
            AudioFX.playWhistle('kickoff');
            announce(
              pickPhrase([
                `Apita o árbitro! Começa ${config.homeTeam.name} e ${config.awayTeam.name}!`,
                `Autoriza o juiz! Bola rolando para ${config.homeTeam.name} x ${config.awayTeam.name}!`,
                `Vamos para o jogo! Saída de bola com o ${config.homeTeam.name}!`
              ]),
              true
            );
          }
        }
        return;
      }

      if (g.state === 'SET_PIECE') {
        const sp = g.setPiece;
        const taker = sp.taker;
        const atkDir = sp.side === 'home' ? 1 : -1;
        g.camX += (Math.max(-330, Math.min(300, g.ball.x - atkDir * 55)) - g.camX) * Math.min(1, dt * 5);
        g.camY += (Math.max(-110, Math.min(110, g.ball.y * 0.45)) - g.camY) * Math.min(1, dt * 5);

        const isHomeHuman = sp.side === 'home' && (lockedIdx === undefined || taker === g.activeHome);
        const isAwayHuman = sp.side === 'away' && hasHumanAway;
        const isHumanTaker = Boolean(taker && (isHomeHuman || isAwayHuman));

        if (isHumanTaker && taker) {
          const isRemoteGuestTaking = isAwayHuman && isOnlineHost;
          const mv = isHomeHuman
            ? getP1Move()
            : isRemoteGuestTaking
            ? { ix: remoteGuestInput.ix, iy: remoteGuestInput.iy }
            : getP2Move();
          const t = touchInputRef.current;
          const shootHeld = isHomeHuman
            ? keysHeld.has('Space') || keysHeld.has('KeyK') || keysHeld.has('KeyZ') || t.shootHeld
            : isRemoteGuestTaking
            ? remoteGuestInput.shootHeld
            : keysHeld.has('KeyM') || keysHeld.has('Numpad2') || keysHeld.has('Enter');
          const shootJust = isHomeHuman
            ? keysJust.has('Space') || keysJust.has('KeyK') || keysJust.has('KeyZ') || t.shootJust
            : isRemoteGuestTaking
            ? remoteGuestInput.shootJust
            : keysJust.has('KeyM') || keysJust.has('Numpad2') || keysJust.has('Enter');
          const shootRel = isHomeHuman
            ? p1ShootReleased || t.shootReleased
            : isRemoteGuestTaking
            ? remoteGuestInput.shootReleased
            : p2ShootReleased;
          const passJust = isHomeHuman
            ? keysJust.has('KeyJ') || keysJust.has('KeyX') || t.passJust
            : isRemoteGuestTaking
            ? remoteGuestInput.passJust
            : keysJust.has('KeyN') || keysJust.has('Numpad1');
          const throughJust = isHomeHuman
            ? keysJust.has('KeyH') || t.throughJust
            : isRemoteGuestTaking
            ? Boolean(remoteGuestInput.throughJust)
            : false;
          const crossJust = isHomeHuman
            ? keysJust.has('KeyL') || t.crossJust
            : isRemoteGuestTaking
            ? Boolean(remoteGuestInput.crossJust)
            : false;

          if (isRemoteGuestTaking) {
            remoteGuestInput.passJust = false;
            remoteGuestInput.throughJust = false;
            remoteGuestInput.crossJust = false;
            remoteGuestInput.shootJust = false;
            remoteGuestInput.shootReleased = false;
            remoteGuestInput.switchJust = false;
          }

          // Left/Right aims across the forward goal mouth; Up/Down adjusts curve/loft
          sp.aimY = Math.max(-1, Math.min(1, sp.aimY + mv.iy * dt * 1.45));
          if (sp.kind !== 'penalty') {
            sp.curve = Math.max(-1, Math.min(1, sp.curve + mv.ix * dt * 1.25));
          }

          const switchToReceiverInBox = (tx: number, ty: number) => {
            if (sp.side === 'home' && lockedIdx !== undefined) return;
            const cands = g.players.filter((p) => !p.ejected && p.side === sp.side && p !== taker && p.slot !== 'GOL');
            cands.sort((a, b) => Math.hypot(a.x - tx, a.y - ty) - Math.hypot(b.x - tx, b.y - ty));
            if (cands[0]) {
              if (sp.side === 'home') g.activeHome = cands[0];
              else if (hasHumanAway) g.activeAway = cands[0];
            }
          };

          if (sp.kind === 'corner') {
            if (passJust) {
              g.state = 'PLAYING';
              performPass(taker, atkDir * 0.72 + sp.curve * 0.35, (g.ball.y > 0 ? -0.75 : 0.75) + sp.aimY * 0.35, 'short');
              return;
            }
            if (throughJust) {
              g.state = 'PLAYING';
              performPass(taker, atkDir * 0.42, g.ball.y > 0 ? -0.95 : 0.95, 'through');
              return;
            }
            const charging = isHomeHuman ? g.p1Charging : g.p2Charging;
            const curPow = isHomeHuman ? g.p1Power : g.p2Power;
            if (!crossJust && (shootJust || (shootHeld && !charging))) {
              if (isHomeHuman) {
                g.p1Charging = true;
                g.p1Power = 0.25;
              } else {
                g.p2Charging = true;
                g.p2Power = 0.25;
              }
            }
            if (charging && shootHeld) {
              if (isHomeHuman) g.p1Power = Math.min(1, g.p1Power + dt * 1.6);
              else g.p2Power = Math.min(1, g.p2Power + dt * 1.6);
            }
            if (crossJust || (charging && (!shootHeld || shootRel))) {
              const pwr = crossJust ? 0.68 : curPow;
              g.p1Charging = false;
              g.p1Power = 0;
              g.p2Charging = false;
              g.p2Power = 0;
              g.state = 'PLAYING';
              const tx = (PITCH.halfW - 86 + sp.curve * 32) * atkDir;
              const ty = sp.aimY * 68;
              const dx = tx - g.ball.x;
              const dy = ty - g.ball.y;
              const dist = Math.hypot(dx, dy) || 1;
              const spd = Math.min(395, Math.max(230, dist * (1.18 + pwr * 0.38)));
              g.ball.prevTouchPlayer = taker;
              g.ball.lastTouchPlayer = taker;
              g.ball.lastTouchTeam = taker.side;
              g.ball.owner = null;
              g.ball.pickupCooldown = 0.2;
              g.ball.vx = (dx / dist) * spd;
              g.ball.vy = (dy / dist) * spd;
              g.ball.vz = 152 + pwr * 48;
              g.ball.curve = -Math.sign(g.ball.y || 1) * (42 + Math.abs(sp.curve) * 65);
              taker.action = 'kick';
              taker.actionTimer = 0.25;
              switchToReceiverInBox(tx, ty);
              AudioFX.playKick(0.75);
              spawnDust(g.ball.x, g.ball.y, 6, '#e2e8f0');
              announce(
                pickPhrase([
                  `Escanteio batido por ${taker.data.name} fechado na área!`,
                  `Levantamento na medida de ${taker.data.name}!`,
                  `${taker.data.name} cobra o escanteio com veneno!`
                ])
              );
              return;
            }
            return;
          }

          if (sp.kind === 'throw_in') {
            const edgeSign = g.ball.y >= 0 ? 1 : -1;
            const ax = atkDir * 0.45 + sp.curve * 0.85;
            const ay = -edgeSign * 0.75 + sp.aimY * 0.55;
            if (passJust || throughJust || crossJust || shootJust) {
              g.state = 'PLAYING';
              performPass(taker, ax, ay, crossJust || shootJust ? 'cross' : throughJust ? 'through' : 'short');
              return;
            }
            return;
          }

          if (sp.kind === 'free_kick') {
            if (passJust || throughJust || crossJust) {
              g.state = 'PLAYING';
              performPass(taker, atkDir, sp.aimY, crossJust ? 'cross' : throughJust ? 'through' : 'short');
              return;
            }
          }

          const charging = isHomeHuman ? g.p1Charging : g.p2Charging;
          const curPow = isHomeHuman ? g.p1Power : g.p2Power;
          if (shootJust || (shootHeld && !charging)) {
            if (isHomeHuman) {
              g.p1Charging = true;
              g.p1Power = 0.22;
            } else {
              g.p2Charging = true;
              g.p2Power = 0.22;
            }
          }
          if (charging && shootHeld) {
            if (isHomeHuman) g.p1Power = Math.min(1, g.p1Power + dt * 1.5);
            else g.p2Power = Math.min(1, g.p2Power + dt * 1.5);
          }
          if (charging && (!shootHeld || shootRel)) {
            const pwr = curPow;
            g.p1Charging = false;
            g.p1Power = 0;
            g.p2Charging = false;
            g.p2Power = 0;
            g.state = 'PLAYING';
            if (sp.kind === 'penalty' && sp.gk) {
              const diveSign = Math.random() < 0.42 ? -1 : Math.random() < 0.72 ? 1 : 0;
              if (diveSign !== 0) {
                sp.gk.action = 'dive';
                sp.gk.actionTimer = 0.42;
                sp.gk.diveDir = diveSign;
              }
            }
            performShot(taker, pwr, sp.aimY, false, sp.kind === 'free_kick' ? sp.curve * 165 : 0);
            if (isTraining) {
              g.training.shotLive = true;
              g.training.shotIdleTimer = 0;
              g.training.volleyScored = false;
            }
            return;
          }
        } else if (taker) {
          if (sp.kind === 'penalty') {
            const mv = getP1Move();
            if (mv.iy < 0) sp.gkChoice = -1;
            else if (mv.iy > 0) sp.gkChoice = 1;
          }
          sp.aiTimer -= dt;
          if (sp.aiTimer <= 0) {
            g.state = 'PLAYING';
            if (sp.kind === 'corner') {
              const tx = (PITCH.halfW - 80) * atkDir;
              const ty = (Math.random() - 0.5) * 62;
              const dx = tx - g.ball.x;
              const dy = ty - g.ball.y;
              const dist = Math.hypot(dx, dy) || 1;
              g.ball.prevTouchPlayer = taker;
              g.ball.lastTouchPlayer = taker;
              g.ball.lastTouchTeam = taker.side;
              g.ball.owner = null;
              g.ball.pickupCooldown = 0.2;
              g.ball.vx = (dx / dist) * 285;
              g.ball.vy = (dy / dist) * 285;
              g.ball.vz = 165;
              g.ball.curve = -Math.sign(g.ball.y || 1) * 45;
              taker.action = 'kick';
              taker.actionTimer = 0.24;
              AudioFX.playKick(0.7);
              announce(`Cruzamento na área de ${taker.data.name}!`);
              return;
            }
            if (sp.kind === 'throw_in') {
              performPass(taker, atkDir * 0.5, g.ball.y >= 0 ? -0.8 : 0.8, 'short');
              return;
            }
            if (sp.kind === 'penalty' && sp.gk && sp.gkChoice !== 0) {
              sp.gk.action = 'dive';
              sp.gk.actionTimer = 0.44;
              sp.gk.diveDir = sp.gkChoice;
            }
            const corner = (Math.random() < 0.5 ? -1 : 1) * (0.72 + Math.random() * 0.22);
            performShot(taker, 0.72 + Math.random() * 0.22, corner, false, sp.kind === 'free_kick' ? (Math.random() - 0.5) * 140 : 0);
          }
        }
        return;
      }

      if (g.state === 'GOAL_CELEBRATION') {
        g.stateTimer -= dt;
        const scorer = g.lastScorer;
        const variant = g.celebrateVariant;
        for (const pl of g.players) {
          if (pl.ejected) continue;
          if (pl.side === g.lastGoalTeam) {
            pl.action = 'celebrate';
            if (scorer && pl !== scorer) {
              const dx = scorer.x - pl.x;
              const dy = scorer.y - pl.y;
              const d = Math.hypot(dx, dy) || 1;
              if (d > 24) {
                pl.x += (dx / d) * 82 * dt;
                pl.y += (dy / d) * 82 * dt;
                pl.dirX = dx >= 0 ? 1 : -1;
              }
            } else {
              if (variant === 'airplane' || variant === 'slide') {
                pl.x += pl.dirX * (variant === 'slide' ? 58 : 48) * dt;
              } else if (variant === 'siuuu') {
                pl.x += pl.dirX * 32 * dt;
              } else if (variant === 'dance') {
                pl.y += Math.sin(pl.animTime * 1.5) * 28 * dt;
              }
            }
            pl.x = Math.max(-PITCH.halfW + 14, Math.min(PITCH.halfW - 14, pl.x));
            pl.y = Math.max(-PITCH.halfH + 14, Math.min(PITCH.halfH - 14, pl.y));
            pl.animTime += dt * 10;
            pl.frame = Math.floor(pl.animTime) % 4;
          } else {
            pl.action = 'idle';
          }
        }
        g.ball.x += g.ball.vx * dt;
        g.ball.y += g.ball.vy * dt;
        g.ball.vx *= 0.9;
        g.ball.vy *= 0.9;
        if (g.stateTimer <= 0) {
          if (g.replayFrames.length > 15 && !isTraining) {
            g.state = 'REPLAY';
            g.replayIdx = 0;
            g.replayAcc = 0;
            setIsReplay(true);
            announce('Veja o replay em câmera lenta!');
          } else if (isHighlights && g.highlightActive) {
            const team = g.lastGoalTeam === 'home' ? config.homeTeam : config.awayTeam;
            endHighlightToSim(
              `GOOOOL! ${g.lastScorer?.data.name || team.abbr}`,
              `${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr}`,
              '⚽',
              g.lastGoalTeam
            );
          } else {
            resetPositions(g.lastGoalTeam === 'home' ? 'away' : 'home');
            g.state = 'PLAYING';
            AudioFX.playWhistle('kickoff');
          }
        }
        return;
      }

      if (g.state === 'REPLAY') {
        g.replayAcc += rawDt * 19;
        while (g.replayAcc >= 1) {
          g.replayAcc -= 1;
          g.replayIdx++;
        }
        if (skipReplayRef.current || touchInputRef.current.anyActionJust || g.replayIdx >= g.replayFrames.length) {
          setIsReplay(false);
          skipReplayRef.current = false;
          g.replayBuffer = [];
          if (isHighlights && g.highlightActive) {
            const team = g.lastGoalTeam === 'home' ? config.homeTeam : config.awayTeam;
            endHighlightToSim(
              `GOOOOL! ${g.lastScorer?.data.name || team.abbr}`,
              `${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr}`,
              '⚽',
              g.lastGoalTeam
            );
          } else {
            resetPositions(g.lastGoalTeam === 'home' ? 'away' : 'home');
            g.state = 'PLAYING';
            AudioFX.playWhistle('kickoff');
          }
        }
        return;
      }

      if (g.state === 'RESTART_FREEZE') {
        g.stateTimer -= dt;
        if (g.stateTimer <= 0) {
          g.state = 'PLAYING';
          AudioFX.playWhistle('foul');
        }
        return;
      }

      if (isHighlights && g.highlightActive) {
        const hl = g.highlightActive;
        hl.timer += dt;
        if (!hl.isDefense) {
          if (g.ball.owner?.side === 'away') {
            if (g.ball.owner.slot === 'GOL') {
              hl.gkHoldTimer += dt;
              if (hl.gkHoldTimer > 0.72) {
                endHighlightToSim('Defesa do goleiro!', `${g.ball.owner.data.name} encaixa a bola`, '🧤', 'away');
                return;
              }
            } else if (g.ball.x < 45) {
              hl.loseBallTimer += dt;
              if (hl.loseBallTimer > 0.55) {
                endHighlightToSim('Zaga afastou o perigo', `${config.awayTeam.abbr} recupera a posse`, '🛡️', 'away');
                return;
              }
            }
          } else {
            hl.loseBallTimer = 0;
            hl.gkHoldTimer = 0;
          }
          if (hl.timer >= hl.maxTimer && !(g.ball.vx > 140 && g.ball.x > 260)) {
            endHighlightToSim('Chance encerrada', 'Defesa adversária fecha os espaços', '⏱️', 'neutral');
            return;
          }
        } else {
          if (g.ball.owner?.side === 'home') {
            if (g.ball.owner.slot === 'GOL') {
              hl.gkHoldTimer += dt;
              if (hl.gkHoldTimer > 0.65) {
                endHighlightToSim('DEFESAÇA DO GOLEIRO!', `${g.ball.owner.data.name} salva o time`, '🧤', 'home');
                return;
              }
            } else if (g.ball.x > -85) {
              hl.loseBallTimer += dt;
              if (hl.loseBallTimer > 0.45) {
                endHighlightToSim('Perigo afastado!', 'Corte perfeito da defesa', '🛡️', 'home');
                return;
              }
            }
          } else if (!g.ball.owner && g.ball.x > 20) {
            endHighlightToSim('Bola afastada!', 'Defesa alivia o perigo', '🛡️', 'home');
            return;
          } else {
            hl.loseBallTimer = 0;
            hl.gkHoldTimer = 0;
          }
          if (hl.timer >= hl.maxTimer) {
            endHighlightToSim('Pressão contida!', 'Ataque adversário neutralizado', '🛡️', 'home');
            return;
          }
        }
      } else if (!isTraining) {
        g.elapsed += dt;
        if (!g.halftimeDone && g.elapsed >= matchDuration * 0.5 && g.state === 'PLAYING') {
          g.halftimeDone = true;
          for (const pl of g.players) {
            if (!pl.ejected) pl.stamina = Math.min(100, pl.stamina + 18);
          }
          g.bannerText = '2º TEMPO!';
          g.bannerSub = `${config.homeTeam.abbr} ${g.homeScore} x ${g.awayScore} ${config.awayTeam.abbr} · Fôlego recuperado`;
          g.bannerTimer = 1.6;
          AudioFX.playWhistle('halftime');
          announce(
            pickPhrase([
              'Começa o segundo tempo! Jogadores recuperam o fôlego!',
              'Bola rolando para a etapa complementar! Tudo pode acontecer!'
            ]),
            true
          );
        }
        if (g.state === 'PLAYING' && g.elapsed >= g.nextChantAt) {
          if (config.isFinal || g.crowdExcite > 0.35 || g.elapsed >= matchDuration * 0.7) {
            AudioFX.playCrowdChant();
          }
          g.nextChantAt = g.elapsed + (config.isFinal ? 11 : 15) + Math.random() * 5;
        }
        if (!g.lateDramaDone && g.elapsed >= matchDuration * 0.78 && g.state === 'PLAYING') {
          g.lateDramaDone = true;
          if (Math.abs(g.homeScore - g.awayScore) <= 1) {
            g.crowdExcite = Math.max(g.crowdExcite, 0.88);
            AudioFX.playCrowdChant();
            announce(
              pickPhrase([
                g.homeScore === g.awayScore
                  ? 'Reta final eletrizante! Tudo empatado, quem marcar leva!'
                  : 'Minutos finais dramáticos! A torcida empurra o time no estádio!',
                'Coração na boca nos instantes decisivos da partida!'
              ]),
              true
            );
          }
        }
        if (g.elapsed >= matchDuration) {
          finishGameNow();
          return;
        }
      }

      if (g.ball.owner) {
        if (g.ball.owner.side === 'home') g.homePossTime += dt;
        else g.awayPossTime += dt;
      }
      if (g.ball.pickupCooldown > 0) g.ball.pickupCooldown -= dt;

      const p1Move = getP1Move();
      const tIn = touchInputRef.current;
      const homeHasBall = g.ball.owner && g.ball.owner.side === 'home';
      const p1ShiftJust =
        keysJust.has('ShiftLeft') ||
        keysJust.has('ShiftRight') ||
        keysJust.has('KeyQ') ||
        keysJust.has('Tab') ||
        tIn.switchJust;
      const p1SprintHeld = keysHeld.has('ShiftLeft') || keysHeld.has('ShiftRight') || tIn.sprintHeld;
      const p1ShortPass = keysJust.has('KeyJ') || keysJust.has('KeyX') || tIn.passJust;
      const p1ThroughPass = keysJust.has('KeyH') || tIn.throughJust;
      const p1CrossPass = keysJust.has('KeyL') || tIn.crossJust;
      const p1ShootHeld = keysHeld.has('Space') || keysHeld.has('KeyK') || keysHeld.has('KeyZ') || tIn.shootHeld;
      const p1ShootJust = keysJust.has('Space') || keysJust.has('KeyK') || keysJust.has('KeyZ') || tIn.shootJust;
      const p1ShieldJust = keysJust.has('KeyC') || keysJust.has('KeyE') || tIn.shieldJust;
      const p1ShieldHeld = keysHeld.has('KeyC') || keysHeld.has('KeyE') || tIn.shieldHeld;

      if (homeHasBall && lockedIdx === undefined) g.activeHome = g.ball.owner;
      const p1 = g.activeHome;
      g.passTarget =
        p1 && g.ball.owner === p1 && g.state === 'PLAYING'
          ? findPassTarget(p1, p1Move.ix, p1Move.iy)
          : null;

      if (g.p1Buffer) {
        g.p1Buffer.ttl -= dt;
        if (g.p1Buffer.ttl <= 0) g.p1Buffer = null;
      }

      if (p1ShiftJust && !homeHasBall) {
        switchClosest('home');
      }

      if (p1 && g.ball.owner === p1) {
        g.p1Buffer = null;
        if (p1ShieldJust && p1.feintCooldown <= 0) {
          const isFlick = ((p1Move.ix * p1.dirX > 0.35) || p1SprintHeld) && p1.stamina > 20;
          let stunnedOpp = false;
          if (isFlick) {
            // Chapéu / Sombrero Flick over marker
            const fwdX = Math.abs(p1Move.ix) > 0.15 ? Math.sign(p1Move.ix) : p1.dirX >= 0 ? 1 : -1;
            g.ball.owner = null;
            g.ball.pickupCooldown = 0.24;
            g.ball.prevTouchPlayer = p1;
            g.ball.lastTouchPlayer = p1;
            g.ball.lastTouchTeam = p1.side;
            g.ball.vx = fwdX * 148;
            g.ball.vy = p1Move.iy * 58;
            g.ball.vz = 152;
            g.ball.curve = 0;
            p1.x = Math.max(-PITCH.halfW + 12, Math.min(PITCH.halfW - 12, p1.x + fwdX * 18));
            p1.y = Math.max(-PITCH.halfH + 12, Math.min(PITCH.halfH - 12, p1.y + p1Move.iy * 8));
            p1.feintCooldown = 0.72;
            p1.stamina = Math.max(15, p1.stamina - 8);
            for (const opp of g.players) {
              if (!opp.ejected && opp.side !== p1.side && Math.hypot(opp.x - p1.x, opp.y - p1.y) < 44) {
                opp.stunTimer = Math.max(opp.stunTimer, 0.38);
                stunnedOpp = true;
              }
            }
            AudioFX.playDribble(true);
            spawnDust(p1.x, p1.y, 6, '#bae6fd');
            if (stunnedOpp || Math.random() < 0.6) {
              announce(
                pickPhrase([
                  `CHAPÉU ESPETACULAR DE ${p1.data.name.toUpperCase()}!`,
                  `OLHA A CARRETILHA DE ${p1.data.name}! Que categoria!`,
                  `Por cobertura! Drible mágico de ${p1.data.name}!`
                ])
              );
            }
          } else {
            // Elástico / Corte Seco lateral burst
            const fdirY = p1Move.iy !== 0 ? Math.sign(p1Move.iy) : p1.y > 0 ? -1 : 1;
            p1.y = Math.max(-PITCH.halfH + 12, Math.min(PITCH.halfH - 12, p1.y + fdirY * 22));
            p1.x = Math.max(-PITCH.halfW + 12, Math.min(PITCH.halfW - 12, p1.x + p1.dirX * 16));
            p1.feintCooldown = 0.56;
            p1.stamina = Math.max(15, p1.stamina - 5);
            for (const opp of g.players) {
              if (!opp.ejected && opp.side !== p1.side && Math.hypot(opp.x - p1.x, opp.y - p1.y) < 36) {
                opp.stunTimer = Math.max(opp.stunTimer, 0.28);
                stunnedOpp = true;
              }
            }
            AudioFX.playDribble(false);
            spawnDust(p1.x, p1.y, 5, '#fef08a');
            if (stunnedOpp) {
              announce(
                pickPhrase([
                  `ELÁSTICO DESCONCERTANTE de ${p1.data.name}!`,
                  `Corte seco! ${p1.data.name} deixou a marcação na saudade!`,
                  `Drible curto genial de ${p1.data.name}!`
                ])
              );
            }
          }
        }
        if (p1ShieldHeld) {
          p1.shieldTimer = 0.16;
        }

        if (p1ShortPass || p1ThroughPass || p1CrossPass) {
          g.p1Charging = false;
          g.p1Power = 0;
          const kind = p1CrossPass ? 'cross' : p1ThroughPass ? 'through' : 'short';
          performPass(p1, p1Move.ix, p1Move.iy, kind);
        } else {
          if (p1ShootJust || (p1ShootHeld && !g.p1Charging)) {
            g.p1Charging = true;
            g.p1Power = 0.22;
          }
          if (g.p1Charging && p1ShootHeld) g.p1Power = Math.min(1, g.p1Power + dt * 2.15);
          if (g.p1Charging && (!p1ShootHeld || p1ShootReleased || tIn.shootReleased)) {
            performShot(p1, g.p1Power, p1Move.iy);
            if (isTraining) {
              g.training.shotLive = true;
              g.training.shotIdleTimer = 0;
              g.training.volleyScored = false;
            }
            g.p1Charging = false;
            g.p1Power = 0;
          }
        }
      } else {
        g.p1Charging = false;
        g.p1Power = 0;
        const p1DistToBall = p1 ? Math.hypot(p1.x - g.ball.x, p1.y - g.ball.y) : 999;
        const ballFreeAndClose = !g.ball.owner && p1DistToBall < 130;

        if (lockedIdx !== undefined && homeHasBall && g.ball.owner && p1 && g.ball.owner !== p1) {
          if (p1ShortPass || p1ThroughPass || p1CrossPass) {
            const carrier = g.ball.owner;
            const kind = p1CrossPass ? 'cross' : p1ThroughPass ? 'through' : 'short';
            carrier.aiPassCooldown = 0.35;
            performPass(carrier, p1.x - carrier.x, p1.y - carrier.y, kind);
          }
        } else if ((p1ShortPass || p1ThroughPass || p1CrossPass) && ballFreeAndClose) {
          g.p1Buffer = {
            kind: p1CrossPass ? 'cross' : p1ThroughPass ? 'through' : 'short',
            aimX: p1Move.ix,
            aimY: p1Move.iy,
            ttl: 0.36
          };
        } else if (isTraining && (p1ShortPass || p1ThroughPass || p1CrossPass) && p1) {
          if (p1DistToBall < 140) {
            g.p1Buffer = {
              kind: p1CrossPass ? 'cross' : p1ThroughPass ? 'through' : 'short',
              aimX: p1Move.ix,
              aimY: p1Move.iy,
              ttl: 0.36
            };
          }
        } else if (p1ShortPass && !p1ShiftJust) {
          switchClosest('home');
        }

        if (p1ShootJust && p1 && p1.slot !== 'GOL' && !p1.ejected) {
          if (!g.ball.owner && g.ball.z > 5 && p1DistToBall < 54) {
            performShot(p1, 0.94, p1Move.iy, true);
            if (isTraining) {
              g.training.shotLive = true;
              g.training.shotIdleTimer = 0;
              g.training.volleyScored = true;
            }
          } else if (ballFreeAndClose && p1DistToBall < 105) {
            g.p1Buffer = { kind: 'shot', aimX: p1Move.ix, aimY: p1Move.iy, ttl: 0.34 };
          } else {
            performTackle(p1);
          }
        }
      }

      if (hasHumanAway) {
        const p2Move = isOnlineHost ? { ix: remoteGuestInput.ix, iy: remoteGuestInput.iy } : getP2Move();
        const p2Switch = isOnlineHost
          ? remoteGuestInput.switchJust
          : keysJust.has('ControlRight') || keysJust.has('Comma');
        const p2Pass = isOnlineHost
          ? remoteGuestInput.passJust
          : keysJust.has('KeyN') || keysJust.has('Numpad1');
        const p2Through = isOnlineHost ? Boolean(remoteGuestInput.throughJust) : false;
        const p2Cross = isOnlineHost ? Boolean(remoteGuestInput.crossJust) : false;
        const p2ShootHeld = isOnlineHost
          ? remoteGuestInput.shootHeld
          : keysHeld.has('KeyM') || keysHeld.has('Numpad2') || keysHeld.has('Enter');
        const p2ShootJust = isOnlineHost
          ? remoteGuestInput.shootJust
          : keysJust.has('KeyM') || keysJust.has('Numpad2') || keysJust.has('Enter');
        const p2Rel = isOnlineHost ? remoteGuestInput.shootReleased : p2ShootReleased;

        if (isOnlineHost) {
          remoteGuestInput.switchJust = false;
          remoteGuestInput.passJust = false;
          remoteGuestInput.throughJust = false;
          remoteGuestInput.crossJust = false;
          remoteGuestInput.shootJust = false;
          remoteGuestInput.shootReleased = false;
        }

        if (g.ball.owner && g.ball.owner.side === 'away') g.activeAway = g.ball.owner;
        const p2 = g.activeAway;

        if (p2Switch) switchClosest('away');

        if (p2 && g.ball.owner === p2) {
          if (p2Pass || p2Through || p2Cross) {
            g.p2Charging = false;
            g.p2Power = 0;
            performPass(p2, p2Move.ix, p2Move.iy, p2Cross ? 'cross' : p2Through ? 'through' : 'short');
          } else {
            if (p2ShootJust || (p2ShootHeld && !g.p2Charging)) {
              g.p2Charging = true;
              g.p2Power = 0.16;
            }
            if (g.p2Charging && p2ShootHeld) g.p2Power = Math.min(1, g.p2Power + dt * 1.75);
            if (g.p2Charging && (!p2ShootHeld || p2Rel)) {
              performShot(p2, g.p2Power, p2Move.iy);
              g.p2Charging = false;
              g.p2Power = 0;
            }
          }
        } else {
          g.p2Charging = false;
          g.p2Power = 0;
          if (p2Pass && !p2Switch) switchClosest('away');
          if (p2ShootJust && p2 && p2.slot !== 'GOL' && !p2.ejected) {
            if (!g.ball.owner && g.ball.z > 9 && Math.hypot(p2.x - g.ball.x, p2.y - g.ball.y) < 30) {
              performShot(p2, 0.88, p2Move.iy, true);
            } else {
              performTackle(p2);
            }
          }
        }
      }

      const rtx = Math.max(-360, Math.min(360, g.ball.x * 0.72));
      const rty = Math.max(-195, Math.min(195, g.ball.y - 68));
      const rdx = rtx - g.ref.x;
      const rdy = rty - g.ref.y;
      const rdist = Math.hypot(rdx, rdy);
      if (rdist > 14) {
        g.ref.x += (rdx / rdist) * 95 * dt;
        g.ref.y += (rdy / rdist) * 95 * dt;
        g.ref.dirX = rdx >= 0 ? 1 : -1;
        g.ref.animTime += dt * 8;
        g.ref.frame = Math.floor(g.ref.animTime) % 4;
      } else {
        g.ref.frame = 0;
      }

      let foulTriggered = false;
      for (const pl of g.players) {
        if (pl.ejected || foulTriggered) continue;
        if (pl.tackleCooldown > 0) pl.tackleCooldown -= dt;
        if (pl.stunTimer > 0) pl.stunTimer -= dt;
        if (pl.aiPassCooldown > 0) pl.aiPassCooldown -= dt;
        if (pl.shieldTimer > 0) pl.shieldTimer -= dt;
        if (pl.feintCooldown > 0) pl.feintCooldown -= dt;

        if (pl.actionTimer > 0) {
          pl.actionTimer -= dt;
          if (pl.actionTimer <= 0) pl.action = 'idle';
        }

        if (pl.action === 'tackle') {
          pl.x += pl.vx * dt;
          pl.y += pl.vy * dt;
          pl.vx *= 0.92;
          pl.vy *= 0.92;
          if (g.ball.owner && g.ball.owner.side !== pl.side) {
            const victim = g.ball.owner;
            if (Math.hypot(pl.x - victim.x, pl.y - victim.y) < 20) {
              const dotDir = pl.dirX * victim.dirX + pl.dirY * victim.dirY;
              const fromBehind = dotDir > 0.6 && (pl.x - victim.x) * victim.dirX < -8;
              const distToBall = Math.hypot(pl.x - g.ball.x, pl.y - g.ball.y);
              if ((fromBehind && Math.random() < 0.25) || (distToBall > 22 && Math.random() < 0.08)) {
                callFoul(pl, victim, fromBehind);
                foulTriggered = true;
                break;
              }
              victim.stunTimer = 0.45;
              g.ball.owner = pl;
              g.ball.pickupCooldown = 0.18;
              g.ball.lastTouchTeam = pl.side;
              g.ball.lastTouchPlayer = pl;
              if (pl.side === 'home') {
                g.userTackles++;
                if (lockedIdx === undefined) g.activeHome = pl;
                announce(
                  pickPhrase([
                    `Desarme firme de ${pl.data.name}!`,
                    `Na bola! ${pl.data.name} rouba bonito!`,
                    `Corte providencial de ${pl.data.name}!`
                  ])
                );
              } else if (hasHumanAway) {
                g.activeAway = pl;
              }
              g.hitstop = 0.035;
              triggerShake(4.8, 0.14);
              spawnDust(pl.x, pl.y, 6, '#e2e8f0');
            }
          } else if (!g.ball.owner && g.ball.z < 18 && Math.hypot(pl.x - g.ball.x, pl.y - g.ball.y) < 20) {
            g.ball.owner = pl;
            g.ball.vx = pl.dirX * 80;
            g.ball.vy = pl.dirY * 80;
            if (pl.side === 'home' && lockedIdx === undefined) g.activeHome = pl;
          }
          pl.x = Math.max(-PITCH.halfW - 14, Math.min(PITCH.halfW + 14, pl.x));
          pl.y = Math.max(-PITCH.halfH - 10, Math.min(PITCH.halfH + 10, pl.y));
          continue;
        }

        if (pl.action === 'dive') {
          const gkDiveMult = pl.side === 'away' ? diff.gkSpeedMult : 0.96;
          const diveSpd = (182 + (pl.data.ovr - 75) * 1.8) * gkDiveMult;
          const gkLineX = pl.side === 'home' ? -PITCH.halfW + 16 : PITCH.halfW - 16;
          pl.x += (gkLineX - pl.x) * Math.min(1, dt * 8);
          pl.y += pl.diveDir * diveSpd * dt;
          pl.x = Math.max(-PITCH.halfW - 14, Math.min(PITCH.halfW + 14, pl.x));
          pl.y = Math.max(-PITCH.goalHalfW - 22, Math.min(PITCH.goalHalfW + 22, pl.y));
          continue;
        }

        if (pl.stunTimer > 0) {
          pl.vx *= 0.82;
          pl.vy *= 0.82;
          pl.x += pl.vx * dt;
          pl.y += pl.vy * dt;
          pl.action = 'idle';
          continue;
        }

        let mx = 0;
        let my = 0;
        let spd = pl.speed;
        let sprinting = false;

        if (pl === g.activeHome && pl.slot !== 'GOL') {
          const m = getP1Move();
          mx = m.ix;
          my = m.iy;
          if (
            mx === 0 &&
            my === 0 &&
            !g.ball.owner &&
            g.ball.lastTouchTeam === 'home' &&
            !(isTraining && g.training.waitingReset)
          ) {
            const dBall = Math.hypot(g.ball.x - pl.x, g.ball.y - pl.y);
            if (dBall > 6 && dBall < 85) {
              mx = (g.ball.x - pl.x) / dBall;
              my = (g.ball.y - pl.y) / dBall;
            }
          }
          if (g.ball.owner === pl) spd *= 0.985;
          if (p1SprintHeld && pl.stamina > 12 && (mx !== 0 || my !== 0)) {
            spd *= 1.3;
            sprinting = true;
          }
          if (pl.shieldTimer > 0) spd *= 0.72;
        } else if (hasHumanAway && pl === g.activeAway && pl.slot !== 'GOL') {
          const m = isOnlineHost ? { ix: remoteGuestInput.ix, iy: remoteGuestInput.iy } : getP2Move();
          mx = m.ix;
          my = m.iy;
          if (g.ball.owner === pl) spd *= 0.96;
          if (isOnlineHost && remoteGuestInput.sprint && pl.stamina > 12 && (mx !== 0 || my !== 0)) {
            spd *= 1.28;
            sprinting = true;
          }
        } else if (pl.slot === 'GOL') {
          const gkX = pl.side === 'home' ? -PITCH.halfW + 16 : PITCH.halfW - 16;
          const trackY = !g.ball.owner && ((pl.side === 'home' && g.ball.vx < -95) || (pl.side === 'away' && g.ball.vx > 95))
            ? g.ball.y + g.ball.vy * Math.min(0.45, Math.abs(gkX - g.ball.x) / Math.max(95, Math.abs(g.ball.vx)))
            : g.ball.y * 0.76;
          const targetY = Math.max(-PITCH.goalHalfW + 6, Math.min(PITCH.goalHalfW - 6, trackY));
          const dx = gkX - pl.x;
          const dy = targetY - pl.y;
          const d = Math.hypot(dx, dy);
          if (d > 2) {
            mx = dx / d;
            my = dy / d;
          }
          spd *= (pl.side === 'away' ? diff.gkSpeedMult : 0.96) * 0.95;
          pl.dirX = pl.side === 'home' ? 1 : -1;

          if (g.ball.owner === pl && pl.aiPassCooldown <= 0) {
            const { target } = pickBotPassOption(pl);
            if (target) {
              performPass(pl, target.x - pl.x, target.y - pl.y, 'short');
            } else {
              performPass(pl, pl.side === 'home' ? 1 : -1, (Math.random() - 0.5) * 0.7, 'short');
            }
          } else if (!g.ball.owner) {
            const headingToGoal = pl.side === 'home' ? g.ball.vx < -115 : g.ball.vx > 115;
            const distToLine = Math.abs(gkX - g.ball.x);
            if (headingToGoal && distToLine < 235) {
              const eta = distToLine / Math.max(115, Math.abs(g.ball.vx));
              const predY = g.ball.y + g.ball.vy * eta + 0.5 * g.ball.curve * eta * eta;
              if (
                eta < 0.56 &&
                Math.abs(predY - pl.y) > 9 &&
                Math.abs(predY) < PITCH.goalHalfW + 14
              ) {
                pl.action = 'dive';
                pl.actionTimer = 0.44;
                pl.diveDir = predY > pl.y ? 1 : -1;
              }
            }
          }
        } else {
          const ai = computeAI(pl);
          mx = ai.mx;
          my = ai.my;
          spd = ai.spd || pl.speed * 0.9;
        }

        const mlen = Math.hypot(mx, my);
        if (mlen > 0.05) {
          const nx = mx / mlen;
          const ny = my / mlen;
          const drain = sprinting ? 18 : 3.2;
          pl.stamina = Math.max(12, pl.stamina - dt * drain);
          const stamFactor = 0.88 + (pl.stamina / 100) * 0.14;
          pl.vx = nx * spd * stamFactor;
          pl.vy = ny * spd * stamFactor;
          if (Math.abs(nx) > 0.05) {
            pl.dirX = nx;
          } else if (Math.abs(pl.dirX) < 0.01) {
            pl.dirX = pl.side === 'home' ? 1 : -1;
          } else {
            pl.dirX = Math.sign(pl.dirX) * 0.02;
          }
          pl.dirY = ny;
          pl.x += pl.vx * dt;
          pl.y += pl.vy * dt;
          const keepAction =
            pl.action === 'kick' ||
            pl.action === 'volley' ||
            pl.action === 'bicycle' ||
            pl.action === 'diving_header' ||
            pl.action === 'scorpion';
          if (!keepAction) pl.action = 'run';
          pl.animTime += dt * (sprinting ? 14 : 10);
          pl.frame = Math.floor(pl.animTime) % 4;
        } else {
          pl.stamina = Math.min(100, pl.stamina + dt * 10);
          pl.vx = 0;
          pl.vy = 0;
          if (pl.action === 'run') pl.action = 'idle';
          pl.frame = 0;
        }

        pl.x = Math.max(-PITCH.halfW - 14, Math.min(PITCH.halfW + 14, pl.x));
        pl.y = Math.max(-PITCH.halfH - 10, Math.min(PITCH.halfH + 10, pl.y));
      }

      if (foulTriggered) return;

      for (let i = 0; i < g.players.length; i++) {
        const a = g.players[i];
        if (a.ejected) continue;
        for (let j = i + 1; j < g.players.length; j++) {
          const b = g.players[j];
          if (b.ejected) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 0.01 && dist < 16) {
            const push = (16 - dist) * 0.5;
            a.x -= (dx / dist) * push;
            a.y -= (dy / dist) * push;
            b.x += (dx / dist) * push;
            b.y += (dy / dist) * push;
          }
        }
      }

      const b = g.ball;
      if (b.owner) {
        const ow = b.owner;
        const len = Math.hypot(ow.dirX, ow.dirY) || 1;
        const bob = ow.action === 'run' ? Math.sin(ow.animTime * 1.4) * 2.5 : 0;
        b.x = ow.x + (ow.dirX / len) * (10 + bob);
        b.y = ow.y + (ow.dirY / len) * (7 + bob * 0.5);
        b.z = 0;
        b.vx = ow.vx;
        b.vy = ow.vy;
        b.vz = 0;
        b.curve = 0;
        b.spin += Math.hypot(ow.vx, ow.vy) * dt * 0.08;

        for (const other of g.players) {
          if (other.ejected) continue;
          if (other.side !== ow.side && other.stunTimer <= 0 && b.pickupCooldown <= 0) {
            const d = Math.hypot(other.x - b.x, other.y - b.y);
            const shieldPenalty = ow.shieldTimer > 0 ? -4.5 : 0;
            const dribbleBonus = Math.hypot(ow.vx, ow.vy) > 65 ? -1.5 : 0;
            const dribSkill = ow.data.dribbling ?? ow.data.ovr;
            const weakControlBonus = dribSkill < 73 ? (73 - dribSkill) * 0.16 : 0;
            const stealR =
              (other.slot === 'GOL' ? 16 : other.side === 'away' ? 9 + diff.punishFactor * 2.5 : 11) +
              shieldPenalty +
              dribbleBonus +
              weakControlBonus;
            if (ow.shieldTimer > 0 && d < 14 && d >= stealR) {
              other.x += (other.x - ow.x) * 0.14;
              other.y += (other.y - ow.y) * 0.14;
            }
            if (d < stealR) {
              ow.stunTimer = 0.28;
              b.owner = other;
              b.pickupCooldown = 0.24;
              b.lastTouchTeam = other.side;
              b.lastTouchPlayer = other;
              if (other.slot === 'GOL') other.aiPassCooldown = 0.55;
              if (other.side === 'home' && other.slot !== 'GOL' && lockedIdx === undefined) g.activeHome = other;
              if (other.side === 'away' && other.slot !== 'GOL' && hasHumanAway) g.activeAway = other;
              AudioFX.playKick(0.2);
              break;
            }
          }
        }
      } else {
        const prevBx = b.x;
        const prevBy = b.y;
        if (Math.abs(b.curve) > 1) {
          b.vy += b.curve * dt;
          b.curve *= Math.pow(0.55, dt);
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.vz -= 360 * dt;
        if (b.z <= 0) {
          b.z = 0;
          if (Math.abs(b.vz) > 22) {
            b.vz = -b.vz * 0.52;
            b.vx *= weather === 'rain' ? 0.94 : 0.88;
            b.vy *= weather === 'rain' ? 0.94 : 0.88;
            if (weather === 'rain') spawnDust(b.x, b.y, 3, '#cbd5e1');
          } else {
            b.vz = 0;
            const turfFriction = weather === 'rain' ? 0.36 : 0.26;
            b.vx *= Math.pow(turfFriction, dt);
            b.vy *= Math.pow(turfFriction, dt);
          }
        } else {
          b.vx *= Math.pow(0.75, dt);
          b.vy *= Math.pow(0.75, dt);
        }

        const speed = Math.hypot(b.vx, b.vy);
        b.spin += speed * dt * 0.085;

        // Free kick glowing corner targets check
        if (isTraining && trainingModeRef.current === 'free_kicks' && !g.training.waitingReset) {
          const targetYs = [-PITCH.goalHalfW + 14, PITCH.goalHalfW - 14];
          targetYs.forEach((ty, ti) => {
            if (!g.training.targetHits[ti] && Math.abs(b.x - PITCH.halfW) < 16 && Math.abs(b.y - ty) < 16 && b.z >= 10 && b.z <= PITCH.goalHeight) {
              g.training.targetHits[ti] = true;
              AudioFX.playTargetHit();
              spawnDust(PITCH.halfW, ty, 12, '#facc15');
            }
          });
        }

        // If drill shot stopped or saved in non-free training mode, trigger reset
        if (isTraining && trainingModeRef.current !== 'free' && g.training.shotLive && !g.training.waitingReset) {
          if (speed < 36 && b.z < 2) {
            g.training.shotIdleTimer += dt;
            if (g.training.shotIdleTimer > 0.55) {
              g.training.attempts++;
              g.training.streak = 0;
              if (trainingModeRef.current === 'penalties') g.training.penHistory.push('miss');
              g.bannerText = 'DEFENDEU / PAROU!';
              g.bannerSub = 'Preparando próxima tentativa...';
              g.bannerTimer = 1.0;
              g.training.waitingReset = true;
              g.training.resetTimer = 1.05;
            }
          }
        }

        if (b.pickupCooldown <= 0 && b.z <= PITCH.goalHeight + 4 && !(isTraining && g.training.waitingReset)) {
          for (let i = 0; i < g.players.length; i++) {
            const pl = g.players[i];
            if (pl.ejected || pl.stunTimer > 0) continue;
            const isGk = pl.slot === 'GOL';
            if (!isGk && b.z >= 24) continue;
            const r = isGk ? (pl.action === 'dive' ? 19 : 14) : 13;
            const hitDist = distToSeg(pl.x, pl.y, prevBx, prevBy, b.x, b.y);
            if (hitDist < r) {
              if (pl.offsideFlagged && b.lastTouchTeam === pl.side) {
                pl.offsideFlagged = false;
                for (const x of g.players) x.offsideFlagged = false;
                const oppSide = pl.side === 'home' ? 'away' : 'home';
                g.bannerText = 'IMPEDIMENTO!';
                g.bannerSub = `${pl.data.name} estava adiantado`;
                g.bannerTimer = 1.3;
                announce(`Impedimento marcado! ${pl.data.name} estava em posição irregular.`, true);
                setupSetPiece('free_kick', oppSide, Math.max(-440, Math.min(440, pl.x)), pl.y);
                return;
              }
              for (const x of g.players) x.offsideFlagged = false;

              if (isTraining && trainingModeRef.current !== 'free' && pl.side === 'away') {
                if (isGk && speed > 215 && (b.z > 24 || Math.abs(b.y) > PITCH.goalHalfW * 0.58) && Math.random() < 0.55) {
                  b.pickupCooldown = 0.14;
                  continue;
                }
                g.training.attempts++;
                g.training.streak = 0;
                if (trainingModeRef.current === 'penalties') g.training.penHistory.push('miss');
                g.bannerText = isGk ? 'GRANDE DEFESA!' : 'NA BARREIRA!';
                g.bannerSub = 'Preparando próxima tentativa...';
                g.bannerTimer = 1.0;
                g.training.waitingReset = true;
                g.training.resetTimer = 1.1;
                b.vx = -120;
                b.vy = (Math.random() - 0.5) * 90;
                b.vz = 35;
                b.pickupCooldown = 0.4;
                AudioFX.playKick(0.4);
                break;
              }

              if (isGk && speed > 175) {
                const ovrSaveAdj = (pl.data.ovr - 75) * 0.007;
                const cornerPenalty = Math.abs(b.y) > PITCH.goalHalfW * 0.58 ? 0.14 : 0;
                const heightPenalty = b.z > 22 ? 0.12 : 0;
                const speedPenalty = speed > 300 ? 0.12 : 0;
                const saveChance = Math.max(
                  0.18,
                  Math.min(
                    0.74,
                    (pl.side === 'away' ? 0.28 + diff.gkSaveBonus : 0.4) +
                      ovrSaveAdj -
                      cornerPenalty -
                      heightPenalty -
                      speedPenalty
                  )
                );
                if (Math.random() >= saveChance) {
                  // Shot beats the keeper's fingertips instead of being grabbed
                  b.vx *= 0.9;
                  b.vy *= 0.9;
                  b.pickupCooldown = 0.18;
                  continue;
                }
                if (speed > 225 || pl.action === 'dive') {
                  b.x = pl.side === 'home' ? -PITCH.halfW + 24 : PITCH.halfW - 24;
                  b.vx = (pl.side === 'home' ? 1 : -1) * (170 + Math.random() * 55);
                  b.vy = (pl.y >= 0 ? 1 : -1) * (95 + Math.random() * 75);
                  b.vz = 42;
                  b.curve = 0;
                  b.pickupCooldown = 0.26;
                  AudioFX.playKick(0.48);
                  triggerSlowMo(0.48, 0.34);
                  spawnDust(b.x, b.y, 7, '#ffffff');
                  announce(
                    pickPhrase([
                      `ESPALMA ${pl.data.name.toUpperCase()}! DEFESAÇA ESPETACULAR!`,
                      `MILAGRE DE ${pl.data.name.toUpperCase()}! Salvou lá no cantinho!`,
                      `VOOU BONITO ${pl.data.name.toUpperCase()}! Que defesa incrível!`
                    ]),
                    true
                  );
                  break;
                }
              }

              b.prevTouchPlayer = b.lastTouchPlayer;
              b.owner = pl;
              b.lastTouchTeam = pl.side;
              b.lastTouchPlayer = pl;
              b.pickupCooldown = 0.14;
              if (isGk) pl.aiPassCooldown = 0.45;
              else if (pl !== g.activeHome && (!hasHumanAway || pl !== g.activeAway)) pl.aiPassCooldown = 0.18;
              if (pl.side === 'home' && !isGk && lockedIdx === undefined) g.activeHome = pl;
              if (pl.side === 'away' && !isGk && hasHumanAway) g.activeAway = pl;

              if (pl === g.activeHome && g.p1Buffer) {
                const buf = g.p1Buffer;
                g.p1Buffer = null;
                if (buf.kind === 'shot') {
                  performShot(pl, 0.78, buf.aimY, b.z > 6);
                } else {
                  performPass(pl, buf.aimX, buf.aimY, buf.kind);
                }
              }
              break;
            }
          }
        }
        checkGoalsAndBounds();
      }

      // Forward-Goal Camera: frame the play so the goal ahead and stadium stands stay in clear view
      const lookAhead = b.owner ? (b.owner.side === 'home' ? 32 : -22) : b.vx * 0.14;
      const lockedUser = lockedIdx !== undefined ? g.activeHome : null;
      const focusX = lockedUser ? lockedUser.x * 0.55 + b.x * 0.45 + 12 : b.x + lookAhead + (b.x > 80 ? 18 : -8);
      const focusY = lockedUser ? lockedUser.y * 0.55 + b.y * 0.45 : b.y * 0.5;
      const targetCamX = Math.max(-295, Math.min(340, Number.isFinite(focusX) ? focusX : 0));
      const targetCamY = Math.max(-110, Math.min(110, Number.isFinite(focusY) ? focusY : 0));
      g.camX += (targetCamX - g.camX) * Math.min(1, dt * 7.2);
      g.camY += (targetCamY - g.camY) * Math.min(1, dt * 7.2);
      if (!Number.isFinite(g.camX)) g.camX = 0;
      if (!Number.isFinite(g.camY)) g.camY = 0;
      if (!Number.isFinite(b.x) || !Number.isFinite(b.y)) {
        b.x = 0;
        b.y = 0;
        b.vx = 0;
        b.vy = 0;
        b.vz = 0;
        b.z = 0;
      }

      recordSnapshot();
    };

    const renderScene = () => {
      const snap = g.state === 'REPLAY' && g.replayFrames[g.replayIdx] ? g.replayFrames[g.replayIdx] : null;
      const camOverride = snap ? { x: snap.camX, y: snap.camY } : undefined;
      const nowSec = performance.now() * 0.001;

      ctx.imageSmoothingEnabled = false;

      // Crisp Pixel-Stepped Bresenham Line Helper (no anti-aliasing blur on pitch lines)
      const plotPixelLine = (
        x0: number,
        y0: number,
        x1: number,
        y1: number,
        color: string,
        thickness = 1
      ) => {
        let ix0 = Math.round(x0);
        let iy0 = Math.round(y0);
        const ix1 = Math.round(x1);
        const iy1 = Math.round(y1);
        const dx = Math.abs(ix1 - ix0);
        const dy = Math.abs(iy1 - iy0);
        const sx = ix0 < ix1 ? 1 : -1;
        const sy = iy0 < iy1 ? 1 : -1;
        let err = dx - dy;
        const off = Math.floor(thickness * 0.5);
        ctx.fillStyle = color;

        let guard = 0;
        while (guard++ < 1200) {
          ctx.fillRect(ix0 - off, iy0 - off, thickness, thickness);
          if (ix0 === ix1 && iy0 === iy1) break;
          const e2 = 2 * err;
          if (e2 > -dy) {
            err -= dy;
            ix0 += sx;
          }
          if (e2 < dx) {
            err += dx;
            iy0 += sy;
          }
        }
      };

      const drawProjectedPoly = (
        pts: number[][],
        fill: string | CanvasGradient | CanvasPattern | null,
        stroke?: string,
        lw?: number
      ) => {
        const scr = pts.map((pt) => worldToScreen(pt[0], pt[1], pt[2] || 0, camOverride));
        if (fill) {
          ctx.beginPath();
          scr.forEach((s, i) => {
            if (i === 0) ctx.moveTo(s.x, s.y);
            else ctx.lineTo(s.x, s.y);
          });
          ctx.closePath();
          ctx.fillStyle = fill;
          ctx.fill();
        }
        if (stroke) {
          const t = Math.max(1, Math.round(lw || 1));
          for (let i = 0; i < scr.length; i++) {
            const a = scr[i];
            const b = scr[(i + 1) % scr.length];
            plotPixelLine(a.x, a.y, b.x, b.y, stroke, t);
          }
        }
      };

      const drawProjectedLine = (
        x1: number,
        y1: number,
        z1: number,
        x2: number,
        y2: number,
        z2: number,
        color: string,
        w = 1
      ) => {
        const p1 = worldToScreen(x1, y1, z1, camOverride);
        const p2 = worldToScreen(x2, y2, z2, camOverride);
        plotPixelLine(p1.x, p1.y, p2.x, p2.y, color, Math.max(1, Math.round(w)));
      };

      const drawPixelSteward = (sx: number, sy: number, facing: number) => {
        const sp = worldToScreen(sx, sy, 0, camOverride);
        if (sp.x < -20 || sp.x > CANVAS_W + 20 || sp.y < -20 || sp.y > CANVAS_H + 20) return;
        const sc = 0.85 * sp.scale;
        const w = (v: number) => Math.max(1, Math.round(v * sc));
        const px = sp.x;
        const py = sp.y;
        // Ground shadow
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.fillRect(px - w(4), py, w(8), w(2));
        // Dark trousers + outline
        ctx.fillStyle = '#111111';
        ctx.fillRect(px - w(4), py - w(7), w(8), w(7));
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(px - w(3), py - w(6), w(6), w(6));
        // Yellow High-Vis Vest
        ctx.fillStyle = '#111111';
        ctx.fillRect(px - w(5), py - w(14), w(10), w(8));
        ctx.fillStyle = '#facc15';
        ctx.fillRect(px - w(4), py - w(13), w(8), w(6));
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(px - w(4), py - w(10), w(8), w(1));
        // Head & cap
        ctx.fillStyle = '#111111';
        ctx.fillRect(px - w(3), py - w(20), w(6), w(6));
        ctx.fillStyle = '#d49a6a';
        ctx.fillRect(px - w(2), py - w(19), w(4), w(4));
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(px - w(3), py - w(20), w(6), w(2));
        ctx.fillRect(px + (facing > 0 ? 0 : -w(4)), py - w(19), w(4), w(1));
      };

      ctx.save();
      if (g.shakeTime > 0 && !snap) {
        ctx.translate(
          Math.round((Math.random() - 0.5) * g.shakeMag),
          Math.round((Math.random() - 0.5) * g.shakeMag)
        );
      }

      // Outer Stadium Apron Base (Vibrant Colored Turf & Stadium Surround)
      const outerBg = weather === 'night' ? '#0b291d' : weather === 'rain' ? '#133d2c' : '#196946';
      ctx.fillStyle = outerBg;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Vivid Colorful 16-Bit Pixel Turf Stripes with Dithered Seams
      const turfA = weather === 'night' ? '#146c44' : weather === 'rain' ? '#147a5b' : '#188f59';
      const turfB = weather === 'night' ? '#1b8554' : weather === 'rain' ? '#19946e' : '#20a86a';

      const numStripes = 16;
      const fullW = PITCH.halfW * 2 + 120;
      const stripeW = fullW / numStripes;
      for (let i = 0; i < numStripes; i++) {
        const x0 = -PITCH.halfW - 60 + i * stripeW;
        const x1 = x0 + stripeW;
        drawProjectedPoly(
          [
            [x0, -PITCH.halfH - 60],
            [x1, -PITCH.halfH - 60],
            [x1, PITCH.halfH + 60],
            [x0, PITCH.halfH + 60]
          ],
          i % 2 === 0 ? turfA : turfB
        );
        // Subtle 16-bit checkerboard dither stitches along stripe seam
        if (i > 0) {
          for (let dy = -PITCH.halfH - 40; dy < PITCH.halfH + 45; dy += 22) {
            const dp = worldToScreen(x0, dy, 0, camOverride);
            if (dp.x >= -2 && dp.x <= CANVAS_W + 2 && dp.y >= 64 && dp.y <= CANVAS_H) {
              ctx.fillStyle = i % 2 === 0 ? turfB : turfA;
              ctx.fillRect(dp.x - 1, dp.y, 2, 1);
              ctx.fillRect(dp.x + 4, dp.y + 1, 2, 1);
            }
          }
        }
      }

      // Subtle Worn Goalmouth Turf Pixel Texture
      [-1, 1].forEach((sSign) => {
        drawProjectedPoly(
          [
            [(PITCH.halfW - 38) * sSign, -48],
            [PITCH.halfW * sSign, -48],
            [PITCH.halfW * sSign, 48],
            [(PITCH.halfW - 38) * sSign, 48]
          ],
          'rgba(101, 125, 58, 0.14)'
        );
      });

      // Crisp Pixel Turf Texture Grain
      if (turfPattern) {
        ctx.save();
        drawProjectedPoly(
          [
            [-PITCH.halfW - 60, -PITCH.halfH - 60],
            [PITCH.halfW + 60, -PITCH.halfH - 60],
            [PITCH.halfW + 60, PITCH.halfH + 60],
            [-PITCH.halfW - 60, PITCH.halfH + 60]
          ],
          turfPattern
        );
        ctx.restore();
      }

      // === 16-BIT TIERED PIXEL STADIUM STANDS BEHIND TOP GOAL (+X) & SIDES (±Y) ===
      // Upper Roof Canopy & Deep Stand Backplate behind Top Goal
      drawProjectedPoly(
        [
          [PITCH.halfW + 138, -PITCH.halfH - 220],
          [PITCH.halfW + 275, -PITCH.halfH - 220],
          [PITCH.halfW + 275, PITCH.halfH + 220],
          [PITCH.halfW + 138, PITCH.halfH + 220]
        ],
        weather === 'night' ? '#090f1d' : '#162235'
      );
      // Lower Concrete Bleacher Tier behind Top Goal
      drawProjectedPoly(
        [
          [PITCH.halfW + 46, -PITCH.halfH - 220],
          [PITCH.halfW + 138, -PITCH.halfH - 220],
          [PITCH.halfW + 138, PITCH.halfH + 220],
          [PITCH.halfW + 46, PITCH.halfH + 220]
        ],
        weather === 'night' ? '#131d2f' : '#223047'
      );
      // Left & Right Side Bleachers flanking touchlines
      [-1, 1].forEach((sideY) => {
        drawProjectedPoly(
          [
            [-PITCH.halfW - 60, (PITCH.halfH + 46) * sideY],
            [PITCH.halfW + 140, (PITCH.halfH + 46) * sideY],
            [PITCH.halfW + 140, (PITCH.halfH + 170) * sideY],
            [-PITCH.halfW - 60, (PITCH.halfH + 170) * sideY]
          ],
          weather === 'night' ? '#111a2b' : '#1d2b40'
        );
      });

      // Stepped Concrete Bleacher Rows behind Top Goal
      for (let tierX = PITCH.halfW + 56; tierX <= PITCH.halfW + 225; tierX += 24) {
        drawProjectedLine(
          tierX,
          -PITCH.halfH - 210,
          0,
          tierX,
          PITCH.halfH + 210,
          0,
          tierX > PITCH.halfW + 132 ? '#1e293b' : '#334155',
          1
        );
      }

      // Yellow Pixel Stairways Dividing Top Stand Sections
      [-260, -130, 0, 130, 260].forEach((aisleY) => {
        drawProjectedPoly(
          [
            [PITCH.halfW + 48, aisleY - 7],
            [PITCH.halfW + 210, aisleY - 7],
            [PITCH.halfW + 210, aisleY + 7],
            [PITCH.halfW + 48, aisleY + 7]
          ],
          '#334155'
        );
        for (let stepX = PITCH.halfW + 54; stepX <= PITCH.halfW + 202; stepX += 14) {
          drawProjectedLine(stepX, aisleY - 5, 0, stepX, aisleY + 5, 0, '#eab308', 1);
        }
      });

      // Pixel Concourse Dividers & Club Terrace Banners
      drawProjectedLine(PITCH.halfW + 132, -PITCH.halfH - 200, 0, PITCH.halfW + 132, PITCH.halfH + 200, 0, '#38bdf8', 2);
      drawProjectedLine(PITCH.halfW + 47, -PITCH.halfH - 200, 0, PITCH.halfW + 47, PITCH.halfH + 200, 0, '#facc15', 2);
      [
        { y0: -250, y1: -145, c1: config.homeTeam.kit.c1, c2: config.homeTeam.kit.c2 },
        { y0: -115, y1: -16, c1: config.homeTeam.kit.c2, c2: config.homeTeam.kit.c1 },
        {
          y0: 16,
          y1: 115,
          c1: isTraining ? config.homeTeam.kit.c1 : config.awayTeam.kit.c1,
          c2: isTraining ? config.homeTeam.kit.c2 : config.awayTeam.kit.c2
        },
        {
          y0: 145,
          y1: 250,
          c1: isTraining ? config.homeTeam.kit.c2 : config.awayTeam.kit.c2,
          c2: isTraining ? config.homeTeam.kit.c1 : config.awayTeam.kit.c1
        }
      ].forEach((ban) => {
        drawProjectedPoly(
          [
            [PITCH.halfW + 130, ban.y0],
            [PITCH.halfW + 140, ban.y0],
            [PITCH.halfW + 140, ban.y1],
            [PITCH.halfW + 130, ban.y1]
          ],
          ban.c1,
          ban.c2,
          1
        );
      });

      // Giant Pixel Stadium Jumbotron above Top Goal Stand
      const jumbo = worldToScreen(PITCH.halfW + 200, 0, 0, camOverride);
      if (jumbo.x > -70 && jumbo.x < CANVAS_W + 70 && jumbo.y > -20 && jumbo.y < CANVAS_H) {
        const jw = 96;
        const jh = 22;
        const jx = jumbo.x - Math.floor(jw / 2);
        const jy = jumbo.y - jh;
        ctx.fillStyle = '#090f1a';
        ctx.fillRect(jx - 2, jy - 2, jw + 4, jh + 4);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(jx, jy, jw, jh);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(jx + 3, jy + 3, jw - 6, jh - 6);
        const flashOn = Math.floor(nowSec * 4) % 2 === 0;
        ctx.fillStyle = flashOn ? '#facc15' : '#38bdf8';
        ctx.fillRect(jx + 1, jy + 1, 2, 2);
        ctx.fillRect(jx + jw - 3, jy + 1, 2, 2);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 6px Silkscreen, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          isTraining ? `${config.homeTeam.abbr} · ARENA` : `${config.homeTeam.abbr} ${g.homeScore} : ${g.awayScore} ${config.awayTeam.abbr}`,
          jumbo.x,
          jy + 13
        );
        ctx.fillStyle = '#4ade80';
        ctx.fillRect(jx + 10, jy + jh - 5, jw - 20, 1);
        ctx.textAlign = 'left';
      }

      // Pixel Stadium Floodlight Towers behind Top Goal Corners
      [-285, 285].forEach((fy) => {
        const fp = worldToScreen(PITCH.halfW + 195, fy, 0, camOverride);
        if (fp.x > -40 && fp.x < CANVAS_W + 40 && fp.y > -20 && fp.y < CANVAS_H) {
          if (weather === 'night') {
            ctx.fillStyle = 'rgba(254, 249, 195, 0.14)';
            ctx.fillRect(fp.x - 19, fp.y - 26, 38, 22);
            ctx.fillStyle = 'rgba(254, 240, 138, 0.08)';
            ctx.beginPath();
            ctx.moveTo(fp.x - 12, fp.y - 10);
            ctx.lineTo(fp.x + 12, fp.y - 10);
            ctx.lineTo(fp.x + 88, fp.y + 150);
            ctx.lineTo(fp.x - 88, fp.y + 150);
            ctx.closePath();
            ctx.fill();
          }
          ctx.fillStyle = '#0e1522';
          ctx.fillRect(fp.x - 13, fp.y - 22, 26, 14);
          ctx.fillStyle = '#334155';
          ctx.fillRect(fp.x - 12, fp.y - 21, 24, 12);
          for (let row = 0; row < 2; row++) {
            for (let col = 0; col < 4; col++) {
              ctx.fillStyle = weather === 'night' ? '#fef9c3' : '#94a3b8';
              ctx.fillRect(fp.x - 10 + col * 5, fp.y - 19 + row * 5, 4, 3);
            }
          }
          ctx.fillStyle = '#475569';
          ctx.fillRect(fp.x - 2, fp.y - 8, 4, 16);
        }
      });

      // Animated Jumping 16-Bit Pixel Spectators behind Top Goal & on Sides
      const scarfAccents = [config.homeTeam.kit.c1, config.homeTeam.kit.c2, config.awayTeam.kit.c1, '#facc15', '#22d3ee'];
      for (let row = 0; row < 5; row++) {
        const sx = PITCH.halfW + 62 + row * 24 + (row >= 3 ? 16 : 0);
        for (let sy = -340; sy <= 340; sy += 16) {
          if (Math.abs(sy) < 9 || Math.abs(Math.abs(sy) - 130) < 9 || Math.abs(Math.abs(sy) - 260) < 9) continue;
          const jump = Math.max(
            0,
            Math.round(Math.sin(nowSec * (4.5 + g.crowdExcite * 9.5) + sy * 0.14 + row * 1.1) * (1 + g.crowdExcite * 4))
          );
          const sp = worldToScreen(sx, sy, jump, camOverride);
          if (sp.x < -10 || sp.x > CANVAS_W + 10 || sp.y < -8 || sp.y > 160) continue;
          const isHomeFan = sy < 10 || sy % 32 === 0;
          const shirtCol =
            (sy + row) % 7 === 0
              ? '#e2e8f0'
              : isHomeFan
              ? config.homeTeam.kit.c1
              : config.awayTeam.kit.c1;
          const fw = Math.max(3, Math.round(5 * sp.scale));
          const fh = Math.max(3, Math.round(4 * sp.scale));
          ctx.fillStyle = '#0e1522';
          ctx.fillRect(sp.x - Math.floor(fw / 2) - 1, sp.y - fh - 1, fw + 2, fh + 2);
          ctx.fillStyle = shirtCol;
          ctx.fillRect(sp.x - Math.floor(fw / 2), sp.y - fh, fw, fh);
          ctx.fillStyle = (sy + row) % 3 === 0 ? '#8d552c' : '#e2b289';
          ctx.fillRect(sp.x - 1, sp.y - fh - 3, 3, 3);
          ctx.fillStyle = (sy + row) % 5 === 0 ? '#facc15' : '#1e293b';
          ctx.fillRect(sp.x - 1, sp.y - fh - 4, 3, 1);
          if (g.crowdExcite > 0.35 && (sy + row) % 2 === 0) {
            ctx.fillStyle = shirtCol;
            ctx.fillRect(sp.x - Math.floor(fw / 2) - 2, sp.y - fh - 3, 2, 3);
            ctx.fillRect(sp.x + Math.floor(fw / 2) + 1, sp.y - fh - 3, 2, 3);
          }
          if (Math.abs(sy + row * 17) % 80 < 16) {
            const wave = Math.round(Math.sin(nowSec * 6 + sy) * 1.5);
            ctx.fillStyle = '#f8fafc';
            ctx.fillRect(sp.x + 3, sp.y - fh - 8, 1, 7);
            ctx.fillStyle = scarfAccents[Math.abs(sy + row) % scarfAccents.length];
            ctx.fillRect(sp.x + 4, sp.y - fh - 8 + wave, 5, 3);
          }
        }
      }

      // Side Stand Spectators along Left/Right Touchlines
      [-1, 1].forEach((sideY) => {
        for (let row = 0; row < 2; row++) {
          const sy = (PITCH.halfH + 62 + row * 28) * sideY;
          for (let sx = -420; sx <= 440; sx += 26) {
            const jump = Math.max(
              0,
              Math.round(Math.sin(nowSec * (4.2 + g.crowdExcite * 8) + sx * 0.12) * (1 + g.crowdExcite * 3))
            );
            const sp = worldToScreen(sx, sy, jump, camOverride);
            if (sp.x < -8 || sp.x > CANVAS_W + 8 || sp.y < 0 || sp.y > CANVAS_H + 8) continue;
            const shirtCol = (sx + row) % 2 === 0 ? config.homeTeam.kit.c1 : config.awayTeam.kit.c1;
            const fw = Math.max(3, Math.round(5 * sp.scale));
            const fh = Math.max(3, Math.round(4 * sp.scale));
            ctx.fillStyle = '#0e1522';
            ctx.fillRect(sp.x - Math.floor(fw / 2) - 1, sp.y - fh - 1, fw + 2, fh + 2);
            ctx.fillStyle = shirtCol;
            ctx.fillRect(sp.x - Math.floor(fw / 2), sp.y - fh, fw, fh);
            ctx.fillStyle = (sx + row) % 3 === 0 ? '#8d552c' : '#e2b289';
            ctx.fillRect(sp.x - 1, sp.y - fh - 3, 3, 3);
          }
        }
      });

      // Vibrant Multi-Color 16-Bit Pixel LED Advertising Boards behind Top Goal (+X)
      const ledBgCols = ['#047857', '#1d4ed8', '#be123c', '#7e22ce', '#0f766e'];
      const ledTrimCols = ['#4ade80', '#22d3ee', '#facc15', '#ec4899', '#38bdf8'];
      for (let by = -280; by < 280; by += 112) {
        const idx = Math.floor((by + 280) / 112);
        const pL = worldToScreen(PITCH.halfW + 38, by, 0, camOverride);
        const pR = worldToScreen(PITCH.halfW + 38, by + 108, 0, camOverride);
        const boardH = Math.max(7, Math.round(10 * pL.scale));
        const bw = Math.max(10, pR.x - pL.x);
        ctx.fillStyle = '#0e1522';
        ctx.fillRect(pL.x - 1, pL.y - boardH - 1, bw + 2, boardH + 2);
        ctx.fillStyle = ledBgCols[idx % ledBgCols.length];
        ctx.fillRect(pL.x, pL.y - boardH, bw, boardH);
        ctx.fillStyle = ledTrimCols[(idx + Math.floor(nowSec)) % ledTrimCols.length];
        ctx.fillRect(pL.x, pL.y - boardH, bw, 1);
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(pL.x, pL.y - 1, bw, 1);
        if (bw > 30) {
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(pL.x + 3, pL.y - Math.floor(boardH * 0.72), 4, 4);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(pL.x + 4, pL.y - Math.floor(boardH * 0.72) + 1, 2, 2);
        }
        const midX = Math.round((pL.x + pR.x) * 0.5 + 3);
        if (midX > -40 && midX < CANVAS_W + 40 && pL.y > -10 && pL.y < CANVAS_H + 10) {
          ctx.font = `700 ${Math.max(5, Math.round(5.5 * pL.scale))}px Silkscreen, monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = idx % 2 === 0 ? '#fde047' : '#ffffff';
          ctx.fillText(LED_ADS[idx % LED_ADS.length], midX, pL.y - Math.floor(boardH * 0.45), bw - 12);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'alphabetic';
        }
      }

      // Side Touchline Pixel LED Boards
      [-1, 1].forEach((sideY) => {
        const by = (PITCH.halfH + 20) * sideY;
        [
          [-430, -230],
          [-210, -20],
          [20, 210],
          [230, 430]
        ].forEach(([x0, x1], bi) => {
          drawProjectedPoly(
            [
              [x0, by, 0],
              [x1, by, 0],
              [x1, by, 7],
              [x0, by, 7]
            ],
            bi % 2 === 0 ? '#0f172a' : '#1e1b4b',
            '#38bdf8',
            1
          );
        });
      });

      // Pixel Team Dugouts (Bancos de Reservas on Left Touchline)
      (isTraining
        ? [{ x0: -210, x1: -70, team: config.homeTeam, useAway: config.homeUseAway }]
        : [
            { x0: -210, x1: -70, team: config.homeTeam, useAway: config.homeUseAway },
            { x0: 70, x1: 210, team: config.awayTeam, useAway: config.awayUseAway }
          ]
      ).forEach((dug) => {
        drawProjectedPoly(
          [
            [dug.x0, -PITCH.halfH - 42],
            [dug.x1, -PITCH.halfH - 42],
            [dug.x1, -PITCH.halfH - 28],
            [dug.x0, -PITCH.halfH - 28]
          ],
          '#0f172a',
          '#64748b',
          1
        );
        for (let si = 0; si < 4; si++) {
          const dp = worldToScreen(dug.x0 + 22 + si * 30, -PITCH.halfH - 35, 0, camOverride);
          if (dp.x > -12 && dp.x < CANVAS_W + 12 && dp.y > 0 && dp.y < CANVAS_H) {
            const sc = dp.scale;
            const sw = Math.max(4, Math.round(5 * sc));
            const sh = Math.max(5, Math.round(6 * sc));
            ctx.fillStyle = '#111111';
            ctx.fillRect(dp.x - Math.floor(sw / 2) - 1, dp.y - sh - 1, sw + 2, sh + 2);
            ctx.fillStyle = si === 0 ? '#475569' : dug.useAway ? dug.team.kit.awayC1 : dug.team.kit.c1;
            ctx.fillRect(dp.x - Math.floor(sw / 2), dp.y - sh, sw, sh);
            ctx.fillStyle = '#e2b289';
            ctx.fillRect(dp.x - 1, dp.y - sh - 3, 3, 3);
          }
        }
      });

      // Pixel Security Stewards & Gandulas (Ballboys) around the Pitch
      [-310, -40, 40, 310].forEach((sx) => {
        drawPixelSteward(sx, -PITCH.halfH - 14, 1);
        drawPixelSteward(sx, PITCH.halfH + 14, -1);
      });
      [-1, 1].forEach((sideY) => {
        const bp = worldToScreen(190, (PITCH.halfH + 14) * sideY, 0, camOverride);
        if (bp.x > -12 && bp.x < CANVAS_W + 12 && bp.y > 0 && bp.y < CANVAS_H) {
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(bp.x - 3, bp.y - 11, 6, 11);
          ctx.fillStyle = '#22c55e';
          ctx.fillRect(bp.x - 2, bp.y - 10, 4, 6);
          ctx.fillStyle = '#e2b289';
          ctx.fillRect(bp.x - 1, bp.y - 13, 3, 3);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(bp.x + 3, bp.y - 2, 3, 3);
        }
      });

      // Pixel-Art Photographers behind Top & Bottom Goal Lines
      [-1, 1].forEach((sideSign) => {
        [-145, -100, 100, 145].forEach((py) => {
          const pp = worldToScreen((PITCH.halfW + 44) * sideSign, py, 0, camOverride);
          if (pp.x > -24 && pp.x < CANVAS_W + 24 && pp.y > 0 && pp.y < CANVAS_H) {
            const sc = 0.88 * pp.scale;
            const px = pp.x;
            const pyy = pp.y;
            const u = (v: number) => Math.max(1, Math.round(v * sc));
            ctx.fillStyle = 'rgba(0,0,0,0.36)';
            ctx.fillRect(px - u(6), pyy, u(12), u(3));
            ctx.fillStyle = '#111111';
            ctx.fillRect(px - u(5), pyy - u(9), u(10), u(9));
            ctx.fillStyle = '#0f172a';
            ctx.fillRect(px - u(4), pyy - u(8), u(8), u(7));
            ctx.fillStyle = '#111111';
            ctx.fillRect(px - u(6), pyy - u(20), u(12), u(12));
            ctx.fillStyle = '#ea580c';
            ctx.fillRect(px - u(5), pyy - u(19), u(10), u(10));
            ctx.fillStyle = '#111111';
            ctx.fillRect(px - u(4), pyy - u(28), u(8), u(8));
            ctx.fillStyle = '#e2b289';
            ctx.fillRect(px - u(3), pyy - u(27), u(6), u(6));
            ctx.fillStyle = '#1f1713';
            ctx.fillRect(px - u(4), pyy - u(28), u(8), u(3));
            const aimDir = py <= 0 ? 1 : -1;
            ctx.fillStyle = '#111111';
            ctx.fillRect(px + (aimDir > 0 ? u(2) : -u(11)), pyy - u(19), u(9), u(4));
            ctx.fillStyle = '#e2e8f0';
            ctx.fillRect(px + (aimDir > 0 ? u(3) : -u(10)), pyy - u(18), u(7), u(2));

            if (g.photoFlash > 0 && Math.random() < 0.35) {
              const flashX = px + aimDir * u(10);
              const flashY = pyy - u(17);
              ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
              ctx.fillRect(flashX - u(4), flashY - u(4), u(8), u(8));
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(flashX - u(2), flashY - u(2), u(4), u(4));
            }
          }
        });
      });

      // Turf wear / slide tackle skid marks
      for (const sk of g.skidMarks) {
        const alpha = Math.max(0.1, (sk.life / sk.maxLife) * 0.45);
        drawProjectedLine(sk.x1, sk.y1, 0, sk.x2, sk.y2, 0, `rgba(14, 38, 22, ${alpha})`, 2);
      }

      // Crisp Pixel-Stepped Pitch Markings (Pixel Cup Soccer Style)
      const lineCol = weather === 'night' ? '#ecfdf5' : '#f8fafc';
      drawProjectedPoly(
        [
          [-PITCH.halfW, -PITCH.halfH],
          [PITCH.halfW, -PITCH.halfH],
          [PITCH.halfW, PITCH.halfH],
          [-PITCH.halfW, PITCH.halfH]
        ],
        null,
        lineCol,
        2
      );
      drawProjectedLine(0, -PITCH.halfH, 0, 0, PITCH.halfH, 0, lineCol, 2);

      // Pixel-Stepped Center Circle & Kickoff Spot
      let prevC = worldToScreen(72, 0, 0, camOverride);
      for (let a = 1; a <= 44; a++) {
        const ang = (a / 44) * Math.PI * 2;
        const curC = worldToScreen(Math.cos(ang) * 72, Math.sin(ang) * 72, 0, camOverride);
        plotPixelLine(prevC.x, prevC.y, curC.x, curC.y, lineCol, 2);
        prevC = curC;
      }
      const cs = worldToScreen(0, 0, 0, camOverride);
      ctx.fillStyle = lineCol;
      ctx.fillRect(cs.x - 2, cs.y - 1, 4, 3);

      // Penalty boxes, 6-yard boxes, pixel-stepped D-arcs & crisp pixel "X" penalty spots
      [-1, 1].forEach((side) => {
        const gx = PITCH.halfW * side;
        const bx = (PITCH.halfW - PITCH.boxW) * side;
        const sx = (PITCH.halfW - PITCH.sixW) * side;
        drawProjectedPoly(
          [
            [gx, -PITCH.boxHalfH],
            [bx, -PITCH.boxHalfH],
            [bx, PITCH.boxHalfH],
            [gx, PITCH.boxHalfH]
          ],
          null,
          lineCol,
          2
        );
        drawProjectedPoly(
          [
            [gx, -PITCH.sixHalfH],
            [sx, -PITCH.sixHalfH],
            [sx, PITCH.sixHalfH],
            [gx, PITCH.sixHalfH]
          ],
          null,
          lineCol,
          2
        );

        let prevArc: { x: number; y: number } | null = null;
        for (let a = -20; a <= 20; a++) {
          const ang = (a / 20) * 0.72;
          const ax = (PITCH.halfW - 82) * side - Math.cos(ang) * 58 * side;
          const ay = Math.sin(ang) * 58;
          if ((side === -1 && ax > bx) || (side === 1 && ax < bx)) {
            const sp = worldToScreen(ax, ay, 0, camOverride);
            if (prevArc) {
              plotPixelLine(prevArc.x, prevArc.y, sp.x, sp.y, lineCol, 2);
            }
            prevArc = sp;
          }
        }

        // Pixel "X" Penalty Mark
        const ps = worldToScreen((PITCH.halfW - 82) * side, 0, 0, camOverride);
        plotPixelLine(ps.x - 2, ps.y - 2, ps.x + 2, ps.y + 2, lineCol, 1);
        plotPixelLine(ps.x - 2, ps.y + 2, ps.x + 2, ps.y - 2, lineCol, 1);

        // Colorful Corner Flags in Club Colors
        [-1, 1].forEach((cySign) => {
          const cf = worldToScreen(gx, PITCH.halfH * cySign, 0, camOverride);
          const flutter = Math.round(Math.sin(nowSec * 6 + side + cySign) * 1.5);
          ctx.fillStyle = '#f8fafc';
          ctx.fillRect(cf.x, cf.y - 12, 1, 12);
          ctx.fillStyle = side < 0 ? config.homeTeam.kit.c1 : config.awayTeam.kit.c1;
          ctx.fillRect(cf.x + 1, cf.y - 12 + flutter, 6, 4);
          ctx.fillStyle = side < 0 ? config.homeTeam.kit.c2 : config.awayTeam.kit.c2;
          ctx.fillRect(cf.x + 1, cf.y - 10 + flutter, 6, 2);
        });
      });

      // Set Piece Aiming & Curve Guide
      if (g.state === 'SET_PIECE' && (g.setPiece.side === 'home' || (hasHumanAway && g.setPiece.side === 'away'))) {
        const atkDir = g.setPiece.side === 'home' ? 1 : -1;
        if (g.setPiece.kind === 'corner') {
          const tx = (PITCH.halfW - 86 + g.setPiece.curve * 32) * atkDir;
          const ty = g.setPiece.aimY * 68;
          const midX = (g.ball.x + tx) * 0.5;
          const midY = (g.ball.y + ty) * 0.5 - Math.sign(g.ball.y || 1) * 18;
          drawProjectedLine(g.ball.x, g.ball.y, 4, midX, midY, 44, '#38bdf8', 2);
          drawProjectedLine(midX, midY, 44, tx, ty, 6, '#facc15', 2);
          const tp = worldToScreen(tx, ty, 0, camOverride);
          ctx.strokeStyle = '#facc15';
          ctx.lineWidth = 2;
          ctx.strokeRect(tp.x - 7, tp.y - 4, 14, 8);
        } else if (g.setPiece.kind === 'throw_in') {
          const edgeSign = g.ball.y >= 0 ? 1 : -1;
          const ax = atkDir * 0.45 + g.setPiece.curve * 0.85;
          const ay = -edgeSign * 0.75 + g.setPiece.aimY * 0.55;
          const alen = Math.hypot(ax, ay) || 1;
          const tx = g.ball.x + (ax / alen) * 95;
          const ty = g.ball.y + (ay / alen) * 95;
          drawProjectedLine(g.ball.x, g.ball.y, 6, tx, ty, 6, '#38bdf8', 2);
        } else {
          const aimWorldY = g.setPiece.aimY * (PITCH.goalHalfW - 6);
          const midX = (g.ball.x + PITCH.halfW * atkDir) * 0.5;
          const midY = (g.ball.y + aimWorldY) * 0.5 + g.setPiece.curve * 45;
          drawProjectedLine(g.ball.x, g.ball.y, 4, midX, midY, 10, '#facc15', 2);
          drawProjectedLine(midX, midY, 10, PITCH.halfW * atkDir, aimWorldY, 6, '#facc15', 2);
        }
      }

      // Free-Kick Training Corner Pixel Targets
      if (isTraining && trainingModeRef.current === 'free_kicks') {
        [-PITCH.goalHalfW + 14, PITCH.goalHalfW - 14].forEach((ty, ti) => {
          const hit = g.training.targetHits[ti];
          const tp = worldToScreen(PITCH.halfW - 1, ty, 24, camOverride);
          const sz = Math.max(5, Math.round(7 * tp.scale));
          ctx.fillStyle = '#111111';
          ctx.fillRect(tp.x - sz - 1, tp.y - sz - 1, sz * 2 + 2, sz * 2 + 2);
          ctx.fillStyle = hit ? '#4ade80' : '#facc15';
          ctx.fillRect(tp.x - sz, tp.y - sz, sz * 2, sz * 2);
          ctx.fillStyle = hit ? '#14532d' : '#ef4444';
          ctx.fillRect(tp.x - Math.floor(sz / 2), tp.y - Math.floor(sz / 2), sz, sz);
        });
      }

      // Player Career Tactical Positioning Indicator on Turf
      if (lockedIdx !== undefined && g.activeHome && !snap && g.ball.owner !== g.activeHome) {
        const up = g.activeHome;
        const teamHas = g.ball.owner?.side === 'home';
        const idealX = Math.max(-PITCH.halfW + 45, Math.min(PITCH.halfW - 45, up.homeX + g.ball.x * 0.38 + (teamHas ? 85 : -40)));
        const idealY = Math.max(-PITCH.halfH + 28, Math.min(PITCH.halfH - 28, up.homeY + g.ball.y * 0.28));
        if (Math.hypot(up.x - idealX, up.y - idealY) > 48) {
          const ip = worldToScreen(idealX, idealY, 0, camOverride);
          const rx = Math.round(10 * ip.scale);
          const ry = Math.round(5 * ip.scale);
          ctx.fillStyle = 'rgba(16, 185, 129, 0.25)';
          ctx.fillRect(ip.x - rx, ip.y - ry, rx * 2, ry * 2);
          ctx.strokeStyle = '#6ee7b7';
          ctx.lineWidth = 1;
          ctx.strokeRect(ip.x - rx, ip.y - ry, rx * 2, ry * 2);
          ctx.font = '700 6px Silkscreen, monospace';
          ctx.textAlign = 'center';
          ctx.fillStyle = '#6ee7b7';
          ctx.fillText(`POS (${up.data.role})`, ip.x, ip.y + ry + 8);
          ctx.textAlign = 'left';
        }
      }

      const activeBall = snap ? snap.ball : g.ball;

      // Live WSC Curved Swipe Trajectory Preview on Pitch
      if (
        !snap &&
        g.pointerSwipe.active &&
        g.pointerSwipe.hasBallAtStart &&
        g.pointerSwipe.maxDist > 16 &&
        g.pointerSwipe.curY < g.pointerSwipe.startY - 12
      ) {
        const bStart = worldToScreen(activeBall.x, activeBall.y, activeBall.z, camOverride);
        const endScrX = g.pointerSwipe.curX;
        const endScrY = g.pointerSwipe.curY;
        const chordMidX = (g.pointerSwipe.startX + endScrX) * 0.5;
        const curveBow = g.pointerSwipe.midX - chordMidX;
        const ctrlX = (bStart.x + endScrX) * 0.5 + curveBow * 1.45;
        const ctrlY = (bStart.y + endScrY) * 0.5 - 12;

        for (let step = 1; step <= 10; step++) {
          const t = step / 10;
          const omt = 1 - t;
          const px = Math.round(omt * omt * bStart.x + 2 * omt * t * ctrlX + t * t * endScrX);
          const py = Math.round(omt * omt * bStart.y + 2 * omt * t * ctrlY + t * t * endScrY);
          const dotSz = step === 10 ? 5 : step >= 7 ? 3 : 2;
          ctx.fillStyle = '#090d16';
          ctx.fillRect(px - Math.floor(dotSz / 2) - 1, py - Math.floor(dotSz / 2) - 1, dotSz + 2, dotSz + 2);
          ctx.fillStyle = step === 10 ? '#facc15' : '#4ade80';
          ctx.fillRect(px - Math.floor(dotSz / 2), py - Math.floor(dotSz / 2), dotSz, dotSz);
        }
      }

      // 3D Pixel Art Goals with Cyan/White Stanchions & Crisp Grid Net (Split for Depth Sorting)
      const drawGoal = (sideSign: number, ripple: number, part: 'net' | 'frame') => {
        const gx = PITCH.halfW * sideSign;
        const backX = (PITCH.halfW + PITCH.goalDepth) * sideSign + Math.sin(ripple * 18) * ripple * 6.5 * sideSign;
        const leftY = -PITCH.goalHalfW;
        const rightY = PITCH.goalHalfW;
        const gh = PITCH.goalHeight;

        if (part === 'net') {
          drawProjectedPoly(
            [
              [gx, leftY],
              [backX, leftY],
              [backX, rightY],
              [gx, rightY]
            ],
            'rgba(6, 20, 14, 0.32)'
          );

          const netC = 'rgba(240, 253, 250, 0.65)';
          for (let i = 1; i <= 10; i++) {
            const ny = leftY + ((rightY - leftY) * i) / 11;
            drawProjectedLine(backX, ny, 0, backX, ny, gh, netC, 1);
            drawProjectedLine(gx, ny, gh, backX, ny, gh, netC, 1);
          }
          for (let j = 1; j <= 5; j++) {
            const nz = (gh * j) / 6;
            drawProjectedLine(backX, leftY, nz, backX, rightY, nz, netC, 1);
            drawProjectedLine(gx, leftY, nz, backX, leftY, nz, netC, 1);
            drawProjectedLine(gx, rightY, nz, backX, rightY, nz, netC, 1);
          }

          drawProjectedLine(gx, leftY, gh, backX, leftY, gh, '#94a3b8', 2);
          drawProjectedLine(gx, rightY, gh, backX, rightY, gh, '#94a3b8', 2);
          drawProjectedLine(backX, leftY, 0, backX, leftY, gh, '#0e7490', 2);
          drawProjectedLine(backX, rightY, 0, backX, rightY, gh, '#0e7490', 2);
          drawProjectedLine(backX, leftY, 0, backX, rightY, 0, '#0f172a', 2);
          return;
        }

        // Front Pixel Goal Posts & Crossbar
        drawProjectedLine(gx, leftY, 0, gx, leftY, gh, '#0e7490', 4);
        drawProjectedLine(gx, leftY, 0, gx, leftY, gh, '#ffffff', 2);
        drawProjectedLine(gx, rightY, 0, gx, rightY, gh, '#0e7490', 4);
        drawProjectedLine(gx, rightY, 0, gx, rightY, gh, '#ffffff', 2);
        drawProjectedLine(gx, leftY, gh, gx, rightY, gh, '#94a3b8', 4);
        drawProjectedLine(gx, leftY, gh, gx, rightY, gh, '#ffffff', 2);
      };

      const drawBall = () => {
        const sh = worldToScreen(activeBall.x, activeBall.y, 0, camOverride);
        if (activeBall.z > 4) {
          const dashW = Math.max(5, Math.round((8 - activeBall.z * 0.04) * sh.scale));
          ctx.fillStyle = 'rgba(6, 20, 12, 0.72)';
          ctx.fillRect(sh.x - Math.floor(dashW / 2), sh.y, dashW, 2);
        } else {
          ctx.fillStyle = 'rgba(6, 20, 12, 0.48)';
          ctx.fillRect(sh.x - 4, sh.y, 8, 2);
          ctx.fillRect(sh.x - 3, sh.y - 1, 6, 4);
        }

        const ballSpd = snap ? 0 : Math.hypot(g.ball.vx, g.ball.vy);
        if (ballSpd > 370) {
          for (let ti = 1; ti <= 2; ti++) {
            const tx = activeBall.x - g.ball.vx * 0.015 * ti;
            const ty = activeBall.y - g.ball.vy * 0.015 * ti;
            const tz = Math.max(0, activeBall.z - g.ball.vz * 0.015 * ti);
            const tPos = worldToScreen(tx, ty, tz, camOverride);
            const tsz = Math.max(2, Math.round((5 - ti) * tPos.scale));
            ctx.fillStyle = ti === 1 ? 'rgba(255, 255, 255, 0.45)' : 'rgba(250, 204, 21, 0.35)';
            ctx.fillRect(tPos.x - Math.floor(tsz / 2), Math.round(tPos.y - tsz), tsz, tsz);
          }
        }

        const pos = worldToScreen(activeBall.x, activeBall.y, activeBall.z, camOverride);
        const r = Math.max(4, Math.round(4.6 * pos.scale));
        drawSoccerBallHD(ctx, pos.x, Math.round(pos.y - r * 0.72), r, activeBall.spin);
      };

      const drawables: { depth: number; fn: () => void }[] = [
        { depth: PITCH.halfW + PITCH.goalDepth + 2, fn: () => drawGoal(1, g.netRippleRight, 'net') },
        { depth: PITCH.halfW, fn: () => drawGoal(1, g.netRippleRight, 'frame') },
        { depth: -PITCH.halfW, fn: () => drawGoal(-1, g.netRippleLeft, 'frame') },
        { depth: -PITCH.halfW - PITCH.goalDepth - 2, fn: () => drawGoal(-1, g.netRippleLeft, 'net') }
      ];

      // Draw Pixel Referee (hidden in solo Arena de Treino)
      if (!isTraining) {
        const refX = snap ? snap.refX : g.ref.x;
        const refY = snap ? snap.refY : g.ref.y;
        drawables.push({
          depth: refX,
          fn: () => {
            const rp = worldToScreen(refX, refY, 0, camOverride);
            drawHDPlayerSprite(
              ctx,
              rp.x,
              rp.y,
              0.88 * rp.scale,
              REFEREE_SPEC,
              config.homeTeam,
              false,
              {
                dirX: refY <= 0 ? 1 : -1,
                frame: snap ? snap.refFrame : g.ref.frame,
                animTime: snap ? snap.refAnimTime : g.ref.animTime,
                action: 'run',
                shadow: true,
                isReferee: true
              }
            );
          }
        });
      }

      // Draw Pixel Players
      for (const pl of g.players) {
        const snapP = snap ? snap.players.find((sp) => sp.id === pl.id) : null;
        const isEjected = snapP ? snapP.ejected : pl.ejected;
        if (isEjected) continue;

        const wx = snapP ? snapP.x : pl.x;
        const wy = snapP ? snapP.y : pl.y;
        const frame = snapP ? snapP.frame : pl.frame;
        const animTime = snapP ? snapP.animTime : pl.animTime;
        const action = snapP ? snapP.action : pl.action;
        const diveDir = snapP ? snapP.diveDir : pl.diveDir;
        const visualDir = snapP
          ? wy <= 0
            ? 1
            : -1
          : Math.abs(pl.dirY) > 0.14
          ? pl.dirY >= 0
            ? 1
            : -1
          : wy <= 0
          ? 1
          : -1;

        const celebrateVariant = snapP?.celebrateVariant ?? pl.celebrateVariant ?? g.celebrateVariant;

        drawables.push({
          depth: wx,
          fn: () => {
            const pos = worldToScreen(wx, wy, 0, camOverride);
            const px = pos.x;
            const py = pos.y;
            const sc = 1.04 * pos.scale;

            const isP1 = !isOnlineGuest && pl === g.activeHome;
            const isP2 = (isTwoPlayer || isOnlineHost || isOnlineGuest) && pl === g.activeAway;
            const isPassTarget = !snap && !isOnlineGuest && g.passTarget === pl && pl !== g.activeHome;
            const isCarrier = snap ? snap.ball.ownerId === pl.id : g.ball.owner === pl;

            if (isP1 || isP2 || isCarrier) {
              const col = isP2 && !isP1 ? '#fb7185' : isCarrier && !isP1 ? '#fbbf24' : '#10b981';
              const rx = 11.5 * pos.scale;
              const ry = 4.8 * pos.scale;
              ctx.save();
              ctx.strokeStyle = 'rgba(8, 12, 20, 0.85)';
              ctx.lineWidth = 2.5;
              ctx.beginPath();
              ctx.ellipse(px, py + 1.5, rx, ry, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.strokeStyle = col;
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.ellipse(px, py + 1.5, rx, ry, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            } else if (isPassTarget) {
              const pulse = Math.round(Math.sin(nowSec * 9) * 1);
              const rx = 9 * pos.scale + pulse;
              const ry = 3.8 * pos.scale;
              ctx.save();
              ctx.strokeStyle = 'rgba(16, 185, 129, 0.72)';
              ctx.lineWidth = 1.2;
              ctx.setLineDash([3, 3]);
              ctx.beginPath();
              ctx.ellipse(px, py + 1.5, rx, ry, 0, 0, Math.PI * 2);
              ctx.stroke();
              ctx.restore();
            }

            if (!snap && ((isP1 && g.p1Charging) || (isP2 && g.p2Charging))) {
              const pwr = isP1 ? g.p1Power : g.p2Power;
              const bw = Math.round(24 * pos.scale);
              ctx.fillStyle = '#090d16';
              ctx.fillRect(px - Math.floor(bw / 2), py + 6, bw, 4);
              ctx.fillStyle = pwr > 0.7 ? '#ef4444' : pwr > 0.4 ? '#facc15' : '#10b981';
              ctx.fillRect(px - Math.floor(bw / 2) + 1, py + 7, Math.max(2, Math.round((bw - 2) * pwr)), 2);
              if (isP1) {
                const mvAim = getP1Move();
                const aimEndY = mvAim.iy !== 0 ? mvAim.iy * (PITCH.goalHalfW - 8) : pl.y * 0.25;
                const guidePos = worldToScreen(pl.x + 28, pl.y + (aimEndY - pl.y) * 0.22, 4, camOverride);
                ctx.fillStyle = '#0e1522';
                ctx.fillRect(guidePos.x - 2, guidePos.y - 2, 5, 5);
                ctx.fillStyle = '#facc15';
                ctx.fillRect(guidePos.x - 1, guidePos.y - 1, 3, 3);
              }
            }

            drawHDPlayerSprite(ctx, px, py, sc, pl.data, pl.team, pl.useAway, {
              dirX: visualDir,
              frame,
              animTime,
              action,
              diveDir,
              celebrateVariant,
              shadow: true
            });

            if (isP1 || isP2) {
              const bob = Math.round(Math.sin(performance.now() * 0.008) * 1.3);
              const ay = Math.round(py - 32 * sc + bob);
              const col = isP1 ? '#10b981' : '#fb7185';
              ctx.save();
              ctx.fillStyle = col;
              ctx.strokeStyle = '#090d16';
              ctx.lineWidth = 1.4;
              ctx.beginPath();
              ctx.moveTo(px - 4.5, ay - 5);
              ctx.lineTo(px + 4.5, ay - 5);
              ctx.lineTo(px, ay + 1);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
              ctx.restore();
            } else if (isPassTarget) {
              const bob = Math.round(Math.sin(nowSec * 9) * 1);
              const ay = Math.round(py - 29 * sc + bob);
              ctx.fillStyle = 'rgba(16, 185, 129, 0.85)';
              ctx.beginPath();
              ctx.moveTo(px - 3, ay - 3);
              ctx.lineTo(px + 3, ay - 3);
              ctx.lineTo(px, ay + 1);
              ctx.closePath();
              ctx.fill();
            }

            const distToBall = Math.hypot(wx - activeBall.x, wy - activeBall.y);
            if (isCarrier || isP1 || isP2 || distToBall < 130) {
              const isFocus = isCarrier || isP1 || isP2;
              const lbl = isFocus ? `${pl.data.num} ${pl.data.name}` : pl.data.name;
              ctx.save();
              ctx.font = isFocus
                ? '800 8px "Barlow Condensed", sans-serif'
                : '700 7px "Barlow Condensed", sans-serif';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              const tw = Math.ceil(ctx.measureText(lbl).width);
              const pw = tw + (isFocus ? 8 : 6);
              const ph = isFocus ? 11 : 9;
              const ny = Math.round(py - (isP1 || isP2 ? 43 : 36) * sc);
              const rx = Math.round(px - pw / 2);
              const ry = Math.round(ny - ph / 2);

              ctx.fillStyle = isFocus ? 'rgba(9, 13, 22, 0.92)' : 'rgba(9, 13, 22, 0.72)';
              ctx.fillRect(rx, ry, pw, ph);

              const accent = isP1
                ? '#10b981'
                : isP2
                ? '#fb7185'
                : isCarrier
                ? '#fbbf24'
                : pl.side === 'home'
                ? '#38bdf8'
                : '#f87171';
              ctx.fillStyle = accent;
              ctx.fillRect(rx, ry + ph - 1, pw, 1);

              ctx.fillStyle = isFocus ? '#ffffff' : '#e2e8f0';
              ctx.fillText(lbl, px, ny + 0.5);
              ctx.restore();
            }
          }
        });
      }

      drawables.push({ depth: activeBall.x - 0.5, fn: drawBall });
      drawables.sort((a, b) => b.depth - a.depth);
      for (const d of drawables) d.fn();

      // Pixel Square Turf/Dust/Confetti Particles
      for (const pt of g.particles) {
        const s = worldToScreen(pt.x, pt.y, pt.z, camOverride);
        const psz = Math.max(2, Math.round(pt.size * 0.65));
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / pt.maxLife));
        ctx.fillRect(s.x - Math.floor(psz / 2), s.y - Math.floor(psz / 2), psz, psz);
      }
      ctx.globalAlpha = 1;

      if (weather === 'night') {
        const grad = ctx.createRadialGradient(CANVAS_W * 0.5, CANVAS_H * 0.52, 90, CANVAS_W * 0.5, CANVAS_H * 0.52, 370);
        grad.addColorStop(0, 'rgba(255, 255, 230, 0.03)');
        grad.addColorStop(1, 'rgba(4, 10, 22, 0.42)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      } else if (weather === 'rain') {
        for (const rd of g.rainDrops) {
          plotPixelLine(rd.x, rd.y, rd.x - 3, rd.y + 10, 'rgba(203, 213, 225, 0.36)', 1);
          if (rd.y > CANVAS_H - 22) {
            ctx.fillStyle = 'rgba(226, 232, 240, 0.32)';
            ctx.fillRect(Math.round(rd.x - 2), Math.round(rd.y), 3, 1);
          }
        }
      }

      // Off-screen ball directional indicator
      const bScr = worldToScreen(activeBall.x, activeBall.y, activeBall.z, camOverride);
      if (bScr.x < 6 || bScr.x > CANVAS_W - 6 || bScr.y < 6 || bScr.y > CANVAS_H - 6) {
        const ix = Math.max(12, Math.min(CANVAS_W - 12, bScr.x));
        const iy = Math.max(46, Math.min(CANVAS_H - 14, bScr.y));
        ctx.fillStyle = '#0e1522';
        ctx.fillRect(ix - 5, iy - 5, 10, 10);
        ctx.fillStyle = '#facc15';
        ctx.fillRect(ix - 3, iy - 3, 6, 6);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ix - 1, iy - 1, 2, 2);
      }

      // Yellow / Red Card Toast Pixel Banner
      if (g.cardBanner && g.state !== 'REPLAY') {
        ctx.fillStyle = 'rgba(9, 15, 24, 0.94)';
        ctx.fillRect(195, 56, 250, 32);
        ctx.strokeStyle = g.cardBanner.color === 'red' ? '#ef4444' : '#facc15';
        ctx.lineWidth = 2;
        ctx.strokeRect(195, 56, 250, 32);

        ctx.fillStyle = g.cardBanner.color === 'red' ? '#ef4444' : '#facc15';
        ctx.fillRect(204, 62, 12, 20);

        ctx.fillStyle = '#ffffff';
        ctx.font = '700 8px Silkscreen, monospace';
        ctx.fillText(
          `${g.cardBanner.color === 'red' ? 'EXPULSO' : 'AMARELO'}: ${g.cardBanner.playerName} (${g.cardBanner.abbr})`,
          224,
          75
        );
      }

      // Goal / Event Pixel Banner
      if (g.bannerTimer > 0 && g.state !== 'REPLAY' && g.state !== 'PRE_MATCH') {
        const bw = 310;
        const bh = 48;
        const bx = Math.round(CANVAS_W * 0.5 - bw * 0.5);
        const by = 68;
        ctx.fillStyle = 'rgba(9, 15, 24, 0.92)';
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 2;
        ctx.strokeRect(bx, by, bw, bh);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#facc15';
        ctx.font = '700 16px Silkscreen, monospace';
        ctx.fillText(g.bannerText, CANVAS_W * 0.5, by + 23);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '700 8px Silkscreen, monospace';
        ctx.fillText(g.bannerSub, CANVAS_W * 0.5, by + 38, bw - 16);
        ctx.textAlign = 'left';
      }

      // Slow-Motion / Replay Broadcast Corner Framing
      if (g.slowMoTimer > 0 || g.state === 'REPLAY') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.92)';
        ctx.fillRect(10, CANVAS_H - 18, 92, 12);
        ctx.fillStyle = '#090d16';
        ctx.font = '700 6px Silkscreen, monospace';
        ctx.fillText(g.state === 'REPLAY' ? 'REPLAY LENTO' : 'CÂMERA LENTA', 15, CANVAS_H - 9);
      }

      ctx.restore();

      // Vertical Pixel-Art Tactical Radar Minimap (Forward-Goal Top-Up)
      const rc = radarRef.current;
      if (rc) {
        const rctx = rc.getContext('2d');
        if (rctx) {
          rctx.imageSmoothingEnabled = false;
          rctx.clearRect(0, 0, rc.width, rc.height);
          rctx.fillStyle = '#15803d';
          rctx.fillRect(0, 0, rc.width, rc.height);
          rctx.fillStyle = '#166534';
          for (let sy = 0; sy < rc.height; sy += 20) {
            rctx.fillRect(0, sy, rc.width, 10);
          }

          rctx.strokeStyle = 'rgba(240, 253, 244, 0.85)';
          rctx.lineWidth = 1;
          rctx.strokeRect(3.5, 3.5, rc.width - 7, rc.height - 7);
          rctx.beginPath();
          rctx.moveTo(4, Math.round(rc.height / 2) + 0.5);
          rctx.lineTo(rc.width - 4, Math.round(rc.height / 2) + 0.5);
          rctx.stroke();
          rctx.strokeRect(Math.round(rc.width / 2) - 8, Math.round(rc.height / 2) - 8, 16, 16);
          rctx.strokeRect(15.5, 3.5, rc.width - 31, 18);
          rctx.strokeRect(15.5, rc.height - 21.5, rc.width - 31, 18);

          for (const pl of g.players) {
            const sp = snap ? snap.players.find((x) => x.id === pl.id) : null;
            if (sp ? sp.ejected : pl.ejected) continue;
            const px = sp ? sp.x : pl.x;
            const py = sp ? sp.y : pl.y;
            const rx = Math.round(((py + PITCH.halfH) / (PITCH.halfH * 2)) * (rc.width - 12) + 6);
            const ry = Math.round(((PITCH.halfW - px) / (PITCH.halfW * 2)) * (rc.height - 12) + 6);
            rctx.fillStyle = '#090d16';
            rctx.fillRect(rx - 3, ry - 3, 6, 6);
            rctx.fillStyle = pl.side === 'home' ? '#38bdf8' : '#ef4444';
            rctx.fillRect(rx - 2, ry - 2, 4, 4);
          }

          const brx = Math.round(((activeBall.y + PITCH.halfH) / (PITCH.halfH * 2)) * (rc.width - 12) + 6);
          const bry = Math.round(((PITCH.halfW - activeBall.x) / (PITCH.halfW * 2)) * (rc.height - 12) + 6);
          rctx.fillStyle = '#090d16';
          rctx.fillRect(brx - 3, bry - 3, 6, 6);
          rctx.fillStyle = '#ffffff';
          rctx.fillRect(brx - 2, bry - 2, 4, 4);
        }
      }
    };

    let lastTime = performance.now();
    let hudSyncAcc = 0;
    let lastSimState = g.state;
    let lastHalfPaused = false;
    let stateSyncAcc = 0;
    let guestSendAcc = 0;
    let lastGuestSent: OnlineGuestInput = {
      ix: 0,
      iy: 0,
      sprint: false,
      passJust: false,
      throughJust: false,
      crossJust: false,
      shootHeld: false,
      shootJust: false,
      shootReleased: false,
      switchJust: false
    };
    let rafId = 0;

    const loop = (now: number) => {
      const rawDt = (now - lastTime) / 1000;
      lastTime = now;

      updateSim(rawDt);
      renderScene();

      if (isOnlineHost && config.onlineBridge?.sendState) {
        stateSyncAcc += rawDt;
        if (stateSyncAcc >= 0.033) {
          stateSyncAcc = 0;
          config.onlineBridge.sendState({
            state: g.state,
            elapsed: g.elapsed,
            homeScore: g.homeScore,
            awayScore: g.awayScore,
            camX: g.camX,
            camY: g.camY,
            bannerText: g.bannerText,
            bannerSub: g.bannerSub,
            bannerTimer: g.bannerTimer,
            ball: {
              x: g.ball.x,
              y: g.ball.y,
              z: g.ball.z,
              spin: g.ball.spin,
              ownerId: g.ball.owner?.id || null
            },
            ref: {
              x: g.ref.x,
              y: g.ref.y,
              dirX: g.ref.dirX,
              frame: g.ref.frame,
              animTime: g.ref.animTime
            },
            activeHomeId: g.activeHome?.id || null,
            activeAwayId: g.activeAway?.id || null,
            p1Power: g.p1Power,
            p2Power: g.p2Power,
            players: g.players.map((p) => ({
              id: p.id,
              x: p.x,
              y: p.y,
              dirX: p.dirX,
              frame: p.frame,
              animTime: p.animTime,
              action: p.action,
              diveDir: p.diveDir,
              ejected: p.ejected,
              stamina: p.stamina,
              celebrateVariant: p.celebrateVariant
            }))
          });
        }
      }

      const curHalfPaused = g.state === 'SIMULATING' && g.sim.minute >= 45 && !g.sim.halftimeDone && !simFastForwardRef.current;
      if (g.state !== lastSimState || curHalfPaused !== lastHalfPaused) {
        lastSimState = g.state;
        lastHalfPaused = curHalfPaused;
        hudSyncAcc = 1;
      }

      hudSyncAcc += rawDt;
      if (hudSyncAcc > 0.08) {
        hudSyncAcc = 0;
        const p1 = g.activeHome;
        const p2 = hasHumanAway || isOnlineGuest ? g.activeAway : g.ball.owner?.side === 'away' ? g.ball.owner : g.activeAway;
        const matchSec = isHighlights
          ? Math.min(5400, Math.floor(g.sim.minute * 60))
          : Math.min(5400, Math.floor((g.elapsed / matchDuration) * 5400));
        const mm = String(Math.floor(matchSec / 60)).padStart(2, '0');
        const ss = String(matchSec % 60).padStart(2, '0');

        let hint = '';
        if (g.state === 'SET_PIECE') {
          if (g.setPiece.side === 'home' && (lockedIdx === undefined || g.setPiece.taker === g.activeHome)) {
            hint =
              g.setPiece.kind === 'penalty'
                ? 'PÊNALTI: Deslize p/ cima ou use A/D + Espaço/K!'
                : g.setPiece.kind === 'corner'
                ? 'ESCANTEIO: Toque na área ou A/D Mira · L/Espaço Cruza!'
                : g.setPiece.kind === 'throw_in'
                ? 'LATERAL: Toque p/ passar ou A/D + J/L!'
                : 'FALTA: Deslize com curva p/ gol ou A/D Mira + Espaço/K!';
          } else if (hasHumanAway && g.setPiece.side === 'away') {
            hint =
              g.setPiece.kind === 'corner'
                ? 'P2 ESCANTEIO: Setas miram · Enter/M Cruza · N Passe'
                : g.setPiece.kind === 'throw_in'
                ? 'P2 LATERAL: Setas miram · N Passe · Enter/M Lançamento'
                : 'P2 BOLA PARADA: Setas miram · Segure Enter/M para bater!';
          } else if (g.setPiece.kind === 'penalty') {
            hint = 'DEFENDA O PÊNALTI: Esquerda (A/←) ou Direita (D/→) para pular!';
          }
        }

        setHudState({
          homeScore: g.homeScore,
          awayScore: g.awayScore,
          homeShots: g.homeShots,
          clockText: isTraining ? 'TREINO' : `${mm} : ${ss}`,
          p1Name: p1 ? p1.data.name : '',
          p1Num: p1 ? p1.data.num : 10,
          p1Role: p1 ? p1.data.role : 'ATA',
          p1Power: Math.round(g.p1Power * 100),
          p1Stamina: Math.round(p1 ? p1.stamina : 100),
          p1HasBall: Boolean(g.ball.owner && g.ball.owner.side === (isOnlineGuest ? 'away' : 'home')),
          inSetPiece: g.state === 'SET_PIECE',
          p2Name: p2 ? p2.data.name : config.awayTeam.abbr,
          p2Num: p2 ? p2.data.num : 9,
          p2Role: p2 ? p2.data.role : 'ATA',
          p2Power: Math.round(g.p2Power * 100),
          p2Stamina: Math.round(p2 ? p2.stamina : 100),
          setPieceHint: hint
        });

        if (isHighlights) {
          setSimUi({
            active: g.state === 'SIMULATING',
            minute: Math.min(90, Math.floor(g.sim.minute)),
            halftimePaused: g.state === 'SIMULATING' && g.sim.minute >= 45 && !g.sim.halftimeDone && !simFastForwardRef.current,
            speed: simSpeedRef.current,
            fastSim: simFastForwardRef.current,
            homeMomentum: Math.round(g.sim.momentum),
            events: g.sim.events,
            highlightBanner:
              g.sim.bannerTtl > 0 && g.sim.bannerTitle
                ? { title: g.sim.bannerTitle, subtitle: g.sim.bannerSub, isDefense: g.sim.bannerIsDefense }
                : null
          });
        }

        setSquadSnapshot(
          g.players
            .filter((p) => p.side === 'home')
            .sort((a, b) => a.slotIdx - b.slotIdx)
            .map((p) => ({
              ...p.data,
              slotIdx: p.slotIdx,
              stamina: Math.round(p.stamina),
              yellowCards: p.yellowCards,
              ejected: p.ejected
            }))
        );
      }

      keysJust.clear();
      p1ShootReleased = false;
      p2ShootReleased = false;
      const tClear = touchInputRef.current;
      tClear.passJust = false;
      tClear.throughJust = false;
      tClear.crossJust = false;
      tClear.shootJust = false;
      tClear.shootReleased = false;
      tClear.switchJust = false;
      tClear.shieldJust = false;
      tClear.anyActionJust = false;
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      unsubGuestInput();
      unsubRemoteState();
      Narrator.stop();
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      canvas.removeEventListener('pointermove', onCanvasPointerMove);
      canvas.removeEventListener('pointerup', onCanvasPointerUp);
      canvas.removeEventListener('pointercancel', onCanvasPointerCancel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [config, weather]);

  const handleSubstitute = (starterIdx: number, benchIdx: number) => {
    if (subsUsed >= 5) return;
    pendingSubRef.current = { starterIdx, benchIdx };
  };

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full flex items-center justify-center bg-[#07130d] overflow-hidden touch-game-area"
    >
      <canvas
        ref={canvasRef}
        width={CANVAS_W}
        height={CANVAS_H}
        className="block w-full h-full max-w-[177.78vh] max-h-[56.25vw] shadow-2xl pixelated touch-none select-none cursor-crosshair"
      />

      {/* EA Sports FC / FIFA Broadcast HUD Overlay */}
      <div className="absolute inset-0 pointer-events-none flex flex-col justify-between p-2.5 sm:p-4 z-10">
        <div className="flex items-start justify-between gap-2">
          {/* Top-Left Classic FIFA TV Scorebug & Commentary */}
          <div className="flex flex-col items-start gap-1.5 max-w-[290px] sm:max-w-[380px]">
            {isTrainingMode ? (
              <div className="flex items-center bg-[#0b1019]/92 border border-white/15 rounded overflow-hidden shadow-2xl tabular-nums">
                <div
                  className="w-1.5 self-stretch"
                  style={{ backgroundColor: config.homeTeam.kit.c1 }}
                />
                <div className="flex items-center gap-1.5 px-2.5 py-1">
                  <canvas ref={homeCrestRef} width={48} height={48} className="w-5 h-5" />
                  <span className="font-display italic text-sm sm:text-base font-black text-white">
                    {config.homeTeam.abbr}
                  </span>
                </div>
                <div className="px-2.5 py-1 bg-slate-900 font-display text-sm font-black text-emerald-400">
                  GOLS {hudState.homeScore}
                </div>
                <div className="px-2.5 py-1 bg-emerald-500 text-slate-950 font-display italic text-xs sm:text-sm font-black">
                  {hudState.clockText}
                </div>
              </div>
            ) : (
              <div className="flex items-stretch bg-[#0b1019]/92 border border-white/15 rounded overflow-hidden shadow-2xl tabular-nums">
                {/* Home Club Color Strip + Crest + Tricode */}
                <div
                  className="w-1.5 self-stretch"
                  style={{ backgroundColor: config.homeTeam.kit.c1 }}
                />
                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#131b29]">
                  <canvas ref={homeJerseyRef} width={36} height={36} className="w-4 h-4 hidden sm:block" />
                  <canvas ref={homeCrestRef} width={48} height={48} className="w-5 h-5" />
                  <span className="font-display italic text-sm sm:text-base font-black tracking-wide text-white">
                    {config.homeTeam.abbr}
                  </span>
                </div>

                {/* Central FIFA Score Core */}
                <div className="flex items-center gap-1.5 px-3 py-1 bg-[#070a10] font-display text-base sm:text-lg font-black text-white border-x border-white/10">
                  <span>{hudState.homeScore}</span>
                  <span className="text-slate-500">-</span>
                  <span>{hudState.awayScore}</span>
                </div>

                {/* Away Tricode + Crest + Club Color Strip */}
                <div className="flex items-center gap-1.5 px-2.5 py-1 bg-[#131b29]">
                  <span className="font-display italic text-sm sm:text-base font-black tracking-wide text-white">
                    {config.awayTeam.abbr}
                  </span>
                  <canvas ref={awayCrestRef} width={48} height={48} className="w-5 h-5" />
                  <canvas ref={awayJerseyRef} width={36} height={36} className="w-4 h-4 hidden sm:block" />
                </div>
                <div
                  className="w-1.5 self-stretch"
                  style={{ backgroundColor: config.awayTeam.kit.c1 }}
                />

                {/* FIFA Match Clock Pill */}
                <div className="flex items-center px-2.5 py-1 bg-emerald-500 text-slate-950 font-display italic text-sm sm:text-base font-black">
                  {hudState.clockText}
                </div>
              </div>
            )}

            <div className="bg-[#0b1019]/85 border border-white/10 rounded px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold text-slate-200 shadow-lg truncate max-w-full">
              {commentary}
            </div>

            {hudState.setPieceHint && (
              <div className="bg-emerald-500 text-slate-950 rounded px-2.5 py-1 text-[11px] font-black shadow-lg">
                {hudState.setPieceHint}
              </div>
            )}
          </div>

          {/* Top-Right TV Broadcast Bug & Controls */}
          <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-1.5 pointer-events-auto">
            {isReplay ? (
              <div className="flex items-center gap-2 bg-rose-600/95 border border-white/30 rounded px-2.5 py-1 text-[11px] font-display italic font-black uppercase text-white shadow-lg">
                <span>BRFC 26 · REPLAY</span>
              </div>
            ) : (
              <div className="hidden xl:block text-[10px] font-bold text-slate-300 bg-[#0b1019]/85 border border-white/10 rounded px-2.5 py-1">
                {`${DIFFICULTIES[config.difficulty].label} · ${WEATHER_LABELS[weather]}`}
              </div>
            )}
            {isReplay && (
              <button
                type="button"
                onClick={() => {
                  skipReplayRef.current = true;
                }}
                className="min-h-[32px] px-3 rounded bg-amber-400 hover:bg-amber-300 text-[11px] font-black text-slate-950 cursor-pointer shadow"
              >
                Pular
              </button>
            )}
            <button
              type="button"
              onClick={cycleCameraZoom}
              className="min-h-[32px] px-2.5 rounded border border-white/15 bg-[#0b1019]/90 text-[10px] sm:text-[11px] font-bold text-emerald-300 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              Zoom: {ZOOM_LABELS[cameraZoom]}
            </button>
            <button
              type="button"
              onClick={() => setShowTouchControls((v) => !v)}
              className={`min-h-[32px] px-2.5 rounded border text-[10px] sm:text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                showTouchControls
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/15 bg-[#0b1019]/90 text-slate-300 hover:bg-slate-800'
              }`}
            >
              {showTouchControls ? 'Touch: ON' : 'Touch: OFF'}
            </button>
            <button
              type="button"
              onClick={toggleFullscreen}
              className="min-h-[32px] px-2.5 rounded border border-white/15 bg-[#0b1019]/90 text-[10px] sm:text-[11px] font-bold text-slate-100 hover:bg-slate-800 cursor-pointer hidden sm:inline-flex items-center whitespace-nowrap"
            >
              {isFullscreen ? 'Janela' : 'Tela Cheia'}
            </button>
            <button
              type="button"
              onClick={() => setVoiceOn(Narrator.setVoiceEnabled(!Narrator.isVoiceEnabled()))}
              className="min-h-[32px] px-2.5 rounded border border-white/15 bg-[#0b1019]/90 text-[10px] sm:text-[11px] font-bold text-slate-100 hover:bg-slate-800 cursor-pointer hidden md:inline-flex items-center whitespace-nowrap"
            >
              {voiceOn ? 'Voz: ON' : 'Voz: OFF'}
            </button>
            <button
              type="button"
              onClick={() => setMuted(AudioFX.setMuted(!AudioFX.isMuted()))}
              className="min-h-[32px] px-2.5 rounded border border-white/15 bg-[#0b1019]/90 text-[10px] sm:text-[11px] font-bold text-slate-100 hover:bg-slate-800 cursor-pointer whitespace-nowrap"
            >
              {muted ? 'Mudo' : 'Som'}
            </button>
            <button
              type="button"
              onClick={() => {
                setPauseTab('menu');
                setPaused((p) => !p);
              }}
              className="min-h-[32px] px-3 rounded border border-white/15 bg-[#0b1019]/90 text-[10px] sm:text-[11px] font-bold text-slate-100 hover:bg-slate-800 cursor-pointer"
            >
              Pausa
            </button>
          </div>
        </div>

        {/* Bottom FIFA Corner Nameplates & Translucent Radar */}
        <div
          className={`flex items-end gap-2 sm:gap-4 ${
            showTouchControls ? 'justify-center pb-1 sm:pb-0' : 'justify-between'
          }`}
        >
          <div
            className={`${
              showTouchControls ? 'hidden lg:flex' : 'flex'
            } flex-col gap-1 bg-[#0b1019]/90 border border-white/10 border-b-2 border-b-emerald-400 rounded-sm px-2.5 py-1.5 shadow-xl min-w-[140px] sm:min-w-[175px]`}
          >
            <div className="flex items-center justify-between gap-2 font-display italic text-xs sm:text-sm font-black text-white tracking-wide tabular-nums">
              <span className="truncate max-w-[125px] sm:max-w-none">
                #{hudState.p1Num} {hudState.p1Name.toUpperCase()}
              </span>
              <span className="text-emerald-400 text-[11px]">{hudState.p1Role}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div
                  className={`h-full transition-all duration-75 ${
                    hudState.p1Power > 70 ? 'bg-rose-500' : hudState.p1Power > 40 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${hudState.p1Power}%` }}
                />
              </div>
              <span className="text-[9px] font-bold text-amber-300 w-9 text-right">CHUTE</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div className="h-full bg-emerald-400 transition-all duration-75" style={{ width: `${hudState.p1Stamina}%` }} />
              </div>
              <span className="text-[9px] font-bold text-slate-300 w-9 text-right">FÔLEGO</span>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1">
            {showTouchControls && (
              <div className="lg:hidden flex items-center gap-2 bg-[#0b1019]/90 border border-white/15 rounded px-2 py-0.5 text-[10px] font-display font-bold text-white tabular-nums">
                <span className="text-emerald-300 truncate max-w-[82px]">
                  {isOnlineGuestMode ? hudState.p2Name : hudState.p1Name}
                </span>
                <div className="w-14 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  {(() => {
                    const mPow = isOnlineGuestMode ? hudState.p2Power : hudState.p1Power;
                    const mStam = isOnlineGuestMode ? hudState.p2Stamina : hudState.p1Stamina;
                    return (
                      <div
                        className={`h-full transition-all duration-75 ${
                          mPow > 65 ? 'bg-rose-500' : mPow > 10 ? 'bg-amber-400' : 'bg-emerald-400'
                        }`}
                        style={{ width: `${mPow > 0 ? mPow : mStam}%` }}
                      />
                    );
                  })()}
                </div>
              </div>
            )}
            <canvas
              ref={radarRef}
              width={78}
              height={140}
              className={`border border-white/25 bg-emerald-950/60 opacity-80 rounded-sm shadow-lg ${
                showTouchControls
                  ? 'w-[40px] h-[72px] sm:w-[54px] sm:h-[96px] lg:w-[64px] lg:h-[114px]'
                  : 'w-[44px] h-[78px] sm:w-[64px] sm:h-[114px]'
              }`}
            />
          </div>

          {!isTrainingMode && (
            <div
              className={`${
                showTouchControls ? 'hidden lg:flex' : 'flex'
              } flex-col items-end gap-1 bg-[#0b1019]/90 border border-white/10 border-b-2 border-b-rose-400 rounded-sm px-2.5 py-1.5 shadow-xl min-w-[140px] sm:min-w-[175px]`}
            >
              <div className="flex items-center justify-between gap-2 w-full font-display italic text-xs sm:text-sm font-black text-white tracking-wide tabular-nums">
                <span className="text-rose-400 text-[11px]">{hudState.p2Role}</span>
                <span className="truncate max-w-[125px] sm:max-w-none">
                  {hudState.p2Name.toUpperCase()} #{hudState.p2Num}
                </span>
              </div>
              <div className="flex items-center gap-1.5 w-full">
                <span className="text-[9px] font-bold text-amber-300 w-9">CHUTE</span>
                <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-75 ${
                      hudState.p2Power > 70 ? 'bg-rose-500' : hudState.p2Power > 40 ? 'bg-amber-400' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${hudState.p2Power}%` }}
                  />
                </div>
              </div>
              <div className="flex items-center gap-1.5 w-full">
                <span className="text-[9px] font-bold text-slate-300 w-9">FÔLEGO</span>
                <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-rose-400 transition-all duration-75" style={{ width: `${hudState.p2Stamina}%` }} />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Playable Key Highlight Banner (Non-blocking broadcast cue) */}
      {isHighlightsMode && !simUi.active && simUi.highlightBanner && !paused && !isReplay && (
        <div className="absolute top-14 sm:top-16 left-1/2 -translate-x-1/2 z-20 pointer-events-none px-3 w-full max-w-md flex justify-center">
          <div
            className={`px-4 py-2 rounded-lg border shadow-2xl backdrop-blur-md text-center ${
              simUi.highlightBanner.isDefense
                ? 'bg-rose-950/90 border-rose-400/50 text-white'
                : 'bg-[#0b121e]/92 border-emerald-400/60 text-white'
            }`}
          >
            <div className="font-display italic text-sm sm:text-base font-black tracking-wide text-amber-300">
              {simUi.highlightBanner.title}
            </div>
            <div className="text-[11px] font-semibold text-slate-200">
              {simUi.highlightBanner.subtitle}
            </div>
          </div>
        </div>
      )}

      {/* World Soccer Champs Style Live Match Simulation Overlay */}
      {isHighlightsMode && simUi.active && !paused && (
        <div className="absolute inset-0 bg-[#060b14]/88 backdrop-blur-sm z-20 flex items-center justify-center p-3 sm:p-5 overflow-y-auto">
          <div className="w-full max-w-2xl bg-[#0c1422]/96 border border-white/15 rounded-xl p-4 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div className="font-display italic text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-400">
                BRFC 26 · Simulação ao Vivo · Melhores Momentos
              </div>
              <div className="px-2.5 py-1 rounded bg-emerald-500 text-slate-950 font-display italic text-sm font-black tabular-nums">
                {simUi.halftimePaused ? 'INTERVALO 45\'' : `${simUi.minute}'`}
              </div>
            </div>

            {/* Scoreboard */}
            <div className="flex items-center justify-between gap-2 sm:gap-4 bg-[#070b12] border border-white/10 rounded-xl p-3 sm:p-4">
              <div className="flex items-center gap-2.5 flex-1 min-w-0">
                <ClubCrest team={config.homeTeam} className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" />
                <div className="min-w-0">
                  <div className="font-display text-sm sm:text-lg font-black text-white truncate">
                    {config.homeTeam.name}
                  </div>
                  <div className="text-[11px] font-semibold text-emerald-400">
                    OVR {config.homeTeam.ovr} · {formation}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-3 px-3 sm:px-4 py-1.5 bg-slate-900/90 border border-white/10 rounded-lg font-display text-2xl sm:text-4xl font-black text-white tabular-nums shrink-0">
                <span>{hudState.homeScore}</span>
                <span className="text-slate-500 text-lg sm:text-2xl">x</span>
                <span>{hudState.awayScore}</span>
              </div>

              <div className="flex items-center justify-end gap-2.5 flex-1 min-w-0 text-right">
                <div className="min-w-0">
                  <div className="font-display text-sm sm:text-lg font-black text-white truncate">
                    {config.awayTeam.name}
                  </div>
                  <div className="text-[11px] font-semibold text-rose-400">
                    OVR {config.awayTeam.ovr}
                  </div>
                </div>
                <ClubCrest team={config.awayTeam} className="w-9 h-9 sm:w-11 sm:h-11 shrink-0" />
              </div>
            </div>

            {/* Momentum & Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-slate-300 tabular-nums">
                <span>Domínio {config.homeTeam.abbr} ({simUi.homeMomentum}%)</span>
                <span>Tempo {simUi.minute}&apos; / 90&apos;</span>
                <span>Domínio {config.awayTeam.abbr} ({100 - simUi.homeMomentum}%)</span>
              </div>
              <div className="h-2.5 w-full bg-rose-500/80 rounded-full overflow-hidden flex border border-white/10">
                <div
                  className="h-full bg-emerald-400 transition-all duration-300"
                  style={{ width: `${simUi.homeMomentum}%` }}
                />
              </div>
            </div>

            {/* Live Match Event Ticker */}
            <div className="bg-[#070b12] border border-white/10 rounded-xl p-3 max-h-40 overflow-y-auto space-y-1.5">
              {simUi.events.map((ev) => (
                <div
                  key={ev.id}
                  className={`flex items-center gap-2 text-xs px-2.5 py-1.5 rounded border ${
                    ev.side === 'home'
                      ? 'bg-emerald-950/35 border-emerald-500/25 text-emerald-100'
                      : ev.side === 'away'
                      ? 'bg-rose-950/35 border-rose-500/25 text-rose-100'
                      : 'bg-slate-900/70 border-white/5 text-slate-300'
                  }`}
                >
                  <span className="font-mono font-bold text-amber-300 w-7 shrink-0">{ev.minute}&apos;</span>
                  <span className="shrink-0">{ev.icon}</span>
                  <span className="font-medium truncate">{ev.text}</span>
                </div>
              ))}
            </div>

            {/* Simulation Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {simUi.halftimePaused ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setPauseTab('squad');
                      setPaused(true);
                    }}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-extrabold text-white cursor-pointer"
                  >
                    Substituições &amp; Tática
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      simHalftimeResumeRef.current = true;
                    }}
                    className="flex-1 sm:flex-none min-h-[42px] px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs sm:text-sm font-black text-white cursor-pointer shadow-lg"
                  >
                    Iniciar 2º Tempo →
                  </button>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const nextSpeed = simSpeedRef.current === 1 ? 2 : 1;
                        simSpeedRef.current = nextSpeed;
                        setSimUi((prev) => ({ ...prev, speed: nextSpeed }));
                      }}
                      className={`min-h-[40px] px-4 rounded-xl border text-xs font-extrabold cursor-pointer ${
                        simUi.speed === 2
                          ? 'bg-amber-400 text-slate-950 border-amber-300'
                          : 'bg-slate-800 text-slate-100 border-white/15 hover:bg-slate-700'
                      }`}
                    >
                      Velocidade: {simUi.speed}x
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPauseTab('squad');
                        setPaused(true);
                      }}
                      className="min-h-[40px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      Elenco
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      simFastForwardRef.current = true;
                      setSimUi((prev) => ({ ...prev, fastSim: true }));
                    }}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-400/35 text-xs font-extrabold text-amber-300 cursor-pointer"
                  >
                    Simular Resto
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Virtual Touch Gamepad for Mobile / Tablet */}
      {showTouchControls && !paused && !isPreMatch && !isReplay && !simUi.active && (
        <MobileControls
          touchRef={touchInputRef}
          hasBall={hudState.p1HasBall}
          isSetPiece={hudState.inSetPiece}
        />
      )}

      {/* Broadcast Pre-Match Lineup Presentation Overlay */}
      {isPreMatch && (
        <div
          onClick={() => {
            skipPreMatchRef.current = true;
          }}
          className="absolute inset-0 bg-slate-950/75 backdrop-blur-sm z-20 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-[#0d131d]/95 border border-white/15 rounded-lg p-4 sm:p-6 space-y-3 sm:space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <span className="font-display italic text-sm font-black uppercase tracking-wider text-emerald-400">
                BRFC 26 · Dia de Jogo · Escalações Oficiais
              </span>
              <span className="text-xs font-semibold text-slate-300">{WEATHER_LABELS[weather]}</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-2.5 border-b border-white/10 pb-2">
                  <ClubCrest team={config.homeTeam} className="w-7 h-7" />
                  <div>
                    <div className="text-sm font-extrabold text-white">{config.homeTeam.name}</div>
                    <div className="text-[11px] font-bold text-emerald-400">
                      Esquema {formation} ({squadSize}v{squadSize})
                    </div>
                  </div>
                </div>
                <div className="space-y-1.5 text-xs">
                  {buildMatchStarters(config.homeTeam, squadSize).map((pl) => (
                    <div key={pl.num + pl.name} className="flex justify-between text-slate-200">
                      <span>
                        <strong className="text-amber-400 font-mono">#{pl.num}</strong> {pl.name}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">{pl.role}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-slate-900/90 border border-white/10 rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center gap-2.5 border-b border-white/10 pb-2">
                  <ClubCrest team={config.awayTeam} className="w-7 h-7" />
                  <div>
                    <div className="text-sm font-extrabold text-white">{config.awayTeam.name}</div>
                    <div className="text-[11px] font-bold text-rose-400">Esquema 4-3-3 ({squadSize}v{squadSize})</div>
                  </div>
                </div>
                <div className="space-y-1.5 text-xs">
                  {buildMatchStarters(config.awayTeam, squadSize).map((pl) => (
                    <div key={pl.num + pl.name} className="flex justify-between text-slate-200">
                      <span>
                        <strong className="text-amber-400 font-mono">#{pl.num}</strong> {pl.name}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">{pl.role}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400 pt-1">
              <span>Toque na tela ou pressione Espaço/K para dar a saída</span>
              <button
                type="button"
                onClick={() => {
                  skipPreMatchRef.current = true;
                }}
                className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-extrabold text-white cursor-pointer"
              >
                Iniciar Partida →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Pause & Team Management Modal */}
      {paused && pauseTab === 'menu' && (
        <div className="absolute inset-0 bg-black/75 backdrop-blur-sm z-30 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-950 border border-white/15 rounded-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
              <h2 className="font-display text-xl font-black text-amber-400">Jogo Pausado</h2>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setPauseTab('menu')}
                  className="min-h-[34px] px-3.5 rounded-lg text-xs font-bold cursor-pointer bg-amber-400 text-slate-950"
                >
                  Resumo & Controles
                </button>
                {!isTrainingMode && (
                  <button
                    type="button"
                    onClick={() => setPauseTab('squad')}
                    className="min-h-[34px] px-3.5 rounded-lg text-xs font-bold cursor-pointer bg-blue-700 hover:bg-blue-600 text-white"
                  >
                    Gerenciamento de Elenco ({squadSize}v{squadSize})
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4 text-left">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={cycleCameraZoom}
                  className="min-h-[44px] px-4 rounded-xl border border-amber-400/40 bg-slate-900 text-xs font-bold text-amber-300 cursor-pointer"
                >
                  Zoom da Câmera: {ZOOM_LABELS[cameraZoom]}
                </button>
                <button
                  type="button"
                  onClick={() => setShowTouchControls((v) => !v)}
                  className={`min-h-[44px] px-4 rounded-xl border text-xs font-bold cursor-pointer ${
                    showTouchControls
                      ? 'bg-cyan-500/20 border-cyan-400 text-cyan-200'
                      : 'bg-slate-900 border-white/15 text-slate-300'
                  }`}
                >
                  Controles Touch na Tela: {showTouchControls ? 'Ligado' : 'Desligado'}
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-slate-900 text-xs font-bold text-slate-200 cursor-pointer"
                >
                  {isFullscreen ? 'Sair da Tela Cheia' : 'Modo Tela Cheia'}
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceOn(Narrator.setVoiceEnabled(!Narrator.isVoiceEnabled()))}
                  className="min-h-[44px] px-4 rounded-xl border border-white/15 bg-slate-900 text-xs font-bold text-slate-200 cursor-pointer"
                >
                  Narração: {voiceOn ? 'Ligada' : 'Desligada'}
                </button>
              </div>

              <div className="bg-slate-900/80 border border-white/10 rounded-xl p-4 space-y-2 text-xs text-slate-300">
                <div className="font-display font-extrabold text-white uppercase mb-1">Comandos da Partida (Gol à Frente)</div>
                <div>
                  <strong className="text-emerald-300">Mouse / Toque no Campo (WSC):</strong> Toque no campo p/ passar · Arraste p/ cima p/ chutar (faça arco p/ efeito/curva!) · Arraste sem a bola p/ conduzir
                </div>
                <div>
                  <strong className="text-amber-400">Teclado:</strong> W/↑ Avança ao Gol · S/↓ Recua · A/D Esquerda/Direita · J Passe · H Enfiada · L Cruzamento · Espaço/K Chute · Shift/Q Trocar/Sprint
                </div>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2.5 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setPaused(false)}
                className="min-h-[40px] px-5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-sm font-bold text-white cursor-pointer"
              >
                Continuar Partida
              </button>
              <button
                type="button"
                onClick={onExit}
                className="min-h-[40px] px-5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/15 text-sm font-bold text-white cursor-pointer"
              >
                Voltar ao Menu
              </button>
            </div>
          </div>
        </div>
      )}

      <TeamManagementModal
        open={paused && pauseTab === 'squad'}
        team={config.homeTeam}
        useAway={config.homeUseAway}
        starters={squadSnapshot.length === squadSize ? squadSnapshot : buildMatchStarters(config.homeTeam, squadSize)}
        bench={benchList}
        formation={formation}
        mentality={mentality}
        squadSize={squadSize}
        subsUsed={subsUsed}
        maxSubs={5}
        captainIdx={captainIdx}
        onChangeFormation={setFormation}
        onChangeMentality={setMentality}
        onSwapStarterWithBench={(starterIdx, benchIdx) => {
          const targetSlot = squadSnapshot[starterIdx]?.slotIdx ?? starterIdx;
          handleSubstitute(targetSlot, benchIdx);
        }}
        onChangeCaptain={setCaptainIdx}
        onClose={() => setPauseTab('menu')}
        confirmLabel="Voltar à Pausa"
      />
    </div>
  );
};
