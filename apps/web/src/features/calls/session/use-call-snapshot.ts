import { useSyncExternalStore } from 'react';
import type { CallSnapshot } from '../types.ts';
import type { CallSession } from './create-call-session.ts';

export function useCallSnapshot(session: CallSession): CallSnapshot {
  return useSyncExternalStore(session.subscribe, session.readSnapshot);
}
