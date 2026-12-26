import { createCoding } from '@heynixie/coding';
import type { CodingOptions } from '@heynixie/coding';
import type { NixieParts } from '../start/types.ts';

// Coding sessions as the standard distribution wires them, with the rows that tasks.list shows beside
// its tasks.
export function buildNixieCoding(
  parts: Pick<NixieParts, 'codingSettings'>,
  needs: Pick<CodingOptions, 'service' | 'readRecord' | 'wakeLimit'>,
) {
  const coding = createCoding({
    service: needs.service,
    settings: parts.codingSettings ?? {},
    wakeLimit: needs.wakeLimit,
    readRecord: needs.readRecord,
  });

  return {
    feature: coding.feature,
    otherWork: { label: 'Coding sessions', read: coding.readWork },
  };
}
