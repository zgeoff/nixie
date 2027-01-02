import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { reconnectBrowser } from '../../system/test-utils/reconnect-browser.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { CallSettingsPage } from './call-settings-page.tsx';
import { IncomingCalls, IncomingCallsShortcut } from './incoming-calls.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

function setupTest() {
  const stub = buildStubNixie({
    'calls.read': buildMockCallsRead(),
    'calls.change': buildMockCallsRead().settings,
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

  await page.findByRole('combobox', { name: 'Voice' });
});

test('it shows the saved voice and price in the fields without another summary', async () => {
  const ctx = setupTest();
  const page = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const voice = await page.findByRole('combobox', { name: 'Voice' });

  expect(voice).toHaveDisplayValue('wren');
  expect(page.getByRole('spinbutton', { name: 'Dollars a minute' })).toHaveValue(0.25);
  expect(page.queryByText('Next call')).toBeNull();
});

test('it turns do not disturb on', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const toggle = await rendered.findByRole('switch', { name: 'Do not disturb' });

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { doNotDisturb: true } }));

  expect(toggle).toHaveAccessibleDescription(
    'Silences calls on every device. The rest of nixie keeps running.',
  );

  toggle.focus();

  await ctx.user.keyboard(' ');
  await rendered.findByRole('switch', { name: 'Do not disturb', checked: true });

  expect(ctx.readInputs('calls.change')).toStrictEqual([{ doNotDisturb: true }]);
});

test('it says that the cost is unknown with no price set', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ settings: { dollarsPerMinute: null } }));

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const price = await rendered.findByRole('spinbutton', { name: 'Dollars a minute' });

  expect(price).toHaveAccessibleDescription('Blank leaves the cost of a call unknown in Spending.');
});

test('it says that your calls did not load, and loads them again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.read', { kind: 'invalid', issues: [] });

  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const again = await rendered.findByRole('button', { name: 'Try again' });

  const text = rendered.getByRole('alert').textContent;

  ctx.stub.updateValue('calls.read', buildMockCallsRead());

  await ctx.user.click(again);
  await rendered.findByRole('switch', { name: 'Do not disturb' });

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

test('it says what to do before you can call, and keeps the settings open', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const page = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const note = await page.findByText('Choose an account and allow live speech for it.');

  expect(note).toBeVisible();
  expect(page.getByLabelText('Model')).toBeVisible();
  expect(page.queryByRole('switch')).toBeNull();
  expect(page.queryByLabelText('Key')).toBeNull();
});

test('it shows the live speech use of the picked account, and the summary use of the conversation', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue(
    'calls.read',
    buildMockCallsRead({ settings: { connectionID: 'account-orchard' } }),
  );

  const page = renderWithRouter(<CallSettingsPage />, {
    nixie: ctx.nixie,
    modules: [
      {
        name: 'models',
        AccountPicker: (props) => (
          <button
            onClick={() => {
              props.onPick('account-pond', 'pond', null);
            }}
            type="button"
          >
            Pick the pond
          </button>
        ),
        AccountControls: (props) => <p>{`${props.purpose} ${JSON.stringify(props.account)}`}</p>,
      },
    ],
  });

  const pick = await page.findByRole('button', { name: 'Pick the pond' });

  const before = page.getByText(/^live-speech/u).textContent;

  await ctx.user.click(pick);

  expect({
    before,
    after: page.getByText(/^live-speech/u).textContent,
    summary: page.getByText(/^call-summary/u).textContent,
    changes: ctx.readInputs('calls.change'),
  }).toStrictEqual({
    before: 'live-speech {"connectionID":"account-orchard"}',
    after: 'live-speech {"connectionID":"account-pond"}',
    summary: 'call-summary "conversation"',
    changes: [],
  });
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

test('it saves zero as the price of a call that costs nothing', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const price = await rendered.findByRole('spinbutton', { name: 'Dollars a minute' });

  await ctx.user.clear(price);
  await ctx.user.type(price, '0');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.readInputs('calls.change')).toStrictEqual([{ dollarsPerMinute: 0 }]);
  });
});

test('it refuses a price below zero and explains how to leave the cost unknown', async () => {
  const ctx = setupTest();
  const rendered = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const price = await rendered.findByRole('spinbutton', { name: 'Dollars a minute' });

  await ctx.user.clear(price);
  await ctx.user.type(price, '-1');

  expect(price).toHaveAccessibleDescription(/Enter a price of 0 or more, or leave it blank\./u);
  expect(rendered.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('it links to call setup only in General when there is no voice service', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const page = renderWithRouter(
    <>
      <IncomingCalls />
      <IncomingCallsShortcut />
    </>,
    { nixie: ctx.nixie },
  );

  const link = await page.findByRole('link', { name: 'Call settings' });

  expect(link).toHaveAttribute('href', '/call-settings');
  expect(page.getByText('No voice service connected.')).toBeVisible();
  expect(page.queryByRole('switch')).toBeNull();
});

test('it waits for a voice service before showing Do not disturb in session controls', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('calls.read');
  const page = renderWithRouter(<IncomingCallsShortcut />, { nixie: ctx.nixie });

  try {
    await waitFor(() => {
      expect(ctx.readInputs('calls.read')).toHaveLength(1);
    });

    expect(page.queryByRole('link')).toBeNull();
    expect(page.queryByRole('switch')).toBeNull();
  } finally {
    gate.resolve();
  }

  await page.findByRole('switch', { name: 'Do not disturb', checked: false });
});

test('it keeps the Do not disturb switch of the session controls when reading it again fails', async () => {
  const ctx = setupTest();
  const page = renderWithRouter(<IncomingCallsShortcut />, { nixie: ctx.nixie });

  await page.findByRole('switch', { name: 'Do not disturb' });

  ctx.stub.updateResult('calls.read', { kind: 'unreachable', operation: 'calls.read' });

  reconnectBrowser();

  await page.findByText(/^The calls setting did not load\./u);

  expect(page.getByRole('switch', { name: 'Do not disturb' })).toBeVisible();
});
