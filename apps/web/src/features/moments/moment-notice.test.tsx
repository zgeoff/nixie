import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubDevice } from '../../system/test-utils/build-stub-device.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { MomentNotice } from './moment-notice.tsx';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';
import { buildMockMomentSummary } from './test-utils/build-mock-moment-summary.ts';

function setupTest() {
  const device = buildStubDevice();

  const stub = buildStubNixie({
    'moments.read': buildMockMomentRead({ version: 3 }),
    'moments.note': { version: 4 },
  });

  return {
    device,
    stub,
    user: userEvent.setup(),

    // each call is the page after a reload
    open: () =>
      renderWithRouter(<MomentNotice moment={buildMockMomentSummary()} />, {
        nixie: { ...stub.nixie, storage: device.buildTab() },
      }),
  };
}

test('it shows a moment that nixie kept, with a link to open it and an offer of a note', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const line = await rendered.findByRole('listitem', {
    name: 'Kept a moment: How the garden gets watered',
  });

  expect(rendered.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/moments/moment-1');
  expect(line).toContainElement(rendered.getByRole('button', { name: 'Add a note' }));
});

test('it saves your note from the line, and offers none again after a reload', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const field = await rendered.findByRole('textbox', {
    name: 'Why this moment matters, in your words',
  });

  await ctx.user.type(field, 'Still true in winter.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByText('Note added.');

  rendered.unmount();

  const again = ctx.open();

  await again.findByRole('listitem');

  expect(ctx.stub.calls.find((call) => call.operation === 'moments.note')?.input).toStrictEqual({
    momentID: 'moment-1',
    version: 3,
    text: 'Still true in winter.',
  });

  expect(again.queryByRole('button', { name: 'Add a note' })).toBeNull();
});

test('it opens the form with the note the moment already has', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'moments.read',
    buildMockMomentRead({ note: { text: 'Still true in winter.', atMs: 1 } }),
  );

  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  await expect(rendered.findByRole('textbox')).resolves.toHaveValue('Still true in winter.');
});

test('it remembers a skip beside the answers this browser already holds', async () => {
  const ctx = setupTest();

  ctx.device.texts.set('nixie.moments.answered-offers', '["moment-7"]');

  const rendered = ctx.open();

  const skip = await rendered.findByRole('button', { name: 'Skip' });

  await ctx.user.click(skip);

  rendered.unmount();

  const again = ctx.open();

  await again.findByRole('listitem');

  expect(again.queryByRole('button', { name: 'Add a note' })).toBeNull();
  expect(ctx.device.texts.get('nixie.moments.answered-offers')).toBe('["moment-7","moment-1"]');
});

test('it says that your note is added even when the browser cannot store your answer', async () => {
  const ctx = setupTest();

  ctx.device.refuses.texts = true;

  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const field = await rendered.findByRole('textbox');

  await ctx.user.type(field, 'Still true in winter.');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  const alert = await rendered.findByRole('alert');

  expect([rendered.getByRole('status').textContent, alert.textContent]).toStrictEqual([
    'Note added.',
    'This browser could not keep your answer, so it may offer a note again.',
  ]);
});

test('it closes the offer on a skip that the browser cannot store, and says so', async () => {
  const ctx = setupTest();

  ctx.device.refuses.texts = true;

  const rendered = ctx.open();

  const skip = await rendered.findByRole('button', { name: 'Skip' });

  await ctx.user.click(skip);

  expect(rendered.getByRole('alert')).toHaveTextContent(
    'This browser could not keep your answer, so it may offer a note again.',
  );

  expect(rendered.queryByRole('button', { name: 'Add a note' })).toBeNull();
});

test('it offers the note again when you close its form without saving', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const form = await rendered.findByRole('dialog', { name: 'Your note' });

  await ctx.user.click(within(form).getByRole('button', { name: 'Cancel' }));

  expect(form).not.toBeInTheDocument();
  expect(add).toHaveFocus();
  expect(ctx.device.texts.get('nixie.moments.answered-offers')).toBeUndefined();
});

test('it keeps your words through an interrupted save and refresh', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const box = await rendered.findByRole('textbox');

  await ctx.user.type(box, 'Pack the red notebook.');

  ctx.stub.updateResult('moments.note', { kind: 'unreachable', operation: 'moments.note' });
  ctx.stub.updateResult('moments.read', { kind: 'unreachable', operation: 'moments.read' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  const alert = await rendered.findByText(/^The change did not save\./u);

  const kept = box.isConnected;

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ version: 3 }));
  ctx.stub.updateValue('moments.note', { version: 4 });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByText('Note added.');

  expect(alert).toHaveTextContent('The change did not save.');
  expect(kept).toBeTrue();

  expect(ctx.stub.calls.findLast((call) => call.operation === 'moments.note')?.input).toStrictEqual(
    { momentID: 'moment-1', version: 3, text: 'Pack the red notebook.' },
  );
});

test('it keeps your words when the moment cannot be read after a failed save', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const box = await rendered.findByRole('textbox');

  await ctx.user.type(box, 'Pack the red notebook.');

  ctx.stub.updateResult('moments.note', { kind: 'unreachable', operation: 'moments.note' });

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'ask-1',
    refusal: { kind: 'damaged' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByText(/^The moment did not load\./u);

  expect(box).toBeVisible();
  expect(box).toHaveValue('Pack the red notebook.');
  expect(rendered.getByText(/^The change did not save\./u)).toBeVisible();
});

test('it reads the moment again from the form when the read after a failed save fails', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const box = await rendered.findByRole('textbox');

  await ctx.user.type(box, 'Pack the red notebook.');

  ctx.stub.updateResult('moments.note', { kind: 'unreachable', operation: 'moments.note' });
  ctx.stub.updateResult('moments.read', { kind: 'unreachable', operation: 'moments.read' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));

  const form = within(rendered.getByRole('dialog', { name: 'Your note' }));

  const retry = await form.findByRole('button', { name: 'Try again' });

  ctx.stub.updateValue('moments.read', buildMockMomentRead({ version: 5 }));
  ctx.stub.updateValue('moments.note', { version: 6 });

  await ctx.user.click(retry);

  await waitFor(() => {
    expect(retry).not.toBeInTheDocument();
  });

  await ctx.user.click(form.getByRole('button', { name: 'Save the note' }));
  await rendered.findByText('Note added.');

  expect(ctx.stub.calls.findLast((call) => call.operation === 'moments.note')?.input).toStrictEqual(
    { momentID: 'moment-1', version: 5, text: 'Pack the red notebook.' },
  );
});

test('it closes the note form if the moment disappears', async () => {
  const ctx = setupTest();
  const rendered = ctx.open();

  const add = await rendered.findByRole('button', { name: 'Add a note' });

  await ctx.user.click(add);

  const box = await rendered.findByRole('textbox');

  await ctx.user.type(box, 'Pack the red notebook.');

  ctx.stub.updateResult('moments.note', { kind: 'unreachable', operation: 'moments.note' });

  ctx.stub.updateResult('moments.read', {
    kind: 'refused',
    actionID: 'ask-1',
    refusal: { kind: 'not-found' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the note' }));
  await rendered.findByRole('alert');

  expect(rendered.queryByDisplayValue('Pack the red notebook.')).toBeNull();
});
