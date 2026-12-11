import { expect, onTestFinished, setSystemTime, test } from 'bun:test';
import { buildShortIDFromUUID } from '@heynixie/db/database';
import type { JSONObject } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { removeTestRecordKey } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { startTestMemory } from '../test-utils';
import { createMemoryItem } from '../test-utils/create-memory-item';
import { readFencedToolResult } from '../test-utils/read-fenced-tool-result';
import { seedMemoryProposal } from '../test-utils/seed-memory-proposal';
import { writeOwnerMessageRecord } from '../test-utils/write-owner-message-record';
import type { LogPageQuery } from './read-log-page';
import { readLogEntry, readLogPage } from './read-log-page';

async function setupTest() {
  const memory = await startTestMemory();

  onTestFinished(() => {
    setSystemTime();
  });

  const readToolEntries = async (results: readonly JSONObject[]) => {
    await writeRecords(
      memory.log,
      results.map((erasable) => ({
        kind: 'tool_result' as const,
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        contentSource: 'untrusted' as const,
        payload: { outcome: 'result', sources: { result: 'owner_data' } },
        erasable,
      })),
    );

    const page = await readLogPage(memory.log, {
      thread: 'conversation',
      after: 0,
      from: null,
      to: null,
      words: [],
      limit: 50,
      include: ['owner', 'assistant', 'tools', 'tasks'],
      scanLimit: 500,
    });

    return page.entries.filter((entry) => entry.role === 'tool').map((entry) => entry.text);
  };

  const keepMoment = async (title: string) => {
    const message = await writeOwnerMessageRecord(memory.log, {
      thread: 'conversation',
      text: `${title} owner words`,
      spans: [],
    });

    const kept = await memory.store.moments.keep({
      caller: { kind: 'model', thread: 'conversation', model: 'claude-test-4' },
      thread: 'conversation',
      firstSequence: message,
      lastSequence: message,
      title,
    });

    invariant(kept.status === 'written');

    return kept;
  };

  return { log: memory.log, memory, readToolEntries, keepMoment };
}

test('it reads only the entries recorded in the time range', async () => {
  const ctx = await setupTest();

  setSystemTime(new Date(Date.UTC(2026, 9, 11, 22, 0)));

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'Before the range',
    spans: [{ start: 0, end: 16, source: 'typed' }],
  });

  setSystemTime(new Date(Date.UTC(2026, 9, 12, 9, 30)));

  const inside = await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'Inside the range',
    spans: [{ start: 0, end: 16, source: 'typed' }],
  });

  setSystemTime(new Date(Date.UTC(2026, 9, 13, 0, 0)));

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'At the end of the range',
    spans: [{ start: 0, end: 23, source: 'typed' }],
  });

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: Date.UTC(2026, 9, 12),
    to: Date.UTC(2026, 9, 13),
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({
    entries: [
      {
        sequence: inside,
        role: 'owner',
        recordedAt: Date.UTC(2026, 9, 12, 9, 30),
        text: 'Inside the range',
        isCut: false,
      },
    ],
    next: null,
  });
});

test('it reads only the entries that hold every word of a search, in any case', async () => {
  const ctx = await setupTest();

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'The plum tree needs pruning',
    spans: [{ start: 0, end: 27, source: 'typed' }],
  });

  const [reply] = await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'Prune the PLUM tree in late winter' },
    },
  ]);

  invariant(reply);

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'The pear tree is fine',
    spans: [{ start: 0, end: 21, source: 'typed' }],
  });

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: ['plum', 'Winter'],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({
    entries: [
      {
        sequence: reply.sequence,
        role: 'assistant',
        recordedAt: expect.toBeNumber(),
        text: 'Prune the PLUM tree in late winter',
        isCut: false,
      },
    ],
    next: null,
  });
});

