export interface Player { id: string; token: string; name: string; isHost: boolean; score: number }
export interface GameState { roomId: string; phase: string; round: number; players: Player[]; kickedIds: string[]; kickedTokens: string[]; settings: Record<string, unknown>; [key: string]: unknown }
export function applyAction(previous: GameState | null, payload: Record<string, unknown>): GameState;
export function viewFor(state: GameState | null, playerId: string): {ok: boolean; game?: any; me?: any; error?: string};
