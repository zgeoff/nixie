import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { CallSettingsPage } from './call-settings-page.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead(),
    'calls.change': buildMockCallsRead().settings,
    'calls.connect': null,
    'calls.disconnect': true,
  });

  return {
    stub,
    nixie: stub.nixie,
    user: userEvent.setup(),
    readInputs: (operation: string) =>
      stub.calls.filter((call) => call.operation === operation).map((call) => call.input),
  };
}

test('it shows the price and voice of the next call', async () => {
  const ctx = setupTest();
  const view = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const note = await view.findByText('Next call · wren · speaker-1 · $0.25 a minute');

  expect(note).toBeInTheDocument();
});

test('it turns do not disturb on', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const toggle = await rendered.findByRole('checkbox', { name: 'Do not disturb' });

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { doNotDisturb: true } }));

  await ctx.user.click(toggle);
  await rendered.findByRole('checkbox', { name: 'Do not disturb', checked: true });

  expect(ctx.readInputs('calls.change')).toStrictEqual([{ doNotDisturb: true }]);
});

test('it says that the cost is unknown with no price set', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { dollarsPerMinute: null } }));

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const note = await rendered.findByText('The cost of a call is unknown until you set one.');

  expect(note).toBeInTheDocument();
});

test('it says that your calls did not load, and loads them again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.read', { kind: 'invalid', issues: [] });

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  const text = rendered.getByRole('alert').textContent;

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  await ctx.user.click(again);
  await rendered.findByRole('checkbox', { name: 'Do not disturb' });

  expect(text).toStartWith('Your calls did not load.');
});

test('it keeps a setting that you have not saved when another device turns do not disturb on', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await rendered.findByRole('combobox', { name: 'Voice' });

  await ctx.user.selectOptions(voice, 'finch');

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { doNotDisturb: true } }));
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(ctx.readInputs('calls.read')).toHaveLength(2);
  });

  expect(rendered.getByRole('combobox', { name: 'Voice' })).toHaveValue('finch');
});

test('it saves only the setting that you changed', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await rendered.findByRole('combobox', { name: 'Voice' });

  await ctx.user.selectOptions(voice, 'finch');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.change')).toStrictEqual([{ voice: 'finch' }]);
  });
});

test('it shows the key field and says what goes to the speech service before you connect', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const key = await rendered.findByLabelText('Key');

  await ctx.user.type(key, 'spk-invented');

  const shown = {
    note: rendered.queryAllByText(
      'During a call, we send your voice, the agent’s persona and instructions, and tool results ' +
        'to Lark Voice, from Lark Labs, at https://speech.example. Each time the call connects or reconnects, we ' +
        'send recent chat. For an agent with memory, we also send Lark Labs the memory ' +
        'index: a short line for each of that agent’s memories and each system one (or the start of ' +
        'its text, if it has none), grouped by topic, with some left out when a topic is long or ' +
        'space runs short. For a short memory, that can be its whole text. When the assistant looks up a memory on the call, we send what it ' +
        'finds too.',
    ).length,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  };

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.connect')).toStrictEqual([{ key: 'spk-invented' }]);
  });

  expect(shown).toStrictEqual({ note: 1, buttons: ['Save the key'] });
});

test('it asks before it erases the key', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  const before = ctx.readInputs('calls.disconnect');

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.disconnect')).toStrictEqual([{}]);
  });

  expect(before).toStrictEqual([]);
});
