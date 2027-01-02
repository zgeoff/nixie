import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { render } from '../../../system/test-utils/render.tsx';
import { ThreadSettings } from './thread-settings.tsx';
import { WakeLimitSetting } from './wake-limit-setting.tsx';

function setupTest() {
  const writes: number[] = [];

  return {
    writes,
    writeLimit: (times: number) => {
      writes.push(times);

      return Promise.resolve();
    },
    nixie: buildStubNixie({}).nixie,
    user: userEvent.setup(),
  };
}

test('it lets the user save the displayed number again after damage', async () => {
  const ctx = setupTest();

  const rendered = render(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 20, isDamaged: true }}
      writeLimit={ctx.writeLimit}
    />,
    { nixie: ctx.nixie },
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  rendered.rerender(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 20, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
  );

  const saved = await rendered.findByText('Saved.');

  expect(saved).toBeInTheDocument();
  expect(rendered.queryByRole('alert')).toBeNull();

  rendered.rerender(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 20, isDamaged: true }}
      writeLimit={ctx.writeLimit}
    />,
  );

  expect({
    saved: rendered.queryByText('Saved.'),
    warning: rendered.getByText(/^nixie can’t read/u).closest('[role=alert]')?.textContent,
    writes: ctx.writes,
  }).toStrictEqual({
    saved: null,
    warning: expect.stringContaining(
      'nixie can’t read the number you set, so it uses 20 until you set it again.',
    ),
    writes: [20],
  });
});

test('it sends the new count only when the text is a valid count', async () => {
  const ctx = setupTest();

  const rendered = render(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 37, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
    { nixie: ctx.nixie },
  );

  const input = rendered.getByRole('textbox', {
    name: 'Wake limit',
  });

  await ctx.user.clear(input);
  await ctx.user.type(input, '1.5{Enter}');

  const invalid = rendered.getByRole('alert').textContent;

  await ctx.user.clear(input);
  await ctx.user.type(input, '42{Enter}');

  rendered.rerender(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 42, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
  );

  await rendered.findByText('Saved.');

  expect({ invalid, writes: ctx.writes }).toStrictEqual({
    invalid: 'Write a whole number, or 0 for no limit.',
    writes: [42],
  });
});

test.each([
  { name: 'no limit', text: '0', times: 0 },
  { name: 'a very high limit', text: '250000', times: 250_000 },
])('it saves $name', async (row) => {
  const ctx = setupTest();

  const rendered = render(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 37, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
    { nixie: ctx.nixie },
  );

  const input = rendered.getByRole('textbox', {
    name: 'Wake limit',
  });

  await ctx.user.clear(input);
  await ctx.user.type(input, `${row.text}{Enter}`);

  rendered.rerender(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: row.times, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
  );

  await rendered.findByText('Saved.');

  expect(ctx.writes).toStrictEqual([row.times]);
});

test('it keeps the current limit visible while you edit an unlimited setting', async () => {
  const ctx = setupTest();

  const rendered = render(
    <WakeLimitSetting
      isCatchingUp={false}
      limit={{ times: 0, isDamaged: false }}
      writeLimit={ctx.writeLimit}
    />,
    { nixie: ctx.nixie },
  );

  const input = rendered.getByRole('textbox');

  await ctx.user.clear(input);
  await ctx.user.type(input, '6');

  expect(rendered.getByText('without a limit')).toBeInTheDocument();
});

test('it directs you to Approvals while the current limit stays in effect', async () => {
  const stub = buildStubNixie({
    'conversation.read-wake-limit': { times: 8, isDamaged: false },
  });

  stub.updateResult('conversation.set-wake-limit', {
    kind: 'asked',
    actionID: 'action-limit',
    questionID: 'question-limit',
    shortID: 'q8',
  });

  const user = userEvent.setup();
  const rendered = renderWithRouter(<ThreadSettings />, { nixie: stub.nixie });

  const input = await rendered.findByRole('textbox');

  await user.clear(input);
  await user.type(input, '0{Enter}');

  const link = await rendered.findByRole('link', { name: 'Approvals' });

  expect(link).toHaveAttribute('href', '/approvals');
  expect(rendered.getByRole('status')).toHaveTextContent('Review this change in Approvals.');
  expect(rendered.getByText('up to 8 times in a row')).toBeInTheDocument();
  expect(rendered.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it keeps a refused change in the field for a keyboard retry', async () => {
  const stub = buildStubNixie({
    'conversation.read-wake-limit': { times: 3, isDamaged: false },
  });

  stub.updateResult('conversation.set-wake-limit', {
    kind: 'unreachable',
    operation: 'conversation.set-wake-limit',
  });

  const user = userEvent.setup();
  const rendered = render(<ThreadSettings />, { nixie: stub.nixie });

  const input = await rendered.findByRole('textbox');

  await user.clear(input);
  await user.type(input, '1{Enter}');
  await rendered.findByRole('alert');

  stub.updateValue('conversation.set-wake-limit', null);
  stub.updateValue('conversation.read-wake-limit', { times: 1, isDamaged: false });

  await user.keyboard('{Enter}');
  await rendered.findByText('Saved.');

  expect(rendered.getByText('once')).toBeInTheDocument();
  expect(rendered.queryByRole('alert')).toBeNull();

  expect(
    stub.calls
      .filter((call) => call.operation === 'conversation.set-wake-limit')
      .map((call) => call.input),
  ).toStrictEqual([{ times: 1 }, { times: 1 }]);
});

test('it lets you reload the saved number when a read fails after a save', async () => {
  const stub = buildStubNixie({
    'conversation.read-wake-limit': { times: 4, isDamaged: false },
    'conversation.set-wake-limit': null,
  });

  const user = userEvent.setup();
  const rendered = render(<ThreadSettings />, { nixie: stub.nixie });

  const input = await rendered.findByRole('textbox');

  await user.clear(input);

  stub.updateResult('conversation.read-wake-limit', {
    kind: 'unreachable',
    operation: 'conversation.read-wake-limit',
  });

  await user.type(input, '5{Enter}');

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  stub.updateValue('conversation.read-wake-limit', { times: 5, isDamaged: false });

  await user.click(retry);

  const current = await rendered.findByText('up to 5 times in a row');

  expect(current).toBeInTheDocument();
  expect(input).toHaveValue('5');
  expect(rendered.queryByRole('alert')).toBeNull();
});
