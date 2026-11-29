import type { CharacterId } from '../characters/types';
import type { LobbyState } from '../net/protocol';
import type { PublicLobby } from '../net/matchmaking';

export type Screen = 'menu' | 'connecting' | 'lobby' | 'match';

export type AppError = 'hostLeft' | 'full' | 'slotsFull' | 'version' | 'network' | 'signaling' | 'notFound' | 'unsupported' | null;

export interface AppState {
  screen: Screen;
  /** What the connecting screen is doing. */
  busy: 'quick' | 'host' | 'join' | 'browse' | 'loading' | null;
  lobby: LobbyState | null;
  isHost: boolean;
  paused: boolean;
  error: AppError;
  lobbies: PublicLobby[] | null;
  audioReady: boolean;
  /** Picker head shots (image URLs), filled in as each one is ready shortly after start. */
  portraits: Partial<Record<CharacterId, string>>;
  /** Wider head-and-shoulders shots for the results podium, ready with the portraits. */
  busts: Partial<Record<CharacterId, string>>;
}

export class AppStore {
  state: AppState = { screen: 'menu', busy: null, lobby: null, isHost: false, paused: false, error: null, lobbies: null, audioReady: false, portraits: {}, busts: {} };
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };

  getSnapshot = () => this.state;

  set(partial: Partial<AppState>) {
    this.state = { ...this.state, ...partial };
    for (const fn of this.listeners) fn();
  }
}