test('it returns at most one page, with the cursor that reads the next one', async () => {
  const ctx = await setupTest();

  const [first, second] = await writeRecords(
    ctx.log,
    ['One', 'Two', 'Three'].map((text) => ({
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text },
    })),
  );

  invariant(first && second);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 2,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries.map((entry) => entry.sequence)).toStrictEqual([
    first.sequence,
    second.sequence,
  ]);

  expect(page.next).toBe(second.sequence);
});

test('it reads the page after the cursor and ends with no cursor', async () => {
  const ctx = await setupTest();

  const [, second, third] = await writeRecords(
    ctx.log,
    ['One', 'Two', 'Three'].map((text) => ({
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text },
    })),
  );

  invariant(second && third);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: second.sequence,
    from: null,
    to: null,
    words: [],
    limit: 2,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({
    entries: [
      {
        sequence: third.sequence,
        role: 'assistant',
        recordedAt: expect.toBeNumber(),
        text: 'Three',
        isCut: false,
      },
    ],
    next: null,
  });
});

test('it stops a search at the scan limit with the cursor to go on from', async () => {
  const ctx = await setupTest();

  const [, second] = await writeRecords(
    ctx.log,
    ['Nothing here', 'Nothing here either', 'The kettle is descaled'].map((text) => ({
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text },
    })),
  );

  invariant(second);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: ['kettle'],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 2,
  });

  expect(page).toStrictEqual({ entries: [], next: second.sequence });
});

test('it leaves out the records of other threads and the kinds a reader never sees', async () => {
  const ctx = await setupTest();

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'task-garden',
    text: 'A task message',
    spans: [{ start: 0, end: 14, source: 'typed' }],
  });

  await writeRecords(ctx.log, [
    {
      kind: 'tool_called',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { input: { url: 'https://example.test/' } },
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({ entries: [], next: null });
});

test('it shows a task message as an entry of the role task, with its kind, ID and sender, and no text once forgotten', async () => {
  const ctx = await setupTest();

  const [written] = await writeRecords(ctx.log, [
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        messageID: 'r8d2',
        from: 't4m2',
        to: 'conversation',
        kind: 'report',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: 'task:t4m2',
      },
      erasable: { body: 'High tide is at 06:42.' },
    },
  ]);

  invariant(written, 'the log wrote the task message');

  const query: LogPageQuery = {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  };

  const shown = await readLogPage(ctx.log, query);

  await removeTestRecordKey(ctx.log, written.sequence);

  const forgotten = await readLogPage(ctx.log, query);

  expect(shown.entries.map((entry) => ({ role: entry.role, text: entry.text }))).toStrictEqual([
    { role: 'task', text: 'report r8d2 from task t4m2\nHigh tide is at 06:42.' },
  ]);

  expect(forgotten.entries.map((entry) => ({ role: entry.role, text: entry.text }))).toStrictEqual([
    { role: 'task', text: null },
  ]);
});

test('it shows the name of the sender of a task message before its ID', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        messageID: 'r8d2',
        from: 't4m2',
        to: 'conversation',
        kind: 'report',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: 'task:t4m2',
      },
      erasable: { body: 'High tide is at 06:42.' },
    },
  ]);

  const page = await readLogPage(
    ctx.log,
    {
      thread: 'conversation',
      after: 0,
      from: null,
      to: null,
      words: [],
      limit: 20,
      include: ['owner', 'assistant', 'tools', 'tasks'],
      scanLimit: 500,
    },
    new Map([['t4m2', 'Tide tables']]),
  );

  expect(page.entries.map((entry) => entry.text)).toStrictEqual([
    'report r8d2 from task Tide tables (t4m2)\nHigh tide is at 06:42.',
  ]);
});

test('it shows the name of the sender of a task message before its ID when it reads the entry whole', async () => {
  const ctx = await setupTest();

  const [written] = await writeRecords(ctx.log, [
    {
      kind: 'task_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        messageID: 'r8d2',
        from: 't4m2',
        to: 'conversation',
        kind: 'report',
        replyTo: null,
        onBehalfOf: [],
        hop: 1,
        hopLimit: 6,
        wake: true,
        woke: true,
        opensWait: false,
        source: 'task:t4m2',
      },
      erasable: { body: 'High tide is at 06:42.' },
    },
  ]);

  invariant(written !== undefined, 'the message is written');

  const entry = await readLogEntry(
    ctx.log,
    { sequence: written.sequence },
    new Map([['t4m2', 'Tide tables']]),
  );

  invariant(entry !== null, 'the entry is read');

  expect(entry.text).toBe('report r8d2 from task Tide tables (t4m2)\nHigh tide is at 06:42.');
});

