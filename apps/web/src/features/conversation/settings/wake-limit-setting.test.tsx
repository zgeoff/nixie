import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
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

  const saved = await rendered.findByText('Saved.');

  expect({
    saved: saved.textContent,
    warning: rendered.getByRole('alert').textContent,
    writes: ctx.writes,
  }).toStrictEqual({
    saved: 'Saved.',
    warning: "nixie can't read the number you set, so it uses 20 until you set it again.",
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
    name: 'Times in a row agents may wake each other',
  });

  await ctx.user.clear(input);
  await ctx.user.type(input, '1.5{Enter}');

  const invalid = rendered.getByRole('status').textContent;

  await ctx.user.clear(input);
  await ctx.user.type(input, '42{Enter}');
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
    name: 'Times in a row agents may wake each other',
  });

  await ctx.user.clear(input);
  await ctx.user.type(input, `${row.text}{Enter}`);
  await rendered.findByText('Saved.');

  expect(ctx.writes).toStrictEqual([row.times]);
});
