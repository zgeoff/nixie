import { expect, mock, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import type { PasskeyAnswer, TypedPasskey } from '../../system/passkeys/create-passkey-desk.ts';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { PasskeyAddForm } from './passkey-add-form.tsx';

function setupTest() {
  const stub = buildStubNixie({ 'devices.list-passkeys': [] });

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

  const request = mock<(typed?: TypedPasskey) => Promise<PasskeyAnswer>>(() =>
    Promise.resolve('added'),
  );

  const nixie = { ...stub.nixie, passkeys: { prompts: { tap, makePasskey }, request } };

  return { stub, tap, makePasskey, request, nixie, user: userEvent.setup() };
}

test('it adds a passkey with a code from the host, under the name you give it', async () => {
  const ctx = setupTest();
  const rendered = render(<PasskeyAddForm hasLivePasskey={false} />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name (optional)' }), ' Phone ');
  await ctx.user.type(rendered.getByLabelText('Code from nixie enrol-code'), ' FERNS-2345 ');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with the code' }));
  await rendered.findByText('The passkey was added.');

  expect(rendered.getByRole('status')).toHaveTextContent('The passkey was added.');

  expect(ctx.stub.passkeyAdds).toStrictEqual({
    begun: [{ by: { kind: 'host-code', code: 'FERNS-2345' }, endsOthers: false }],
    finished: [
      {
        clientActionID: expect.any(String),
        response: { id: 'passkey-new' },
        label: 'Phone',
      },
    ],
  });

  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Add a passkey' })).toHaveFocus();

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  expect(rendered.getByLabelText('Code from nixie enrol-code')).toHaveValue('');
});

test('it clears the code and name on cancellation without starting registration', async () => {
  const ctx = setupTest();
  const rendered = render(<PasskeyAddForm hasLivePasskey={false} />, { nixie: ctx.nixie });
  const add = rendered.getByRole('button', { name: 'Add a passkey' });

  await ctx.user.click(add);
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name (optional)' }), 'Studio');
  await ctx.user.type(rendered.getByLabelText('Code from nixie enrol-code'), 'SAMPLE-CODE');
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(add).toHaveFocus();
  expect(ctx.stub.passkeyAdds).toStrictEqual({ begun: [], finished: [] });

  await ctx.user.click(add);

  expect(rendered.getByRole('textbox', { name: 'Name (optional)' })).toHaveValue('');
  expect(rendered.getByLabelText('Code from nixie enrol-code')).toHaveValue('');
});

test('it adds a passkey with a tap of one you have when you type no code', async () => {
  const ctx = setupTest();
  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));
  await rendered.findByText('The passkey was added.');

  expect({ askedTaps: ctx.stub.askedTaps, ...ctx.stub.passkeyAdds }).toStrictEqual({
    askedTaps: [{ kind: 'add-passkey' }],
    begun: [{ by: { kind: 'tap', evidence: { id: 'passkey-old' } }, endsOthers: false }],
    finished: [
      { clientActionID: expect.any(String), response: { id: 'passkey-new' }, label: null },
    ],
  });
});

test('it needs a code while you have no passkey', async () => {
  const ctx = setupTest();
  const rendered = render(<PasskeyAddForm hasLivePasskey={false} />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  const before = rendered.getByRole('button', { name: 'Add with the code' });

  expect(before).toBeDisabled();

  await ctx.user.type(rendered.getByLabelText('Code from nixie enrol-code'), 'FERNS-2345');

  expect(rendered.getByRole('button', { name: 'Add with the code' })).toBeEnabled();
});

test('it says that a code is wrong, makes no passkey, and keeps what you typed', async () => {
  const ctx = setupTest();

  ctx.stub.updateBegunPasskey({ kind: 'refused', why: 'bad-code' });

  const rendered = render(<PasskeyAddForm hasLivePasskey={false} />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  const code = rendered.getByLabelText('Code from nixie enrol-code');

  await ctx.user.type(code, 'WRONG-CODE');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with the code' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('That code is unknown or lapsed.');
  expect(ctx.makePasskey).not.toHaveBeenCalled();
  expect(code).toHaveValue('WRONG-CODE');
});

test('it opens the sheet again on another press when the browser wants one', async () => {
  const ctx = setupTest();

  ctx.makePasskey.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));

  const press = await rendered.findByRole('button', { name: 'Use your passkey' });

  await ctx.user.click(press);

  await expect(rendered.findByText('The passkey was added.')).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('button', { name: 'Use your passkey' })).toBeNull();
});

test('it adds nothing when you close the sheet of the passkey you have, and takes another press', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'cancelled' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('You closed the passkey sheet, so nothing changed.');
  expect(ctx.stub.passkeyAdds.begun).toStrictEqual([]);
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();
});

