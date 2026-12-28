import type { PolicyInput, WiredRead } from '@heynixie/kernel';
import type { RulesOptions } from '../create-rules.ts';

// Each caller that delegated the work, none for your own, or null when the chain can't be resolved.
export function readCallerChain(
  wired: WiredRead,
  work: Parameters<NonNullable<RulesOptions['readCallers']>>[1],
  options: Pick<RulesOptions, 'consent' | 'readCallers'>,
): Promise<readonly Pick<PolicyInput, 'actor' | 'cause'>[] | null> {
  const readCallers = options.readCallers;

  return readCallers === undefined || work.actor.id === options.consent.you
    ? Promise.resolve([])
    : readCallers(wired, work);
}
