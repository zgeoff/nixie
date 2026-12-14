import type { ContractOutputs } from '@heynixie/contract';
import { createContext } from 'react';

export type LockState = ContractOutputs['sessions']['lockState'];

export interface LockView {
  readonly phase: 'checking' | 'open' | 'offline' | 'locked' | 'recovery';
  readonly state: LockState | null;
  readonly pending: boolean;
}

export interface ClientLock extends LockView {
  readonly isCovered: () => boolean;
  readonly lock: () => void;
  readonly signOut: () => Promise<void>;
  readonly check: () => void;
  readonly confirm: (idleMs?: number | null) => Promise<void>;
}

export const ClientLockContext = createContext<ClientLock | undefined>(undefined);
