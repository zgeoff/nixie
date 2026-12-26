import { expect, test } from 'bun:test';
import { buildV1VersionRow } from './build-v1-version-row.ts';

test('it fills a first version as an owner-written creation at its sequence time', () => {
  const row = buildV1VersionRow({ item_id: 'item-1', version: 1, sequence: 4, sealed: 'sealed' });

  expect(row).toStrictEqual({
    item_id: 'item-1',
    version: 1,
    sequence: 4,
    sealed: 'sealed',
    change: 'created',
    state: 'active',
    evidence: null,
    intent_evidence: null,
    origin: 'conversation',
    source: 'owner',
    model: null,
    recorded_at: 4000,
    until: null,
    sources: null,
  });
});

test('it marks a later version as an edit and keeps each override', () => {
  const row = buildV1VersionRow({
    item_id: 'item-1',
    version: 2,
    sequence: 6,
    sealed: 'sealed',
    source: 'untrusted',
    model: null,
  });

  expect([row.change, row.source]).toStrictEqual(['edited', 'untrusted']);
});