test.each([{ why: 'other-address' as const }, { why: 'too-many' as const }])(
  'it opens the dialog that removes the others when nixie refuses with $why',
  async (row) => {
    const ctx = setupTest();

    ctx.stub.updateBegunPasskey({ kind: 'refused', why: row.why });

    const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

    await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
    await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));
    await rendered.findByText('The passkey was added.');

    expect(ctx.request).toHaveBeenCalledOnce();
    expect(ctx.stub.passkeyAdds.finished).toStrictEqual([]);
  },
);

test('it opens that dialog when no passkey you have works at this address, and says nothing if you leave it', async () => {
  const ctx = setupTest();

  ctx.stub.updateAskedTap({ kind: 'no-passkey' });
  ctx.request.mockResolvedValueOnce('left');

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  const button = rendered.getByRole('button', { name: 'Add with a passkey' });

  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name (optional)' }), 'Phone');
  await ctx.user.click(button);

  expect(ctx.request.mock.calls).toStrictEqual([[{ code: null, label: 'Phone' }]]);
  expect(button).toBeEnabled();
  expect(rendered.queryByRole('status')).toBeNull();
  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it shows what a module says to do next with the new passkey', async () => {
  const ctx = setupTest();

  const rendered = render(<PasskeyAddForm hasLivePasskey />, {
    nixie: ctx.nixie,
    modules: [
      { name: 'shed', readPasskeyNote: () => Promise.resolve(<p>Show it the shed too.</p>) },
    ],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));

  await expect(rendered.findByText('Show it the shed too.')).resolves.toBeInTheDocument();
});

test('it hands that dialog the code and the name you typed', async () => {
  const ctx = setupTest();

  ctx.stub.updateBegunPasskey({ kind: 'refused', why: 'too-many' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.type(rendered.getByRole('textbox', { name: 'Name (optional)' }), 'Phone');
  await ctx.user.type(rendered.getByLabelText('Code from nixie enrol-code'), 'FERNS-2345');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with the code' }));
  await rendered.findByText('The passkey was added.');

  expect(ctx.request.mock.calls).toStrictEqual([[{ code: 'FERNS-2345', label: 'Phone' }]]);
});

test('it masks the code and explains how to get one for the first passkey', async () => {
  const ctx = setupTest();
  const rendered = render(<PasskeyAddForm hasLivePasskey={false} />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  const code = rendered.getByLabelText('Code from nixie enrol-code');

  expect(code).toHaveAttribute('type', 'password');
  expect(code).toHaveAccessibleDescription(/Run nixie enrol-code on the host/u);
  expect(rendered.getByRole('button', { name: 'Add with the code' })).toBeDisabled();
});

test('it cancels an extra press without reopening the sheet or registering a passkey', async () => {
  const ctx = setupTest();

  ctx.makePasskey.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));
  await rendered.findByRole('button', { name: 'Use your passkey' });
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));
  await rendered.findByText('No passkey was added.');

  expect(ctx.makePasskey).toHaveBeenCalledOnce();
  expect(ctx.stub.passkeyAdds.finished).toStrictEqual([]);
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toBeEnabled();
  expect(rendered.getByRole('button', { name: 'Add with a passkey' })).toHaveFocus();
});

test('it stops before registration when you cancel the extra press to approve with an existing passkey', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));

  const press = await rendered.findByRole('button', { name: 'Use your passkey' });

  expect(press).toHaveFocus();
  expect(rendered.getByLabelText('Code from nixie enrol-code')).toBeDisabled();

  await ctx.user.keyboard('{Escape}');
  await rendered.findByText('No passkey was added.');

  expect(ctx.tap).toHaveBeenCalledOnce();
  expect(ctx.makePasskey).not.toHaveBeenCalled();
  expect(ctx.stub.passkeyAdds).toStrictEqual({ begun: [], finished: [] });
  expect(rendered.getByLabelText('Code from nixie enrol-code')).toBeEnabled();
});

test('it returns focus to the code when the last passkey disappeared during approval', async () => {
  const ctx = setupTest();

  ctx.tap.mockResolvedValueOnce({ kind: 'needs-press' });

  const rendered = render(<PasskeyAddForm hasLivePasskey />, { nixie: ctx.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a passkey' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Add with a passkey' }));
  await rendered.findByRole('button', { name: 'Use your passkey' });

  rendered.rerender(<PasskeyAddForm hasLivePasskey={false} />);

  await ctx.user.keyboard('{Escape}');
  await rendered.findByText('No passkey was added.');

  expect(rendered.getByLabelText('Code from nixie enrol-code')).toHaveFocus();
});
