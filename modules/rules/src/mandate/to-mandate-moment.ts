import { match } from 'ts-pattern';
import type { MandateNews } from './create-mandates.ts';

// A mandate has one start and one end, so each is told once however it ended.
export function toMandateMoment(event: MandateNews['event']): 'start' | 'end' {
  return match(event)
    .returnType<'start' | 'end'>()
    .with('started', () => 'start')
    .with('ended', 'expired', () => 'end')
    .exhaustive();
}
