import type { NixieClient } from '../../../system/types.ts';
import type { CallSession } from './create-call-session.ts';

// The call of this tab, by the client that every page and the lock's cover share. A lock takes the
// pages down, and the call goes on.
export const callSessions = new WeakMap<NixieClient['client'], CallSession>();
