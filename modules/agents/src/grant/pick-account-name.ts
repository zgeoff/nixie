import type { SubjectRef } from '@heynixie/kernel';
import type { AgentAccount } from '../types.ts';

export function pickAccountName(account: SubjectRef, known: readonly AgentAccount[]): string {
  const found = known.find((entry) => entry.type === account.type && entry.id === account.id);

  return found !== undefined && known.filter((entry) => entry.name === found.name).length === 1
    ? found.name
    : account.id;
}
