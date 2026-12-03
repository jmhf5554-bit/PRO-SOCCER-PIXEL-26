import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut
} from 'firebase/auth';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ClubCrest, KitSwatch } from '../components/ClubPreview';
import { TeamPickerModal } from '../components/TeamPickerModal';
import { TEAMS, isKitClash } from '../data/leagues';
import { findAnyTeamById, getAllTeams, getGameSettings } from '../data/customStudio';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  DifficultyId,
  MatchConfig,
  MatchResult,
  OnlineBridge,
  OnlineGuestInput,
  OnlinePresenceEvent,
  OnlinePresencePlayer,
  OnlineSyncedState,
  WeatherId
} from '../types';

export interface OnlinePlayerProfile {
  id: number;
  uid?: string;
  nickname: string;
  favoriteTeamId: string;
  elo: number;
  wins: number;
  draws: number;
  losses: number;
  goalsFor: number;
  goalsAgainst: number;
}

export interface OnlineAuthSession {
  token: string;
  player: OnlinePlayerProfile;
}

interface RoomParticipantView {
  id: number;
  nickname: string;
  elo: number;
  teamId: string;
  useAway: boolean;
  ready: boolean;
}

interface RoomStateView {
  code: string;
  status: 'waiting' | 'playing';
  weather: WeatherId;
  durationSec: number;
  difficulty: DifficultyId;
  host: RoomParticipantView;
  guest: RoomParticipantView | null;
}

interface HistoryMatch {
  id: number;
  roomCode: string;
  homeNickname: string;
  awayNickname: string;
  homeTeamId: string;
  awayTeamId: string;
  homeScore: number;
  awayScore: number;
  homeShots: number;
  awayShots: number;
  homePoss: number;
  createdAt?: string | null;
}

interface ChatEntry {
  sender: string;
  text: string;
  ts: number;
}

export type OnlineViewTab = 'lobby' | 'ranking' | 'history' | 'account';

interface Props {
  session: OnlineAuthSession | null;
  onSessionChange: (session: OnlineAuthSession | null) => void;
  onStartOnlineMatch: (cfg: MatchConfig, onComplete: (res: MatchResult) => void) => void;
  onBack: () => void;
  initialTab?: OnlineViewTab;
  tabRequestKey?: number;
}

