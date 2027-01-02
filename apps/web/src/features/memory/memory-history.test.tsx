import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryHistory } from './memory-history.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';
import { buildMockMemoryVersion } from './test-utils/build-mock-memory-version.ts';

test('it says who retired and restored an item, and when its end time did', async () => {
  const stub = buildStubNixie({
    'kernel.actors': [{ id: 'assistant', role: 'assistant', label: 'the assistant' }],
  });

  const item = buildMockMemoryItem({
    history: [buildMockMemoryVersion()],
    stateChanges: [
      { kind: 'retired', version: 1, atMs: 2, actorID: 'assistant' },
      { kind: 'restored', version: 1, atMs: 3, actorID: 'nobody' },
      { kind: 'lapsed', version: 1, atMs: 4, actorID: 'system/memory' },
    ],
  });

  const rendered = renderWithRouter(
    <MemoryHistory item={item} version={1} onVersion={() => {}} />,
    { nixie: stub.nixie },
  );

  await rendered.findByText(/^Retired by the assistant/u);

  const lines = rendered
    .getAllByRole('listitem', { hidden: true })
    .map((entry) => entry.querySelector('[data-version-title]')?.textContent);

  expect(rendered.getByText('unknown')).toBeInTheDocument();

  expect(lines).toStrictEqual([
    'Retired by its end time',
    'Restored by unknown',
    'Retired by the assistant',
    'Version 1',
  ]);
});
