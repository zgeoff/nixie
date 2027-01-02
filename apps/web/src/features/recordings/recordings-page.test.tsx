import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { RecordingsPage } from './recordings-page.tsx';
import type { RecordingsRead } from './types.ts';

function setupTest(read: Partial<RecordingsRead> = {}) {
  const recordings: RecordingsRead = {
    connectionID: null,
    isConnected: false,
    provider: 'orchard',
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    ...read,
  };

  const stub = buildStubNixie({
    'recordings.read': recordings,
    'recordings.change': null,
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return {
    refresh: () => client.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
    recordings,
    stub,
    user: userEvent.setup(),
    page: renderWithRouter(
      <QueryClientProvider client={client}>
        <RecordingsPage />
      </QueryClientProvider>,
      {
        nixie: stub.nixie,
        modules: [
          {
            name: 'models',
            settings: { label: 'Model providers', to: '/model-providers' },
            AccountControls: (props) => (
              <p>{`${props.purpose} ${JSON.stringify(props.account)}`}</p>
            ),
          },
        ],
      },
    ),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it says what to do before the assistant can listen, and what works without it', async () => {
  const ctx = setupTest();

  const note = await ctx.page.findByText(/You can still attach recordings/u);

  expect(note).toHaveTextContent(
    'Choose an account and allow recordings for it. You can still attach recordings and use voice typing.',
  );
});

test('it shows the recordings use of the saved account', async () => {
  const ctx = setupTest({ connectionID: 'account-willow', isConnected: true });

  const use = await ctx.page.findByText(/^recordings \{/u);

  expect(use).toHaveTextContent('recordings {"connectionID":"account-willow"}');
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it links to the page that connects accounts', async () => {
  const ctx = setupTest();

  const link = await ctx.page.findByRole('link', { name: 'Model providers' });

  expect(link).toHaveAttribute('href', '/model-providers');
});

test('it tells you to renew a refused credential before using the listener again', async () => {
  const ctx = setupTest({
    connectionID: 'pond',
    unavailable: { kind: 'refused', message: 'Check the key for this account.' },
  });

  const problem = await ctx.page.findByText(/You can still attach recordings/u);

  expect(problem).toHaveTextContent('Check the key for this account.');
});

test('it omits the old prices when you choose another listener model', async () => {
  const ctx = setupTest({ connectionID: 'willows', isConnected: true });

  const model = await ctx.page.findByLabelText('Model');

  await ctx.user.clear(model);
  await ctx.user.type(model, 'ear-3');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-3', dollarsPerSecond: null, dollarsPerQuestion: null },
    },
  ]);
});

test('it saves another model with its prices', async () => {
  const ctx = setupTest({ isConnected: true });

  const model = await ctx.page.findByLabelText('Model');

  const second = ctx.page.getByLabelText('Dollars per second');
  const question = ctx.page.getByLabelText('Dollars per question');
  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(model);
  await ctx.user.type(model, 'ear-3');
  await ctx.user.clear(second);
  await ctx.user.type(second, '0.00005');
  await ctx.user.clear(question);
  await ctx.user.type(question, '$0.02');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-3', dollarsPerSecond: 0.00005, dollarsPerQuestion: 0.02 },
    },
  ]);
});

test('it sends nothing for a price it cannot read, and says so', async () => {
  const ctx = setupTest({ isConnected: true });

  const question = await ctx.page.findByLabelText('Dollars per question');

  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(question);
  await ctx.user.type(question, 'free');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, presses: ctx.readPresses() }).toStrictEqual({
    alert: 'Enter a price in dollars, such as 0 or 0.009.',
    presses: [],
  });
});

test('it saves zero as the price of a question that costs nothing', async () => {
  const ctx = setupTest({ isConnected: true });

  const question = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.clear(question);
  await ctx.user.type(question, '0');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'recordings.change', input: { dollarsPerQuestion: 0 } },
  ]);
});