export const OnlineView: React.FC<Props> = ({
  session,
  onSessionChange,
  onStartOnlineMatch,
  onBack,
  initialTab = 'lobby',
  tabRequestKey = 0
}) => {
  const [nickname, setNickname] = useState('');
  const [favTeamId, setFavTeamId] = useState('flamengo');
  const [authLoading, setAuthLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');

  const [tab, setTab] = useState<OnlineViewTab>(initialTab);
  const [wsConnected, setWsConnected] = useState(false);
  const [openRooms, setOpenRooms] = useState<RoomStateView[]>([]);
  const [onlinePlayers, setOnlinePlayers] = useState<OnlinePresencePlayer[]>([]);
  const [presenceEvents, setPresenceEvents] = useState<OnlinePresenceEvent[]>([]);
  const [presenceFilter, setPresenceFilter] = useState<'all' | 'joined' | 'left'>('all');
  const [room, setRoom] = useState<RoomStateView | null>(null);
  const [crestPickerMode, setCrestPickerMode] = useState<'fav' | 'match' | null>(null);
  const [role, setRole] = useState<'host' | 'guest' | null>(null);
  const [joinCode, setJoinCode] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get('sala')?.trim().toUpperCase() || '';
    } catch {
      return '';
    }
  });
  const [chatInput, setChatInput] = useState('');
  const [chatLog, setChatLog] = useState<ChatEntry[]>([]);
  const [matchmakingWaiting, setMatchmakingWaiting] = useState(false);
  const [matchmakingPos, setMatchmakingPos] = useState(1);
  const [copiedLink, setCopiedLink] = useState(false);

  const [selectedLeagueId, setSelectedLeagueId] = useState('brasileirao');
  const [selectedTeamId, setSelectedTeamId] = useState('flamengo');
  const [useAwayKit, setUseAwayKit] = useState(false);

  const [leaderboard, setLeaderboard] = useState<OnlinePlayerProfile[]>([]);
  const [history, setHistory] = useState<HistoryMatch[]>([]);

  const wsRef = useRef<WebSocket | null>(null);
  const guestInputHandlersRef = useRef<Set<(inp: OnlineGuestInput) => void>>(new Set());
  const remoteStateHandlersRef = useRef<Set<(st: OnlineSyncedState) => void>>(new Set());
  const onStartMatchRef = useRef(onStartOnlineMatch);
  const onSessionChangeRef = useRef(onSessionChange);
  const roleRef = useRef(role);
  const sessionRef = useRef(session);
  const nickRef = useRef(nickname);
  const favTeamRef = useRef(favTeamId);
  const selectedTeamRef = useRef(selectedTeamId);
  const useAwayRef = useRef(useAwayKit);
  const activeRoomCodeRef = useRef<string | null>(null);
  const inviteCodeRef = useRef<string | null>(
    (() => {
      try {
        return new URLSearchParams(window.location.search).get('sala')?.trim().toUpperCase() || null;
      } catch {
        return null;
      }
    })()
  );

  useEffect(() => {
    onStartMatchRef.current = onStartOnlineMatch;
  }, [onStartOnlineMatch]);

  useEffect(() => {
    onSessionChangeRef.current = onSessionChange;
  }, [onSessionChange]);

  useEffect(() => {
    roleRef.current = role;
  }, [role]);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    nickRef.current = nickname;
  }, [nickname]);

  useEffect(() => {
    favTeamRef.current = favTeamId;
  }, [favTeamId]);

  useEffect(() => {
    selectedTeamRef.current = selectedTeamId;
  }, [selectedTeamId]);

  useEffect(() => {
    useAwayRef.current = useAwayKit;
  }, [useAwayKit]);

  useEffect(() => {
    activeRoomCodeRef.current = room?.code || null;
  }, [room]);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, tabRequestKey]);

  useEffect(() => {
    if (session?.player) {
      setNickname((prev) => (prev.trim() ? prev : session.player.nickname));
      setFavTeamId(session.player.favoriteTeamId || 'flamengo');
    }
  }, [session?.player.id, session?.player.favoriteTeamId, session?.player.nickname]);

  const fetchBoardData = useCallback(async (tokenOverride?: string) => {
    try {
      const authToken = tokenOverride || sessionRef.current?.token;
      const [lbRes, histRes, roomsRes, presenceRes] = await Promise.all([
        fetch('/api/online/leaderboard'),
        fetch('/api/online/history'),
        fetch('/api/online/rooms'),
        authToken
          ? fetch('/api/online/presence', {
              headers: { Authorization: `Bearer ${authToken}` }
            })
          : Promise.resolve(null)
      ]);
      if (lbRes.ok && lbRes.headers.get('content-type')?.includes('application/json')) {
        const d = await lbRes.json();
        setLeaderboard(d.leaderboard || []);
      }
      if (histRes.ok && histRes.headers.get('content-type')?.includes('application/json')) {
        const d = await histRes.json();
        setHistory(d.history || []);
      }
      if (roomsRes.ok && roomsRes.headers.get('content-type')?.includes('application/json')) {
        const d = await roomsRes.json();
        setOpenRooms(d.rooms || []);
      }
      if (presenceRes && presenceRes.ok && presenceRes.headers.get('content-type')?.includes('application/json')) {
        const d = await presenceRes.json();
        if (Array.isArray(d.onlinePlayers)) setOnlinePlayers(d.onlinePlayers);
        if (Array.isArray(d.presenceEvents)) setPresenceEvents(d.presenceEvents);
      }
    } catch {
      // Transient network error
    }
  }, []);

  useEffect(() => {
    fetch('/api/health')
      .then(async (res) => {
        if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) {
          setBackendAvailable(false);
          return;
        }
        const data = await res.json();
        setBackendAvailable(Boolean(data?.ok));
      })
      .catch(() => setBackendAvailable(false));
    fetchBoardData();
  }, [fetchBoardData]);

  // Complete mobile redirect Google sign-in if returning from OAuth redirect
  useEffect(() => {
    getRedirectResult(auth)
      .then(async (cred) => {
        if (!cred?.user) return;
        const token = await cred.user.getIdToken();
        const res = await fetch('/api/online/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            nickname: nickRef.current.trim() || cred.user.displayName || '',
            favoriteTeamId: favTeamRef.current
          })
        });
        if (res.ok) {
          const data = await res.json();
          onSessionChangeRef.current({ token, player: data.player });
          setNickname(data.player.nickname);
          setFavTeamId(data.player.favoriteTeamId || 'flamengo');
          setSelectedTeamId(data.player.favoriteTeamId || 'flamengo');
          setNoticeMsg(`Conectado como ${data.player.nickname}!`);
          fetchBoardData(token);
        }
      })
      .catch(() => {});
  }, [fetchBoardData]);

  // Restore active Firebase user into in-memory token session without localStorage
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        if (sessionRef.current && !sessionRef.current.token.startsWith('dev.')) {
          onSessionChangeRef.current(null);
        }
        return;
      }
      if (sessionRef.current) return;
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/online/session', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({
            nickname: nickRef.current.trim() || user.displayName || '',
            favoriteTeamId: favTeamRef.current
          })
        });
        if (res.ok) {
          const data = await res.json();
          onSessionChangeRef.current({ token, player: data.player });
          setNickname(data.player.nickname);
          setFavTeamId(data.player.favoriteTeamId || 'flamengo');
          setSelectedTeamId(data.player.favoriteTeamId || 'flamengo');
          fetchBoardData(token);
        }
      } catch {
        // User can retry via sign-in button
      }
    });
    return () => unsub();
  }, [fetchBoardData]);

  const buildOnlineBridge = useCallback(
    (activeRoom: RoomStateView): OnlineBridge => ({
      roomCode: activeRoom.code,
      hostNickname: activeRoom.host.nickname,
      guestNickname: activeRoom.guest?.nickname,
      sendState: (payload: OnlineSyncedState) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'match_state', payload }));
        }
      },
      sendGuestInput: (input: OnlineGuestInput) => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'guest_input', input }));
        }
      },
      onGuestInput: (handler) => {
        guestInputHandlersRef.current.add(handler);
        return () => guestInputHandlersRef.current.delete(handler);
      },
      onRemoteState: (handler) => {
        remoteStateHandlersRef.current.add(handler);
        return () => remoteStateHandlersRef.current.delete(handler);
      }
    }),
    []
  );

  const launchRoomMatch = useCallback(
    (activeRoom: RoomStateView, myRole: 'host' | 'guest') => {
      const allTeams = getAllTeams();
      const homeTeam = findAnyTeamById(activeRoom.host.teamId) || allTeams[0];
      const awayTeam = findAnyTeamById(activeRoom.guest?.teamId || '') || allTeams[1];
      const clash = isKitClash(homeTeam, awayTeam) && !activeRoom.host.useAway && !activeRoom.guest?.useAway;
      const bridge = buildOnlineBridge(activeRoom);
      const gs = getGameSettings();

      onStartMatchRef.current(
        {
          mode: myRole === 'host' ? 'online_host' : 'online_guest',
          homeTeam,
          awayTeam,
          homeUseAway: activeRoom.host.useAway,
          awayUseAway: Boolean(activeRoom.guest?.useAway || clash),
          difficulty: activeRoom.difficulty,
          weather: activeRoom.weather,
          matchDurationSec: activeRoom.durationSec,
          squadSize: 5,
          cameraZoom: gs.cameraZoom,
          onlineBridge: bridge
        },
        (res: MatchResult) => {
          if (myRole === 'host' && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'match_end',
                homeScore: res.homeScore,
                awayScore: res.awayScore,
                homeShots: res.homeShots,
                awayShots: res.awayShots,
                homePossPct: res.homePossPct
              })
            );
          }
          fetchBoardData();
        }
      );
    },
    [buildOnlineBridge, fetchBoardData]
  );

  // Maintain resilient WebSocket connection with Supervisor reconnect + rejoin
  useEffect(() => {
    if (!session?.token) {
      wsRef.current?.close();
      wsRef.current = null;
      setWsConnected(false);
      setMatchmakingWaiting(false);
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let pingInterval: number | null = null;
    let backoffMs = 1000;

    const connectWs = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      pingInterval = window.setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'ping' }));
        }
      }, 15000);

      ws.onopen = async () => {
        if (disposed) {
          ws.close();
          return;
        }
        setWsConnected(true);
        const freshToken =
          (await auth.currentUser?.getIdToken().catch(() => null)) ||
          sessionRef.current?.token ||
          session.token;
        ws.send(JSON.stringify({ type: 'auth', token: freshToken }));
      };

      ws.onmessage = (evt) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }

        const type = String(msg.type || '');
        if (type === 'authed') {
          backoffMs = 1000;
          setOpenRooms((msg.rooms as RoomStateView[]) || []);
          if (Array.isArray(msg.onlinePlayers)) {
            setOnlinePlayers(msg.onlinePlayers as OnlinePresencePlayer[]);
          }
          if (Array.isArray(msg.presenceEvents)) {
            setPresenceEvents(msg.presenceEvents as OnlinePresenceEvent[]);
          }
          setErrorMsg('');
          if (activeRoomCodeRef.current) {
            ws.send(JSON.stringify({ type: 'rejoin_room', code: activeRoomCodeRef.current }));
          } else if (inviteCodeRef.current) {
            const invite = inviteCodeRef.current;
            inviteCodeRef.current = null;
            ws.send(
              JSON.stringify({
                type: 'join_room',
                code: invite,
                teamId: selectedTeamRef.current || 'palmeiras',
                useAway: useAwayRef.current
              })
            );
          }
        } else if (type === 'rooms_list') {
          setOpenRooms((msg.rooms as RoomStateView[]) || []);
        } else if (type === 'presence_update') {
          if (Array.isArray(msg.onlinePlayers)) {
            setOnlinePlayers(msg.onlinePlayers as OnlinePresencePlayer[]);
          }
          if (Array.isArray(msg.presenceEvents)) {
            setPresenceEvents(msg.presenceEvents as OnlinePresenceEvent[]);
          }
        } else if (type === 'matchmaking_waiting') {
          setMatchmakingWaiting(true);
          setMatchmakingPos(Number(msg.position) || 1);
          setNoticeMsg('Supervisor procurando adversário online...');
        } else if (type === 'matchmaking_cancelled') {
          setMatchmakingWaiting(false);
          setNoticeMsg('Busca rápida cancelada.');
        } else if (type === 'room_joined') {
          const r = msg.room as RoomStateView;
          const myRole = msg.role as 'host' | 'guest';
          setMatchmakingWaiting(false);
          setRole(myRole);
          setRoom(r);
          setChatLog([]);
          setErrorMsg('');
          setNoticeMsg(typeof msg.notice === 'string' ? msg.notice : `Conectado na sala ${r.code}!`);
        } else if (type === 'room_updated') {
          setRoom(msg.room as RoomStateView);
          if (typeof msg.notice === 'string') setNoticeMsg(msg.notice);
        } else if (type === 'room_closed' || type === 'room_left') {
          setRoom(null);
          setRole(null);
          setMatchmakingWaiting(false);
          if (Array.isArray(msg.rooms)) setOpenRooms(msg.rooms as RoomStateView[]);
          if (typeof msg.reason === 'string') setNoticeMsg(msg.reason);
        } else if (type === 'chat') {
          setChatLog((prev) => [
            ...prev.slice(-30),
            {
              sender: String(msg.sender || ''),
              text: String(msg.text || ''),
              ts: Number(msg.ts) || Date.now()
            }
          ]);
        } else if (type === 'match_started') {
          const startedRoom = msg.room as RoomStateView;
          setRoom(startedRoom);
          const myRole = roleRef.current || (startedRoom.host.id === sessionRef.current?.player.id ? 'host' : 'guest');
          launchRoomMatch(startedRoom, myRole);
        } else if (type === 'guest_input') {
          const inp = msg.input as OnlineGuestInput;
          guestInputHandlersRef.current.forEach((fn) => fn(inp));
        } else if (type === 'match_state') {
          const payload = msg.payload as OnlineSyncedState;
          remoteStateHandlersRef.current.forEach((fn) => fn(payload));
        } else if (type === 'match_recorded') {
          setRoom(msg.room as RoomStateView);
          setNoticeMsg(`Partida encerrada e salva no ranking! Placar ${msg.homeScore} x ${msg.awayScore}`);
          fetchBoardData();
          const tokenNow = sessionRef.current?.token || session.token;
          fetch('/api/online/me', {
            headers: { Authorization: `Bearer ${tokenNow}` }
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((d) => {
              if (d?.player && sessionRef.current) {
                onSessionChangeRef.current({ token: sessionRef.current.token, player: d.player });
              }
            })
            .catch(() => {});
        } else if (type === 'error') {
          setErrorMsg(String(msg.error || 'Erro na conexão online.'));
        }
      };

      ws.onclose = () => {
        if (pingInterval !== null) {
          window.clearInterval(pingInterval);
          pingInterval = null;
        }
        setWsConnected(false);
        if (!disposed && sessionRef.current?.token) {
          const wait = backoffMs;
          backoffMs = Math.min(10000, backoffMs * 2);
          reconnectTimer = window.setTimeout(connectWs, wait);
        }
      };
    };

    connectWs();

    const handleResume = () => {
      if (disposed || !sessionRef.current?.token) return;
      if (document.visibilityState === 'hidden') return;
      const ws = wsRef.current;
      if (!ws || ws.readyState === WebSocket.CLOSED || ws.readyState === WebSocket.CLOSING) {
        if (reconnectTimer !== null) {
          window.clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        backoffMs = 1000;
        connectWs();
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'ping' }));
      }
    };

    document.addEventListener('visibilitychange', handleResume);
    window.addEventListener('online', handleResume);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', handleResume);
      window.removeEventListener('online', handleResume);
      if (pingInterval !== null) window.clearInterval(pingInterval);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [session?.token, fetchBoardData, launchRoomMatch]);

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setAuthLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleAuthProvider);
      const token = await cred.user.getIdToken();
      const res = await fetch('/api/online/session', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          nickname: nickname.trim() || cred.user.displayName || '',
          favoriteTeamId: favTeamId
        })
      });
      const isJson = res.headers.get('content-type')?.includes('application/json');
      const data = isJson ? await res.json() : null;
      if (!res.ok || !data?.player) {
        setErrorMsg(
          data?.error ||
            'Servidor online (/api) indisponível neste endereço. Acesse pela URL oficial do app.'
        );
      } else {
        onSessionChange({ token, player: data.player });
        setNickname(data.player.nickname);
        setSelectedTeamId(data.player.favoriteTeamId || 'flamengo');
        setNoticeMsg(`Conectado como ${data.player.nickname}!`);
        fetchBoardData(token);
      }
    } catch (err: any) {
      const code = err?.code || '';
      const host = typeof window !== 'undefined' ? window.location.hostname : '';
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/cancelled-popup-request'
      ) {
        if (inIframe) {
          setErrorMsg('Popup bloqueado pelo navegador. Libere popups para este site e tente novamente.');
        } else {
          try {
            await signInWithRedirect(auth, googleAuthProvider);
            return;
          } catch {
            setErrorMsg('Não foi possível abrir o login Google neste navegador.');
          }
        }
      } else if (code === 'auth/popup-closed-by-user') {
        setErrorMsg('Login cancelado.');
      } else if (code === 'auth/unauthorized-domain') {
        setErrorMsg(
          `Domínio "${host}" não autorizado no login Google. Use a URL oficial do app ou adicione "${host}" em Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else {
        console.error('Google Sign-In failed:', code, err?.message);
        setErrorMsg('Não foi possível conectar com sua conta Google agora.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleDeviceSignIn = async () => {
    setErrorMsg('');
    setAuthLoading(true);
    try {
      const cleanNick =
        nickname.trim() || `Craque${Math.floor(100 + Math.random() * 900)}`;
      const res = await fetch('/api/online/device-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nickname: cleanNick,
          favoriteTeamId: favTeamId
        })
      });
      const isJson = res.headers.get('content-type')?.includes('application/json');
      const data = isJson ? await res.json() : null;
      if (!res.ok || !data?.token || !data?.player) {
        setErrorMsg(
          data?.error ||
            'Servidor multiplayer indisponível neste endereço. Acesse pela URL oficial do app.'
        );
      } else {
        onSessionChange({ token: data.token, player: data.player });
        setNickname(data.player.nickname);
        setFavTeamId(data.player.favoriteTeamId || favTeamId || 'flamengo');
        setSelectedTeamId(data.player.favoriteTeamId || favTeamId || 'flamengo');
        setNoticeMsg(`Conectado como ${data.player.nickname}!`);
        fetchBoardData(data.token);
      }
    } catch {
      setErrorMsg('Não foi possível conectar ao servidor online agora.');
    } finally {
      setAuthLoading(false);
    }
  };

  const saveAccountProfile = async (nextNickname: string, nextFavTeamId: string, customNotice?: string) => {
    if (!session || nextNickname.trim().length < 2) return;
    setProfileSaving(true);
    setErrorMsg('');
    try {
      const freshToken = (await auth.currentUser?.getIdToken().catch(() => null)) || session.token;
      const res = await fetch('/api/online/profile', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshToken}`
        },
        body: JSON.stringify({
          nickname: nextNickname.trim(),
          favoriteTeamId: nextFavTeamId
        })
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'Não foi possível salvar os dados da conta.');
      } else {
        onSessionChange({ token: freshToken, player: data.player });
        setFavTeamId(data.player.favoriteTeamId || nextFavTeamId);
        setNoticeMsg(customNotice || `Perfil atualizado: ${data.player.nickname}!`);
        fetchBoardData(freshToken);
      }
    } catch {
      setErrorMsg('Erro ao atualizar perfil.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleUpdateNickname = async () => {
    await saveAccountProfile(nickname, favTeamId || selectedTeamId);
  };

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  const createRoom = () => {
    setErrorMsg('');
    sendWs({
      type: 'create_room',
      teamId: selectedTeamId || session?.player.favoriteTeamId || 'flamengo',
      useAway: useAwayKit,
      weather: 'night',
      durationSec: 180,
      difficulty: 'amador'
    });
  };

  const startQuickMatch = () => {
    setErrorMsg('');
    if (matchmakingWaiting) {
      sendWs({ type: 'cancel_quick_match' });
    } else {
      sendWs({
        type: 'quick_match',
        teamId: selectedTeamId || session?.player.favoriteTeamId || 'flamengo',
        useAway: useAwayKit
      });
    }
  };

  const copyRoomInviteLink = (code: string) => {
    const url = `${window.location.origin}/?sala=${code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    setNoticeMsg(`Link da sala ${code} copiado!`);
    window.setTimeout(() => setCopiedLink(false), 2500);
  };

  const joinRoomByCode = (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setErrorMsg('');
    sendWs({
      type: 'join_room',
      code: clean,
      teamId: selectedTeamId || session?.player.favoriteTeamId || 'palmeiras',
      useAway: useAwayKit
    });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    sendWs({ type: 'chat', text: chatInput.trim() });
    setChatInput('');
  };

  const handleLogout = async () => {
    sendWs({ type: 'logout' });
    setRoom(null);
    setRole(null);
    setOnlinePlayers([]);
    setPresenceEvents([]);
    await signOut(auth).catch(() => {});
    onSessionChange(null);
  };

  const myParticipant = room ? (role === 'host' ? room.host : room.guest) : null;

  return (
    <div className="w-full max-w-6xl mx-auto bg-slate-950/92 backdrop-blur-xl border border-cyan-400/30 rounded-2xl p-5 sm:p-6 space-y-5 shadow-2xl max-h-[94dvh] overflow-y-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-2xl font-black bg-gradient-to-r from-cyan-300 via-emerald-300 to-amber-300 bg-clip-text text-transparent uppercase tracking-tight">
              BRFC Online · Multiplayer &amp; Ranking
            </h2>
            <span className="px-2 py-0.5 rounded text-[10px] font-extrabold uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
              Supervisor Ativo · {openRooms.length} salas
            </span>
            {session && (
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase ${
                  wsConnected ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40' : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                }`}
              >
                {wsConnected ? 'Ao Vivo' : 'Reconectando...'}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300">
            Jogue 1v1 em tempo real de qualquer dispositivo com ranking ELO e histórico sincronizado
          </p>
        </div>

        <div className="flex items-center gap-2">
          {session && (
            <button
              type="button"
              onClick={handleLogout}
              className="min-h-[38px] px-3.5 rounded-xl bg-rose-950/70 hover:bg-rose-900 border border-rose-500/40 text-xs font-bold text-rose-200 cursor-pointer"
            >
              Sair da Conta
            </button>
          )}
          <button
            type="button"
            onClick={onBack}
            className="min-h-[38px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-bold text-white cursor-pointer"
          >
            Voltar
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-rose-950/80 border border-rose-500/50 rounded-xl px-4 py-2.5 text-xs font-bold text-rose-200">
          {errorMsg}
        </div>
      )}
      {noticeMsg && !errorMsg && (
        <div className="bg-emerald-950/70 border border-emerald-500/40 rounded-xl px-4 py-2.5 text-xs font-semibold text-emerald-200 flex justify-between items-center">
          <span>{noticeMsg}</span>
          <button type="button" onClick={() => setNoticeMsg('')} className="text-[11px] font-bold text-emerald-300 cursor-pointer">
            Fechar
          </button>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['lobby', 'Salas Online (1v1)'],
            ['account', session ? `Minha Conta (${onlinePlayers.length} online)` : 'Minha Conta'],
            ['ranking', `Ranking Global (${leaderboard.length})`],
            ['history', `Últimas Partidas (${history.length})`]
          ] as const
        ).map(([tId, label]) => (
          <button
            key={tId}
            type="button"
            onClick={() => {
              setTab(tId);
              fetchBoardData();
            }}
            className={`min-h-[38px] px-4 rounded-xl text-xs font-extrabold cursor-pointer transition ${
              tab === tId
                ? 'bg-gradient-to-r from-cyan-400 to-emerald-400 text-slate-950 shadow'
                : 'bg-slate-900 text-slate-300 border border-white/10 hover:border-white/25'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'lobby' && (
        <>
          {!session ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-slate-900/75 border border-white/10 rounded-2xl p-5">
              <div className="space-y-3.5 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <h3 className="font-display text-lg font-black text-amber-300 uppercase">
                    Entrar no Modo Online
                  </h3>
                  {!backendAvailable && (
                    <div className="bg-amber-950/70 border border-amber-400/40 rounded-xl px-3 py-2 text-[11px] text-amber-200 leading-relaxed">
                      Este endereço não está conectado ao servidor multiplayer em tempo real. Para jogar online em qualquer dispositivo, abra pelo link oficial do app.
                    </div>
                  )}
                  {joinCode && (
                    <div className="bg-emerald-950/75 border border-emerald-400/40 rounded-xl px-3 py-2 text-xs font-bold text-emerald-200">
                      Convite para a sala <span className="font-mono text-amber-300">{joinCode}</span> pronto — entre abaixo para conectar direto!
                    </div>
                  )}
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Jogue 1v1 contra amigos no celular ou PC usando entrada rápida por apelido (qualquer dispositivo) ou sua conta Google.
                  </p>
                  <input
                    type="text"
                    maxLength={18}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Seu apelido (ex: CraqueBR)"
                    className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={authLoading || !backendAvailable}
                    onClick={handleDeviceSignIn}
                    className="w-full min-h-[48px] px-4 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 disabled:opacity-50 text-sm font-black uppercase text-slate-950 cursor-pointer shadow-lg flex items-center justify-center gap-2 transition"
                  >
                    {authLoading ? 'Conectando...' : 'Entrar Rápido (Qualquer Dispositivo) →'}
                  </button>

                  <button
                    type="button"
                    disabled={authLoading || !backendAvailable}
                    onClick={handleGoogleSignIn}
                    className="w-full min-h-[44px] px-4 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 text-xs sm:text-sm font-extrabold text-slate-950 cursor-pointer shadow flex items-center justify-center gap-2.5 transition"
                  >
                    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    {authLoading ? 'Conectando...' : 'Entrar com Google'}
                  </button>
                </div>
              </div>

              {(() => {
                const favClub = TEAMS.find((t) => t.id === favTeamId) || TEAMS[0];
                return (
                  <div className="space-y-3 flex flex-col justify-between">
                    <div className="text-xs font-extrabold uppercase text-cyan-300">
                      Clube do Coração (Escolha pelo Escudo)
                    </div>
                    <button
                      type="button"
                      onClick={() => setCrestPickerMode('fav')}
                      className="w-full bg-slate-950/90 hover:bg-slate-900 border-2 border-amber-400/40 hover:border-amber-400 rounded-2xl p-4 flex items-center gap-4 text-left cursor-pointer transition shadow-lg"
                    >
                      <ClubCrest team={favClub} className="w-16 h-16 shrink-0" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-black text-white truncate">{favClub.name}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[11px] font-black font-mono">
                            {favClub.ovr}
                          </span>
                        </div>
                        <div className="text-xs text-slate-400 truncate">
                          Estrela: {[...favClub.players].sort((a, b) => b.ovr - a.ovr)[0]?.name || favClub.players[0]?.name}
                        </div>
                        <div className="flex items-center gap-2 pt-0.5">
                          <KitSwatch team={favClub} className="w-6 h-6" />
                          <span className="text-[11px] font-extrabold text-amber-300">
                            Toque para escolher escudo →
                          </span>
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : room ? (
            /* ==================== INSIDE MULTIPLAYER ROOM ==================== */
            <div className="space-y-4">
              <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-cyan-950/60 border border-cyan-400/35 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-[11px] font-extrabold uppercase tracking-wider text-cyan-300">
                    Sala Online · Código
                  </div>
                  <div className="font-mono text-2xl font-black text-amber-300 tracking-widest">
                    {room.code}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {role === 'host' && (
                    <>
                      <select
                        value={room.weather}
                        onChange={(e) => sendWs({ type: 'update_setup', weather: e.target.value })}
                        className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white"
                      >
                        <option value="night">Noite</option>
                        <option value="sunny">Dia</option>
                        <option value="rain">Chuva</option>
                      </select>
                      <select
                        value={room.durationSec}
                        onChange={(e) => sendWs({ type: 'update_setup', durationSec: Number(e.target.value) })}
                        className="bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white"
                      >
                        <option value={180}>3 min</option>
                        <option value={300}>5 min</option>
                        <option value={480}>8 min</option>
                      </select>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => copyRoomInviteLink(room.code)}
                    className="min-h-[38px] px-3.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-xs font-extrabold text-cyan-200 cursor-pointer"
                  >
                    {copiedLink ? 'Link Copiado!' : 'Copiar Link da Sala'}
                  </button>
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'leave_room' })}
                    className="min-h-[38px] px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white cursor-pointer"
                  >
                    Sair da Sala
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Players in room */}
                <div className="lg:col-span-7 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {[
                      { label: 'Anfitrião (P1)', p: room.host },
                      { label: 'Visitante (P2)', p: room.guest }
                    ].map(({ label, p }) => {
                      const tm = p ? TEAMS.find((t) => t.id === p.teamId) : null;
                      return (
                        <div key={label} className="bg-slate-900/80 border border-white/10 rounded-xl p-3.5 space-y-2">
                          <div className="flex items-center justify-between text-[11px] font-bold uppercase text-slate-400">
                            <span>{label}</span>
                            {p && (
                              <span className={p.ready ? 'text-emerald-400' : 'text-amber-300'}>
                                {p.ready ? 'Pronto' : 'Escolhendo'}
                              </span>
                            )}
                          </div>
                          {p && tm ? (
                            <div className="flex items-center gap-2.5">
                              <ClubCrest team={tm} className="w-8 h-8" />
                              <div className="min-w-0">
                                <div className="text-sm font-black text-white truncate">{p.nickname}</div>
                                <div className="text-xs text-slate-300 truncate">
                                  {tm.name} · <span className="font-mono text-amber-300">ELO {p.elo}</span>
                                </div>
                              </div>
                            </div>
                          ) : (
                            <div className="text-xs text-slate-400 py-3">
                              Aguardando adversário entrar com o código <strong className="text-amber-300 font-mono">{room.code}</strong>...
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* My Team Selector inside Room (FIFA Crest Showcase) */}
                  {(() => {
                    const roomTeam = TEAMS.find((t) => t.id === (myParticipant?.teamId || selectedTeamId)) || TEAMS[0];
                    return (
                      <div className="bg-slate-900/75 border border-white/10 rounded-xl p-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-extrabold uppercase text-emerald-300">Seu Clube na Sala</span>
                          <button
                            type="button"
                            onClick={() => {
                              const nextAway = !useAwayKit;
                              setUseAwayKit(nextAway);
                              sendWs({ type: 'update_setup', useAway: nextAway });
                            }}
                            className="px-2.5 py-1 rounded-lg bg-slate-800 border border-white/15 text-[11px] font-bold text-white cursor-pointer"
                          >
                            Uniforme: {useAwayKit ? 'Reserva' : 'Titular'}
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCrestPickerMode('match')}
                          className="w-full bg-slate-950/90 hover:bg-slate-900 border-2 border-amber-400/40 hover:border-amber-400 rounded-2xl p-3.5 flex items-center gap-3.5 text-left cursor-pointer transition"
                        >
                          <ClubCrest team={roomTeam} className="w-14 h-14 shrink-0" />
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-black text-white truncate">{roomTeam.name}</span>
                              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black font-mono">
                                {roomTeam.ovr}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <KitSwatch team={roomTeam} useAway={useAwayKit} className="w-6 h-6" />
                              <span className="text-[11px] font-extrabold text-amber-300">
                                Trocar Clube pelo Escudo →
                              </span>
                            </div>
                          </div>
                        </button>
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap gap-2.5">
                    {role === 'guest' && (
                      <button
                        type="button"
                        onClick={() => sendWs({ type: 'update_setup', ready: !room.guest?.ready })}
                        className={`flex-1 min-h-[44px] rounded-xl text-sm font-black uppercase cursor-pointer ${
                          room.guest?.ready
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        }`}
                      >
                        {room.guest?.ready ? 'Cancelar Pronto' : 'Marcar como Pronto'}
                      </button>
                    )}
                    {role === 'host' && (
                      <button
                        type="button"
                        disabled={!room.guest}
                        onClick={() => sendWs({ type: 'start_match' })}
                        className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-40 text-sm font-black uppercase text-slate-950 cursor-pointer shadow-lg"
                      >
                        {room.guest ? 'Iniciar Partida Online!' : 'Aguardando Adversário...'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Room Chat */}
                <div className="lg:col-span-5 bg-slate-900/75 border border-white/10 rounded-xl p-3.5 flex flex-col justify-between h-80">
                  <div className="text-xs font-extrabold uppercase text-cyan-300 mb-2">Chat da Sala</div>
                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 text-xs">
                    {chatLog.length === 0 ? (
                      <p className="text-slate-500">Nenhuma mensagem ainda. Combine os times por aqui!</p>
                    ) : (
                      chatLog.map((c, idx) => (
                        <div key={idx} className="bg-slate-950/80 border border-white/5 rounded-lg px-2.5 py-1.5">
                          <strong className="text-amber-300">{c.sender}: </strong>
                          <span className="text-slate-200">{c.text}</span>
                        </div>
                      ))
                    )}
                  </div>
                  <form onSubmit={handleSendChat} className="flex gap-2 pt-2">
                    <input
                      type="text"
                      maxLength={80}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Enviar mensagem..."
                      className="flex-1 bg-slate-950 border border-white/15 rounded-lg px-3 py-1.5 text-xs text-white"
                    />
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-cyan-500 text-slate-950 text-xs font-extrabold cursor-pointer"
                    >
                      Enviar
                    </button>
                  </form>
                </div>
              </div>
            </div>
          ) : (
            /* ==================== LOBBY: CREATE OR JOIN ROOM ==================== */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <div className="lg:col-span-5 bg-slate-900/80 border border-white/10 rounded-xl p-4 space-y-3.5">
                <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
                  <div>
                    <div className="text-sm font-black text-white">{session.player.nickname}</div>
                    <div className="text-xs text-slate-400 font-mono tabular-nums">
                      ELO {session.player.elo} · {session.player.wins}V {session.player.draws}E {session.player.losses}D
                    </div>
                  </div>
                  <ClubCrest
                    team={TEAMS.find((t) => t.id === session.player.favoriteTeamId) || TEAMS[0]}
                    className="w-8 h-8"
                  />
                </div>

                {/* Nickname quick update */}
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    maxLength={18}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Seu apelido..."
                    className="flex-1 bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-bold text-white"
                  />
                  <button
                    type="button"
                    disabled={profileSaving}
                    onClick={handleUpdateNickname}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-[11px] font-bold text-amber-300 cursor-pointer"
                  >
                    {profileSaving ? '...' : 'Salvar'}
                  </button>
                </div>

                {(() => {
                  const lobbyTeam = TEAMS.find((t) => t.id === selectedTeamId) || TEAMS[0];
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="text-xs font-extrabold uppercase text-emerald-300">Seu Clube para Jogar</div>
                        <button
                          type="button"
                          onClick={() => setUseAwayKit((v) => !v)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 border border-white/15 text-[11px] font-bold text-white cursor-pointer"
                        >
                          Uniforme: {useAwayKit ? 'Reserva' : 'Titular'}
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCrestPickerMode('match')}
                        className="w-full bg-slate-950/90 hover:bg-slate-900 border-2 border-amber-400/40 hover:border-amber-400 rounded-2xl p-3.5 flex items-center gap-3.5 text-left cursor-pointer transition"
                      >
                        <ClubCrest team={lobbyTeam} className="w-14 h-14 shrink-0" />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-black text-white truncate">{lobbyTeam.name}</span>
                            <span className="px-1.5 py-0.5 rounded bg-amber-400 text-slate-950 text-[10px] font-black font-mono">
                              {lobbyTeam.ovr}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-400 truncate">
                            Estrela: {[...lobbyTeam.players].sort((a, b) => b.ovr - a.ovr)[0]?.name || lobbyTeam.players[0]?.name}
                          </div>
                          <div className="flex items-center gap-2">
                            <KitSwatch team={lobbyTeam} useAway={useAwayKit} className="w-6 h-6" />
                            <span className="text-[11px] font-extrabold text-amber-300">
                              Escolher pelo Escudo (FIFA) →
                            </span>
                          </div>
                        </div>
                      </button>
                    </div>
                  );
                })()}

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={!wsConnected}
                    onClick={startQuickMatch}
                    className={`w-full min-h-[44px] rounded-xl text-sm font-black uppercase cursor-pointer shadow-lg transition disabled:opacity-40 ${
                      matchmakingWaiting
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950'
                    }`}
                  >
                    {matchmakingWaiting
                      ? `Procurando Adversário (#${matchmakingPos}) — Cancelar`
                      : 'Partida Rápida (Supervisor)'}
                  </button>
                  <button
                    type="button"
                    disabled={!wsConnected}
                    onClick={createRoom}
                    className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-emerald-500 to-cyan-500 hover:from-emerald-400 hover:to-cyan-400 disabled:opacity-40 text-sm font-black uppercase text-slate-950 cursor-pointer shadow-lg"
                  >
                    Criar Nova Sala Online
                  </button>
                </div>
              </div>

              <div className="lg:col-span-7 bg-slate-900/80 border border-white/10 rounded-xl p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase text-amber-300">
                    Salas Abertas ({openRooms.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="Código (ex: A7K2)"
                      className="w-36 bg-slate-950 border border-white/15 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-white uppercase"
                    />
                    <button
                      type="button"
                      onClick={() => joinRoomByCode(joinCode)}
                      className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold cursor-pointer"
                    >
                      Entrar
                    </button>
                    <button
                      type="button"
                      onClick={() => sendWs({ type: 'list_rooms' })}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 cursor-pointer"
                    >
                      Atualizar
                    </button>
                  </div>
                </div>

                {openRooms.length === 0 ? (
                  <div className="bg-slate-950/70 border border-white/5 rounded-xl p-6 text-center text-xs text-slate-400">
                    Nenhuma sala aguardando jogador neste instante. Crie uma sala ao lado e compartilhe o código!
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {openRooms.map((rm) => {
                      const ht = TEAMS.find((t) => t.id === rm.host.teamId) || TEAMS[0];
                      return (
                        <div
                          key={rm.code}
                          className="bg-slate-950 border border-white/10 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-xs font-black px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-400/30">
                              {rm.code}
                            </span>
                            <ClubCrest team={ht} className="w-6 h-6" />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-white truncate">
                                {rm.host.nickname} ({ht.abbr})
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono">
                                ELO {rm.host.elo} · {Math.round(rm.durationSec / 60)} min
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => joinRoomByCode(rm.code)}
                            className="min-h-[34px] px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold cursor-pointer"
                          >
                            Desafiar
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'ranking' && (
        <div className="bg-slate-900/75 border border-white/10 rounded-xl p-4 overflow-x-auto max-h-[420px] overflow-y-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="text-slate-400 border-b border-white/10 text-left">
                <th className="py-2">#</th>
                <th className="py-2">Jogador</th>
                <th className="py-2 text-center">ELO</th>
                <th className="py-2 text-center">V</th>
                <th className="py-2 text-center">E</th>
                <th className="py-2 text-center">D</th>
                <th className="py-2 text-center">Gols</th>
              </tr>
            </thead>
            <tbody>
              {leaderboard.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-slate-400">
                    Nenhum jogador cadastrado ainda. Seja o primeiro a entrar no ranking!
                  </td>
                </tr>
              ) : (
                leaderboard.map((p, i) => {
                  const tm = TEAMS.find((t) => t.id === p.favoriteTeamId) || TEAMS[0];
                  return (
                    <tr
                      key={p.id}
                      className={`border-b border-white/5 ${
                        session?.player.id === p.id ? 'bg-emerald-950/60 text-amber-300 font-bold' : 'text-slate-200'
                      }`}
                    >
                      <td className="py-2 font-mono">{i + 1}</td>
                      <td className="py-2 flex items-center gap-2">
                        <ClubCrest team={tm} className="w-4 h-4" />
                        <span>{p.nickname}</span>
                      </td>
                      <td className="py-2 text-center font-mono font-extrabold text-cyan-300">{p.elo}</td>
                      <td className="py-2 text-center">{p.wins}</td>
                      <td className="py-2 text-center">{p.draws}</td>
                      <td className="py-2 text-center">{p.losses}</td>
                      <td className="py-2 text-center">{p.goalsFor}:{p.goalsAgainst}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'history' && (
        <div className="bg-slate-900/75 border border-white/10 rounded-xl p-4 space-y-2 max-h-[420px] overflow-y-auto">
          {history.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-6">Nenhuma partida online finalizada ainda.</p>
          ) : (
            history.map((m) => {
              const ht = TEAMS.find((t) => t.id === m.homeTeamId) || TEAMS[0];
              const at = TEAMS.find((t) => t.id === m.awayTeamId) || TEAMS[1];
              return (
                <div
                  key={m.id}
                  className="bg-slate-950/85 border border-white/10 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                >
                  <div className="flex items-center gap-2 font-bold text-white">
                    <ClubCrest team={ht} className="w-5 h-5" />
                    <span>{m.homeNickname}</span>
                    <span className="px-2 py-0.5 rounded bg-slate-800 font-mono text-amber-300">
                      {m.homeScore} - {m.awayScore}
                    </span>
                    <span>{m.awayNickname}</span>
                    <ClubCrest team={at} className="w-5 h-5" />
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    Sala {m.roomCode} · Chutes {m.homeShots}x{m.awayShots}
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {tab === 'account' && (
        <div className="space-y-4">
          {!session ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 bg-slate-900/75 border border-white/10 rounded-2xl p-5">
              <div className="space-y-3.5 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <h3 className="font-display text-lg font-black text-amber-300 uppercase">
                    Entre na sua Conta para Ver Atividade
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Conecte-se com seu apelido ou conta Google para gerenciar seu perfil e acompanhar ao vivo quem entrou ou saiu do jogo.
                  </p>
                  <input
                    type="text"
                    maxLength={18}
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="Seu apelido (ex: CraqueBR)"
                    className="w-full bg-slate-950 border border-white/15 rounded-xl px-3.5 py-2.5 text-sm font-bold text-white"
                  />
                </div>

                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={authLoading || !backendAvailable}
                    onClick={handleDeviceSignIn}
                    className="w-full min-h-[46px] px-4 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 disabled:opacity-50 text-sm font-black uppercase text-slate-950 cursor-pointer shadow-lg flex items-center justify-center gap-2 transition"
                  >
                    {authLoading ? 'Conectando...' : 'Entrar Rápido (Qualquer Dispositivo) →'}
                  </button>
                  <button
                    type="button"
                    disabled={authLoading || !backendAvailable}
                    onClick={handleGoogleSignIn}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 text-xs sm:text-sm font-extrabold text-slate-950 cursor-pointer shadow flex items-center justify-center gap-2.5 transition"
                  >
                    {authLoading ? 'Conectando...' : 'Entrar com Google'}
                  </button>
                </div>
              </div>

              {(() => {
                const favClub = TEAMS.find((t) => t.id === favTeamId) || TEAMS[0];
                return (
                  <div className="space-y-3 flex flex-col justify-between">
                    <div className="text-xs font-extrabold uppercase text-cyan-300">
                      Clube do Coração
                    </div>
                    <button
                      type="button"
                      onClick={() => setCrestPickerMode('fav')}
                      className="w-full bg-slate-950/90 hover:bg-slate-900 border-2 border-amber-400/40 hover:border-amber-400 rounded-2xl p-4 flex items-center gap-4 text-left cursor-pointer transition shadow-lg"
                    >
                      <ClubCrest team={favClub} className="w-16 h-16 shrink-0" />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-base font-black text-white truncate">{favClub.name}</span>
                          <span className="px-2 py-0.5 rounded bg-amber-400 text-slate-950 text-[11px] font-black font-mono">
                            {favClub.ovr}
                          </span>
                        </div>
                        <div className="text-[11px] font-extrabold text-amber-300">
                          Toque para escolher escudo →
                        </div>
                      </div>
                    </button>
                  </div>
                );
              })()}
            </div>
          ) : (
            <>
              {/* Account Summary & Profile Editor */}
              {(() => {
                const favClub = TEAMS.find((t) => t.id === (favTeamId || session.player.favoriteTeamId)) || TEAMS[0];
                return (
                  <div className="bg-slate-900/80 border border-white/10 rounded-xl p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                    <div className="lg:col-span-5 flex items-center gap-3.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => setCrestPickerMode('fav')}
                        title="Trocar Clube do Coração"
                        className="shrink-0 p-1.5 rounded-xl bg-slate-950 border border-white/15 hover:border-amber-400 cursor-pointer transition"
                      >
                        <ClubCrest team={favClub} className="w-12 h-12" />
                      </button>
                      <div className="min-w-0">
                        <div className="text-xs font-bold uppercase tracking-wider text-cyan-300">Sua Conta Online</div>
                        <div className="text-lg font-black text-white truncate">{session.player.nickname}</div>
                        <div className="text-xs text-slate-400 font-mono tabular-nums">
                          ELO <strong className="text-amber-300">{session.player.elo}</strong> · {session.player.wins}V{' '}
                          {session.player.draws}E {session.player.losses}D · Gols {session.player.goalsFor}:
                          {session.player.goalsAgainst}
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7 flex flex-wrap items-center gap-2 lg:justify-end">
                      <input
                        type="text"
                        maxLength={18}
                        value={nickname}
                        onChange={(e) => setNickname(e.target.value)}
                        placeholder="Novo apelido..."
                        className="flex-1 min-w-[160px] max-w-[220px] bg-slate-950 border border-white/15 rounded-lg px-3 py-2 text-xs font-bold text-white"
                      />
                      <button
                        type="button"
                        disabled={profileSaving || nickname.trim().length < 2}
                        onClick={() => saveAccountProfile(nickname, favTeamId || session.player.favoriteTeamId)}
                        className="min-h-[36px] px-3.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-xs font-black text-slate-950 cursor-pointer"
                      >
                        {profileSaving ? 'Salvando...' : 'Salvar Apelido'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setCrestPickerMode('fav')}
                        className="min-h-[36px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-white/10 text-xs font-bold text-amber-300 cursor-pointer"
                      >
                        Trocar Escudo
                      </button>
                    </div>
                  </div>
                );
              })()}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                {/* Online Players Right Now */}
                <div className="lg:col-span-5 bg-slate-900/75 border border-white/10 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-white/10 pb-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                      Jogadores Online Agora ({onlinePlayers.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => fetchBoardData()}
                      className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 cursor-pointer"
                    >
                      Atualizar
                    </button>
                  </div>

                  {onlinePlayers.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center">
                      Nenhum jogador conectado no momento.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                      {onlinePlayers.map((p) => {
                        const club = TEAMS.find((t) => t.id === p.favoriteTeamId) || TEAMS[0];
                        const isMe = p.playerId === session.player.id;
                        const statusLabel =
                          p.status === 'playing'
                            ? p.roomCode
                              ? `Em Partida (${p.roomCode})`
                              : 'Em Partida'
                            : p.status === 'room'
                              ? `Na Sala ${p.roomCode || ''}`
                              : 'No Lobby';
                        return (
                          <div
                            key={p.playerId}
                            className={`rounded-lg px-3 py-2 border flex items-center justify-between gap-2.5 text-xs ${
                              isMe
                                ? 'bg-emerald-950/45 border-emerald-400/35'
                                : 'bg-slate-950/80 border-white/10'
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <ClubCrest team={club} className="w-6 h-6 shrink-0" />
                              <div className="min-w-0">
                                <div className="font-bold text-white truncate">
                                  {p.nickname} {isMe && <span className="text-emerald-300">(Você)</span>}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono">ELO {p.elo}</div>
                              </div>
                            </div>
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-extrabold uppercase shrink-0 border ${
                                p.status === 'playing'
                                  ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                                  : p.status === 'room'
                                    ? 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30'
                                    : 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                              }`}
                            >
                              {statusLabel}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Live Join / Leave Feed */}
                <div className="lg:col-span-7 bg-slate-900/75 border border-white/10 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                    <h3 className="text-xs font-extrabold uppercase tracking-wider text-amber-300">
                      Quem Entrou ou Saiu do Jogo
                    </h3>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          ['all', 'Todos'],
                          ['joined', 'Entraram'],
                          ['left', 'Saíram']
                        ] as const
                      ).map(([fId, fLabel]) => (
                        <button
                          key={fId}
                          type="button"
                          onClick={() => setPresenceFilter(fId)}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-extrabold cursor-pointer transition ${
                            presenceFilter === fId
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-slate-950 text-slate-300 border border-white/10 hover:border-white/25'
                          }`}
                        >
                          {fLabel}
                        </button>
                      ))}
                    </div>
                  </div>

                  {(() => {
                    const filteredEvents = presenceEvents.filter(
                      (ev) => presenceFilter === 'all' || ev.event === presenceFilter
                    );
                    if (filteredEvents.length === 0) {
                      return (
                        <p className="text-xs text-slate-400 py-8 text-center">
                          Nenhuma entrada ou saída registrada ainda nesta sessão do servidor.
                        </p>
                      );
                    }
                    return (
                      <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                        {filteredEvents.map((ev) => {
                          const club = TEAMS.find((t) => t.id === ev.favoriteTeamId) || TEAMS[0];
                          const joined = ev.event === 'joined';
                          const timeStr = new Date(ev.ts).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit'
                          });
                          return (
                            <div
                              key={ev.id}
                              className="bg-slate-950/85 border border-white/10 rounded-lg px-3 py-2 flex items-center justify-between gap-3 text-xs tabular-nums"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-black uppercase shrink-0 border ${
                                    joined
                                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                      : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                                  }`}
                                >
                                  {joined ? 'Entrou' : 'Saiu'}
                                </span>
                                <ClubCrest team={club} className="w-5 h-5 shrink-0" />
                                <span className="font-bold text-white truncate">
                                  {ev.nickname}
                                  {ev.playerId === session.player.id && (
                                    <span className="text-cyan-300 font-normal"> (Você)</span>
                                  )}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {joined ? 'entrou no jogo' : 'saiu do jogo'}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-slate-400">
                                <span>ELO {ev.elo}</span>
                                <span className="text-slate-500">·</span>
                                <span className="text-slate-300">{timeStr}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      <TeamPickerModal
        open={crestPickerMode !== null}
        title={crestPickerMode === 'fav' ? 'Escolher Clube do Coração' : 'Escolher Clube com Escudos (FIFA)'}
        selectedTeamId={
          crestPickerMode === 'fav'
            ? favTeamId
            : room
              ? myParticipant?.teamId || selectedTeamId
              : selectedTeamId
        }
        initialLeagueId={selectedLeagueId}
        onSelect={(team, lid) => {
          setSelectedLeagueId(lid);
          if (crestPickerMode === 'fav') {
            setFavTeamId(team.id);
            if (session) {
              saveAccountProfile(
                nickname.trim() || session.player.nickname,
                team.id,
                `Clube do coração alterado para ${team.name}!`
              );
            }
          } else {
            setSelectedTeamId(team.id);
            if (room) sendWs({ type: 'update_setup', teamId: team.id });
          }
        }}
        onClose={() => setCrestPickerMode(null)}
      />
    </div>
  );
};
