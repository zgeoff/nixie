import type { SourceSummary } from '../source/collect-source-refusals.ts';
import { buildV1Record } from './build-v1-record.ts';

// A clean v1 source at the supported schema with one record and nothing open.
export function buildSourceSummary(overrides: Partial<SourceSummary> = {}): SourceSummary {
  return {
    schemaVersion: 132,
    records: [buildV1Record({ sequence: 1 })],
    openErasureIDs: [],
    purgedKeyCount: 0,
    pauseCount: 0,
    openProposalCount: 0,
    openActionCount: 0,
    otherTaskCount: 0,
    tableRowCounts: new Map([
      ['records', 1],
      ['record_attachments', 0],
    ]),
    ...overrides,
  };
}
