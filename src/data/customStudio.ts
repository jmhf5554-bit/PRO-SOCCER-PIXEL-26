import { LEAGUES, TEAMS, getTeamBench } from './leagues';
import {
  CameraZoomMode,
  CustomTournamentSpec,
  LeagueSpec,
  MatchPlayFormat,
  PlayerSpec,
  SquadFormat,
  TeamSpec
} from '../types';

const CUSTOM_CLUBS_KEY = 'brfc_custom_clubs_v1';
const CUSTOM_TOURNAMENTS_KEY = 'brfc_custom_tournaments_v1';
const GAME_SETTINGS_KEY = 'brfc_game_settings_v1';

export const CUSTOM_LEAGUE_ID = 'custom_studio';

export interface GameSettings {
  squadSize: SquadFormat;
  cameraZoom: CameraZoomMode;
  matchFormat: MatchPlayFormat;
}

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      /* ignore listener errors */
    }
  });
}

export function subscribeCustomStudio(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getGameSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(GAME_SETTINGS_KEY);
    if (!raw) return { squadSize: 5, cameraZoom: 'normal', matchFormat: 'highlights' };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    return {
      squadSize: parsed.squadSize === 6 ? 6 : 5,
      cameraZoom:
        parsed.cameraZoom === 'close' || parsed.cameraZoom === 'wide' ? parsed.cameraZoom : 'normal',
      matchFormat: parsed.matchFormat === 'full' ? 'full' : 'highlights'
    };
  } catch {
    return { squadSize: 5, cameraZoom: 'normal', matchFormat: 'highlights' };
  }
}

export function saveGameSettings(next: Partial<GameSettings>): GameSettings {
  const merged = { ...getGameSettings(), ...next };
  try {
    localStorage.setItem(GAME_SETTINGS_KEY, JSON.stringify(merged));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners();
  return merged;
}

export function getCustomClubs(): TeamSpec[] {
  try {
    const raw = localStorage.getItem(CUSTOM_CLUBS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (c): c is TeamSpec =>
        Boolean(c && typeof c.id === 'string' && typeof c.name === 'string' && Array.isArray(c.players) && c.players.length >= 5)
    );
  } catch {
    return [];
  }
}

export function saveCustomClub(club: TeamSpec): TeamSpec[] {
  const normalized: TeamSpec = {
    ...club,
    leagueId: CUSTOM_LEAGUE_ID,
    abbr: (club.abbr || club.name.slice(0, 3)).toUpperCase().slice(0, 3)
  };
  const current = getCustomClubs().filter((c) => c.id !== normalized.id);
  const next = [normalized, ...current];
  try {
    localStorage.setItem(CUSTOM_CLUBS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners();
  return next;
}

export function deleteCustomClub(clubId: string): TeamSpec[] {
  const next = getCustomClubs().filter((c) => c.id !== clubId);
  try {
    localStorage.setItem(CUSTOM_CLUBS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners();
  return next;
}

export function getCustomTournaments(): CustomTournamentSpec[] {
  try {
    const raw = localStorage.getItem(CUSTOM_TOURNAMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (t): t is CustomTournamentSpec =>
        Boolean(t && typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.teamIds) && t.teamIds.length >= 4)
    );
  } catch {
    return [];
  }
}

export function saveCustomTournament(t: CustomTournamentSpec): CustomTournamentSpec[] {
  const current = getCustomTournaments().filter((item) => item.id !== t.id);
  const next = [t, ...current];
  try {
    localStorage.setItem(CUSTOM_TOURNAMENTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners();
  return next;
}

export function deleteCustomTournament(id: string): CustomTournamentSpec[] {
  const next = getCustomTournaments().filter((item) => item.id !== id);
  try {
    localStorage.setItem(CUSTOM_TOURNAMENTS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  notifyListeners();
  return next;
}

export function getAllTeams(): TeamSpec[] {
  const custom = getCustomClubs();
  return custom.length > 0 ? [...custom, ...TEAMS] : TEAMS;
}

export function getAllLeagues(): LeagueSpec[] {
  const custom = getCustomClubs();
  if (custom.length === 0) return LEAGUES;
  return [{ id: CUSTOM_LEAGUE_ID, name: `Estúdio · Meus Clubes (${custom.length})` }, ...LEAGUES];
}

export function findAnyTeamById(id: string): TeamSpec | undefined {
  return getCustomClubs().find((t) => t.id === id) || TEAMS.find((t) => t.id === id);
}

/**
 * Returns exact 5 or 6 starters for a match, automatically drafting the top outfield reserve
 * when squadSize === 6 and the club spec only carries 5 default starters.
 */
export function buildMatchStarters(team: TeamSpec, squadSize: SquadFormat = 5): PlayerSpec[] {
  const base = team.players && team.players.length > 0 ? team.players : [];
  if (squadSize === 5) return base.slice(0, 5);
  if (base.length >= 6) return base.slice(0, 6);
  const bench = getTeamBench(team);
  const extraOutfield =
    bench.find((b) => b.role === 'MEI') ||
    bench.find((b) => b.role === 'ATA') ||
    bench.find((b) => b.role === 'ZAG') ||
    bench.find((b) => b.role !== 'GOL') || {
      num: 17,
      name: `${team.abbr} Volante`,
      role: 'MEI' as const,
      skin: 'olive' as const,
      hair: 'short_fade' as const,
      hairColor: '#261b16',
      boots: '#38bdf8',
      ovr: Math.max(45, team.ovr - 2)
    };
  return [...base.slice(0, 5), extraOutfield];
}
