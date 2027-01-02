import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectedNumber } from './connected-number.tsx';
import { textsModule } from './texts-module.ts';
import { TextsPage } from './texts-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'texts.read-number': null,
    'texts.connect': { number: '+15550100002' },
    'texts.disconnect': null,
  });

  return {
    ...stub,
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
    renderPage: () => render(<TextsPage />, { nixie: stub.nixie, modules: [textsModule] }),
  };
}

test('it waits for a saved number before offering to connect another one', async () => {
  const ctx = setupTest();
  const gate = ctx.hold('texts.read-number');
  const page = ctx.renderPage();

  try {
    await page.findByText('Loading the number…');

    expect(page.queryByRole('button')).toBeNull();
  } finally {
    gate.resolve();
  }

  await page.findByRole('button', { name: 'Connect a number' });
});

test('it says that the number did not load, and loads it on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('texts.read-number', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.renderPage();

  const again = await rendered.findByRole('button', { name: 'Try again' });

  // the page would offer to connect a number while one may be connected
  expect(rendered.queryByRole('button', { name: 'Connect a number' })).toBeNull();

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  await ctx.user.click(again);

  await expect(rendered.findByText('+15550100002')).resolves.toBeInTheDocument();
});

test('it connects a number with the words you pasted trimmed, then shows the number', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const open = await rendered.findByRole('button', { name: 'Connect a number' });

  await ctx.user.click(open);

  const form = within(rendered.getByRole('form', { name: 'Connect a phone number' }));

  expect(form.getByLabelText('Phone number')).toHaveFocus();

  const connect = form.getByRole('button', { name: 'Connect' });

  await ctx.user.type(form.getByLabelText('Phone number'), ' +15550100002 ');
  await ctx.user.type(form.getByLabelText('Account SID'), 'AC01 ');
  await ctx.user.type(form.getByLabelText('API key SID'), 'SK01');

  expect(connect).toBeDisabled();

  await ctx.user.type(form.getByLabelText('API key secret'), 'an-invented-secret ');

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  await ctx.user.click(connect);

  await expect(rendered.findByText('+15550100002')).resolves.toBeInTheDocument();

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readChanges()).toStrictEqual([
    [
      'texts.connect',
      {
        number: '+15550100002',
        accountID: 'AC01',
        keyID: 'SK01',
        keySecret: 'an-invented-secret',
      },
    ],
  ]);
});

test('it says why nixie did not connect a number, and keeps what you wrote', async () => {
  const ctx = setupTest();

  ctx.updateResult('texts.connect', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'other-number', number: '+15550100003' },
    sentence: '+15550100003 is connected. Disconnect it first, then connect another number.',
  });

  const rendered = ctx.renderPage();

  const open = await rendered.findByRole('button', { name: 'Connect a number' });

  await ctx.user.click(open);

  const form = within(rendered.getByRole('form', { name: 'Connect a phone number' }));
  const number = form.getByLabelText('Phone number');

  await ctx.user.type(number, '+15550100002');
  await ctx.user.type(form.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(form.getByLabelText('API key SID'), 'SK01');
  await ctx.user.type(form.getByLabelText('API key secret'), 'an-invented-secret');
  await ctx.user.click(form.getByRole('button', { name: 'Connect' }));

  await expect(form.findByRole('alert')).resolves.toHaveTextContent(
    'The number did not connect. +15550100003 is connected. Disconnect it first, then connect another number.',
  );

  expect(number).toHaveValue('+15550100002');
});

test('it hides the secret that you type', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const open = await rendered.findByRole('button', { name: 'Connect a number' });

  await ctx.user.click(open);

  expect(rendered.getByLabelText('API key secret')).toHaveAttribute('type', 'password');
});

test('it replaces the key of the connected number, which it does not ask for again', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  const rendered = ctx.renderPage();

  const replace = await rendered.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);

  const form = within(rendered.getByRole('form', { name: 'Replace the key' }));

  expect(form.queryByLabelText('Phone number')).toBeNull();

  await ctx.user.type(form.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(form.getByLabelText('API key SID'), 'SK02');
  await ctx.user.type(form.getByLabelText('API key secret'), 'another-invented-secret');
  await ctx.user.click(form.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readChanges()).toStrictEqual([
    [
      'texts.connect',
      {
        number: '+15550100002',
        accountID: 'AC01',
        keyID: 'SK02',
        keySecret: 'another-invented-secret',
      },
    ],
  ]);
});

test('it disconnects the number on a second press', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  const rendered = ctx.renderPage();

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  expect(ctx.readChanges()).toStrictEqual([]);

  ctx.updateValue('texts.read-number', null);

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));
  await rendered.findByText('No number is connected.');

  expect(ctx.readChanges()).toStrictEqual([['texts.disconnect', {}]]);
});

test('it keeps the number when you press Keep', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  const rendered = ctx.renderPage();

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));

  expect({
    changes: ctx.readChanges(),
    group: rendered.queryByRole('dialog'),
  }).toStrictEqual({ changes: [], group: null });
});

test('it keeps the number in view and cancels a replacement with Escape', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.read-number', { number: '+15550100002' });

  const rendered = ctx.renderPage();

  const replace = await rendered.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);

  expect(rendered.getByText(/\+15550100002/u)).toBeVisible();

  await ctx.user.type(rendered.getByLabelText('API key secret'), 'maple-leaf{Escape}');

  expect(rendered.getByRole('button', { name: 'Replace the key' })).toHaveFocus();
  expect(rendered.queryByLabelText('API key secret')).toBeNull();
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it keeps a new secret typed while connecting the first number', async () => {
  const ctx = setupTest();
  const gate = ctx.hold('texts.connect');
  const rendered = ctx.renderPage();

  const open = await rendered.findByRole('button', { name: 'Connect a number' });

  await ctx.user.click(open);
  await ctx.user.type(rendered.getByLabelText('Phone number'), '+15550100002');
  await ctx.user.type(rendered.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(rendered.getByLabelText('API key SID'), 'SK01');
  await ctx.user.type(rendered.getByLabelText('API key secret'), 'river-birch{Enter}');
  await rendered.findByRole('button', { name: 'Connecting…' });
  await ctx.user.type(rendered.getByLabelText('API key secret'), '-edited');

  ctx.updateValue('texts.read-number', { number: '+15550100002' });
  gate.resolve();

  await rendered.findByText('+15550100002');

  expect(rendered.getByLabelText('API key secret')).toHaveValue('river-birch-edited');
});

test('it dismisses disconnect even when the same number comes back', async () => {
  const ctx = setupTest();
  const page = render(<ConnectedNumber number="+15550100009" />, { nixie: ctx.nixie });

  await ctx.user.click(page.getByRole('button', { name: 'Disconnect' }));

  expect(page.getByRole('dialog', { name: 'Disconnect +15550100009?' })).toBeVisible();

  page.rerender(<ConnectedNumber number={null} />);
  page.rerender(<ConnectedNumber number="+15550100009" />);

  expect(page.queryByRole('button', { name: 'Disconnect it' })).toBeNull();
});