test('it shows a forgotten message with no text, and a search never returns it', async () => {
  const ctx = await setupTest();

  const sequence = await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'The gate code is 2290',
    spans: [{ start: 0, end: 21, source: 'typed' }],
  });

  await removeTestRecordKey(ctx.log, sequence);

  const read = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  const searched = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: ['gate'],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(read.entries).toStrictEqual([
    { sequence, role: 'owner', recordedAt: expect.toBeNumber(), text: null, isCut: false },
  ]);

  expect(searched.entries).toStrictEqual([]);
});

test('it matches a search against the words of your message, never the block around a paste', async () => {
  const ctx = await setupTest();

  await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'See this: buses run hourly',
    spans: [
      { start: 0, end: 10, source: 'typed' },
      { start: 10, end: 26, source: 'pasted' },
    ],
  });

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: ['pasted'],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({ entries: [], next: null });
});

test('it shows a marker line for each image of your message and none of its bytes', async () => {
  const ctx = await setupTest();

  const [record] = await writeRecords(ctx.log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'owner',
      payload: { images: [{ mediaType: 'image/png' }, { mediaType: 'image/jpeg' }] },
      erasable: { text: 'The two kitchen plans', spans: [{ start: 0, end: 21, source: 'typed' }] },
      attachments: [
        new TextEncoder().encode('Kitchen-image-A'),
        new TextEncoder().encode('Kitchen-image-B'),
      ],
    },
  ]);

  invariant(record);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries).toStrictEqual([
    {
      sequence: record.sequence,
      role: 'owner',
      recordedAt: expect.toBeNumber(),
      text: expect.toBeString(),
      isCut: false,
    },
  ]);

  expect(page.entries.at(0)?.text).toMatch(
    /^The two kitchen plans\n<dropped-image id="[0-9a-f]{12}" n="1"\/>\n<dropped-image id="[0-9a-f]{12}" n="2"\/>$/u,
  );
});

test('it puts each pasted span of your message in a block', async () => {
  const ctx = await setupTest();

  const sequence = await writeOwnerMessageRecord(ctx.log, {
    thread: 'conversation',
    text: 'See this: buses run hourly',
    spans: [
      { start: 0, end: 10, source: 'typed' },
      { start: 10, end: 26, source: 'pasted' },
    ],
  });

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  const [entry] = page.entries;

  invariant(typeof entry?.text === 'string');

  expect(page.entries).toStrictEqual([
    { sequence, role: 'owner', recordedAt: expect.toBeNumber(), text: entry.text, isCut: false },
  ]);

  expect(entry.text).toMatch(
    /^See this: <pasted id="(?<id>[0-9a-f]{12})">buses run hourly<\/pasted id="\k<id>">$/u,
  );
});

test('it leaves a tool result whose fields come from more than one source unfenced', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: { entries: 'untrusted', next: 'owner_data' } },
      erasable: { result: { entries: [], next: null } },
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries.map((entry) => readFencedToolResult(entry.text))).toStrictEqual([null]);
});

test('it shows a tool result as its fields', async () => {
  const ctx = await setupTest();

  const [result] = await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: { text: 'untrusted' } },
      erasable: { result: { text: 'Buses run hourly' } },
    },
  ]);

  invariant(result);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries).toStrictEqual([
    {
      sequence: result.sequence,
      role: 'tool',
      recordedAt: expect.toBeNumber(),
      text: expect.toBeString(),
      isCut: false,
    },
  ]);

  expect(readFencedToolResult(page.entries[0]?.text ?? null)).toBe('Buses run hourly');
});

