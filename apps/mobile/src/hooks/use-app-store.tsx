import * as React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { me as seedMe, quests as seedQuests, transactions as seedTx } from '@/services/mock-data';
import { transition } from '@/services/quest-engine';
import type { Quest, QuestStatus, Transaction, UserProfile } from '@/services/types';
import { xpAtLevelStart, xpToNext } from '@sidequest/shared';
import { useServerProfile } from './use-server-profile';

/**
 * App state (SIMULATED backend). Screens read and mutate through these actions only,
 * so swapping in the real API later is a change in one file.
 */
type State = {
  me: UserProfile;
  quests: Quest[];
  transactions: Transaction[];
  claimed: string[];
  /** null until the saved profile has been read from storage. */
  onboarded: boolean | null;
};

/** What onboarding saves on the device. No keys or secrets, only display choices. */
export type SavedProfile = { username: string; country: string; onboarded: true };
const PROFILE_KEY = 'sidequest.profile.v1';

type Action =
  | { type: 'quest/transition'; id: string; to: QuestStatus }
  | { type: 'quest/create'; quest: Quest }
  | { type: 'quest/checkpoint'; id: string; checkpointId: string }
  | { type: 'wallet/debit'; amount: number; tx: Transaction }
  | { type: 'reward/claim'; id: string; xp: number; usdc: number }
  | { type: 'profile/hydrate'; profile: SavedProfile | null }
  | { type: 'profile/update'; profile: SavedProfile }
  /** LIVE: the signed-in player's server profile replaces the mock identity, level and XP. */
  | { type: 'profile/server'; server: ServerIdentity };

export type ServerIdentity = { username: string | null; displayName: string | null; country: string | null; level: number; xp: number; walletAddress: string | null };

function reducer(state: State, action: Action): State {
  switch (action.type) {
    case 'profile/hydrate':
      return action.profile
        ? { ...state, onboarded: true, me: { ...state.me, username: action.profile.username, country: action.profile.country } }
        : { ...state, onboarded: false };
    case 'profile/update':
      return { ...state, onboarded: true, me: { ...state.me, username: action.profile.username, country: action.profile.country } };
    case 'profile/server': {
      const { server } = action;
      const level = server.level;
      return {
        ...state,
        me: {
          ...state.me,
          username: server.username ?? state.me.username,
          name: server.displayName ?? server.username ?? state.me.name,
          country: server.country ?? state.me.country,
          avatar: undefined, // no photo uploads yet: initials
          level,
          // UserProfile.xp is progress within the current level; the server stores the running total.
          xp: server.xp - xpAtLevelStart(level),
          xpForNext: xpToNext(level),
          walletAddress: server.walletAddress ?? state.me.walletAddress,
        },
      };
    }
    case 'quest/transition':
      return { ...state, quests: state.quests.map((q) => (q.id === action.id ? transition(q, action.to) : q)) };
    case 'quest/checkpoint':
      return {
        ...state,
        quests: state.quests.map((q) => {
          if (q.id !== action.id) return q;
          const checkpoints = q.checkpoints.map((c) => (c.id === action.checkpointId ? { ...c, reached: true } : c));
          const idx = checkpoints.findIndex((c) => c.id === action.checkpointId);
          const objectives = q.objectives.map((o, i) => (i === idx ? { ...o, done: true } : o));
          const allDone = checkpoints.every((c) => c.reached);
          return { ...q, checkpoints, objectives: allDone ? objectives.map((o) => ({ ...o, done: true })) : objectives, status: allDone ? 'completed' : q.status };
        }),
      };
    case 'quest/create':
      return { ...state, quests: [action.quest, ...state.quests] };
    case 'wallet/debit':
      return { ...state, me: { ...state.me, balanceUsdc: +(state.me.balanceUsdc - action.amount).toFixed(2) }, transactions: [action.tx, ...state.transactions] };
    case 'reward/claim':
      if (state.claimed.includes(action.id)) return state; // duplicate-claim guard (server must enforce too)
      return {
        ...state,
        claimed: [...state.claimed, action.id],
        me: { ...state.me, xp: state.me.xp + action.xp, balanceUsdc: +(state.me.balanceUsdc + action.usdc).toFixed(2) },
      };
  }
}

const Ctx = React.createContext<{ state: State; dispatch: React.Dispatch<Action> } | null>(null);

export function AppStoreProvider({ children }: { children: React.ReactNode }) {
  const [state, dispatch] = React.useReducer(reducer, { me: seedMe, quests: seedQuests, transactions: seedTx, claimed: [], onboarded: null });
  React.useEffect(() => {
    AsyncStorage.getItem(PROFILE_KEY)
      .then((raw) => dispatch({ type: 'profile/hydrate', profile: raw ? (JSON.parse(raw) as SavedProfile) : null }))
      .catch(() => dispatch({ type: 'profile/hydrate', profile: null }));
  }, []);
  return (
    <Ctx.Provider value={{ state, dispatch }}>
      <ServerProfileSync />
      {children}
    </Ctx.Provider>
  );
}

/** Copies the LIVE server profile into app state whenever it changes. Renders nothing. */
function ServerProfileSync() {
  const ctx = React.useContext(Ctx);
  const { data } = useServerProfile();
  const dispatch = ctx?.dispatch;
  React.useEffect(() => {
    if (!data || !dispatch) return;
    dispatch({
      type: 'profile/server',
      server: { username: data.username ?? null, displayName: data.displayName ?? null, country: data.country ?? null, level: data.level, xp: data.xp, walletAddress: data.walletAddress ?? null },
    });
  }, [data, dispatch]);
  return null;
}

export function useAppStore() {
  const ctx = React.useContext(Ctx);
  if (!ctx) throw new Error('useAppStore must be used inside AppStoreProvider');
  return ctx;
}

/** Saves the onboarding answers on the device and applies them to the profile. */
export function useSaveProfile() {
  const { dispatch } = useAppStore();
  return React.useCallback(
    async (username: string, country: string) => {
      const profile: SavedProfile = { username, country, onboarded: true };
      await AsyncStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
      dispatch({ type: 'profile/update', profile });
    },
    [dispatch],
  );
}

export function useQuest(id: string | undefined) {
  const { state } = useAppStore();
  return state.quests.find((q) => q.id === id);
}

/** Simulates network latency so loading skeletons are exercised. */
export function useSimulatedLoad(ms = 700) {
  const [loading, setLoading] = React.useState(true);
  React.useEffect(() => {
    const t = setTimeout(() => setLoading(false), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return loading;
}
