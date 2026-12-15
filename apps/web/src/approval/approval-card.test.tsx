import { expect, test } from 'bun:test';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';
import { createFakeClock } from '@zgeoff/testing/clock';
import { HttpResponse, http } from 'msw';
import { z } from 'zod';
import { buildStubTimer } from '../test-utils/build-stub-timer';
import { createDeviceSession } from '../test-utils/create-device-session';
import { server } from '../test-utils/mocks/server';
import { store } from '../test-utils/mocks/store';
import { vaultStore } from '../test-utils/mocks/vault-store';
import { registerStubIntersectionObserver } from '../test-utils/register-stub-intersection-observer';
import { registerStubPasskeyPrompt } from '../test-utils/register-stub-passkey-prompt';
import { render } from '../test-utils/render';
import { seedSealedCheck } from '../test-utils/seed-sealed-check';
import type { ApprovalRead } from '../types';
import { ApprovalCard } from './approval-card';

function setupTest() {
  const timer = buildStubTimer();
  const intersection = registerStubIntersectionObserver();
  const seenIDs: string[] = [];
  const requests: string[] = [];
  const bodySchema = z.object({ json: z.object({ proposalID: z.string() }) });

  server.use(
    http.post('*/rpc/approvals/markSeen', async (info) => {
      requests.push(info.request.url);

      const raw: unknown = await info.request.clone().json();

      seenIDs.push(bodySchema.parse(raw).json.proposalID);

      return HttpResponse.json({ json: { isFirst: true } });
    }),
  );

  // the answers that the card sends, as the host receives them
  const answers: unknown[] = [];

  server.use(
    http.post('*/rpc/approvals/answerProposal', async (info) => {
      const raw: unknown = await info.request.clone().json();

      answers.push(raw);

      return HttpResponse.json({ json: { proposalID: 'proposal-1', state: 'approved' } });
    }),
  );

  const show = (overrides: Partial<ApprovalRead>, clock: Clock = systemClock) => {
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
        sentence: 'Send a mail to the harbour office.',
        fields: {},
        ruleSentence: null,
        approveLabel: 'Approve',
      },
      task: null,
      chain: [],
      choices: ['approve', 'defer', 'decline'],
      passkeyChoices: [],
      isFreshTap: false,
      answeredOn: null,
      isAnsweredHere: false,
      call: null,
      ...overrides,
    };

    return render(
      <ApprovalCard
        defer={{ defaultMinutes: 60, eveningAt: '18:00', morningAt: '08:00', zone: 'UTC' }}
        item={item}
        onRefresh={() => {}}
        startTimer={timer.startTimer}
      />,
      { clock },
    );
  };

  const showMail = (overrides: Partial<NonNullable<ApprovalRead['body']>> = {}) =>
    show({
      body: {
        sentence: 'Send an email from me@example.test to sam@example.org: "Q3 numbers"',
        fields: { to: 'sam@example.org', subject: 'Q3 numbers', text: 'Hi Sam.' },
        ruleSentence: null,
        approveLabel: 'Send email',
        mailEdit: { subject: true },
        ...overrides,
      },
    });

  return {
    timer,
    intersection,
    seenIDs,
    requests,
    answers,
    show,
    showMail,
  };
}

test('it lists each step from the starting message to the asking task by its short ID and name', () => {
  const ctx = setupTest();

  ctx.show({
    task: { id: 'k7m2x9q3pa', name: 'Check the sender' },
    chain: [
      { kind: 'message', label: 'Message', id: 'conversation', name: 'Conversation' },
      { kind: 'task', label: 'Task', id: 'p4k8v2m6xa', name: 'Read the inbox' },
      { kind: 'coding', label: 'Coding session', id: 'cs4k7m2xq9', name: 'Fix the parser' },
      { kind: 'task', label: 'Task', id: 'k7m2x9q3pa', name: 'Check the sender' },
    ],
  });

  const steps = within(screen.getByRole('list', { name: 'How this came about' }))
    .getAllByRole('listitem')
    .map((step) => step.textContent);

  expect(steps).toStrictEqual([
    'Message conversation: Conversation',
    'Task p4k8v2m6xa: Read the inbox',
    'Coding session cs4k7m2xq9: Fix the parser',
    'Task k7m2x9q3pa: Check the sender',
  ]);
});

