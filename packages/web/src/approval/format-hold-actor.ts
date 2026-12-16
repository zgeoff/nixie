import { match } from 'ts-pattern';
import type { Hold } from '../types.ts';

export function formatHoldActor(actor: Hold['actor']): string {
  return match(actor)
    .with('owner', () => 'You asked for this')
    .with('assistant', () => 'nixie asked for this')
    .with('system', () => 'nixie itself asked for this')
    .with('unknown', () => 'Asked by an unknown actor')
    .exhaustive();
}
