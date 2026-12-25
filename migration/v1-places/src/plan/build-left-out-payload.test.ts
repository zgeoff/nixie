import { expect, test } from 'bun:test';
import { buildLeftOutPayload } from './build-left-out-payload.ts';

test('it keeps the IDs, the kind and who added a site, and drops its domain and its name', () => {
  const kept = buildLeftOutPayload({
    sequence: 6,
    atMs: 6000,
    placeID: 'p-1',
    payload: {
      placeID: 'p-1',
      shortID: 'aa1',
      kind: 'site',
      mark: 'known',
      addedBy: 'you',
      domain: 'shop.example',
      subdomains: false,
      name: 'The shop',
    },
    fields: null,
  });

  expect(kept).toStrictEqual({
    placeID: 'p-1',
    shortID: 'aa1',
    kind: 'site',
    mark: 'known',
    addedBy: 'you',
    subdomains: false,
    isTextLeftOut: true,
  });
});

test('it drops all of a sealed part, the ID in it included', () => {
  const kept = buildLeftOutPayload({
    sequence: 6,
    atMs: 6000,
    placeID: 'p-1',
    payload: { callID: 'call-1', tool: 'mail.send' },
    fields: { placeID: 'p-1', key: { kind: 'address', address: 'sam@shop.example' } },
  });

  expect(kept).toStrictEqual({ callID: 'call-1', tool: 'mail.send', isTextLeftOut: true });
});

test('it leaves a record that holds no words as it is', () => {
  const kept = buildLeftOutPayload({
    sequence: 6,
    atMs: 6000,
    placeID: 'p-1',
    payload: { placeID: 'p-1', mark: 'known', name: null },
    fields: null,
  });

  expect(kept).toBeNull();
});

test('it leaves a record that seals only IDs as it is', () => {
  const kept = buildLeftOutPayload({
    sequence: 6,
    atMs: 6000,
    placeID: 'p-1',
    payload: {},
    fields: { placeID: 'p-1', shortID: 'aa1' },
  });

  expect(kept).toBeNull();
});
