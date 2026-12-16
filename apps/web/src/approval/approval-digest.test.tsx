import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { render } from '../test-utils/render';
import { ApprovalDigest } from './approval-digest';

test('it shows the code block in the expanded card of a code run proposal', async () => {
  await createDeviceSession();

  const row = await store.approvalRows.create({
    sentence: 'Run code.run.',
    code: {
      runsIn: 'A new sandbox, gone after the run',
      network: 'none',
      credentials: 'none',
      skillsAccess: 'read-only',
      skills: ['charts'],
      files: [{ path: 'data/orders.csv', source: 'page' }],
    },
  });

  const rendered = render(<ApprovalDigest openProposalID={row.proposalID} />);

  const block = await rendered.findByRole('group', { name: 'Code run' });

  expect([
    within(block).getByText('Skills (read-only): charts').textContent,
    within(block).getByText('data/orders.csv (page)').textContent,
  ]).toStrictEqual(['Skills (read-only): charts', 'data/orders.csv (page)']);
});

test('it shows no code block in the expanded card of a proposal that has none', async () => {
  await createDeviceSession();

  const row = await store.approvalRows.create({ sentence: 'Send a mail.' });

  const rendered = render(<ApprovalDigest openProposalID={row.proposalID} />);

  await rendered.findByRole('button', { name: 'Run mail.send' });

  expect(rendered.getAllByText('Send a mail.')).toHaveLength(1);
  expect(rendered.queryByRole('group', { name: 'Code run' })).toBeNull();
});
