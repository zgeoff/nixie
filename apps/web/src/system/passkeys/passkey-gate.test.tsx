import { expect, test } from 'bun:test';
import type { ContractInputs, ContractOutputs } from '@heynixie/contract';
import { ORPCError } from '@orpc/client';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { WebModule } from '../modules/types.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { createPasskeyDesk } from './create-passkey-desk.ts';
import { PasskeyGate } from './passkey-gate.tsx';
import type { PasskeyOptions, PromptEnd } from './types.ts';

type Begun = ContractOutputs['session']['beginPasskey'];

type Finished = ContractOutputs['session']['finishPasskey'];

function setupTest() {
  const stub = buildStubNixie({});
  const desk = createPasskeyDesk();
  const begins: ContractInputs['session']['beginPasskey'][] = [];
  const finishes: ContractInputs['session']['finishPasskey'][] = [];

  const begun = {
    kind: 'begun',
    options: {
      challenge: 'challenge-1',
      rp: { id: 'nixie.example', name: 'nixie' },
      user: { id: 'dXNlcg', name: 'nixie', displayName: 'nixie' },
      pubKeyCredParams: [{ alg: -7, type: 'public-key' }],
      timeout: 300_000,
      excludeCredentials: [],
      authenticatorSelection: {
        residentKey: 'required',
        requireResidentKey: true,
        userVerification: 'required',
      },
      attestation: 'none',
      extensions: { prf: {} },
    },
  } satisfies Begun;

  // What nixie answers to each step, in order.
  const answers: {
    begin: (Begun | Promise<Begun>)[];
    finish: (Finished | Promise<Finished>)[];
  } = {
    begin: [],
    finish: [],
  };

  const sheets: PromptEnd[] = [];
  const opened: string[] = [];

  const nixie = {
    ...stub.nixie,
    client: {
      ...stub.nixie.client,
      session: {
        ...stub.nixie.client.session,

        beginPasskey: (input: ContractInputs['session']['beginPasskey']) => {
          begins.push(input);

          return Promise.resolve(answers.begin.shift() ?? begun);
        },
        finishPasskey: (input: ContractInputs['session']['finishPasskey']) => {
          finishes.push(input);

          return Promise.resolve(
            answers.finish.shift() ??
              ({ kind: 'added', passkeyID: 'passkey-1', ended: [] } satisfies Finished),
          );
        },
      },
    },
    passkeys: {
      prompts: {
        tap: () => Promise.resolve({ kind: 'cancelled' } as const),
        makePasskey: (options: PasskeyOptions) => {
          opened.push(options.challenge);

          return Promise.resolve(sheets.shift() ?? ({ kind: 'cancelled' } as const));
        },
      },
      request: desk.request,
    },
  };

  return {
    desk,
    begun,
    answers,
    sheets,
    opened,
    begins,
    finishes,
    show: (isNewlySignedIn: boolean, modules: readonly WebModule<string>[] = []) =>
      render(<PasskeyGate desk={desk} isNewlySignedIn={isNewlySignedIn} />, { nixie, modules }),
  };
}

test('it offers a passkey after a sign-in with a host code, and adds one', async () => {
  const ctx = setupTest();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(true);

  await rendered.findByRole('dialog', { name: 'Add a passkey' });
  await userEvent.type(rendered.getByLabelText('Name (optional)'), 'Potting shed');
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect({ begins: ctx.begins, finishes: ctx.finishes }).toStrictEqual({
    begins: [{ by: { kind: 'sign-in-code' }, endsOthers: false }],
    finishes: [
      {
        clientActionID: expect.toBeString(),
        response: { id: 'fern' },
        label: 'Potting shed',
      },
    ],
  });
});