test('it lists the starting message of a card that the conversation asked itself', () => {
  const ctx = setupTest();

  ctx.show({
    chain: [{ kind: 'message', label: 'Message', id: 'conversation', name: 'Your message' }],
  });

  expect(
    within(screen.getByRole('list', { name: 'How this came about' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual(['Message conversation: Your message']);
});

test('it lists no chain for a card that a task with no starter asked', () => {
  const ctx = setupTest();

  ctx.show({
    chain: [{ kind: 'task', label: 'Task', id: 'p4k8v2m6xa', name: 'Read the inbox' }],
  });

  expect(screen.queryByRole('list', { name: 'How this came about' })).toBeNull();
});

test('it names each step of the chain with the label that the server sends', () => {
  const ctx = setupTest();

  ctx.show({
    chain: [
      { kind: 'message', label: 'Message', id: 'conversation', name: 'Your message' },
      { kind: 'garden', label: 'Garden bed', id: 'gb2m7k4xq1', name: 'Water the tomatoes' },
    ],
  });

  expect(
    within(screen.getByRole('list', { name: 'How this came about' }))
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'Message conversation: Your message',
    'Garden bed gb2m7k4xq1: Water the tomatoes',
  ]);
});

test('it reports a card that stayed on screen for 2 seconds', async () => {
  const ctx = setupTest();

  ctx.show({});
  ctx.intersection.setIntersecting(screen.getByRole('region', { name: 'Routine proposal' }), true);
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(ctx.seenIDs).toStrictEqual(['proposal-1']);
  });
});

test('it reports nothing for a card that scrolled past before 2 seconds', async () => {
  const ctx = setupTest();

  ctx.show({});

  const card = screen.getByRole('region', { name: 'Routine proposal' });

  ctx.intersection.setIntersecting(card, true);
  ctx.timer.advance(1500);

  // a report starts only from the timer, so a timer still pending at 1.5 seconds has sent nothing
  expect(ctx.timer.countPending()).toBe(1);

  ctx.intersection.setIntersecting(card, false);
  ctx.timer.advance(1000);

  expect(ctx.timer.countPending()).toBe(0);

  ctx.intersection.setIntersecting(card, true);
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(ctx.requests).toHaveLength(1);
  });
});

test('it reports nothing for a card that only touches the edge of the screen', () => {
  const ctx = setupTest();

  ctx.show({});

  ctx.intersection.setIntersecting(
    screen.getByRole('region', { name: 'Routine proposal' }),
    true,
    0,
  );

  expect(ctx.timer.countPending()).toBe(0);
});

test('it reports again when the card shows again after a failed report', async () => {
  const ctx = setupTest();

  server.use(
    http.post(
      '*/rpc/approvals/markSeen',
      () => HttpResponse.json({ code: 'INTERNAL_SERVER_ERROR' }, { status: 500 }),
      { once: true },
    ),
  );

  ctx.show({});

  const card = screen.getByRole('region', { name: 'Routine proposal' });

  ctx.intersection.setIntersecting(card, true);
  ctx.timer.advance(2000);
  ctx.intersection.setIntersecting(card, false);
  ctx.intersection.setIntersecting(card, true);
  ctx.timer.advance(2000);

  await waitFor(() => {
    expect(ctx.seenIDs).toStrictEqual(['proposal-1']);
  });
});

test('it shows what a code run gets beside the sentence and keeps the approve button named', () => {
  const ctx = setupTest();

  const rendered = ctx.show({
    body: {
      sentence: 'Run code.run.',
      fields: {},
      ruleSentence: null,
      approveLabel: 'Run code.run',
      code: {
        runsIn: 'A new code sandbox from the code image, destroyed after the run',
        network: 'None',
        credentials: 'None',
        skillsAccess: 'read-only',
        skills: ['charts'],
        files: [{ path: 'data/orders.csv', source: 'note' }],
      },
    },
  });

  const block = rendered.getByRole('group', { name: 'Code run' });

  expect(within(block).getByText('Skills (read-only): charts')).toBeDefined();
  expect(within(block).getByText('data/orders.csv (note)')).toBeDefined();
  expect(rendered.getByRole('button', { name: 'Run code.run' })).toBeDefined();
});

test('it shows no code block on the card of a proposal that has none', () => {
  const ctx = setupTest();
  const rendered = ctx.show({});

  expect(rendered.queryByRole('group', { name: 'Code run' })).toBeNull();
});