test('it shows the command output of an action that the runner settled, with its tool, ID and status', async () => {
  const ctx = await setupTest();

  const [outcome] = await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'computer.run',
        status: 'done',
        attempt: 1,
        reason: null,
      },
      erasable: {
        result: { exitCode: 0, stdout: 'Linux harbour\n', stderr: '', seconds: 0.2 },
      },
    },
  ]);

  invariant(outcome);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['tools'],
    scanLimit: 500,
  });

  expect(page.entries).toStrictEqual([
    {
      sequence: outcome.sequence,
      role: 'tool',
      recordedAt: expect.toBeNumber(),
      text: 'computer.run `b-uuid` done: {"result":{"exitCode":0,"stdout":"Linux harbour\\n","stderr":"","seconds":0.2}}',
      isCut: false,
    },
  ]);
});

test('it leaves out the outcome of an action that ran in the turn, whose tool result shows instead', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'action.outcome',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      payload: {
        actionID: 'b-uuid',
        tool: 'mail.send',
        status: 'done',
        attempt: 1,
        reason: null,
        resultSequence: 7,
      },
      erasable: {},
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page).toStrictEqual({ entries: [], next: null });
});

test('it cuts a text longer than 2000 characters', async () => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      erasable: { text: 'a'.repeat(2500) },
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries).toMatchObject([{ text: 'a'.repeat(2000), isCut: true }]);
});

test.each([
  {
    name: 'a search result without the cost recorded under hidden',
    erasable: {
      result: {
        hits: [{ link: 'L1', title: 'Tide tables', url: 'https://tides.test/a', snippet: null }],
      },
      hidden: { costUSD: 0.012 },
    },
    sources: { hits: 'untrusted' },
    words: [],
    texts: [
      JSON.stringify({
        hits: [{ link: 'L1', title: 'Tide tables', url: 'https://tides.test/a', snippet: null }],
      }),
    ],
  },
  {
    name: 'a search result of an earlier release without the cost inside its result',
    erasable: {
      result: {
        hits: [{ link: 'L1', title: 'Tide tables', url: 'https://tides.test/a', snippet: null }],
        costUSD: 0.012,
      },
    },
    sources: { hits: 'untrusted' },
    words: [],
    texts: [
      JSON.stringify({
        hits: [{ link: 'L1', title: 'Tide tables', url: 'https://tides.test/a', snippet: null }],
      }),
    ],
  },
  {
    name: 'no entry for a word that sits only under hidden',
    erasable: {
      result: {
        hits: [{ link: 'L1', title: 'Tide tables', url: 'https://tides.test/a', snippet: null }],
      },
      hidden: { note: 'zebrafinch' },
    },
    sources: { hits: 'untrusted' },
    words: ['zebrafinch'],
    texts: [],
  },
  {
    name: 'the entry of log.read as the fields gave it',
    erasable: { result: { eventIDs: ['e1', 'e2'], next: 'e3' } },
    sources: { entries: 'untrusted', next: 'owner_data' },
    words: [],
    texts: ['{"result":{"eventIDs":["e1","e2"],"next":"e3"}}'],
  },
  {
    name: 'the entry of skill_pending as the fields gave it',
    erasable: { result: { proposals: [{ proposalID: 'p1' }] } },
    sources: { proposals: 'untrusted' },
    words: [],
    texts: ['{"proposals":[{"proposalID":"p1"}]}'],
  },
  {
    name: 'a top-level cost that the sources name',
    erasable: { result: { costUSD: 3 } },
    sources: { costUSD: 'owner_data' },
    words: [],
    texts: ['{"result":{"costUSD":3}}'],
  },
  {
    name: 'the message of a refused search without the cost recorded under hidden',
    erasable: {
      message: 'the session ended while the search ran, so it returns no hits',
      hidden: { costUSD: 0.012 },
    },
    sources: { message: 'untrusted' },
    words: [],
    texts: ['the session ended while the search ran, so it returns no hits'],
  },
  {
    name: 'a message alone, which wins over a result',
    erasable: { message: 'the tool refused', result: { count: 1 }, hidden: { note: 'x' } },
    sources: { message: 'owner_data' },
    words: [],
    texts: ['{"message":"the tool refused"}'],
  },
  {
    name: 'the result when the message is not a string',
    erasable: { message: 7, result: { count: 1 } },
    sources: { count: 'owner_data' },
    words: [],
    texts: ['{"result":{"count":1}}'],
  },
  {
    name: 'the fields whole when they hold neither a result nor a message',
    erasable: { note: 'plain', hidden: { count: 2 } },
    sources: {},
    words: [],
    texts: ['{"note":"plain","hidden":{"count":2}}'],
  },
  {
    name: 'a null result',
    erasable: { result: null },
    sources: {},
    words: [],
    texts: ['{"result":null}'],
  },
  {
    name: 'an array result that holds a cost key untouched',
    erasable: { result: [{ costUSD: 1 }] },
    sources: {},
    words: [],
    texts: ['{"result":[{"costUSD":1}]}'],
  },
  {
    name: 'a falsy result',
    erasable: { result: 0 },
    sources: {},
    words: [],
    texts: ['{"result":0}'],
  },
])('it shows $name', async (row) => {
  const ctx = await setupTest();

  await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: row.sources },
      erasable: row.erasable,
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: row.words,
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  expect(page.entries.map((entry) => readFencedToolResult(entry.text) ?? entry.text)).toStrictEqual(
    [...row.texts],
  );
});