test('it offers nothing after a sign-in whose code can add no passkey', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({ kind: 'refused', why: 'bad-code' });

  const rendered = ctx.show(true);

  await waitFor(() => {
    expect(ctx.begins).toHaveLength(1);
  });

  await act(() => Promise.resolve());

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it offers nothing on a screen that may add no passkey', async () => {
  const ctx = setupTest();
  const refused = Promise.reject<Begun>(new ORPCError('FORBIDDEN'));

  ctx.answers.begin.push(refused);

  const rendered = ctx.show(true);

  await waitFor(() => {
    expect(ctx.begins).toHaveLength(1);
  });

  await act(() => Promise.resolve());

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it takes a code from the host when a press waits and the code of the sign-in is spent', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({ kind: 'refused', why: 'code-used' });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const code = await rendered.findByLabelText(/Code from nixie enrol-code/u);

  await userEvent.type(code, 'ABCD-EFGH');
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await expect(answer.waiting).resolves.toBe('added');

  expect(ctx.begins.at(-1)).toStrictEqual({
    by: { kind: 'host-code', code: 'ABCD-EFGH' },
    endsOthers: false,
  });
});

test('it says that adding a passkey removes those of another address, and does so when you press', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({ kind: 'refused', why: 'other-address' });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false);

  await act(() => Promise.resolve({ waiting: ctx.desk.request() }));

  const replace = await rendered.findByRole('button', { name: 'Remove them and add this one' });

  await userEvent.click(replace);

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

  expect(ctx.begins.at(-1)).toStrictEqual({ by: { kind: 'sign-in-code' }, endsOthers: true });
});

test('it removes your other passkeys when you tick that, as after you lost them', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({
    ...ctx.begun,
    options: {
      ...ctx.begun.options,
      excludeCredentials: [{ id: 'lost', type: 'public-key' }],
    },
  });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(true);

  const remove = await rendered.findByLabelText('Remove my other passkeys');

  await userEvent.click(remove);

  expect(rendered.getByRole('dialog')).toHaveTextContent(
    'Adding one here removes every passkey that nixie holds now.',
  );

  await userEvent.click(rendered.getByRole('button', { name: 'Remove them and add this one' }));

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

  expect(ctx.begins.map((begin) => begin.endsOthers)).toStrictEqual([false, true]);
});

test('it adds nothing and removes nothing when you leave while nixie still answers', async () => {
  const ctx = setupTest();
  const slow = Promise.withResolvers<Begun>();

  ctx.answers.begin.push({ kind: 'refused', why: 'other-address' }, slow.promise);

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const replace = await rendered.findByRole('button', { name: 'Remove them and add this one' });

  await userEvent.click(replace);
  await userEvent.click(rendered.getByRole('button', { name: 'Not now' }));

  await act(async () => {
    slow.resolve(ctx.begun);

    await answer.waiting;
  });

  expect({ opened: ctx.opened, finishes: ctx.finishes }).toStrictEqual({
    opened: [],
    finishes: [],
  });
});

test('it lets you leave no more once nixie stores the passkey', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const slow = Promise.withResolvers<Finished>();

  ctx.answers.finish.push(slow.promise);

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(true);

  await rendered.findByRole('dialog', { name: 'Add a passkey' });
  await user.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

  await user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Not now' })).toBeDisabled();

  await act(() => {
    slow.resolve({ kind: 'refused', why: 'no-proof' });

    return slow.promise;
  });

  expect(rendered.getByRole('button', { name: 'Not now' })).toBeEnabled();
});

test('it tells the press that waits when you leave', async () => {
  const ctx = setupTest();
  const rendered = ctx.show(false);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const leave = await rendered.findByRole('button', { name: 'Not now' });

  await userEvent.click(leave);

  await expect(answer.waiting).resolves.toBe('left');
});

test('it shows what a module says to do next once the passkey is added', async () => {
  const ctx = setupTest();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false, [
    { name: 'porch' },
    { name: 'shed', readPasskeyNote: () => Promise.resolve(<p>Oil the shed door too.</p>) },
  ]);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  const note = await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(note).toHaveTextContent('Oil the shed door too.');

  await userEvent.click(rendered.getByRole('button', { name: 'Later' }));

  await expect(answer.waiting).resolves.toBe('added');
});

test('it closes with no note when no module has one to show', async () => {
  const ctx = setupTest();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false, [
    { name: 'shed', readPasskeyNote: () => Promise.resolve(null) },
    { name: 'porch', readPasskeyNote: () => Promise.reject(new Error('the porch is dark')) },
  ]);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  await expect(answer.waiting).resolves.toBe('added');

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });
});

