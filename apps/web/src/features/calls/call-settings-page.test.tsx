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

test('it explains what goes to the speech service and separates summaries before connecting', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.read', buildMockCallsRead({ isConnected: false }));

  const page = renderWithRouter(<CallSettingsPage />, { nixie: ctx.nixie });

  const note = await page.findByText(/During a call you send/u);

  expect(note).toHaveTextContent('Lark Voice from Lark Labs at https://speech.example');
  expect(note).toHaveTextContent('A short memory may appear in full.');
  expect(page.getByText(/Call summaries use your conversation model/u)).toBeVisible();
  expect(page.getByLabelText('Model')).toBeVisible();
  expect(page.queryByLabelText('Key')).toBeNull();
});
