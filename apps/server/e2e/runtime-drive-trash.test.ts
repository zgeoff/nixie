import { expect, onTestFinished, test } from 'bun:test';
import {
  connectTestGoogle,
  createTestClient,
  makeHasTool,
  startE2ENixie,
  startFakeGoogleSite,
} from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';

async function setupTest() {
  const google = await startFakeGoogleSite();

  onTestFinished(() => google.stop());

  const nixie = await startE2ENixie({ googleURL: google.url, googleAPI: google.api });

  const process = nixie.harness.start();

  const api = await createTestClient(process);

  await nixie.waitForQueueCheck();

  const connected = await connectTestGoogle(api, nixie);

  const tool = 'mcp__nixie__drive_trash';
  const when = makeHasTool(tool);

  const ask = async (id: string) => {
    const file = `${connected.connection}.${id}`;

    nixie.model.addReplies(
      { when, toolUse: { name: tool, input: { file } } },
      { when, text: 'Waiting for a decision.' },
    );

    ignoreRejection(
      process.request('sendMessage', {
        thread: 'conversation',
        text: 'Move the old garden inventory to trash.',
      }),
      'a failed send never starts the turn that the test waits for',
    );

    const card = await waitFor(async () => {
      const response = await api.client.approvals.listItems();

      expect(response.items).toHaveLength(1);

      return response.items[0];
    });

    invariant(card);

    return {
      fields: card.body.fields,
      file,
      approve: async () => {
        nixie.model.addReplies({ when, text: 'I checked the outcome.' });

        await api.client.approvals.answerProposal({
          proposalID: card.proposal.proposalID,
          actionHash: card.proposal.actionHash,
          choice: 'approve',
          clientActionID: crypto.randomUUID(),
        });

        return nixie.waitForRecord(
          (record) => record.kind === 'action.outcome' && record.payload['tool'] === 'drive.trash',
        );
      },
    };
  };

  return { drive: google.drive, ask };
}

test.each([
  { title: 'moves the approved file', changed: false, status: 'done' },
  { title: 'leaves an edited file in place', changed: true, status: 'failed' },
])('it $title after the approval passes through the queue', async (row) => {
  const ctx = await setupTest();

  const file = ctx.drive.seed({ name: 'Garden inventory' });
  const stored = ctx.drive.files.get(file.id);

  invariant(stored);

  const held = await ctx.ask(file.id);

  expect(held.fields).toMatchObject({
    file: held.file,
    name: stored.name,
    version: stored.version,
  });

  expect(stored.isTrashed).toBeFalse();

  if (row.changed) {
    stored.version = '100';
  }

  const outcome = await held.approve();

  expect(outcome.payload['status']).toBe(row.status);
  expect(stored.isTrashed).toBe(!row.changed);
});