test('it still says that adding one removes the others when nixie then wants a code', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push(
    { kind: 'refused', why: 'too-many' },
    { kind: 'refused', why: 'bad-code' },
  );

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false);

  await act(() => Promise.resolve({ waiting: ctx.desk.request() }));

  const replace = await rendered.findByRole('button', { name: 'Remove them and add this one' });

  await userEvent.click(replace);

  const code = await rendered.findByLabelText(/Code from nixie enrol-code/u);

  const box = rendered.getByLabelText('Remove my other passkeys');

  expect(box).toBeChecked();
  expect(box).toBeDisabled();
  expect(rendered.queryByRole('alert')).toBeNull();

  expect(rendered.getByRole('dialog')).toHaveTextContent(
    'Adding one here removes every passkey that nixie holds now.',
  );

  await userEvent.type(code, 'ABCD-EFGH');
  await userEvent.click(rendered.getByRole('button', { name: 'Remove them and add this one' }));

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

  expect(ctx.begins).toStrictEqual([
    { by: { kind: 'sign-in-code' }, endsOthers: false },
    { by: { kind: 'sign-in-code' }, endsOthers: true },
    { by: { kind: 'host-code', code: 'ABCD-EFGH' }, endsOthers: true },
  ]);
});

test('it goes on with the code and the name that you typed before it opened, and asks for no code', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({ kind: 'refused', why: 'too-many' });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(false);

  const answer = await act(() =>
    Promise.resolve({ waiting: ctx.desk.request({ code: 'ABCD-EFGH', label: 'Potting shed' }) }),
  );

  const replace = await rendered.findByRole('button', { name: 'Remove them and add this one' });

  expect(rendered.queryByLabelText(/Code from nixie enrol-code/u)).toBeNull();
  expect(rendered.getByLabelText('Name (optional)')).toHaveValue('Potting shed');

  await userEvent.click(replace);

  await expect(answer.waiting).resolves.toBe('added');

  expect(ctx.finishes.map((finish) => finish.label)).toStrictEqual(['Potting shed']);

  expect(ctx.begins).toStrictEqual([
    { by: { kind: 'host-code', code: 'ABCD-EFGH' }, endsOthers: false },
    { by: { kind: 'host-code', code: 'ABCD-EFGH' }, endsOthers: true },
  ]);
});

test('it says that the code you typed before it opened is wrong, and lets you change it', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push(
    { kind: 'refused', why: 'too-many' },
    { kind: 'refused', why: 'bad-code' },
  );

  const rendered = ctx.show(false);

  await act(() =>
    Promise.resolve({ waiting: ctx.desk.request({ code: 'WRONG-CODE', label: null }) }),
  );

  const replace = await rendered.findByRole('button', { name: 'Remove them and add this one' });

  await userEvent.click(replace);

  const alert = await rendered.findByText(/That code is unknown or lapsed/u);

  expect(alert).toBeInTheDocument();
  expect(rendered.getByLabelText(/Code from nixie enrol-code/u)).toHaveValue('WRONG-CODE');
  expect(rendered.getByLabelText('Remove my other passkeys')).toBeChecked();
});

test('it ends no passkey while the box is empty, and ticks it when nixie takes no other way', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push(
    { kind: 'refused', why: 'code-used' },
    { kind: 'refused', why: 'too-many' },
  );

  const rendered = ctx.show(false);

  await act(() => Promise.resolve({ waiting: ctx.desk.request() }));

  const code = await rendered.findByLabelText(/Code from nixie enrol-code/u);

  const box = rendered.getByLabelText('Remove my other passkeys');

  expect(box).not.toBeChecked();

  await userEvent.type(code, 'ABCD-EFGH');
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await waitFor(() => {
    expect(box).toBeChecked();
  });

  expect({
    ends: ctx.begins.map((begin) => begin.endsOthers),
    opened: ctx.opened,
    finishes: ctx.finishes,
  }).toStrictEqual({ ends: [false, false], opened: [], finishes: [] });
});

