import { constants } from 'node:os';
import type { ExecExit } from '@heynixie/sandbox';

// The launcher reports a process that a signal ended as the signal's number, and a shell inside it
// reports 128 plus the number. Either reads as the signal only when the host sent that signal, so a
// program's own exit code stays a code.
export function pickExecExit(code: number, sentSignals: readonly string[]): ExecExit {
  const signal = sentSignals.find((name) => {
    const signalNumber = getSignalNumber(name);

    return code === signalNumber || code === 128 + signalNumber;
  });

  return signal === undefined ? { code, signal: null } : { code: null, signal };
}

function getSignalNumber(name: string): number {
  const found = Object.entries(constants.signals).find(([signalName]) => signalName === name);

  return found === undefined ? -1 : found[1];
}
