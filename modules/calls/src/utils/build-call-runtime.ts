import type { CallRuntime } from '../types';

export function buildCallRuntime(): CallRuntime {
  return {
    generation: 0,
    briefs: new Map(),
    audioTickets: new Map(),
    goodbyes: new Map(),
    skillsSeen: new Map(),
    rounds: new Map(),
    watches: new Map(),
    handOffs: new Map(),
    hangUps: new Set(),
    reconnects: new Map(),
  };
}
