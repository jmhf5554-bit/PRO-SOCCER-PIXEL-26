import React, { useEffect, useState } from 'react';
import { AudioFX } from '../audio/sound';
import { FormationId, MentalityId, PlayerSpec, SquadFormat, TeamSpec } from '../types';
import { ClubCrest, PlayerSpritePreview } from './ClubPreview';

export interface ManageablePlayer extends PlayerSpec {
  stamina?: number;
  yellowCards?: number;
  ejected?: boolean;
}

interface TeamManagementModalProps {
  open: boolean;
  team: TeamSpec;
  useAway?: boolean;
  starters: ManageablePlayer[];
  bench: PlayerSpec[];
  formation: FormationId;
  mentality: MentalityId;
  squadSize?: SquadFormat;
  subsUsed?: number;
  maxSubs?: number;
  captainIdx?: number;
  onChangeFormation: (f: FormationId) => void;
  onChangeMentality: (m: MentalityId) => void;
  onSwapStarterWithBench: (starterIdx: number, benchIdx: number) => void;
  onSwapStarters?: (idxA: number, idxB: number) => void;
  onChangeCaptain?: (starterIdx: number) => void;
  onClose: () => void;
  confirmLabel?: string;
}

// 5-a-side tactical pitch coordinates in % (top-down perspective, ATK at top, GOL at bottom)
const PITCH_NODES_5V5: Record<FormationId, { slotLabel: string; left: string; top: string }[]> = {
  '4-3-3': [
    { slotLabel: 'GOL', left: '50%', top: '83%' },
    { slotLabel: 'ZAG', left: '50%', top: '60%' },
    { slotLabel: 'MEI', left: '23%', top: '38%' },
    { slotLabel: 'MEI', left: '77%', top: '38%' },
    { slotLabel: 'ATA', left: '50%', top: '17%' }
  ],
  '4-4-2': [
    { slotLabel: 'GOL', left: '50%', top: '83%' },
    { slotLabel: 'ZAG', left: '50%', top: '63%' },
    { slotLabel: 'MEI', left: '22%', top: '41%' },
    { slotLabel: 'MEI', left: '78%', top: '36%' },
    { slotLabel: 'ATA', left: '43%', top: '18%' }
  ],
  '4-2-3-1': [
    { slotLabel: 'GOL', left: '50%', top: '83%' },
    { slotLabel: 'ZAG', left: '50%', top: '61%' },
    { slotLabel: 'VOL', left: '28%', top: '45%' },
    { slotLabel: 'MEI', left: '72%', top: '32%' },
    { slotLabel: 'ATA', left: '50%', top: '16%' }
  ],
  '3-5-2': [
    { slotLabel: 'GOL', left: '50%', top: '83%' },
    { slotLabel: 'ZAG', left: '50%', top: '57%' },
    { slotLabel: 'ALA', left: '19%', top: '34%' },
    { slotLabel: 'ALA', left: '81%', top: '34%' },
    { slotLabel: 'ATA', left: '50%', top: '18%' }
  ]
};

// 6-a-side tactical pitch coordinates in %
const PITCH_NODES_6V6: Record<FormationId, { slotLabel: string; left: string; top: string }[]> = {
  '4-3-3': [
    { slotLabel: 'GOL', left: '50%', top: '84%' },
    { slotLabel: 'ZAG', left: '50%', top: '64%' },
    { slotLabel: 'MEI', left: '24%', top: '44%' },
    { slotLabel: 'MEI', left: '76%', top: '44%' },
    { slotLabel: 'ATA', left: '37%', top: '19%' },
    { slotLabel: 'ATA', left: '65%', top: '19%' }
  ],
  '4-4-2': [
    { slotLabel: 'GOL', left: '50%', top: '84%' },
    { slotLabel: 'ZAG', left: '34%', top: '64%' },
    { slotLabel: 'MEI', left: '21%', top: '40%' },
    { slotLabel: 'MEI', left: '78%', top: '40%' },
    { slotLabel: 'ATA', left: '50%', top: '18%' },
    { slotLabel: 'ZAG', left: '66%', top: '64%' }
  ],
  '4-2-3-1': [
    { slotLabel: 'GOL', left: '50%', top: '84%' },
    { slotLabel: 'ZAG', left: '50%', top: '64%' },
    { slotLabel: 'VOL', left: '28%', top: '48%' },
    { slotLabel: 'MEI', left: '72%', top: '40%' },
    { slotLabel: 'ATA', left: '50%', top: '17%' },
    { slotLabel: 'MEI', left: '50%', top: '35%' }
  ],
  '3-5-2': [
    { slotLabel: 'GOL', left: '50%', top: '84%' },
    { slotLabel: 'ZAG', left: '50%', top: '62%' },
    { slotLabel: 'ALA', left: '18%', top: '39%' },
    { slotLabel: 'ALA', left: '82%', top: '39%' },
    { slotLabel: 'ATA', left: '38%', top: '17%' },
    { slotLabel: 'ATA', left: '64%', top: '17%' }
  ]
};

