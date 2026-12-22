import { expect, test } from 'bun:test';
import { buildQueryUtils } from '@heynixie/contract';
import { network } from '@heynixie/mock-server';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { buildBrowserClient } from '../client/build-browser-client';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { renderRoute } from '../test-utils/render-route';
import { sendTestRequest } from '../test-utils/send-test-request';

async function setupTest() {
  await createDeviceSession();

  return {
    user: userEvent.setup(),
  };
}

test('it lists a conflict with both versions side by side and the 2 choices', async () => {
  await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  expect({
    nixie: within(within(conflict).getByLabelText("Nixie's rule")).getByText(/harbour/u)
      .textContent,
    repo: within(within(conflict).getByLabelText("The repo's rule")).getByText(/marina/u)
      .textContent,
    buttons: within(conflict)
      .getAllByRole('button')
      .map((button) => button.textContent),
  }).toStrictEqual({
    nixie: expect.toInclude('harbour'),
    repo: expect.toInclude('marina'),
    buttons: ["Keep nixie's rule", "Keep the repo's rule"],
  });
});

test.each([
  { choice: "Keep nixie's rule", word: 'harbour' },
  { choice: "Keep the repo's rule", word: 'marina' },
])('it drops the conflict and shows the rule that now applies after $choice', async (row) => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: row.choice })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: row.choice }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  expect(resolved.textContent).toInclude(row.word);

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'allow-mail' })).toBeNull();
  });

  expect(store.ruleConflicts.all()).toStrictEqual([]);
});

test('it shows no conflict section and no choice when no rule is in conflict', async () => {
  await setupTest();

  const rendered = renderRoute('/rules');

  await rendered.findByRole('heading', { name: 'Rules' });

  expect([
    rendered.queryByRole('heading', { name: 'Conflicts' }) === null,
    rendered.queryByRole('button', { name: /^Keep/u }) === null,
    rendered.queryByRole('alert') === null,
  ]).toStrictEqual([true, true, true]);
});

test('it shows the condition of a conditional rule beside its sentence, outside the sentence paragraph', async () => {
  await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-term-mail',
    nixieSentence: 'Allow `mail.send` to the harbour when its condition holds.',
    nixieCondition: {
      note: 'Term mail goes out in the working day.',
      noteBy: 'you',
      words: 'the hour in Europe/London is before 17',
      source: 'now.getHours("Europe/London") < 17',
    },
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-term-mail' });

  const condition = within(conflict).getByTestId('rule-condition');

  expect({
    note: condition.textContent,
    paragraph: condition.closest('p'),
  }).toStrictEqual({
    note: expect.toInclude('Term mail goes out in the working day.'),
    paragraph: null,
  });
});

test('it drops a conflict that another session resolved, with no click on this page', async () => {
  await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  await rendered.findByRole('listitem', { name: 'allow-mail' });

  store.ruleConflicts.delete((query) => query.where({ ruleID: 'allow-mail' }));

  await waitFor(() => {
    expect(rendered.queryByRole('listitem', { name: 'allow-mail' })).toBeNull();
  });
});

test('it says the choice is settled, not that the rule is gone, when the read of the rule fails', async () => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  network.use(
    http.post('https://nixie.test/rpc/rules/readRule', () =>
      HttpResponse.json(
        {
          json: {
            defined: false,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'The host failed',
          },
          meta: [],
        },
        { status: 500 },
      ),
    ),
  );

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep nixie's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep nixie's rule" }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  expect(resolved.textContent).toBe(
    'allow-mail is settled. Its rule did not load, so reload to read it.',
  );

  expect(store.ruleConflicts.all()).toStrictEqual([]);
});

test('it keeps the result of a choice when the list does not refresh after it', async () => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep the repo's rule" })).toBeEnabled();
  });

  network.use(
    http.post('https://nixie.test/rpc/rules/listConflicts', () =>
      HttpResponse.json(
        {
          json: {
            defined: false,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'The host failed',
          },
          meta: [],
        },
        { status: 500 },
      ),
    ),
  );

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep the repo's rule" }));

  const alert = await rendered.findByRole('alert');

  const resolved = rendered.getByRole('list', { name: 'Resolved conflicts' });

  expect({
    alert: alert.textContent,
    resolved: resolved.textContent,
    conflicts: rendered.queryByRole('listitem', { name: 'allow-mail' }),
  }).toStrictEqual({
    alert: 'The rule conflicts did not load. Reload to try again.',
    resolved: expect.toInclude('marina'),
    conflicts: null,
  });
});

test('it shows the condition of the kept version in the result of a choice', async () => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-term-mail',
    nixieSentence: 'Allow `mail.send` to the harbour when its condition holds.',
    nixieCondition: {
      note: 'Term mail goes out in the working day.',
      noteBy: 'you',
      words: 'the hour in Europe/London is before 17',
      source: 'now.getHours("Europe/London") < 17',
    },
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-term-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep nixie's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep nixie's rule" }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  expect(within(resolved).getByTestId('rule-condition').textContent).toInclude(
    'the hour in Europe/London is before 17',
  );
});

