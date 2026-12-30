import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { ShownThread } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';
import { useMomentNotices } from './use-moment-notices.tsx';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    stub,
    renderLines: (thread: ShownThread) => {
      const Lines = (): ReactNode => {
        const notes = useMomentNotices(thread);

        return <ul>{notes.render(notes.notes)}</ul>;
      };

      return renderWithRouter(<Lines />, { nixie: stub.nixie });
    },
  };
}

test('it shows the moments that each agent of the thread kept, and no others', async () => {
  const ctx = setupTest();

  const moments = [
    buildMockMomentSummary({ momentID: 'm3', title: 'Bulbs', keptAtMs: 3000 }),
    buildMockMomentSummary({
      momentID: 'm2',
      title: 'Hives',
      keptAtMs: 2000,
      threadID: 'larch-inbox',
    }),
    buildMockMomentSummary({
      momentID: 'm1',
      title: 'Ladders',
      keptAtMs: 1000,
      threadID: 'aspen-inbox',
    }),
  ];

  ctx.stub.updateValueByInput('moments.find', (input) => ({
    moments: moments.filter((moment) => moment.threadID === pickField(input, 'threadID')),
    next: null,
    isMeaningReady: true,
  }));

  const rendered = ctx.renderLines({
    threadID: 'orchard',
    inboxIDs: ['larch-inbox', 'aspen-inbox'],
  });

  const lines = await waitFor(() => {
    const shown = rendered.getAllByRole('listitem');

    expect(shown).toHaveLength(2);

    return shown;
  });

  expect(lines.map((line) => line.textContent)).toStrictEqual([
    'Kept a moment: Ladders · OpenAdd a noteSkip',
    'Kept a moment: Hives · OpenAdd a noteSkip',
  ]);
});