test('it brings the saved prices back when you return to the saved model', async () => {
  const ctx = setupTest({ isConnected: true });

  const model = await ctx.page.findByLabelText('Model');

  const question = ctx.page.getByLabelText('Dollars per question');

  await ctx.user.type(model, 'x');

  expect(question).toHaveValue('');

  await ctx.user.type(model, '{Backspace}');

  expect(question).toHaveValue('0.009');
  expect(ctx.page.queryByRole('button', { name: 'Cancel' })).toBeNull();
});

test('it loads again after a read that failed', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.read');

  await ctx.page.findByText('Loading the recording settings…');

  expect(ctx.page.queryByLabelText('Key')).toBeNull();

  gate.reject(new ORPCError('FORBIDDEN'));

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  ctx.stub.release('recordings.read');

  await ctx.user.click(again);

  const heading = await ctx.page.findByText(/You can still attach recordings/u);

  expect(heading).toBeInTheDocument();
});

test('it keeps the next model you type while saving the previous change', async () => {
  const ctx = setupTest({ isConnected: true });
  const gate = ctx.stub.hold('recordings.change');

  const field = await ctx.page.findByLabelText('Model');

  await ctx.user.type(field, '-new{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(field, '-draft');

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, model: 'ear-2-new' });
  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Save' });

  expect(ctx.page.getByLabelText('Model')).toHaveValue('ear-2-new-draft');

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-2-new', dollarsPerSecond: null, dollarsPerQuestion: null },
    },
  ]);
});

test('it leaves a remote price change alone after you undo your edit', async () => {
  const ctx = setupTest();

  const price = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.type(price, '2{Backspace}');

  ctx.stub.updateValue('recordings.read', {
    ...ctx.recordings,
    dollarsPerQuestion: 0.023,
    isConnected: true,
  });

  await ctx.refresh();

  await waitFor(() => {
    expect(ctx.page.queryByText(/You can still attach recordings/u)).toBeNull();
  });

  await ctx.user.type(ctx.page.getByLabelText('Model'), '-new{Enter}');

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-2-new', dollarsPerSecond: null, dollarsPerQuestion: null },
    },
  ]);
});

test('it shows the saved model when reloading after a save fails', async () => {
  const ctx = setupTest();

  const field = await ctx.page.findByLabelText('Model');

  const gate = ctx.stub.hold('recordings.read');

  await ctx.user.type(field, '-new{Enter}');

  gate.reject(new ORPCError('FORBIDDEN'));

  await ctx.page.findByRole('alert');
  await ctx.page.findByRole('button', { name: 'Save' });

  expect(field).toHaveValue('ear-2-new');
});

test('it keeps a return to the prior model typed during a save', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.change');

  const field = await ctx.page.findByLabelText('Model');

  await ctx.user.type(field, 'x{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(field, '{Backspace}');

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, model: 'ear-2x' });
  gate.resolve();

  const save = await ctx.page.findByRole('button', { name: 'Save' });

  expect(field).toHaveValue('ear-2');
  expect(save).toBeEnabled();
});

test('it lets an equivalent price follow the new saved price after leaving the field', async () => {
  const ctx = setupTest();

  const price = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.type(price, '0');
  await ctx.user.tab();

  ctx.stub.updateValue('recordings.read', {
    ...ctx.recordings,
    dollarsPerQuestion: 0.023,
    isConnected: true,
  });

  await ctx.refresh();

  await waitFor(() => {
    expect(ctx.page.queryByText(/You can still attach recordings/u)).toBeNull();
  });

  expect(price).toHaveValue('0.023');
});

test('it restores the suggested price when you clear the per-question price alone', async () => {
  const ctx = setupTest({ connectionID: 'cove', dollarsPerQuestion: 0.04, dollarsPerSecond: 0 });

  const question = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.clear(question);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { dollarsPerQuestion: null },
    },
  ]);
});
