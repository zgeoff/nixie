import { expect, mock, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createPasskeyDesk } from '../../system/passkeys/create-passkey-desk.ts';
import type { PasskeyAnswer } from '../../system/passkeys/create-passkey-desk.ts';
import { PasskeyGate } from '../../system/passkeys/passkey-gate.tsx';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { writePasskeyAdd } from './write-passkey-add.ts';

function setupTest() {
  const stub = buildStubNixie({});
  const desk = createPasskeyDesk();

  const tap = mock(() =>
    Promise.resolve<PromptEnd>({
      kind: 'answered',
      credentialID: 'passkey-old',
      derived: null,
      response: { id: 'passkey-old' },
    }),
  );

  const makePasskey = mock(() =>
    Promise.resolve<PromptEnd>({
      kind: 'answered',
      credentialID: 'passkey-new',
      derived: null,
      response: { id: 'passkey-new' },
    }),
  );

  const nixie = {
    ...stub.nixie,
    passkeys: { prompts: { tap, makePasskey }, request: desk.request },
  };

  const answers: PasskeyAnswer[] = [];

  return {
    stub,
    tap,
    makePasskey,
    answers,
    user: userEvent.setup(),
    show: async () => {
      const rendered = render(<PasskeyGate desk={desk} isNewlySignedIn={false} />, { nixie });

      await act(async () => {
        const asked = desk.request({
          code: null,
          label: null,
          addWithPasskey: (label, waitForPress) => writePasskeyAdd(nixie, label, waitForPress),
        });

        const keepAnswer = async (): Promise<void> => {
          const answer = await asked;

          answers.push(answer);
        };

        void keepAnswer();

        await Promise.resolve();
      });

      return rendered;
    },
  };
}

test('it adds a passkey with a tap of one you have when you type no code', async () => {
  const ctx = setupTest();

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);

  await waitFor(() => {
    expect(ctx.answers).toStrictEqual(['added']);
  });

  expect({ askedTaps: ctx.stub.askedTaps, ...ctx.stub.passkeyAdds }).toStrictEqual({
    askedTaps: [{ kind: 'add-passkey' }],
    begun: [{ by: { kind: 'tap', evidence: { id: 'passkey-old' } }, endsOthers: false }],
    finished: [
      { clientActionID: expect.any(String), response: { id: 'passkey-new' }, label: null },
    ],
  });
});

test('it opens the sheet again on another press when the browser wants one', async () => {
  const ctx = setupTest();

  ctx.makePasskey.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);

  const press = await rendered.findByRole('button', { name: 'Use your passkey' });

  await ctx.user.click(press);

  await waitFor(() => {
    expect(ctx.answers).toStrictEqual(['added']);
  });
});

test('it adds nothing when you close the sheet of the passkey you have, and takes another press', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'cancelled' });

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('You closed the passkey sheet, so nothing changed.');
  expect(ctx.stub.passkeyAdds.begun).toStrictEqual([]);
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();
});

test.each([{ why: 'other-address' as const }, { why: 'too-many' as const }])(
  'it asks before it removes the others when nixie refuses with $why',
  async (row) => {
    const ctx = setupTest();

    ctx.stub.updateBegunPasskey({ kind: 'refused', why: row.why });

    const rendered = await ctx.show();

    await ctx.user.type(rendered.getByRole('textbox', { name: 'Name (optional)' }), 'Phone');
    await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));
    await rendered.findByRole('button', { name: 'Remove them and add this one' });

    expect(rendered.getByRole('textbox', { name: 'Name (optional)' })).toHaveValue('Phone');
    expect(ctx.makePasskey).not.toHaveBeenCalled();

    expect(ctx.stub.passkeyAdds).toStrictEqual({
      begun: [
        { by: { kind: 'tap', evidence: { id: 'passkey-old' } }, endsOthers: false },
        { by: { kind: 'sign-in-code' }, endsOthers: false },
      ],
      finished: [],
    });
  },
);

test('it goes on with the code of the sign-in when no passkey you have works at this address', async () => {
  const ctx = setupTest();

  ctx.stub.updateAskedTap({ kind: 'no-passkey' });

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);

  await waitFor(() => {
    expect(ctx.stub.passkeyAdds.begun).toHaveLength(1);
  });

  expect(ctx.tap).not.toHaveBeenCalled();

  expect(ctx.stub.passkeyAdds).toStrictEqual({
    begun: [{ by: { kind: 'sign-in-code' }, endsOthers: false }],
    finished: [],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Not now' }));

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it cancels an extra press without reopening the sheet or registering a passkey', async () => {
  const ctx = setupTest();

  ctx.makePasskey.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);
  await rendered.findByRole('button', { name: 'Use your passkey' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));
  await rendered.findByText('No passkey was added.');

  expect(ctx.makePasskey).toHaveBeenCalledOnce();
  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([]);
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();
});

test('it stops before registration when you cancel the extra press to approve with an existing passkey', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = await ctx.show();
  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await ctx.user.click(add);

  const press = await rendered.findByRole('button', { name: 'Use your passkey' });

  expect(press).toHaveFocus();

  await ctx.user.keyboard('{Escape}');
  await rendered.findByText('No passkey was added.');

  expect(ctx.tap).toHaveBeenCalledOnce();
  expect(ctx.makePasskey).not.toHaveBeenCalled();
  expect(ctx.stub.passkeyAdds).toStrictEqual({ begun: [], finished: [] });
});