test('it drops the result of a choice once another session changes the rule', async () => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep nixie's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep nixie's rule" }));
  await rendered.findByRole('list', { name: 'Resolved conflicts' });

  const rule = store.rules.findFirst((query) => query.where({ ruleID: 'allow-mail' }));

  invariant(rule !== undefined);

  await store.rules.update(rule, {
    data: (draft) => {
      draft.sentence = 'Allow `mail.send` to the quay.';
      draft.revision += 1;
    },
  });

  await waitFor(() => {
    expect(rendered.queryByRole('list', { name: 'Resolved conflicts' })).toBeNull();
  });
});

test('it applies the repo deny and shows it when nixie allowed the rule', async () => {
  const ctx = await setupTest();

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    nixieOutcome: 'allow',
    repoSentence: 'Deny `mail.send` to the harbour.',
    repoOutcome: 'deny',
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep the repo's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep the repo's rule" }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  expect({
    shown: resolved.textContent,
    stored: store.rules.all().map((rule) => rule.outcome),
  }).toStrictEqual({
    shown: expect.toInclude('Deny'),
    stored: ['deny'],
  });
});

test('it shows the rule as gone when the kept version is the removal', async () => {
  const ctx = await setupTest();

  await store.rules.create({ ruleID: 'allow-mail', sentence: 'Allow `mail.send` to the harbour.' });

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: null,
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep the repo's rule" })).toBeEnabled();
  });

  expect(within(conflict).getByLabelText("The repo's rule").textContent).toInclude(
    'The rule is removed.',
  );

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep the repo's rule" }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  expect(resolved.textContent).toBe('allow-mail now reads: the rule is gone.');
});

test('it drops the gone result once the rule comes back from another session', async () => {
  const ctx = await setupTest();

  await store.rules.create({ ruleID: 'allow-mail', sentence: 'Allow `mail.send` to the harbour.' });

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: null,
  });

  const rendered = renderRoute('/rules');

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep the repo's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep the repo's rule" }));
  await rendered.findByRole('list', { name: 'Resolved conflicts' });
  await store.rules.create({ ruleID: 'allow-mail', sentence: 'Allow `mail.send` to the quay.' });

  await waitFor(() => {
    expect(rendered.queryByRole('list', { name: 'Resolved conflicts' })).toBeNull();
  });
});

test('it refuses a choice when only the condition of the repo version changed since it was listed', async () => {
  await setupTest();

  const condition = {
    note: 'Term mail goes out in the working day.',
    noteBy: 'you',
    words: 'the hour in Europe/London is before 17',
    source: 'now.getHours("Europe/London") < 17',
  } as const;

  const row = await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: 'Allow `mail.send` to the marina.',
    repoCondition: condition,
  });

  const client = buildBrowserClient(sendTestRequest);

  const [shown] = await client.rules.listConflicts();

  invariant(shown !== undefined, 'the conflict is listed');

  await store.ruleConflicts.update(row, {
    data: (draft) => {
      draft.repoCondition = { ...condition, words: 'the hour in Europe/London is before 12' };
    },
  });

  const call = client.rules.resolveConflict({
    ruleID: 'allow-mail',
    keep: 'repo',
    changeID: shown.changeID,
    repoHash: shown.repo?.ruleHash ?? null,
  });

  await expect(call).rejects.toMatchObject({ code: 'CONFLICT' });
});

test('it shows the rule as gone when a removal is kept and the page still holds the rule it read before', async () => {
  const ctx = await setupTest();

  await store.rules.create({ ruleID: 'allow-mail', sentence: 'Allow `mail.send` to the harbour.' });

  await store.ruleConflicts.create({
    ruleID: 'allow-mail',
    nixieSentence: 'Allow `mail.send` to the harbour.',
    repoSentence: null,
  });

  const rendered = renderRoute('/rules');
  const client = buildBrowserClient(sendTestRequest);

  const earlier = await client.rules.readRule({ ruleID: 'allow-mail' });

  rendered.queryClient.setQueryData(
    buildQueryUtils(client).rules.readRule.queryKey({ input: { ruleID: 'allow-mail' } }),
    earlier,
  );

  const conflict = await rendered.findByRole('listitem', { name: 'allow-mail' });

  await waitFor(() => {
    expect(within(conflict).getByRole('button', { name: "Keep the repo's rule" })).toBeEnabled();
  });

  await ctx.user.click(within(conflict).getByRole('button', { name: "Keep the repo's rule" }));

  const resolved = await rendered.findByRole('list', { name: 'Resolved conflicts' });

  await waitFor(() => {
    expect(resolved.textContent).toBe('allow-mail now reads: the rule is gone.');
  });
});