test('it sends the edited subject and text of a mail with the approval', async () => {
  const ctx = setupTest();

  ctx.showMail();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

  fireEvent.change(screen.getByRole('textbox', { name: 'Subject' }), {
    target: { value: 'Q3 numbers, revised' },
  });

  fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), {
    target: { value: 'Hi Sam, the revised numbers.' },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

  await waitFor(() => {
    expect(ctx.answers).toStrictEqual([
      {
        json: {
          proposalID: 'proposal-1',
          actionHash: 'sha256:action',
          choice: 'approve',
          mail: { subject: 'Q3 numbers, revised', text: 'Hi Sam, the revised numbers.' },
          clientActionID: expect.any(String),
        },
      },
    ]);
  });
});

test('it sends only the part of a mail that changed', async () => {
  const ctx = setupTest();

  ctx.showMail();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'Hello.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

  await waitFor(() => {
    expect(ctx.answers).toStrictEqual([
      {
        json: {
          proposalID: 'proposal-1',
          actionHash: 'sha256:action',
          choice: 'approve',
          mail: { text: 'Hello.' },
          clientActionID: expect.any(String),
        },
      },
    ]);
  });
});

test('it sends the original mail when Cancel edit restores it', async () => {
  const ctx = setupTest();

  ctx.showMail();
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'Hello.' } });
  fireEvent.click(screen.getByRole('button', { name: 'Cancel edit' }));

  expect(screen.queryByRole('textbox', { name: 'Text' })).toBeNull();

  fireEvent.click(screen.getByRole('button', { name: 'Send email' }));

  await waitFor(() => {
    expect(ctx.answers).toStrictEqual([
      {
        json: {
          proposalID: 'proposal-1',
          actionHash: 'sha256:action',
          choice: 'approve',
          clientActionID: expect.any(String),
        },
      },
    ]);
  });
});

test('it offers no subject field on the card of a reply', () => {
  const ctx = setupTest();

  ctx.showMail({ mailEdit: { subject: false } });
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));

  expect([
    screen.queryByRole('textbox', { name: 'Subject' }),
    screen.getByRole('textbox', { name: 'Text' }),
  ]).toStrictEqual([null, expect.anything()]);
});

test('it offers no Edit on a card that takes no mail edit', () => {
  const ctx = setupTest();

  ctx.showMail({ mailEdit: undefined });

  expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
});

test('it shows the HTML body of a mail in a frame that runs no script and loads nothing remote', () => {
  const ctx = setupTest();
  const html = '<p title="Route &amp; maps">Here is the route.</p>';

  ctx.showMail({ html });

  const frame = screen.getByTitle('The HTML version of this mail');

  const wrapper = new DOMParser().parseFromString(frame.getAttribute('srcdoc') ?? '', 'text/html');

  const body = wrapper.querySelector('iframe');

  expect([
    frame.getAttribute('sandbox'),
    frame.getAttribute('referrerpolicy'),
    wrapper.querySelector('meta')?.getAttribute('content'),
    body?.getAttribute('sandbox'),
    body?.getAttribute('referrerpolicy'),
    body?.getAttribute('srcdoc'),
  ]).toStrictEqual([
    '',
    'no-referrer',
    'frame-src about:',
    '',
    'no-referrer',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'none'; base-uri 'none'">${html}`,
  ]);
});

