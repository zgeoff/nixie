import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { store } from '../mocks/store';
import { createDeviceSession } from '../test-utils/create-device-session';
import { renderRoute } from '../test-utils/render-route';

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
  ]).toStrictEqual([true, true]);
});
