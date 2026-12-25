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
    stub,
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
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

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
  await userEvent.click(rendered.getByRole('button', { name: 'Add a passkey' }));

  await waitFor(() => {
    expect(ctx.finishes).toHaveLength(1);
  });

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
