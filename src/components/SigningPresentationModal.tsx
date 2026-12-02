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
}

export const SigningPresentationModal: React.FC<SigningPresentationModalProps> = ({
  open,
  player,
  club,
  salary,
  headline,
  confirmLabel = 'Entrar para o Elenco →',
  onConfirm
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [flashPulse, setFlashPulse] = useState(0);
  const [revealDone, setRevealDone] = useState(false);

  const leagueName = LEAGUES.find((l) => l.id === club.leagueId)?.name || 'Brasileirão';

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
    <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-gradient-to-b from-slate-900 via-[#0a1326] to-slate-950 border border-white/15 rounded-2xl overflow-hidden shadow-2xl">
        {/* Press Room Header */}
        <div
          className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3"
          style={{
            background: `linear-gradient(120deg, ${club.kit.c1}44 0%, #091326 65%)`
          }}
        >
          <div className="flex items-center gap-3 min-w-0">
            <ClubCrest team={club} className="w-10 h-10" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-300 tracking-wide">
                Coletiva de Apresentação Oficial
              </div>
              <h3 className="font-display text-lg sm:text-xl font-black text-white truncate">
                {club.name}
              </h3>
            </div>
          </div>
          <div className="text-right text-xs text-slate-300 shrink-0">
            <div className="font-semibold">{leagueName.replace(/\s*\(\d+\)$/, '')}</div>
            <div className="font-mono text-emerald-300 font-bold tabular-nums">
              R$ {salary} mil/sem
            </div>
          </div>
        </div>

        {/* Center Pixel Art Stage: Player Holding Signed Club Jersey */}
        <div className="relative px-5 py-6 flex flex-col items-center text-center space-y-4">
          {/* Subtle press camera flash backdrop */}
          <div
            className="pointer-events-none absolute inset-0 transition-opacity duration-200"
            style={{
              opacity: flashPulse % 2 === 1 && !revealDone ? 0.24 : 0.08,
              background: `radial-gradient(circle at 50% 42%, ${club.kit.c1}88, transparent 62%)`
            }}
          />

          {/* Press wall sponsor pattern + player holding jersey */}
          <div className="relative flex flex-col items-center justify-center bg-slate-950/75 border border-white/10 rounded-xl px-8 py-5 w-full max-w-md">
            <div className="flex items-center justify-center gap-4 opacity-30 mb-1">
              <ClubCrest team={club} className="w-5 h-5" />
              <span className="font-display text-[11px] font-black tracking-widest uppercase text-slate-300">
                {club.abbr} · OFICIAL
              </span>
              <KitSwatch team={club} className="w-5 h-5" />
            </div>

            <canvas
              ref={canvasRef}
              width={220}
              height={210}
              className="pixelated w-48 h-46 sm:w-52 sm:h-50 drop-shadow-[0_14px_24px_rgba(0,0,0,0.8)] transition-transform duration-300"
              style={{ transform: revealDone ? 'scale(1.03)' : 'scale(0.97)' }}
            />

            <div className="mt-1 text-xs font-mono text-slate-300 tabular-nums">
              #{player.num} {player.name} · {player.role} · OVR {player.ovr}
            </div>
          </div>

          <div className="space-y-1 max-w-lg">
            <h4 className="font-display text-xl sm:text-2xl font-black text-white">
              {headline || `${player.name} assina com o ${club.name}!`}
            </h4>
            <p className="text-xs sm:text-sm text-slate-300">
              Contrato registrado e camisa #{player.num} em mãos. Agora você defende as cores do{' '}
              <strong className="text-white">{club.name}</strong> na temporada.
            </p>
          </div>

          <button
            type="button"
            onClick={() => {
              AudioFX.playSelectBeep(true);
              onConfirm();
            }}
            className="min-h-[46px] px-8 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-sm font-black text-slate-950 shadow-lg cursor-pointer transition"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