test('it keeps the box as it was for a passkey whose answer was lost', async () => {
  const ctx = setupTest();
  const lost = Promise.withResolvers<Finished>();

  ctx.answers.begin.push({
    ...ctx.begun,
    options: {
      ...ctx.begun.options,
      excludeCredentials: [{ id: 'lost', type: 'public-key' }],
    },
  });

  ctx.answers.finish.push(lost.promise);

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(true);

  const box = await rendered.findByLabelText('Remove my other passkeys');

  await userEvent.click(box);
  await userEvent.click(rendered.getByRole('button', { name: 'Remove them and add this one' }));

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

  await act(() => {
    lost.reject(new TypeError('the shed lost its line'));

    return Promise.resolve();
  });

  await rendered.findByRole('alert');

  expect(rendered.getByRole('button', { name: 'Remove them and add this one' })).toBeEnabled();
  expect(box).toBeChecked();
  expect(box).toBeDisabled();
});

test('it keeps the offer open when the code of the sign-in no longer holds as you press', async () => {
  const ctx = setupTest();
  const failed = Promise.reject<Begun>(new TypeError('the shed lost its line'));

  ctx.answers.begin.push(failed, { kind: 'refused', why: 'bad-code' });

  const rendered = ctx.show(true);

  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  await expect(
    rendered.findByLabelText(/Code from nixie enrol-code/u),
  ).resolves.toBeInTheDocument();

  expect(rendered.queryByRole('alert')).toBeNull();
});

test('it says that nothing was added when the code of the sign-in is spent as nixie stores the passkey', async () => {
  const ctx = setupTest();

  ctx.answers.finish.push({ kind: 'refused', why: 'code-used' });

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'fern' },
    credentialID: 'fern',
    derived: null,
  });

  const rendered = ctx.show(true);

  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await userEvent.click(add);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent(
    'The code that signed this browser in was used already or lapsed, so nothing was added.',
  );

  expect(rendered.getByLabelText(/Code from nixie enrol-code/u)).toBeInTheDocument();
});

test('it gives the button that declines the sign-in offer the focus', async () => {
  const ctx = setupTest();
  const rendered = ctx.show(true);

  const decline = await rendered.findByRole('button', { name: 'Not now' });

  expect(decline).toHaveFocus();
});

test('it lets you decline the sign-in offer with Escape', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();
  const rendered = ctx.show(true);

  await rendered.findByRole('dialog', { name: 'Add a passkey' });
  await user.keyboard('{Escape}');

  expect(rendered.queryByRole('dialog')).toBeNull();
  expect(ctx.opened).toStrictEqual([]);
});

test('it reports the added passkey when you dismiss the next steps with Escape', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  ctx.sheets.push({
    kind: 'answered',
    response: { id: 'birch' },
    credentialID: 'birch',
    derived: null,
  });

  const rendered = ctx.show(false, [
    { name: 'garden', readPasskeyNote: () => Promise.resolve(<p>Check the seedlings.</p>) },
  ]);

  const answer = await act(() => Promise.resolve({ waiting: ctx.desk.request() }));
  const add = await rendered.findByRole('button', { name: 'Add a passkey' });

  await user.click(add);
  await rendered.findByRole('dialog', { name: 'Passkey added' });
  await user.keyboard('{Escape}');

  expect(rendered.queryByRole('dialog')).toBeNull();

  await expect(answer.waiting).resolves.toBe('added');
});

test('it has a passkey you have allow the new one when you leave the code blank', async () => {
  const ctx = setupTest();
  const labels: (string | null)[] = [];
  const rendered = ctx.show(false);

  act(() => {
    void ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: (label) => {
        labels.push(label);

        return Promise.resolve({ kind: 'added', passkeyID: 'passkey-1' });
      },
    });
  });

  const name = await rendered.findByLabelText('Name (optional)');

  await userEvent.type(name, 'Potting shed');
  await userEvent.click(rendered.getByRole('button', { name: 'Add with a passkey' }));

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });

  expect({ labels, begins: ctx.begins }).toStrictEqual({ labels: ['Potting shed'], begins: [] });
});

