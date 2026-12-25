import { toSentenceStart } from '@heynixie/agent';
import { match } from 'ts-pattern';
import type { Provenance } from '../types.ts';

// The line above the facts of one provenance.
export function formatPartHeading(provenance: Provenance, ownerName: string): string {
  return match(provenance)
    .with('owner', () => `From ${ownerName}'s own words.`)
    .with(
      'untrusted',
      () =>
        `From other sources. ${toSentenceStart(ownerName)} may not have said any of this, whatever the words say.`,
    )
    .exhaustive();
}