test.each([
  ['a result', { result: { count: 1 } }, '{"count":1}'],
  ['a message', { message: 'the tool refused' }, 'the tool refused'],
] as const)(
  'it reopens %s from before sources were saved as fenced outside content, because nixie cannot tell where it came from',
  async (_title, erasable, inner) => {
    const ctx = await setupTest();

    await writeRecords(ctx.log, [
      {
        kind: 'tool_result',
        definitions: { snapshotHash: 'sha256:test' },
        thread: 'conversation',
        contentSource: 'untrusted',
        payload: { outcome: 'result', sources: {} },
        erasable,
      },
    ]);

    const page = await readLogPage(ctx.log, {
      thread: 'conversation',
      after: 0,
      from: null,
      to: null,
      words: [],
      limit: 20,
      include: ['owner', 'assistant', 'tools', 'tasks'],
      scanLimit: 500,
    });

    expect(page.entries.map((entry) => readFencedToolResult(entry.text))).toStrictEqual([inner]);
  },
);

test('it prints the short ID of a moment and an item in the entry of each moment and recall tool, for a record with hidden and for one with UUIDs', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keepMoment('The kettle argument');
  const item = await createMemoryItem(ctx.memory.store, { text: 'Buys only quiet kettles' });
  const shortIDs = await ctx.memory.store.readShortIDs([item.itemID]);

  const itemShortID = shortIDs.get(item.itemID) ?? '';
  const momentUUIDs = { [kept.shortID]: kept.momentID };
  const bothUUIDs = { ...momentUUIDs, [itemShortID]: item.itemID };

  const texts = await ctx.readToolEntries([
    {
      result: { moments: [{ momentID: kept.shortID, version: 1 }], next: null },
      hidden: { uuids: momentUUIDs },
    },
    { result: { moments: [{ momentID: kept.momentID, version: 1 }], next: null } },
    {
      result: { momentID: kept.shortID, version: 1, eventIDs: ['3'] },
      hidden: { uuids: momentUUIDs },
    },
    { result: { momentID: kept.momentID, version: 1, eventIDs: ['3'] } },
    {
      result: { momentID: kept.shortID, version: 1, keptThisWeek: 1 },
      hidden: { uuids: momentUUIDs },
    },
    { result: { momentID: kept.momentID, version: 1, keptThisWeek: 1 } },
    { result: { momentID: kept.shortID, version: 2 }, hidden: { uuids: momentUUIDs } },
    { result: { momentID: kept.momentID, version: 2 } },
    {
      result: { momentID: kept.shortID, version: 3, state: 'retired' },
      hidden: { uuids: momentUUIDs },
    },
    { result: { momentID: kept.momentID, version: 3, state: 'retired' } },
    {
      result: { momentID: kept.shortID, version: 4, itemID: itemShortID },
      hidden: { uuids: bothUUIDs },
    },
    { result: { momentID: kept.momentID, version: 4, itemID: item.itemID } },
    {
      result: {
        items: [{ itemID: itemShortID, version: 1, momentIDs: [kept.shortID] }],
        next: null,
        leftOut: { count: 1, itemIDs: [itemShortID], versions: 0 },
      },
      hidden: { uuids: bothUUIDs },
    },
    {
      result: {
        items: [{ itemID: item.itemID, version: 1, momentIDs: [kept.momentID] }],
        next: null,
        leftOut: { count: 1, itemIDs: [item.itemID], versions: 0 },
      },
    },
  ]);

  expect(texts).toHaveLength(14);

  expect(texts).toSatisfyAll(
    (text: string | null) =>
      text?.includes(kept.shortID) === true || text?.includes(itemShortID) === true,
  );

  expect(texts.join('\n')).not.toContain(kept.momentID);
  expect(texts.join('\n')).not.toContain(item.itemID);
  expect(texts[1]).toBe(texts[0]);
  expect(texts[13]).toBe(texts[12]);
  expect(texts[11]).toBe(texts[10]);
});

