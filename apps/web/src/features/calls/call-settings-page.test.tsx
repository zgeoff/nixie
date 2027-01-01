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

test('it waits for the service before offering to set up or change a call', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('calls.read');
  const page = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  try {
    await page.findByText('Loading your calls…');

    expect(page.queryByRole('form')).toBeNull();
  } finally {
    gate.resolve();
  }

  await page.findByRole('heading', { name: 'Next call' });
});

test('it shows the price and voice of the next call', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  await rendered.findByRole('heading', { name: 'Next call' });

  const note = rendered.getByText('wren on speaker-1 at $0.25 a minute');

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

  const price = await rendered.findByRole('spinbutton', { name: 'Dollars a minute' });

  expect(price).toHaveAccessibleDescription(
    'Without a price, you’ll see an unknown cost in Spending.',
  );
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
    note: rendered.getByRole('region', { name: 'Speech service' }).textContent,
    buttons: rendered.getAllByRole('button').map((button) => button.textContent),
  };

  await ctx.user.click(rendered.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.connect')).toStrictEqual([{ key: 'spk-invented' }]);
  });

  expect(shown).toStrictEqual({
    note: expect.stringContaining(
      'During a call, we send your voice, the agent’s persona and instructions, and tool results ' +
        'to Lark Voice, from Lark Labs, at https://speech.example.' +
        'Each time the call connects or reconnects, we send recent chat. If the agent uses memory, ' +
        'we also send Lark Labs the memory index.' +
        'We group memories by topic and send a short line for each of the agent’s memories and each ' +
        'system memory. If a memory has no short line, we send the start of its text. For a short ' +
        'memory, that can be the whole text. We leave some lines out when a topic is long or space ' +
        'runs short. When the assistant looks up a memory on the call, we send what it finds too.',
    ),
    buttons: ['Save the key'],
  });
});

test('it asks before it erases the key', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const details = await rendered.findByText('Key and privacy');

  await ctx.user.click(details);

  const disconnect = rendered.getByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  const before = ctx.readInputs('calls.disconnect');

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.disconnect')).toStrictEqual([{}]);
  });

  expect(before).toStrictEqual([]);
});

test('it shows the saved voice as unavailable when the service no longer offers it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ voices: ['finch'] }));

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await rendered.findByRole('combobox', { name: 'Voice' });

  expect(voice).toHaveDisplayValue('wren (unavailable)');
});

test('it clears the price while editing a new model and restores it on returning to the saved model', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const model = await rendered.findByRole('textbox', { name: 'Model' });

  const price = rendered.getByRole('spinbutton', { name: 'Dollars a minute' });

  await ctx.user.type(model, 'a');

  expect(price).toHaveValue(null);

  await ctx.user.keyboard('{Backspace}');

  expect(price).toHaveValue(0.25);
});

test('it saves a price you re-enter for another model even when both models cost the same', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const model = await rendered.findByRole('textbox', { name: 'Model' });

  const price = rendered.getByRole('spinbutton', { name: 'Dollars a minute' });

  await ctx.user.type(model, 'a');
  await ctx.user.clear(price);
  await ctx.user.type(price, '0.25');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.change')).toStrictEqual([
      { model: 'speaker-1a', dollarsPerMinute: 0.25 },
    ]);
  });
});

test('it leaves the speech service connected when you cancel with Escape', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const details = await rendered.findByText('Key and privacy');

  await ctx.user.click(details);
  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Disconnect' })).toBeEnabled();
  expect(ctx.readInputs('calls.disconnect')).toStrictEqual([]);
});

test('it refuses zero as a price and explains how to leave the cost unknown', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const price = await rendered.findByRole('spinbutton', { name: 'Dollars a minute' });

  await ctx.user.clear(price);
  await ctx.user.type(price, '0');

  expect(price).toHaveAccessibleDescription(/Enter a price above zero or leave it blank\./u);
  expect(rendered.getByRole('button', { name: 'Save' })).toBeDisabled();
});
