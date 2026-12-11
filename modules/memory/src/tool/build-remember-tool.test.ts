import { expect, test } from 'bun:test';
import { deriveJSONSchema } from '@heynixie/tools/definition';
import { createFakeClock } from '@zgeoff/testing/clock';
import { z } from 'zod';
import { startTestMemory } from '../test-utils';
import { buildMockToolContext } from '../test-utils/build-mock-tool-context';
import { seedBegunPurge } from '../test-utils/seed-begun-purge';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import { writeToolResultRecord } from '../test-utils/write-tool-result-record';
import type { MemoryTables } from '../types';
import { buildRememberTool } from './build-remember-tool';

test('it stores a fact with the end time it is given, as a time in UTC', async () => {
  const memory = await startTestMemory({
    clock: createFakeClock({ startMs: Date.parse('2026-10-19T08:30:00Z') }),
  });

  const message = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: "I'm in Lisbon this week",
    spans: [{ start: 0, end: 23, source: 'typed' }],
  });

  await buildRememberTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.remember',
      input: {
        gist: 'a gist',
        topic: 'a topic',
        text: 'Is in Lisbon this week',
        eventIDs: [String(message)],
        until: '2026-10-25T23:59:59+00:00',
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const item = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('until')
    .executeTakeFirstOrThrow();

  expect(item.until).toBe(Date.parse('2026-10-25T23:59:59Z'));
});

test('it refuses an end time that names no real day, and writes nothing', async () => {
  const memory = await startTestMemory();

  const outcome = await buildRememberTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.remember',
      input: {
        gist: 'a gist',
        topic: 'a topic',
        text: 'Is in Lisbon until the end of the month',
        eventIDs: ['1'],
        until: '2026-02-31T23:59:59+00:00',
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const items = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(outcome).toStrictEqual({
    status: 'error',
    message:
      'until 2026-02-31T23:59:59+00:00 is not a real ISO time with an offset, such as 2026-10-19T23:59:59+01:00',
  });

  expect(items).toStrictEqual([]);
});

test('it answers an end time that has passed with a tool error', async () => {
  const memory = await startTestMemory({
    clock: createFakeClock({ startMs: Date.parse('2026-10-26T08:30:00Z') }),
  });

  const message = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: "I'm in Lisbon this week",
    spans: [{ start: 0, end: 23, source: 'typed' }],
  });

  const outcome = await buildRememberTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.remember',
      input: {
        gist: 'a gist',
        topic: 'a topic',
        text: 'Is in Lisbon this week',
        eventIDs: [String(message)],
        until: '2026-10-25T23:59:59+00:00',
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  expect(outcome).toStrictEqual({
    status: 'error',
    message: 'the end time 2026-10-25T23:59:59.000Z has passed; it is now 2026-10-26T08:30:00.000Z',
  });
});

test('it answers a cited event whose forget began with UNKNOWN_EVENT, and writes nothing', async () => {
  const memory = await startTestMemory();

  const sequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'I grow chillies on the windowsill',
    spans: [{ start: 0, end: 33, source: 'typed' }],
  });

  await seedBegunPurge(memory.log, { recordSequence: sequence, itemIDs: [] });

  const outcome = await buildRememberTool(memory.store).run(
    {
      callID: 'call-1',
      tool: 'memory.remember',
      input: {
        gist: 'a gist',
        topic: 'a topic',
        text: 'Grows chillies on the windowsill',
        eventIDs: [`#${String(sequence)}`],
      },
      toolUseID: null,
    },
    buildMockToolContext(),
  );

  const items = await memory.writer.db
    .$extendTables<MemoryTables>()
    .selectFrom('memory_items')
    .select('item_id')
    .execute();

  expect(outcome).toStrictEqual({
    status: 'ok',
    result: { status: 'error', code: 'UNKNOWN_EVENT', eventIDs: [String(sequence)] },
    isError: true,
    refusalCode: 'UNKNOWN_EVENT',
  });

  expect(items).toStrictEqual([]);
});

test('it describes memory.remember with no word about pinning, and takes no pin input', async () => {
  const memory = await startTestMemory();

  const tool = buildRememberTool(memory.store);

  expect(tool.description).not.toMatch(/\bpin/iu);
  expect(JSON.stringify(tool.input)).not.toInclude('"pin"');
});

test('it takes eventIDs and no quote or event ID of its own', async () => {
  const memory = await startTestMemory();

  const schema = z
    .object({ properties: z.record(z.string(), z.unknown()) })
    .parse(deriveJSONSchema(buildRememberTool(memory.store).input, 'input'));

  const names = Object.keys(schema.properties);

  expect(names).toContain('eventIDs');
  expect(names).not.toContain('quote');
  expect(names).not.toContain('eventID');
});

test('it gives a rule the subject of the write, and the sources of the step when it cites none new', async () => {
  const memory = await startTestMemory();

  const input = {
    text: 'Takes coffee black',
    gist: 'black coffee',
    topic: 'food',
    eventIDs: ['1'],
  };

  const facts = await buildRememberTool(memory.store).resolvePolicyFacts?.(
    input,
    buildMockToolContext({ thread: 'task-1' }),
  );

  expect(facts).toStrictEqual({
    status: 'ok',
    args: { ...input, subject: 'owner' },
    sources: [],
  });
});

test('it gives a rule the outside source when it cites a tool result in an owner-only turn', async () => {
  const memory = await startTestMemory();

  const result = await writeToolResultRecord(memory.log, {
    thread: 'conversation',
    tool: 'mail.read',
    page: 'Your parcel ships on Friday',
  });

  const facts = await buildRememberTool(memory.store).resolvePolicyFacts?.(
    {
      text: 'A parcel ships on Friday',
      gist: 'parcel',
      topic: 'post',
      eventIDs: [String(result)],
    },
    buildMockToolContext({
      session: {
        key: 'session-1',
        invalidatedThrough: 0,
        policy: {
          context: 'conversation',
          definitionID: null,
          turnMessageSequence: 1,
          onBehalfOf: [],
          sources: ['owner'],
        },
      },
    }),
  );

  expect(facts).toMatchObject({ status: 'ok', sources: ['outside', 'owner'] });
});

test('it gives a rule the owner source of a photo the call names but leaves out of eventIDs', async () => {
  const memory = await startTestMemory();

  const photo = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: 'This is my rowing boat',
    spans: [{ start: 0, end: 22, source: 'typed' }],
    images: ['image/png'],
  });

  const result = await writeToolResultRecord(memory.log, {
    thread: 'task-1',
    tool: 'mail.read',
    page: 'The boat club meets on Sundays',
  });

  const facts = await buildRememberTool(memory.store).resolvePolicyFacts?.(
    {
      text: 'Owns a rowing boat',
      gist: 'rowing boat',
      topic: 'hobbies',
      eventIDs: [String(result)],
      image: { eventID: String(photo), number: 1 },
    },
    buildMockToolContext({ thread: 'task-1' }),
  );

  expect(facts).toMatchObject({ status: 'ok', sources: ['outside', 'owner'] });
});

test('it refuses a text over the limit of its subject with the limit in the message', async () => {
  const memory = await startTestMemory();

  const facts = buildRememberTool(memory.store).resolvePolicyFacts?.(
    { text: 'b'.repeat(2001), gist: 'g', topic: 't', eventIDs: ['1'] },
    buildMockToolContext(),
  );

  await expect(facts).resolves.toMatchObject({
    status: 'error',
    message: expect.stringContaining('2,000'),
  });
});
