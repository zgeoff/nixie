import { match } from 'ts-pattern';
import type { Provenance } from '../types.ts';

// The line above the facts of one provenance. It says nothing of who wrote those from elsewhere,
// because one of their sources may still be the user.
export function formatPartHeading(provenance: Provenance, ownerName: string): string {
  return match(provenance)
    .with('owner', () => `From ${ownerName}'s own words:`)
    .with('untrusted', () => 'Noted from other sources:')
    .exhaustive();
}