test('it hides the HTML frame and says the HTML body is dropped once the text is edited', () => {
  const ctx = setupTest();

  ctx.showMail({ html: '<p>Hi Sam</p>' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Text' }), { target: { value: 'Hello.' } });

  expect([
    screen.queryByTitle('The HTML version of this mail'),
    screen.getByRole('status').textContent,
  ]).toStrictEqual([
    null,
    'The HTML version of this mail is dropped, and nixie sends your text alone.',
  ]);
});

test('it keeps the HTML frame when only the subject is edited', () => {
  const ctx = setupTest();

  ctx.showMail({ html: '<p>Hi Sam</p>' });
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Subject' }), { target: { value: 'New' } });

  expect(screen.getByTitle('The HTML version of this mail')).toBeDefined();
});

test('it asks the passkey for its PRF output on a fresh-tap row, sends it with the answer and offers no always allow', async () => {
  const ctx = setupTest();
  const prompt = registerStubPasskeyPrompt();

  await createDeviceSession();

  await store.passkeyRows.create({});

  ctx.show({
    choices: ['approve', 'defer', 'decline'],
    passkeyChoices: ['approve'],
    isFreshTap: true,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  await waitFor(() => {
    expect(ctx.answers).toHaveLength(1);
  });

  expect({
    taps: prompt.taps(),
    answer: ctx.answers,
    alwaysAllow: screen.queryByRole('button', { name: /always allow/iu }),
  }).toStrictEqual({
    taps: 1,
    answer: [
      {
        json: {
          proposalID: 'proposal-1',
          actionHash: 'sha256:action',
          choice: 'approve',
          clientActionID: expect.any(String),
          passkey: expect.objectContaining({ id: 'stub-credential' }),
          prf: { credentialID: 'stub-credential', output: expect.any(String) },
        },
      },
    ],
    alwaysAllow: null,
  });
});

test('it sends the entry key that the tap opened, and no PRF output, on a fresh-tap row for an entry sealed to the lock public key', async () => {
  const ctx = setupTest();
  const prompt = registerStubPasskeyPrompt();

  await createDeviceSession();
  await seedSealedCheck({ target: 'proposal-1', holderID: 'stub-credential' });

  ctx.show({
    choices: ['approve', 'defer', 'decline'],
    passkeyChoices: ['approve'],
    isFreshTap: true,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  await waitFor(() => {
    expect(ctx.answers).toHaveLength(1);
  });

  expect({ taps: prompt.taps(), answer: ctx.answers }).toStrictEqual({
    taps: 1,
    answer: [
      {
        json: {
          proposalID: 'proposal-1',
          actionHash: 'sha256:action',
          choice: 'approve',
          clientActionID: expect.any(String),
          passkey: expect.objectContaining({ id: 'stub-credential' }),
          entryKey: vaultStore.entries.all().at(0)?.entryKey ?? 'no entry key',
        },
      },
    ],
  });
});

test('it sends no answer and offers a setup when the passkey tapped on a fresh-tap row holds no lock copy', async () => {
  const ctx = setupTest();

  registerStubPasskeyPrompt();

  await createDeviceSession();
  await seedSealedCheck({ target: 'proposal-1', holderID: 'cred-desk' });

  ctx.show({
    choices: ['approve', 'defer', 'decline'],
    passkeyChoices: ['approve'],
    isFreshTap: true,
  });

  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

  const setup = await screen.findByRole('button', { name: 'Set up with 2 taps' });

  expect({ setup: setup.textContent, answers: ctx.answers }).toStrictEqual({
    setup: 'Set up with 2 taps',
    answers: [],
  });
});

test('it undoes an approved job rules card and names each rule that changed since', async () => {
  const ctx = setupTest();
  const undoes: unknown[] = [];

  server.use(
    http.post('*/rpc/rules/undoTaskRules', async (info) => {
      const raw: unknown = await info.request.clone().json();

      undoes.push(raw);

      return HttpResponse.json({
        json: { undone: ['task-k3p9m2x7qa'], left: [{ ruleID: 'deletes', reason: 'edited' }] },
      });
    }),
  );

  ctx.show({
    proposal: {
      proposalID: 'proposal-7',
      shortID: 'p7m2x9k3qa',
      kind: 'internal_change',
      riskClass: 'always_ask',
      actionHash: 'sha256:action',
      ruleHash: 'sha256:rule',
      cause: 'task_rules',
      state: 'approved',
      createdAt: new Date('2026-11-28T00:00:00Z'),
      lapsesAt: new Date('2026-12-12T00:00:00Z'),
      deadlineAt: null,
      deferGeneration: 0,
      deferUntil: null,
      thread: 'conversation',
      taskID: null,
      sequence: 1,
    },
  });

  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

  const status = await screen.findByText(/^Undone/u);

  expect({ status: status.textContent, undoes }).toStrictEqual({
    status: 'Undone, except the rules changed since: deletes. Those stay as they are.',
    undoes: [{ json: { proposalID: 'proposal-7', clientActionID: expect.any(String) } }],
  });
});

test('it offers no job rules Undo on a card of another cause', () => {
  const ctx = setupTest();

  ctx.show({});

  expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
});

test('it says how long a proposal has left by the clock it is given', () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: Date.parse('2026-11-30T00:00:00Z') });
  const rendered = ctx.show({}, clock);

  expect(rendered.getByText('Lapses in 24 hours')).toBeInTheDocument();
});

test('it offers a custom deferral that lies ahead of the clock it is given', () => {
  const ctx = setupTest();
  const clock = createFakeClock({ startMs: Date.parse('2031-02-03T04:00:00Z') });
  const rendered = ctx.show({}, clock);

  fireEvent.click(rendered.getByRole('button', { name: 'Defer' }));

  fireEvent.change(rendered.getByLabelText('Custom time'), {
    target: { value: '2031-02-05T04:00' },
  });

  expect(rendered.getByRole('button', { name: 'Defer until then' })).toBeEnabled();
});