export const TeamManagementModal: React.FC<TeamManagementModalProps> = ({
  open,
  team,
  useAway = false,
  starters,
  bench,
  formation,
  mentality,
  squadSize = 5,
  subsUsed,
  maxSubs,
  captainIdx = 4,
  onChangeFormation,
  onChangeMentality,
  onSwapStarterWithBench,
  onSwapStarters,
  onChangeCaptain,
  onClose,
  confirmLabel = 'Confirmar'
}) => {
  const [tab, setTab] = useState<'squad' | 'tactics' | 'assignments'>('squad');
  const [selectedStarter, setSelectedStarter] = useState<number | null>(null);
  const [freeKickIdx, setFreeKickIdx] = useState<number>(3);
  const [penaltyIdx, setPenaltyIdx] = useState<number>(4);

  useEffect(() => {
    if (!open) {
      setSelectedStarter(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const nodes = squadSize === 6 ? PITCH_NODES_6V6[formation] : PITCH_NODES_5V5[formation];
  const fiveStarters = starters.slice(0, squadSize);
  const subsLocked = subsUsed !== undefined && maxSubs !== undefined && subsUsed >= maxSubs;

  const handleStarterClick = (idx: number) => {
    if (fiveStarters[idx]?.ejected) return;
    AudioFX.playSelectBeep(false);
    if (selectedStarter === null) {
      setSelectedStarter(idx);
      return;
    }
    if (selectedStarter === idx) {
      setSelectedStarter(null);
      return;
    }
    if (onSwapStarters) {
      onSwapStarters(selectedStarter, idx);
      setSelectedStarter(null);
    } else {
      setSelectedStarter(idx);
    }
  };

  const handleBenchClick = (benchIdx: number) => {
    if (selectedStarter === null || subsLocked) return;
    AudioFX.playSelectBeep(true);
    onSwapStarterWithBench(selectedStarter, benchIdx);
    setSelectedStarter(null);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-2 sm:p-5 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl rounded-2xl border border-blue-400/40 bg-gradient-to-b from-[#09248c] via-[#0c2fa8] to-[#061866] shadow-[0_24px_80px_rgba(0,0,0,0.75)] flex flex-col max-h-[95dvh] overflow-hidden text-white"
      >
        {/* Top Header matching EA FC Team Management */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-white/15 flex flex-wrap items-center justify-between gap-3 bg-[#061868]/70">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full border border-white/30 bg-white/10 flex items-center justify-center p-1">
              <ClubCrest team={team} className="w-7 h-7" />
            </div>
            <div>
              <h2 className="font-display text-lg sm:text-xl font-black tracking-tight text-white leading-none">
                Gerenciamento de Elenco · {squadSize}v{squadSize}
              </h2>
              <p className="text-[11px] text-blue-200/85 mt-0.5">
                {team.name} · Esquema {formation}
                {subsUsed !== undefined && maxSubs !== undefined ? ` · Substituições ${subsUsed}/${maxSubs}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1 sm:gap-2 border-b border-white/10">
              {(
                [
                  ['squad', `Escalação (${fiveStarters.length})`],
                  ['tactics', 'Táticas'],
                  ['assignments', 'Batedores']
                ] as const
              ).map(([tId, tLabel]) => (
                <button
                  key={tId}
                  type="button"
                  onClick={() => {
                    AudioFX.playSelectBeep(false);
                    setTab(tId);
                  }}
                  className={`px-3 py-2 text-xs sm:text-sm font-extrabold tracking-tight border-b-2 transition cursor-pointer ${
                    tab === tId
                      ? 'border-cyan-300 text-white'
                      : 'border-transparent text-blue-200/70 hover:text-white'
                  }`}
                >
                  {tLabel}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-xs font-black uppercase tracking-wider text-slate-950 cursor-pointer shadow"
            >
              {confirmLabel}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-4">
          {tab === 'squad' && (
            <>
              {/* 5-Player Royal Blue Perspective Pitch */}
              <div className="relative w-full h-[320px] sm:h-[370px] rounded-xl border border-blue-300/25 bg-gradient-to-b from-[#0b2aa2]/80 via-[#0d35c4]/70 to-[#082080]/90 overflow-hidden shadow-inner">
                {/* Crisp Perspective Pitch Lines */}
                <svg
                  viewBox="0 0 800 380"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full pointer-events-none opacity-45"
                  aria-hidden="true"
                >
                  <polygon points="105,16 695,16 778,364 22,364" fill="none" stroke="#dbeafe" strokeWidth="2.5" />
                  <line x1="64" y1="186" x2="736" y2="186" stroke="#dbeafe" strokeWidth="2" />
                  <ellipse cx="400" cy="186" rx="76" ry="34" fill="none" stroke="#dbeafe" strokeWidth="2" />
                  {/* Top Attacking Penalty Box */}
                  <polygon points="245,16 555,16 575,92 225,92" fill="none" stroke="#dbeafe" strokeWidth="2" />
                  <polygon points="325,16 475,16 485,46 315,46" fill="none" stroke="#dbeafe" strokeWidth="1.8" />
                  {/* Bottom Defending Penalty Box (GK) */}
                  <polygon points="215,274 585,274 615,364 185,364" fill="none" stroke="#dbeafe" strokeWidth="2" />
                  <polygon points="310,322 490,322 505,364 295,364" fill="none" stroke="#dbeafe" strokeWidth="1.8" />
                </svg>

                {/* Status Hint Banner */}
                <div className="absolute top-2.5 left-3 z-10 px-2.5 py-1 rounded bg-slate-950/60 border border-white/15 text-[10px] font-bold text-cyan-200">
                  {selectedStarter !== null
                    ? `Selecionado: ${fiveStarters[selectedStarter]?.name} — clique em um reserva abaixo${onSwapStarters ? ' ou outro titular' : ''}`
                    : `${fiveStarters.length} Titulares em campo · Clique em um jogador para substituir`}
                </div>

                {/* Exact 5 Starter Nodes on the Pitch */}
                {fiveStarters.map((pl, idx) => {
                  const pos = nodes[idx] || nodes[0];
                  const isSel = selectedStarter === idx;
                  const isCapt = captainIdx === idx;
                  const formBonus = pl.ovr >= 82 ? '+4' : pl.ovr >= 72 ? '+3' : pl.ovr >= 60 ? '+2' : '+1';
                  const staminaVal = pl.stamina ?? 100;
                  return (
                    <button
                      key={`${pl.num}-${pl.name}-${idx}`}
                      type="button"
                      disabled={pl.ejected}
                      onClick={() => handleStarterClick(idx)}
                      style={{ left: pos.left, top: pos.top }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group cursor-pointer disabled:opacity-40 transition-transform ${
                        isSel ? 'scale-110 z-20' : 'hover:scale-105 z-10'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        {/* Morale & Fitness Badge */}
                        <div className="flex flex-col items-center gap-0.5">
                          {isCapt && (
                            <span className="px-1 py-0.2 rounded-sm bg-white text-slate-950 font-black text-[9px] leading-tight shadow">
                              C
                            </span>
                          )}
                          <span className="w-3.5 h-3.5 rounded-full bg-emerald-400 border border-slate-950 flex items-center justify-center text-[8px] font-black text-slate-950">
                            ☺
                          </span>
                          <span className="w-2.5 h-2.5 rotate-45 bg-emerald-400 border border-slate-950 inline-block" />
                        </div>

                        {/* Pixel Player Portrait */}
                        <div
                          className={`relative rounded-lg px-1 pt-0.5 transition ${
                            isSel
                              ? 'bg-cyan-400/25 ring-2 ring-amber-400'
                              : 'bg-slate-950/25 group-hover:bg-slate-950/45'
                          }`}
                        >
                          <PlayerSpritePreview
                            player={pl}
                            team={team}
                            useAway={useAway}
                            className="w-11 h-12 sm:w-12 sm:h-14"
                            spriteScale={1.55}
                          />
                        </div>

                        {/* Bonus & OVR */}
                        <div className="flex flex-col items-start leading-none font-mono drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">
                          <span className="text-[10px] font-extrabold text-emerald-300">{formBonus}</span>
                          <span className="text-sm sm:text-base font-black text-white">{pl.ovr}</span>
                          {pl.stamina !== undefined && (
                            <span
                              className={`text-[9px] font-bold ${
                                staminaVal < 45 ? 'text-rose-300' : staminaVal < 70 ? 'text-amber-300' : 'text-cyan-200'
                              }`}
                            >
                              {staminaVal}%
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Nameplate with Role & Crisp Bottom Accent */}
                      <div
                        className={`mt-0.5 min-w-[96px] sm:min-w-[112px] px-2 py-0.5 rounded-sm flex items-center justify-center gap-1.5 text-[11px] font-bold shadow-md border-b-2 ${
                          isSel
                            ? 'bg-white text-slate-950 border-amber-400'
                            : 'bg-[#071654]/90 text-white border-emerald-400'
                        }`}
                      >
                        <span className={`font-mono text-[9px] font-black ${isSel ? 'text-blue-700' : 'text-cyan-300'}`}>
                          {pos.slotLabel}
                        </span>
                        <span className="truncate max-w-[78px]">{pl.name}</span>
                        {pl.yellowCards ? <span className="text-[10px]">🟨</span> : null}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Substitutes Strip (Reservas) */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm sm:text-base font-black text-white">
                    Reservas ({bench.length})
                  </h3>
                  <span className="text-[11px] text-blue-200">
                    {subsLocked
                      ? 'Limite de substituições atingido'
                      : selectedStarter !== null
                      ? 'Toque em um reserva para colocar em campo'
                      : 'Selecione um titular no campo para trocar'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {bench.map((b, bi) => {
                    const formBonus = b.ovr >= 82 ? '+4' : b.ovr >= 72 ? '+3' : '+2';
                    return (
                      <button
                        key={`${b.num}-${b.name}-${bi}`}
                        type="button"
                        disabled={selectedStarter === null || subsLocked}
                        onClick={() => handleBenchClick(bi)}
                        className={`p-2.5 rounded-lg border text-left transition flex flex-col gap-1.5 ${
                          selectedStarter !== null && !subsLocked
                            ? 'bg-[#071b6b]/95 border-cyan-300/70 hover:border-amber-400 hover:bg-[#0d2a9c] cursor-pointer shadow-lg'
                            : 'bg-[#061657]/75 border-white/10 opacity-75 cursor-default'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1 text-[10px] font-bold text-cyan-200">
                            <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
                            <span>{b.role}</span>
                          </div>
                          <div className="text-right font-mono leading-none">
                            <span className="text-[10px] font-bold text-emerald-300 mr-1">{formBonus}</span>
                            <span className="text-sm font-black text-white">{b.ovr}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <PlayerSpritePreview
                            player={b}
                            team={team}
                            useAway={useAway}
                            className="w-9 h-10 shrink-0"
                            spriteScale={1.35}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-extrabold text-white truncate">{b.name}</div>
                            <div className="text-[10px] font-mono text-blue-200/80">#{b.num}</div>
                          </div>
                        </div>
                        <div className="h-0.5 w-full bg-emerald-400/80 rounded-full" />
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          {tab === 'tactics' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="bg-[#061868]/80 border border-white/15 rounded-xl p-4 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-cyan-200">
                  Esquema Tático ({squadSize}v{squadSize})
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      ['4-3-3', 'Equilibrado com 2 meias abertos e 1 centroavante'],
                      ['4-4-2', 'Meio-campo compacto e contra-ataques rápidos'],
                      ['4-2-3-1', 'Um volante marcador + armação avançada'],
                      ['3-5-2', 'Alas bem abertos para cruzamentos na área']
                    ] as [FormationId, string][]
                  ).map(([fId, fDesc]) => (
                    <button
                      key={fId}
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        onChangeFormation(fId);
                      }}
                      className={`p-3 rounded-xl border text-left cursor-pointer transition ${
                        formation === fId
                          ? 'bg-emerald-500 text-slate-950 border-white shadow-lg'
                          : 'bg-[#082080]/80 text-white border-white/15 hover:border-cyan-300'
                      }`}
                    >
                      <div className="font-mono text-base font-black">{fId}</div>
                      <div className={`text-[11px] mt-0.5 ${formation === fId ? 'text-slate-900 font-semibold' : 'text-blue-200/85'}`}>
                        {fDesc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-[#061868]/80 border border-white/15 rounded-xl p-4 space-y-3">
                <div className="text-xs font-extrabold uppercase tracking-wider text-cyan-200">
                  Postura / Mentalidade
                </div>
                <div className="space-y-2.5">
                  {(
                    [
                      ['retranca', 'Retranca', 'Linha recuada protegendo a área e saindo na bola longa'],
                      ['equilibrado', 'Equilibrado', 'Distribuição clássica entre defesa e ataque'],
                      ['pressao_alta', 'Pressão Alta', 'Marcação adiantada para roubar a bola no campo rival']
                    ] as [MentalityId, string, string][]
                  ).map(([mId, mLabel, mDesc]) => (
                    <button
                      key={mId}
                      type="button"
                      onClick={() => {
                        AudioFX.playSelectBeep(true);
                        onChangeMentality(mId);
                      }}
                      className={`w-full p-3 rounded-xl border text-left cursor-pointer transition ${
                        mentality === mId
                          ? 'bg-amber-400 text-slate-950 border-white shadow-lg'
                          : 'bg-[#082080]/80 text-white border-white/15 hover:border-cyan-300'
                      }`}
                    >
                      <div className="text-sm font-black">{mLabel}</div>
                      <div className={`text-[11px] ${mentality === mId ? 'text-slate-900 font-semibold' : 'text-blue-200/85'}`}>
                        {mDesc}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'assignments' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="bg-[#061868]/80 border border-white/15 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                  Capitão da Equipe (C)
                </div>
                {fiveStarters.map((pl, idx) => (
                  <button
                    key={`cap-${pl.num}-${idx}`}
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(false);
                      onChangeCaptain?.(idx);
                    }}
                    className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-bold cursor-pointer ${
                      captainIdx === idx
                        ? 'bg-amber-400 text-slate-950 border-white'
                        : 'bg-[#082080]/80 text-white border-white/15 hover:border-cyan-300'
                    }`}
                  >
                    <span>#{pl.num} {pl.name} ({pl.role})</span>
                    <span className="font-mono font-black">OVR {pl.ovr}</span>
                  </button>
                ))}
              </div>

              <div className="bg-[#061868]/80 border border-white/15 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-cyan-300">
                  Batedor de Faltas
                </div>
                {fiveStarters.map((pl, idx) => (
                  <button
                    key={`fk-${pl.num}-${idx}`}
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(false);
                      setFreeKickIdx(idx);
                    }}
                    className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-bold cursor-pointer ${
                      freeKickIdx === idx
                        ? 'bg-cyan-400 text-slate-950 border-white'
                        : 'bg-[#082080]/80 text-white border-white/15 hover:border-cyan-300'
                    }`}
                  >
                    <span>#{pl.num} {pl.name} ({pl.role})</span>
                    <span className="font-mono font-black">FIN {pl.shooting ?? pl.ovr}</span>
                  </button>
                ))}
              </div>

              <div className="bg-[#061868]/80 border border-white/15 rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                  Batedor de Pênaltis
                </div>
                {fiveStarters.map((pl, idx) => (
                  <button
                    key={`pen-${pl.num}-${idx}`}
                    type="button"
                    onClick={() => {
                      AudioFX.playSelectBeep(false);
                      setPenaltyIdx(idx);
                    }}
                    className={`w-full px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-bold cursor-pointer ${
                      penaltyIdx === idx
                        ? 'bg-emerald-400 text-slate-950 border-white'
                        : 'bg-[#082080]/80 text-white border-white/15 hover:border-cyan-300'
                    }`}
                  >
                    <span>#{pl.num} {pl.name} ({pl.role})</span>
                    <span className="font-mono font-black">FIN {pl.shooting ?? pl.ovr}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Bottom Console-Style Action Legend Bar */}
        <div className="px-4 sm:px-6 py-2.5 bg-[#05124c] border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-[11px] text-blue-100/90">
          <div className="flex flex-wrap items-center gap-4">
            <span><strong className="text-cyan-300">●</strong> Clique no titular + reserva para substituir</span>
            <span><strong className="text-emerald-300">{squadSize}v{squadSize}</strong> Escalação oficial do BRFC</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-bold text-amber-300 hover:text-amber-200 cursor-pointer"
          >
            Esc / Voltar →
          </button>
        </div>
      </div>
    </div>
  );
};
