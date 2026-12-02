import React, { useEffect, useRef, useState } from 'react';
import { AudioFX } from '../audio/sound';
import { LEAGUES } from '../data/leagues';
import { drawPlayerHoldingJersey } from '../game/sprites';
import { PlayerSpec, TeamSpec } from '../types';
import { ClubCrest, KitSwatch } from './ClubPreview';

interface SigningPresentationModalProps {
  open: boolean;
  player: PlayerSpec;
  club: TeamSpec;
  salary: number;
  headline?: string;
  confirmLabel?: string;
  onConfirm: () => void;
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

export const SigningPresentationModal: React.FC<SigningPresentationModalProps> = ({
  open,
  player,
  club,
  salary,
  headline,
  confirmLabel = 'Entrar para o Elenco →',
  onConfirm,
  isFullscreen: parentFullscreen,
  onToggleFullscreen: parentToggleFullscreen
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [flashPulse, setFlashPulse] = useState(0);
  const [revealDone, setRevealDone] = useState(false);
  const [localFullscreen, setLocalFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );
  const isFullscreen = parentFullscreen ?? localFullscreen;

  const leagueName = LEAGUES.find((l) => l.id === club.leagueId)?.name || 'Brasileirão';

  useEffect(() => {
    const onFsChange = () => setLocalFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const handleToggleFullscreen = async () => {
    if (parentToggleFullscreen) {
      parentToggleFullscreen();
      return;
    }
    try {
      if (!document.fullscreenElement) {
        await document.documentElement?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch {
      // Ignore fullscreen denial in restricted iframes
    }
  };

  useEffect(() => {
    if (!open) {
      setRevealDone(false);
      return;
    }

    AudioFX.playGoalCelebration();

    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    if (reducedMotion) {
      if (canvasRef.current) {
        drawPlayerHoldingJersey(canvasRef.current, player, club, 1, 0);
      }
      setRevealDone(true);
      return;
    }

    let raf = 0;
    const start = performance.now();
    let tick = 0;
    let lastFlashStep = -1;

    const frame = (now: number) => {
      const elapsedSec = (now - start) / 1000;
      const liftProgress = Math.min(1, elapsedSec / 1.15);
      tick++;

      if (canvasRef.current) {
        drawPlayerHoldingJersey(canvasRef.current, player, club, liftProgress, tick);
      }

      if (elapsedSec >= 1.1) {
        setRevealDone(true);
      }

      const flashStep = Math.floor(elapsedSec * 2.2);
      if (flashStep !== lastFlashStep && flashStep < 6) {
        lastFlashStep = flashStep;
        setFlashPulse((v) => v + 1);
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [open, player, club]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 w-screen h-[100dvh] bg-[#060f16] flex flex-col justify-between overflow-y-auto"
      style={{
        background: `radial-gradient(circle at 50% 42%, ${club.kit.c1}36 0%, #07131e 55%, #040910 100%)`
      }}
    >
      {/* Subtle press camera flash sweep */}
      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-200"
        style={{
          opacity: flashPulse % 2 === 1 && !revealDone ? 0.28 : 0.08,
          background: `radial-gradient(circle at 50% 46%, ${club.kit.c1}99, transparent 62%)`
        }}
      />

      {/* Full-Width Press Room Header */}
      <header
        className="relative z-10 w-full px-5 sm:px-10 py-4 border-b border-white/10 flex flex-wrap items-center justify-between gap-4"
        style={{
          background: `linear-gradient(120deg, ${club.kit.c1}44 0%, rgba(7, 19, 30, 0.92) 68%)`
        }}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <ClubCrest team={club} className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-bold text-amber-300 tracking-wide">
              Coletiva de Apresentação Oficial
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-black text-white truncate">
              {club.name}
            </h3>
          </div>
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <div className="text-right text-xs text-slate-300 tabular-nums">
            <div className="font-semibold">{leagueName.replace(/\s*\(\d+\)$/, '')}</div>
            <div className="font-mono text-emerald-300 font-bold">
              R$ {salary} mil/sem
            </div>
          </div>
          <button
            type="button"
            onClick={handleToggleFullscreen}
            className="min-h-[38px] px-3.5 rounded-lg bg-slate-950/75 hover:bg-slate-900 border border-white/15 text-xs font-bold text-white whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            {isFullscreen ? 'Sair da Tela Cheia' : 'Tela Cheia'}
          </button>
        </div>
      </header>

      {/* Center Full-Screen Presentation Stage */}
      <main className="relative z-10 flex-1 w-full flex flex-col items-center justify-center px-5 sm:px-10 py-6 text-center gap-6">
        <div className="relative w-full max-w-3xl border border-white/10 bg-slate-950/65 backdrop-blur-sm rounded-2xl px-6 sm:px-12 py-7 sm:py-9 flex flex-col items-center justify-center shadow-2xl">
          <div className="flex items-center justify-center gap-6 opacity-40 mb-3">
            <ClubCrest team={club} className="w-6 h-6" />
            <span className="font-display text-xs font-black tracking-widest uppercase text-slate-200">
              {club.abbr} · APRESENTAÇÃO OFICIAL
            </span>
            <KitSwatch team={club} className="w-6 h-6" />
          </div>

          <canvas
            ref={canvasRef}
            width={220}
            height={210}
            className="pixelated w-56 h-52 sm:w-72 sm:h-68 md:w-80 md:h-76 drop-shadow-[0_18px_32px_rgba(0,0,0,0.85)] transition-transform duration-300"
            style={{ transform: revealDone ? 'scale(1.03)' : 'scale(0.97)' }}
          />

          <div className="mt-3 text-sm font-mono text-slate-200 tabular-nums">
            #{player.num} {player.name} · {player.role} · <strong className="text-amber-300">OVR {player.ovr}</strong>
          </div>
        </div>

        <div className="space-y-2 max-w-2xl">
          <h4 className="font-display text-2xl sm:text-4xl font-black text-white [text-wrap:balance]">
            {headline || `${player.name} assina com o ${club.name}!`}
          </h4>
          <p className="text-sm sm:text-base text-slate-300 [text-wrap:pretty]">
            Contrato registrado e camisa #{player.num} em mãos. Agora você defende as cores do{' '}
            <strong className="text-white">{club.name}</strong> na temporada.
          </p>
        </div>
      </main>

      {/* Bottom Full-Width Action Bar */}
      <footer className="relative z-10 w-full px-5 sm:px-10 py-4 border-t border-white/10 bg-slate-950/70 flex items-center justify-center">
        <button
          type="button"
          onClick={() => {
            AudioFX.playSelectBeep(true);
            onConfirm();
          }}
          className="min-h-[50px] px-10 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-sm sm:text-base font-black text-slate-950 shadow-xl whitespace-nowrap cursor-pointer transition"
        >
          {confirmLabel}
        </button>
      </footer>
    </div>
  );
};
