import { createCoding } from '@heynixie/coding';
import type { CodingOptions } from '@heynixie/coding';
import type { NixieParts } from '../start/types.ts';

interface NixieCodingNeeds extends Pick<CodingOptions, 'readRecord'> {
  // How many rounds a session and a thread may wake each other, the limit that two threads have too.
  readonly wakeLimit: number;
}

// Coding sessions as the standard distribution wires them, with the rows that tasks.list shows beside
// its tasks.
export function buildNixieCoding(
  parts: Pick<NixieParts, 'codingService' | 'codingSettings'>,
  needs: NixieCodingNeeds,
) {
  const coding = createCoding({
    service: parts.codingService ?? null,
    settings: { ...parts.codingSettings, wakeLimit: needs.wakeLimit },
    readRecord: needs.readRecord,
  });

  return {
    feature: coding.feature,
    otherWork: { label: 'Coding sessions', read: coding.readWork },
  };
}
