import { expect, test } from 'bun:test';
import type { BodyFieldReader } from '@heynixie/api';
import { collectToolGroupLines } from '@heynixie/tools/groups';
import { buildTestTextSource } from '@heynixie/triggers/test-utils';
import { buildServerWakeSources } from '../triggers/build-server-wake-sources';
import { buildBodyFieldReaders } from './build-body-field-readers';
import { buildToolGroups } from './build-tool-groups';
import { collectProviders } from './collect-providers';
import { serverProviders } from './server-providers';
import type { ServerProviders } from './types';

function setupTest() {
  const text = buildTestTextSource();

  const readFields: BodyFieldReader = () =>
    Promise.resolve({ status: 'fields', fields: { source: text.source.sourceID } });

  const providers: ServerProviders = {
    ...serverProviders,
    search: {
      mailSource: { key: 'catalogue', source: 'library' },
      textSource: text.source,
      toolGroup: { id: 'catalogue', names: ['catalogue.'], buildText: () => 'look up a book.' },
      buildBodyFieldReader: () => readFields,
    },
  };

  return { providers, readFields };
}

test('it supplies a new provider to all four consumers in declaration order', () => {
  const ctx = setupTest();
  const providers = collectProviders(['search', 'mail', 'phone', 'wallet'], ctx.providers);
  const sources = buildServerWakeSources(providers);

  const groups = collectToolGroupLines(['catalogue.find', 'wallet.list'], [], {
    featureGroups: buildToolGroups(providers),
    ownerName: 'Robin',
    serverDescriptions: {},
  });

  const readers = buildBodyFieldReaders(providers, 3_600_000);

  expect({
    mail: [...sources.mail],
    texts: [...sources.texts.keys()],
    groups: groups.map((group) => group.id),
    readerPosition: readers.indexOf(ctx.readFields),
  }).toStrictEqual({
    mail: [
      ['mail', 'mail'],
      ['catalogue', 'library'],
    ],
    texts: ['phone', 'test-texts'],
    groups: ['wallet', 'catalogue'],
    readerPosition: 3,
  });
});

test('it leaves disabled providers out and keeps the reader for stored code proposals', () => {
  const ctx = setupTest();
  const providers = collectProviders([], ctx.providers);

  expect(providers).toStrictEqual([serverProviders.always]);
});
