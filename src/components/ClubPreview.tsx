import React, { useEffect, useRef } from 'react';
import { drawClubCrest, drawHDPlayerSprite, drawMiniJerseyIcon, drawScoutCharacter } from '../game/sprites';
import { PlayerAction, PlayerSpec, TeamSpec } from '../types';

export const ClubCrest: React.FC<{ team: TeamSpec; className?: string }> = ({ team, className = 'w-6 h-6' }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ref.current) drawClubCrest(ref.current, team);
  }, [team]);
  return <canvas ref={ref} width={48} height={48} className={`pixelated shrink-0 ${className}`} />;
};

export const KitSwatch: React.FC<{ team: TeamSpec; useAway?: boolean; className?: string }> = ({
  team,
  useAway = false,
  className = 'w-6 h-6'
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    if (ref.current) drawMiniJerseyIcon(ref.current, team, useAway);
  }, [team, useAway]);
  return <canvas ref={ref} width={36} height={36} className={`pixelated shrink-0 ${className}`} />;
};

export const PlayerSpritePreview: React.FC<{
  player: PlayerSpec;
  team: TeamSpec;
  useAway?: boolean;
  className?: string;
  spriteScale?: number;
  action?: PlayerAction;
}> = ({ player, team, useAway = false, className = 'w-12 h-14', spriteScale = 2, action = 'idle' }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const intScale = Math.max(1, Math.round(spriteScale));
  const canvasW = Math.max(80, Math.round(38 * intScale));
  const canvasH = Math.max(80, Math.round(38 * intScale));

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.imageSmoothingEnabled = false;
    drawHDPlayerSprite(ctx, Math.round(c.width / 2), c.height - Math.max(6, Math.round(2.5 * intScale)), intScale, player, team, useAway, {
      dirX: 1,
      frame: 0,
      action,
      shadow: true
    });
  }, [player, team, useAway, intScale, action, canvasW, canvasH]);
  return <canvas ref={ref} width={canvasW} height={canvasH} className={`pixelated shrink-0 ${className}`} />;
};

export const ScoutPortrait: React.FC<{ speaking?: boolean; className?: string }> = ({
  speaking = true,
  className = 'w-24 h-28'
}) => {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let tick = 0;
    const render = () => {
      if (ref.current) drawScoutCharacter(ref.current, speaking, tick);
    };
    render();
    if (!speaking) return;
    const id = window.setInterval(() => {
      tick++;
      render();
    }, 260);
    return () => window.clearInterval(id);
  }, [speaking]);
  return <canvas ref={ref} width={112} height={120} className={`pixelated shrink-0 ${className}`} />;
};

export const ChampionshipTrophy: React.FC<{ gold?: boolean; label: string }> = ({ gold = true, label }) => {
  const hi = gold ? '#fef08a' : '#f8fafc';
  const mid = gold ? '#eab308' : '#cbd5e1';
  const sh = gold ? '#a16207' : '#64748b';
  const edge = '#0e1522';
  return (
    <div className="flex flex-col items-center gap-2.5 py-2">
      <svg width="72" height="72" viewBox="0 0 24 24" shapeRendering="crispEdges" aria-hidden="true" className="pixelated">
        <rect x="6" y="2" width="12" height="2" fill={edge} />
        <rect x="3" y="4" width="18" height="2" fill={edge} />
        <rect x="2" y="6" width="4" height="4" fill={edge} />
        <rect x="18" y="6" width="4" height="4" fill={edge} />
        <rect x="4" y="10" width="3" height="2" fill={edge} />
        <rect x="17" y="10" width="3" height="2" fill={edge} />
        <rect x="6" y="3" width="12" height="9" fill={mid} />
        <rect x="7" y="4" width="3" height="7" fill={hi} />
        <rect x="15" y="4" width="3" height="7" fill={sh} />
        <rect x="3" y="5" width="3" height="4" fill={hi} />
        <rect x="18" y="5" width="3" height="4" fill={sh} />
        <rect x="4" y="6" width="2" height="2" fill="#0f172a" />
        <rect x="18" y="6" width="2" height="2" fill="#0f172a" />
        <rect x="8" y="12" width="8" height="3" fill={mid} />
        <rect x="8" y="12" width="3" height="2" fill={hi} />
        <rect x="13" y="12" width="3" height="3" fill={sh} />
        <rect x="10" y="15" width="4" height="3" fill={mid} />
        <rect x="10" y="15" width="2" height="3" fill={hi} />
        <rect x="7" y="18" width="10" height="3" fill="#1e293b" />
        <rect x="7" y="18" width="10" height="1" fill={mid} />
        <rect x="5" y="21" width="14" height="2" fill="#0f172a" />
      </svg>
      <span className="font-pixel text-[11px] text-amber-300 tracking-wide uppercase">{label}</span>
    </div>
  );
};