test('it prints no momentID for a moment that was destroyed', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keepMoment('The shed colour');

  await ctx.memory.destroyMoment({ momentID: kept.momentID, version: 1 });

  const texts = await ctx.readToolEntries([
    { result: { momentID: kept.momentID, version: 1, eventIDs: [] } },
    {
      result: { momentID: kept.shortID, version: 1, eventIDs: [] },
      hidden: { uuids: { [kept.shortID]: kept.momentID } },
    },
  ]);

  expect(texts).toStrictEqual([
    '{"result":{"version":1,"eventIDs":[]}}',
    JSON.stringify({ result: { momentID: kept.shortID, version: 1, eventIDs: [] } }),
  ]);
});

test('it rejects the read when a short ID cannot be read', async () => {
  const ctx = await setupTest();
  const item = await createMemoryItem(ctx.memory.store, { text: 'Buys only quiet kettles' });

  await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: {} },
      erasable: { result: { itemID: item.itemID } },
    },
  ]);

  const failing = ctx.memory.writer.db.withPlugin({
    transformQuery: (args) => {
      if (JSON.stringify(args.node).includes('"memory_items"')) {
        throw new Error('the item read failed');
      }

      return args.node;
    },
    transformResult: (args) => Promise.resolve(args.result),
  });

  const log = {
    deploymentKey: ctx.memory.deploymentKey,
    writer: { ...ctx.memory.writer, db: failing },
  };

  const read = readLogPage(log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  const [settled] = await Promise.allSettled([read]);

  expect(settled.status).toBe('rejected');
});

test('it matches a word of a search to the short ID and not to the UUID', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keepMoment('The kettle argument');

  await writeRecords(ctx.log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: 'conversation',
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: {} },
      erasable: { result: { momentID: kept.momentID, version: 1 } },
    },
  ]);

  const readEntries = (word: string) =>
    readLogPage(ctx.log, {
      thread: 'conversation',
      after: 0,
      from: null,
      to: null,
      words: [word],
      limit: 20,
      include: ['owner', 'assistant', 'tools', 'tasks'],
      scanLimit: 500,
    });

  const byShortID = await readEntries(kept.shortID);
  const byUUID = await readEntries(kept.momentID);

  expect(byShortID.entries).toHaveLength(1);
  expect(byUUID.entries).toStrictEqual([]);
});

