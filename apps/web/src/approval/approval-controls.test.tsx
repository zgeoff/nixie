import { expect, test } from 'bun:test';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { render } from '../test-utils/render';
import type { ApprovalRead } from '../types';
import { ApprovalControls } from './approval-controls';
import type { ApprovalAnswerer } from './use-approval-answer';

type Body = NonNullable<ApprovalRead['body']>;

interface ShowOptions {
  readonly editedMail?: { readonly subject?: string; readonly text?: string };
  readonly choices?: ApprovalRead['choices'];
}

function setupTest() {
  const sent: Parameters<ApprovalAnswerer['send']>[0][] = [];

  const answerer: ApprovalAnswerer = {
    send: (input) => {
      sent.push(input);
    },
    isPending: false,
    isFailed: false,
  };

  return {
    sent,
    user: userEvent.setup(),
    show: (body: Partial<Body>, options: ShowOptions = {}) => {
      const item: ApprovalRead = {
        proposal: {
          proposalID: 'proposal-1',
          shortID: 'k3p9m2x7qa',
          kind: 'action',
          riskClass: 'routine',
          actionHash: 'sha256:action',
          ruleHash: null,
          cause: 'outside_steering',
          state: 'pending',
          createdAt: new Date('2026-11-28T00:00:00Z'),
          lapsesAt: new Date('2026-12-01T00:00:00Z'),
          deadlineAt: null,
          deferGeneration: 0,
          deferUntil: null,
          thread: 'conversation',
          taskID: null,
          sequence: 1,
        },
        body: {
          sentence: 'Fetch a page.',
          fields: {},
          ruleSentence: null,
          approveLabel: 'Approve',
          ...body,
        },
        task: null,
        chain: [],
        choices: options.choices ?? ['approve', 'defer', 'decline'],
        passkeyChoices: [],
        isFreshTap: false,
        answeredOn: null,
        isAnsweredHere: false,
        call: null,
      };

      return render(
        <ApprovalControls
          answerer={answerer}
          defer={{ defaultMinutes: 60, eveningAt: '18:00', morningAt: '08:00', zone: 'UTC' }}
          editedMail={options.editedMail ?? null}
          isApprovable
          isEditable={false}
          isEditing={false}
          isRuleProposal={false}
          item={item}
          onEditToggle={() => {}}
        />,
      );
    },
  };
}

test('it approves a browser control only once without asking to trust the site', async () => {
  const ctx = setupTest();

  const rendered = ctx.show({
    approveLabel: 'Allow once',
    place: { words: 'studio.test', readHash: 'read', actHash: 'act' },
  });

  expect(rendered.getByText('Remember a permission').parentElement).toHaveProperty('open', false);
  expect(rendered.getByRole('button', { name: 'Decline' })).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Defer' })).toBeVisible();

  await ctx.user.click(rendered.getByRole('button', { name: 'Allow once' }));

  expect(ctx.sent).toStrictEqual([
    { proposalID: 'proposal-1', actionHash: 'sha256:action', choice: 'approve' },
  ]);
});

test.each(['read', 'act'] as const)(
  'it explains and sends the browser approval with site trust to %s',
  async (trust) => {
    const ctx = setupTest();

    const rendered = ctx.show({
      approveLabel: 'Allow once',
      place: { words: 'studio.test', readHash: 'hash-read', actHash: 'hash-act' },
    });

    await ctx.user.click(rendered.getByText('Remember a permission'));

    expect(rendered.getByText(/also approves this request/u)).toBeVisible();
    expect(rendered.getByText('studio.test')).toBeVisible();
    expect(ctx.sent).toStrictEqual([]);

    await ctx.user.click(rendered.getByRole('button', { name: `Trust this place to ${trust}` }));

    expect(ctx.sent).toStrictEqual([
      {
        proposalID: 'proposal-1',
        actionHash: 'sha256:action',
        choice: 'approve',
        trust,
        placeHash: `hash-${trust}`,
      },
    ]);
  },
);

