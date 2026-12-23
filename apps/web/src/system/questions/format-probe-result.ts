import { match } from 'ts-pattern';
import type { Question } from './types.ts';

type ProbeCheck = Extract<Question['reason'], { readonly kind: 'unknown-send' }>['probes'][number];

// What one check of a send found, as the card says it after the check's time.
export function formatProbeResult(found: ProbeCheck['found']): string {
  return match(found)
    .with('landed', () => 'it had gone through')
    .with('missing', () => 'it had not gone through')
    .with('working', () => 'the service was still working on it')
    .with('unknown', () => 'nixie could not tell')
    .exhaustive();
}
