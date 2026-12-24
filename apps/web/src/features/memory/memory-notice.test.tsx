import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MemoryNotice } from './memory-notice.tsx';
import { buildMockMemoryNotice } from './test-utils/build-mock-memory-notice.ts';
import { buildMockMovedNotice } from './test-utils/build-mock-moved-notice.ts';

test('it undoes a move in one action, and says how many facts it left', async () => {
  const user = userEvent.setup();

  const stub = buildStubNixie({
    'memory.undo': { kind: 'moved-back', items: 13, left: 2 },
  });

  const rendered = renderWithRouter(<MemoryNotice notices={[buildMockMovedNotice()]} />, {
    nixie: stub.nixie,
  });

  const view = await rendered.findByRole('button', { name: 'View' });

  await user.click(view);
  await user.click(rendered.getByRole('button', { name: 'Undo' }));

  const status = await rendered.findByRole('status');

  expect({
    status: status.textContent,
    undone: stub.calls.map((call) => call.input),
  }).toStrictEqual({
    status: '2 changed since, so nixie left them where they are.',
    undone: [{ notice: 'notice-2' }],
  });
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