test('it leaves out the disclosure when the browser click has no single site to trust', () => {
  const ctx = setupTest();
  const rendered = ctx.show({ approveLabel: 'Allow once' });

  expect(rendered.queryByText('Remember a permission')).toBeNull();
});

test('it offers the rule and place together only after expanding the permission choices', async () => {
  const ctx = setupTest();

  const rendered = ctx.show(
    {
      place: { words: 'gallery.test', readHash: 'read', actHash: 'act' },
      ruleSentence: 'Allow **reading** the catalogue.',
    },
    { choices: ['approve', 'always_allow', 'decline'] },
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));

  expect(rendered.getByText('gallery.test')).toBeVisible();
  expect(rendered.getByText('reading')).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Trust this place to read' })).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Trust this place to act' })).toBeVisible();
  expect(rendered.getByRole('button', { name: 'Always allow' })).toBeVisible();
  expect(ctx.sent).toStrictEqual([]);
});

test('it offers no trust answer for a card that names no place', () => {
  const ctx = setupTest();

  ctx.show({});

  expect(screen.queryByRole('button', { name: 'Trust this place to read' })).toBeNull();
});

test('it approves a proposal with every place ticked and sends no ticks', () => {
  const ctx = setupTest();

  ctx.show({
    places: [
      { words: 'tickets.example.com', trust: 'act', why: 'You book here.' },
      { words: 'library.example.org and every subdomain', trust: 'read', why: 'Its catalog.' },
    ],
  });

  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  expect(ctx.sent).toStrictEqual([
    { proposalID: 'proposal-1', actionHash: 'sha256:action', choice: 'approve' },
  ]);
});

test('it sends the places that stay ticked when you untick one', () => {
  const ctx = setupTest();

  ctx.show({
    places: [
      { words: 'tickets.example.com', trust: 'act', why: 'You book here.' },
      { words: 'library.example.org and every subdomain', trust: 'read', why: 'Its catalog.' },
    ],
  });

  fireEvent.click(screen.getByRole('checkbox', { name: /tickets\.example\.com/u }));
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  expect(ctx.sent).toStrictEqual([
    {
      proposalID: 'proposal-1',
      actionHash: 'sha256:action',
      choice: 'approve',
      tickedPlaces: [1],
    },
  ]);
});

test('it sends the edit of a mail with the approval', () => {
  const ctx = setupTest();

  ctx.show({}, { editedMail: { subject: 'Plum notes', text: 'The notes are attached.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  expect(ctx.sent).toStrictEqual([
    {
      proposalID: 'proposal-1',
      actionHash: 'sha256:action',
      choice: 'approve',
      mail: { subject: 'Plum notes', text: 'The notes are attached.' },
    },
  ]);
});

test('it sends the edit of a mail with an answer that trusts the place', async () => {
  const ctx = setupTest();

  const rendered = ctx.show(
    { place: { words: 'example.org', readHash: 'hash-read', actHash: 'hash-act' } },
    { editedMail: { text: 'Shorter.' } },
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Trust this place to read' }));

  expect(ctx.sent).toStrictEqual([
    {
      proposalID: 'proposal-1',
      actionHash: 'sha256:action',
      choice: 'approve',
      mail: { text: 'Shorter.' },
      trust: 'read',
      placeHash: 'hash-read',
    },
  ]);
});

test('it turns Always allow off while a mail is edited, because the rule would send the original', async () => {
  const ctx = setupTest();

  const rendered = ctx.show(
    { ruleSentence: 'Allow sending the draft.' },
    { editedMail: { text: 'Shorter.' }, choices: ['approve', 'always_allow'] },
  );

  await ctx.user.click(rendered.getByText('Remember a permission'));

  expect(rendered.getByRole('button', { name: 'Always allow' })).toHaveProperty('disabled', true);
});
