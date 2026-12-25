import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryNotice } from './memory-notice.tsx';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { buildMockMovedNotice } from './test-utils/build-mock-moved-notice.ts';

test('it shows a move of many facts, with no undo', async () => {
  const user = userEvent.setup();

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMovedNotice()]} />, {
    nixie: buildStubNixie({}).nixie,
  });

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);

  const changes = rendered.getByRole('list', { name: 'Memory changes' });

  expect(changes).toHaveTextContent(/15.*Places.*Town/u);
  expect(rendered.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
});

test('it says why an undo changed nothing', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie(
    {},
    {
      'memory.undo': {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { kind: 'stale', message: 'The item changed.' },
      },
    },
  );

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMemoryNotice()]} />, {
    nixie: stub.nixie,
  });

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);
  await user.click(rendered.getByRole('button', { name: 'Undo' }));

  await waitFor(() => {
    expect(rendered.getByRole('alert').textContent).toBe(
      'Nothing changed: this item changed after the notice.',
    );
  });
});