test('it uses the code you type even when a passkey you have could allow the new one', async () => {
  const ctx = setupTest();
  const rendered = ctx.show(false);

  act(() => {
    void ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: () => Promise.reject(new Error('the passkey was not wanted')),
    });
  });

  const code = await rendered.findByLabelText(/Code from nixie enrol-code/u);

  await userEvent.type(code, 'FERNS-2345');
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await waitFor(() => {
    expect(ctx.begins).toStrictEqual([
      { by: { kind: 'host-code', code: 'FERNS-2345' }, endsOthers: false },
    ]);
  });
});

test('it asks for the press the browser wants, and goes back to the form when you cancel it', async () => {
  const ctx = setupTest();
  const choices: string[] = [];
  const rendered = ctx.show(false);

  act(() => {
    void ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: async (_label, waitForPress) => {
        const first = await waitForPress();
        const second = await waitForPress();

        choices.push(first, second);

        return { kind: 'not-added', sentence: 'No passkey was added.' };
      },
    });
  });

  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await userEvent.click(add);

  const use = await rendered.findByRole('button', { name: 'Use your passkey' });

  await userEvent.click(use);
  await rendered.findByRole('button', { name: 'Use your passkey' });
  await userEvent.click(rendered.getByRole('button', { name: 'Cancel' }));

  const alert = await rendered.findByRole('alert');

  expect({ choices, alert: alert.textContent }).toStrictEqual({
    choices: ['continue', 'cancel'],
    alert: 'No passkey was added.',
  });

  const again = rendered.getByRole('button', { name: 'Add with a passkey' });

  expect(again).toBeEnabled();
  expect(again).toHaveFocus();
});

test('it asks for a code once nixie takes the passkey only in place of the others', async () => {
  const ctx = setupTest();

  ctx.answers.begin.push({ kind: 'refused', why: 'other-address' });

  const rendered = ctx.show(false);

  act(() => {
    void ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: () => Promise.resolve({ kind: 'needs-replace' }),
    });
  });

  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await userEvent.click(add);
  await rendered.findByRole('button', { name: 'Remove them and add this one' });

  expect(rendered.getByRole('dialog')).toHaveTextContent(
    'Adding one here removes every passkey that nixie holds now.',
  );
});

test('it says nothing of a next step while it reads one, and closes when there is none', async () => {
  const ctx = setupTest();
  const rendered = ctx.show(false);
  const step = Promise.withResolvers<null>();
  const pending: Promise<string>[] = [];

  act(() => {
    const request = ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: () => Promise.resolve({ kind: 'added', passkeyID: 'passkey-1' }),
      readNextStep: () => step.promise,
    });

    pending.push(request);
  });

  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await userEvent.click(add);

  const dialog = rendered.getByRole('dialog', { name: 'Add a passkey' });

  expect(dialog).toHaveTextContent('Adding your passkey…');

  const answers = await act(() => {
    step.resolve(null);

    return Promise.all(pending);
  });

  expect(answers).toStrictEqual(['added']);

  await waitFor(() => {
    expect(rendered.queryByRole('dialog')).toBeNull();
  });
});

test('it goes on to the next step of the page that asked, in the same dialog', async () => {
  const ctx = setupTest();

  const rendered = ctx.show(false, [
    { name: 'shed', readPasskeyNote: () => Promise.resolve(<p>Oil the shed door too.</p>) },
  ]);

  const pending: Promise<string>[] = [];

  act(() => {
    const request = ctx.desk.request({
      code: null,
      label: null,
      addWithPasskey: () => Promise.resolve({ kind: 'added', passkeyID: 'passkey-1' }),
      readNextStep: (_passkeyID, onDone) =>
        Promise.resolve(
          <button onClick={onDone} type="button">
            Open the shed with it
          </button>,
        ),
    });

    pending.push(request);
  });

  const add = await rendered.findByRole('button', { name: 'Add with a passkey' });

  await userEvent.click(add);
  await rendered.findByRole('dialog', { name: 'Passkey added' });

  expect(rendered.queryByText('Oil the shed door too.')).toBeNull();

  await userEvent.click(rendered.getByRole('button', { name: 'Open the shed with it' }));

  expect(rendered.queryByRole('dialog')).toBeNull();

  const answers = await Promise.all(pending);

  expect(answers).toStrictEqual(['added']);
});