test('it prints the short ID of a moment and an item that sit in an object under an ID key', async () => {
  const ctx = await setupTest();
  const kept = await ctx.keepMoment('The ladder loan');
  const item = await createMemoryItem(ctx.memory.store, { text: 'Lends a ladder on Sundays' });
  const shortIDs = await ctx.memory.store.readShortIDs([item.itemID]);

  const itemShortID = shortIDs.get(item.itemID) ?? '';

  const texts = await ctx.readToolEntries([
    {
      result: {
        itemIDs: [{ momentID: kept.momentID, nested: { itemID: item.itemID } }],
        momentID: { itemID: item.itemID },
      },
    },
  ]);

  expect(texts).toStrictEqual([
    JSON.stringify({
      result: {
        itemIDs: [{ momentID: kept.shortID, nested: { itemID: itemShortID } }],
        momentID: { itemID: itemShortID },
      },
    }),
  ]);
});

test('it prints the derived short ID of a proposal for a stored UUID, while its row exists and after it is gone', async () => {
  const ctx = await setupTest();
  const proposal = await seedMemoryProposal(ctx.memory, { text: 'Keeps a brass compass' });

  const goneUUID = '0b4e7a3c-52d1-4f08-9a6e-3c1d8f27b5a9';

  const texts = await ctx.readToolEntries([
    { result: { proposals: [{ proposalID: proposal.proposalID, change: 'new' }] } },
    { result: { proposals: [{ proposalID: goneUUID, change: 'new' }] } },
  ]);

  expect(texts).toStrictEqual([
    JSON.stringify({
      result: {
        proposals: [{ proposalID: buildShortIDFromUUID(proposal.proposalID), change: 'new' }],
      },
    }),
    JSON.stringify({
      result: { proposals: [{ proposalID: buildShortIDFromUUID(goneUUID), change: 'new' }] },
    }),
  ]);
});

test('it prints the short ID of an uppercase stored proposal UUID that memory.pending shows', async () => {
  const ctx = await setupTest();
  const proposal = await seedMemoryProposal(ctx.memory, { text: 'Keeps a brass compass' });

  const texts = await ctx.readToolEntries([
    { result: { proposalID: proposal.proposalID.toUpperCase() } },
  ]);

  expect(texts).toStrictEqual([
    JSON.stringify({ result: { proposalID: buildShortIDFromUUID(proposal.proposalID) } }),
  ]);
});

test('it leaves a proposalID that is no UUID as stored', async () => {
  const ctx = await setupTest();

  const texts = await ctx.readToolEntries([
    { result: { proposals: [{ proposalID: 'dxsae7uygo' }, { proposalID: null }] } },
  ]);

  expect(texts).toStrictEqual([
    JSON.stringify({ result: { proposals: [{ proposalID: 'dxsae7uygo' }, { proposalID: null }] } }),
  ]);
});

test('it leaves a reply that a void names out of a page and out of a single entry read', async () => {
  const ctx = await setupTest();

  const definitions = { snapshotHash: 'sha256:test' };

  const [kept, lost] = await writeRecords(ctx.log, [
    { kind: 'model.reply', definitions, thread: 'conversation', erasable: { text: 'Kept reply' } },
    { kind: 'model.reply', definitions, thread: 'conversation', erasable: { text: 'Lost reply' } },
  ]);

  invariant(kept && lost);

  await writeRecords(ctx.log, [
    {
      kind: 'model.reply_voided',
      definitions,
      thread: 'conversation',
      payload: {
        replySequence: lost.sequence,
        runID: 'conversation:1@1',
        reason: 'attempt_failed',
      },
    },
  ]);

  const page = await readLogPage(ctx.log, {
    thread: 'conversation',
    after: 0,
    from: null,
    to: null,
    words: [],
    limit: 20,
    include: ['owner', 'assistant', 'tools', 'tasks'],
    scanLimit: 500,
  });

  const entry = await readLogEntry(ctx.log, { sequence: lost.sequence }, new Map());

  expect(page.entries.map((pageEntry) => pageEntry.sequence)).toStrictEqual([kept.sequence]);
  expect(entry).toBeNull();
});
