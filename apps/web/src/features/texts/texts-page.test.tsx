import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { buildMockListedText } from './test-utils/build-mock-listed-text.ts';
import { textsModule } from './texts-module.ts';
import { TextsPage } from './texts-page.tsx';

function setupTest() {
  const stub = buildStubNixie({
    'texts.list': { number: null, texts: [], next: null },
    'texts.connect': { number: '+15550100002' },
    'texts.disconnect': null,
    'texts.forget': { kind: 'forgotten' },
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

test('it lists the texts that arrived, each with its sender and its words', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.list', {
    number: '+15550100002',
    texts: [
      buildMockListedText({ textID: 'text-2', from: 'SEEDSHOP', body: 'Your code is 481516' }),
      buildMockListedText({ textID: 'text-1', from: null, body: null }),
    ],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByText("The assistant's number is +15550100002.");

  const rows = rendered.getAllByRole('listitem').map((row) => ({
    name: row.getAttribute('aria-label'),
    text: row.textContent,
  }));

  expect(rows).toStrictEqual([
    { name: 'Text from SEEDSHOP', text: expect.toInclude('Your code is 481516') },
    {
      name: "Text from A sender nixie can't read",
      text: expect.toInclude("The record of this text is damaged, so nixie can't show its words."),
    },
  ]);
});

test('it says that the texts did not load, and loads them on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('texts.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.renderPage();

  const again = await rendered.findByRole('button', { name: 'Load them again' });

  // the form would offer to connect a number while one may be connected
  expect(rendered.queryByRole('form')).toBeNull();

  ctx.updateValue('texts.list', { number: null, texts: [], next: null });

  await ctx.user.click(again);

  await expect(rendered.findByText('No texts yet.')).resolves.toBeInTheDocument();
});

test('it connects a number with the words you pasted trimmed, then shows the number', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const found = await rendered.findByRole('form', { name: 'Connect a phone number' });

  const form = within(found);
  const connect = form.getByRole('button', { name: 'Connect' });

  await ctx.user.type(form.getByLabelText('Phone number'), ' +15550100002 ');
  await ctx.user.type(form.getByLabelText('Account SID'), 'AC01 ');
  await ctx.user.type(form.getByLabelText('API key SID'), 'SK01');

  expect(connect).toBeDisabled();

  await ctx.user.type(form.getByLabelText('API key secret'), 'an-invented-secret ');

  ctx.updateValue('texts.list', { number: '+15550100002', texts: [], next: null });

  await ctx.user.click(connect);

  await expect(
    rendered.findByText("The assistant's number is +15550100002."),
  ).resolves.toBeInTheDocument();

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

  const found = await rendered.findByRole('form', { name: 'Connect a phone number' });

  const form = within(found);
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

  const secret = await rendered.findByLabelText('API key secret');

  expect(secret).toHaveAttribute('type', 'password');
});

test('it replaces the key of the connected number, which it does not ask for again', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.list', { number: '+15550100002', texts: [], next: null });

  const rendered = ctx.renderPage();

  const replace = await rendered.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);

  const form = within(rendered.getByRole('form', { name: 'Replace the key' }));

  expect(form.queryByLabelText('Phone number')).toBeNull();

  await ctx.user.type(form.getByLabelText('Account SID'), 'AC01');
  await ctx.user.type(form.getByLabelText('API key SID'), 'SK02');
  await ctx.user.type(form.getByLabelText('API key secret'), 'another-invented-secret');
  await ctx.user.click(form.getByRole('button', { name: 'Save the key' }));
  await rendered.findByRole('button', { name: 'Replace the key' });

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

test('it disconnects the number on a second press, and keeps the texts', async () => {
  const ctx = setupTest();
  const texts = [buildMockListedText()];

  ctx.updateValue('texts.list', { number: '+15550100002', texts, next: null });

  const rendered = ctx.renderPage();

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  expect(ctx.readChanges()).toStrictEqual([]);

  ctx.updateValue('texts.list', { number: null, texts, next: null });

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));
  await rendered.findByRole('form', { name: 'Connect a phone number' });

  expect({ changes: ctx.readChanges(), rows: rendered.getAllByRole('listitem') }).toStrictEqual({
    changes: [['texts.disconnect', {}]],
    rows: [expect.anything()],
  });
});

test('it keeps the number when you press Keep', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.list', { number: '+15550100002', texts: [], next: null });

  const rendered = ctx.renderPage();

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));

  expect({
    changes: ctx.readChanges(),
    group: rendered.queryByRole('group', { name: 'Disconnect the number' }),
  }).toStrictEqual({ changes: [], group: null });
});

test("it forgets a text with the feature's own forget, on a second press", async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.list', {
    number: '+15550100002',
    texts: [buildMockListedText()],
    next: null,
  });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const sure = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(sure).toBeEnabled();
  });

  ctx.updateValue('texts.list', { number: '+15550100002', texts: [], next: null });

  await ctx.user.click(sure);
  await rendered.findByText('No texts yet.');

  expect(ctx.readChanges()).toStrictEqual([['texts.forget', { textID: 'text-1' }]]);
});

test('it shows the older texts on a press', async () => {
  const ctx = setupTest();

  ctx.updateValue('texts.list', {
    number: '+15550100002',
    texts: [buildMockListedText({ textID: 'text-2', from: '+15550100002' })],
    next: 'text-2',
  });

  const rendered = ctx.renderPage();

  const older = await rendered.findByRole('button', { name: 'Show older texts' });

  ctx.updateValue('texts.list', {
    number: '+15550100002',
    texts: [buildMockListedText({ textID: 'text-1', from: '+15550100001' })],
    next: null,
  });

  await ctx.user.click(older);
  await rendered.findByRole('listitem', { name: 'Text from +15550100001' });

  expect({
    rows: rendered.getAllByRole('listitem').map((row) => row.getAttribute('aria-label')),
    last: ctx.calls.at(-1)?.input,
  }).toStrictEqual({
    rows: ['Text from +15550100002', 'Text from +15550100001'],
    last: { limit: 50, before: 'text-2' },
  });
});
