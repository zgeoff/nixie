import { expect, test } from 'bun:test';
import { buildNotebookTools } from '@heynixie/notebook';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { waitForCondition } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from '../test-utils/create-test-client';
import { sendClientMessage } from '../test-utils/send-client-message';
import type { InProcessNixieOptions } from '../test-utils/start-in-process-nixie';
import { startInProcessNixie } from '../test-utils/start-in-process-nixie';
import { withSeededNote } from '../test-utils/with-seeded-note';

async function setupTest(options: Pick<InProcessNixieOptions, 'beforeStart'> = {}) {
  const nixie = await startInProcessNixie(options);
  const api = await createTestClient(nixie);

  const callTools = async (...calls: [string, Record<string, unknown>][]) => {
    const start = nixie.toolResults.length;
    const [first, ...rest] = calls.map(([name, input]) => ({ name, input }));

    invariant(first);

    nixie.guest.addReplies({ toolUses: [first, ...rest] }, { text: 'Done.' });

    await sendClientMessage(api.client, { text: 'Run the notebook operations.' }, 'Done.');

    const results = nixie.toolResults.slice(start);

    expect(results.map((entry) => entry.name)).toStrictEqual(calls.map(([name]) => name));

    return results.map(
      (entry) =>
        z
          .object({ structuredContent: z.record(z.string(), z.unknown()).optional() })
          .parse(JSON.parse(entry.result)).structuredContent,
    );
  };

  const callTool = async (name: string, input: Record<string, unknown>) => {
    const [result] = await callTools([name, input]);

    return result;
  };

  return { ...nixie, api, callTool, callTools };
}

test('it lets the conversation write a note, which the web client then lists and reads', async () => {
  const ctx = await setupTest();

  const written = await ctx.callTool('notebook.write', {
    title: 'Why the boiler keeps tripping',
    body: 'The trip happens after a cold night.',
    tags: ['home'],
  });

  const note = String(written?.['note']);

  const listed = await ctx.api.client.notebook.listNotes({});
  const read = await ctx.api.client.notebook.readNote({ note });

  expect(listed.notes.map((entry) => entry.title)).toStrictEqual(['Why the boiler keeps tripping']);
  expect(read).toMatchObject({ note, body: 'The trip happens after a cold night.', version: 1 });
});

test('it gives the conversation the notebook tools that edit, read and find', async () => {
  const ctx = await setupTest();
  const written = await ctx.callTool('notebook.write', { title: 'First', body: 'Body.' });

  const note = String(written?.['note']);

  const [edited, read, history, found] = await ctx.callTools(
    ['notebook.edit', { note, append: ' More.' }],
    ['notebook.read', { note }],
    ['notebook.read_history', { note }],
    ['notebook.find', {}],
  );

  expect([
    edited?.['version'],
    read?.['version'],
    history?.['next'],
    found?.['isMeaningPartial'],
  ]).toStrictEqual([2, 2, null, expect.any(Boolean)]);
});

test('it gives the conversation the notebook tools that link, walk and check', async () => {
  const ctx = await setupTest();

  const [first, second] = await ctx.callTools(
    ['notebook.write', { title: 'First', body: 'Body.' }],
    ['notebook.write', { title: 'Second', body: 'Body.' }],
  );

  const from = String(first?.['note']);
  const to = { note: String(second?.['note']) };

  const [linked, walked, unlinked, checked] = await ctx.callTools(
    ['notebook.link', { from, to, type: 'cites' }],
    ['notebook.walk', { from }],
    ['notebook.unlink', { from, to, type: 'cites' }],
    ['notebook.check', {}],
  );

  expect([
    linked?.['linked'],
    walked?.['isCut'],
    unlinked?.['unlinked'],
    checked?.['danglingCount'],
  ]).toStrictEqual([true, false, true, 0]);
});

test('it lets the conversation forget a note, which the web client then lists as gone', async () => {
  const ctx = await setupTest();
  const written = await ctx.callTool('notebook.write', { title: 'Boiler', body: 'Body.' });

  const note = String(written?.['note']);

  ctx.guest.addReplies({ toolUse: { name: 'notebook.forget', input: { id: note } } });

  await ctx.api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Please forget the boiler note.',
    thread: 'conversation',
  });

  await waitForCondition(async () => {
    const listed = await ctx.api.client.notebook.listNotes({});

    return listed.notes.length === 0;
  });

  const read = await ctx.api.client.notebook.readNote({ note }).catch((error: unknown) => error);

  expect(read).toMatchObject({ code: 'UNKNOWN_NOTE' });

  ctx.signalStop();

  const stopped = await ctx.waitForExit();

  expect(stopped.records.map((record) => record.kind)).not.toContain('policy.action_proposed');
});

test('it forgets a note from the web client, and the conversation then reads it as unknown', async () => {
  const ctx = await setupTest();
  const written = await ctx.callTool('notebook.write', { title: 'Boiler', body: 'Body.' });

  const note = String(written?.['note']);

  await ctx.api.client.notebook.forget({
    clientActionID: crypto.randomUUID(),
    note,
    version: 1,
  });

  const read = await ctx.callTool('notebook.read', { note });

  expect(read).toMatchObject({ refused: 'UNKNOWN_NOTE' });
});

test.each(['notebook.forget', 'notebook.retire', 'notebook.unretire'])(
  'it lets the starter rules run %s with no approval',
  async (name) => {
    const tool = buildNotebookTools(() => {
      throw new Error('no store is needed to read a declaration');
    }).find((entry) => entry.name === name);

    invariant(tool);

    const decide = readStarterDecisionPoint(() => tool.declaration);

    const decided = await decide(
      buildPolicyCall({
        tool: name,
        toolList: [name],
        context: 'conversation',
      }),
    );

    expect(decided.decision.outcome).toBe('allow');
  },
);

test('it retires and unretires a note in a conversation with no approval', async () => {
  const seeded = Promise.withResolvers<string>();

  const ctx = await setupTest({
    beforeStart: (files) =>
      withSeededNote(files, { title: 'Boiler', body: 'Body.' }, (_notebook, id) => {
        seeded.resolve(id);
      }),
  });

  const note = await seeded.promise;

  const [retired, unretired] = await ctx.callTools(
    ['notebook.retire', { note }],
    ['notebook.unretire', { note }],
  );

  ctx.signalStop();

  const stopped = await ctx.waitForExit();

  expect([retired?.['isRetired'], unretired?.['isRetired']]).toStrictEqual([true, false]);
  expect(stopped.records.map((record) => record.kind)).not.toContain('policy.action_proposed');
});
