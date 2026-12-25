import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { search } from '@heynixie/search';
import { memory } from '../memory.ts';
import { buildTestPorts } from './build-test-ports.ts';
import { buildWordIndex } from './build-word-index.ts';

test('it gives the ports that memory needs to start', async () => {
  const host = await startTestHost({
    features: [memory({ isOwner: () => true, ownerName: 'Robin', ...buildTestPorts() }).feature],
    services: [
      search.create({ openKeywordIndex: () => buildWordIndex(), encoder: null, report: () => {} }),
    ],
    actors: [{ id: 'owner', label: 'Owner' }],
  });

  const listed = await host.capability().act('memory.list', { state: 'active' });

  expect(listed).toMatchObject({ kind: 'done', value: { items: [], total: 0 } });
});
