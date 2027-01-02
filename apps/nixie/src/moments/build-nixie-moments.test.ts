import { expect, test } from 'bun:test';
import { join } from 'node:path';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import type { OutputOf } from '@heynixie/contract';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import { readRecalled } from '@heynixie/memory/test-utils';
import { readTableRows } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startAssistantTestHost } from '../loop/test-utils/start-assistant-test-host.ts';
import { buildAssistantMemory } from '../test-utils/build-assistant-memory.ts';
import { getTestAgent } from '../test-utils/get-test-agent.ts';

type ReadMoment = OutputOf<'moments.read'>;

async function setupTest() {
  const testHost = await startAssistantTestHost();

  const you = testHost.nixie.you;
  const scripted = testHost.scripted;
  const readMessages = () => scripted.requests.flatMap((request) => request.messages);
  const sender = z.object({ agentID: z.optional(z.string()) });

  const logEntry = z.object({
    messageID: z.string().regex(/^(?:msg|cvm)_[a-z0-9]{4}$/u),
    who: z.string(),
    text: z.string().nullable(),
    sentBy: sender.optional(),
  });

  const logPage = z.object({ entries: z.array(logEntry) });

  const waitForReply = async (count: number, reply: string) => {
    await waitFor(() => {
      expect(scripted.requests.length).toBeGreaterThanOrEqual(count);
    });

    await waitFor(async () => {
      const read = await you.act('conversation.read', {});

      const newest = read.kind === 'done' ? read.value.at(-1) : undefined;

      expect(newest).toMatchObject({ state: 'present', text: reply });
    });
  };

  const ctx = {
    you,
    host: testHost.nixie.host,
    actors: testHost.nixie.actors,
    listAgents: testHost.nixie.listAgents,
    scripted,
    advanceClock: testHost.advanceClock,

    isInNewestRequest: (words: string) =>
      JSON.stringify(scripted.requests.at(-1)?.messages).includes(words),

    // The kind of each event of the log that holds the words, once it is opened.
    listKindsHolding: async (words: string) => {
      const path = join(testHost.folder, `log-${crypto.randomUUID()}.db`);

      const written = await testHost.nixie.hostCommands.act('log.export', { path });

      invariant(written.kind === 'done', `the export ended ${written.kind}`);

      const rows = readTableRows(path, 'events');
      const withheld = rows.filter((row) => row['payload_status'] === 'withheld');

      invariant(
        withheld.every((row) => row['kind'] === 'secrets.secret-stored'),
        'the export left out no text but the secrets that nixie stores',
      );

      return rows.filter((row) => JSON.stringify(row).includes(words)).map((row) => row['kind']);
    },

    // The first match in the newest result of a tool of each pattern, by its id group.
    readShown: (tool: string, ...patterns: readonly RegExp[]) => {
      const result = readMessages().findLast((one) => one.role === 'result' && one.name === tool);

      invariant(result?.role === 'result', `the model read a result of ${tool}`);

      return patterns.map((pattern) => pattern.exec(result.text)?.groups?.['id'] ?? null);
    },

    readLogMessageID: (words: string, who: 'user' | 'assistant') => {
      const result = readMessages().findLast(
        (one) => one.role === 'result' && one.name === 'log_read',
      );

      invariant(result?.role === 'result' && !result.isError, 'the model read the log');

      const [json = '', ...blocks] = result.text.split('\n');
      const page = logPage.parse(JSON.parse(json));

      const entry = page.entries.find((one) => {
        if (one.who !== who) {
          return false;
        }

        if (who === 'user') {
          return one.text === words;
        }

        const blockID = /^\(text from a model, in the block (?<id>[^)]+)\)$/u.exec(one.text ?? '')
          ?.groups?.['id'];

        if (blockID === undefined) {
          return false;
        }

        return blocks.includes(`<model-text id="${blockID}">${words}</model-text id="${blockID}">`);
      });

      invariant(entry !== undefined, 'the log shows the requested message');

      if (who === 'assistant') {
        expect(entry.sentBy?.agentID).toMatch(/^agn_[a-z0-9]{4}$/u);
      }

      return entry.messageID;
    },

    // Posts what a memory can cite, and returns the short ID that the model reads for it.
    postSource: async () => {
      const count = scripted.requests.length + 1;

      scripted.push({ text: 'Which bed?' });

      const posted = await you.act('conversation.post', { text: 'I moved the beans.' });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

      await waitForReply(count, 'Which bed?');

      const shown = JSON.stringify(scripted.requests.at(-1)?.messages);
      const shortID = /(?<id>msg_[a-z0-9]{4})/u.exec(shown)?.groups?.['id'];

      invariant(shortID !== undefined, 'the model read the ID of your message');

      return shortID;
    },

    // Uploads a picture and sends it with your words.
    postPicture: async (text: string, reply: string) => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');
      const made = await you.act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

      invariant(made.kind === 'done', `the upload ended ${made.kind}`);

      const file = made.value.file;

      await testHost.nixie.files.writeUpload(file, { name: 'shelf.png', bytes });

      const count = scripted.requests.length + 1;

      scripted.push({ text: reply });

      const posted = await you.act('conversation.post', { text, files: [file] });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

      await waitForReply(count, reply);
    },

    // One turn: your words, a tool that the model uses, and its reply. Returns your message's ID.
    turn: async (text: string, toolUse: ScriptedToolUse | ScriptedToolUse[], reply: string) => {
      const count = scripted.requests.length + 2;

      scripted.push({ toolUses: Array.isArray(toolUse) ? toolUse : [toolUse] }, { text: reply });

      const posted = await you.act('conversation.post', { text });

      invariant(posted.kind === 'done', `your post ended ${posted.kind}`);

      await waitForReply(count, reply);

      return posted.value.messageID;
    },

    readOnlyMoment: async () => {
      const found = await you.act('moments.find', {});

      invariant(found.kind === 'done', `the find ended ${found.kind}`);

      const [only] = found.value.moments;

      invariant(only !== undefined, 'the model kept a moment');

      const read = await you.act('moments.read', { momentID: only.momentID, include: 'all' });

      invariant(read.kind === 'done', `the read ended ${read.kind}`);

      return read.value;
    },

    // What the moment shows of the only use of a tool.
    parseResult: (moment: ReadMoment, tool: string): unknown => {
      const use = moment.entries.find((entry) => 'name' in entry && entry.name === tool);

      invariant(use !== undefined && 'name' in use, `the moment holds a use of ${tool}`);

      return use.result === null ? null : JSON.parse(use.result);
    },
    readResultState: async (actionID: string) => {
      const read = await you.actByName('kernel.result', { actionID });

      return read.kind === 'done' ? JSON.stringify(read.value) : read.kind;
    },
  };

  return ctx;
}

test('it keeps a stretch by the IDs that the model finds in the log, and still reads it whole after the results in it expired', async () => {
  const ctx = await setupTest();
  const source = await ctx.postSource();

  const input = {
    subject: 'owner',
    text: 'The beans want shade.',
    gist: 'bean shade',
    topic: 'garden',
    sourceIDs: [source],
  };

  await ctx.turn(
    'The beans want shade.',
    {
      name: 'memory_remember',
      input,
    },
    'Noted.',
  );

  await ctx.turn('Keep that.', { name: 'log_read', input: {} }, 'One moment.');

  const first = ctx.readLogMessageID('The beans want shade.', 'user');
  const last = ctx.readLogMessageID('Noted.', 'assistant');

  await ctx.turn(
    'Go on.',
    { name: 'moments_keep', input: { first, last, title: 'The beans want shade' } },
    'Kept.',
  );

  const before = await ctx.readOnlyMoment();
  const recalled = await ctx.you.act('memory.recall', {});

  const [fact] = readRecalled(recalled).items;

  ctx.advanceClock(400 * 24 * 60 * 60 * 1000);

  const [, toolUse] = before.entries;

  invariant(
    toolUse !== undefined &&
      'actionID' in toolUse &&
      toolUse.actionID !== null &&
      toolUse.input !== null,
    'the middle entry keeps the tool call and its input',
  );

  invariant(fact !== undefined, 'the tool created the recalled item');

  const actionID = toolUse.actionID;
  const keptInput: unknown = JSON.parse(toolUse.input);
  const keptResult = ctx.parseResult(before, 'memory_remember');

  await waitFor(async () => {
    const result = await ctx.readResultState(actionID);

    expect(result).toContain('expired');
  });

  const after = await ctx.readOnlyMoment();

  expect(before.entries).toMatchObject([
    { who: 'user', text: 'The beans want shade.' },
    { name: 'memory_remember', outcome: 'done', result: expect.stringContaining('mem_') },
    { who: 'assistant', text: 'Noted.' },
  ]);

  expect(keptInput).toStrictEqual(input);
  expect(keptResult).toMatchObject({ itemID: fact.shortID, version: 1 });
  expect(after.entries).toStrictEqual(before.entries);
});

test('it keeps and moves a moment using the canonical message IDs from an ordinary thread', async () => {
  const ctx = await setupTest();

  const opening = 'The north path is flooded.';
  const reply = 'Use the footbridge.';

  ctx.scripted.push({ text: reply });

  const opened = await ctx.you.act('conversation.create-thread', { message: opening });

  invariant(opened.kind === 'done', 'the thread opened');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const waitForThreadReply = async (words: string) => {
    await waitFor(async () => {
      const history = await ctx.you.act('conversation.read-thread', { threadID });

      invariant(history.kind === 'done', 'the thread is readable');

      expect(history.value.messages.at(-1)?.text).toBe(words);
    });
  };

  const send = async (message: string, tool: ScriptedToolUse, words: string) => {
    ctx.scripted.push({ toolUses: [tool] }, { text: words });

    const sent = await ctx.you.act('conversation.send', {
      threadID,
      membershipVersion: 1,
      message,
    });

    invariant(sent.kind === 'done', `the send ended ${JSON.stringify(sent)}`);

    await waitForThreadReply(words);
  };

  await waitForThreadReply(reply);
  await send('Find the route.', { name: 'log_read', input: {} }, 'Found.');

  const first = ctx.readLogMessageID(opening, 'user');
  const last = ctx.readLogMessageID(reply, 'assistant');

  expect(first).toMatch(/^cvm_/u);
  expect(last).toMatch(/^cvm_/u);

  await send(
    'Keep the route.',
    { name: 'moments_keep', input: { first, last, title: 'The footbridge' } },
    'Kept.',
  );

  const before = await ctx.readOnlyMoment();

  expect(before.entries).toMatchObject([
    { who: 'user', text: opening },
    { who: 'assistant', text: reply },
  ]);

  const [momentID] = ctx.readShown('moments_keep', /(?<id>mom_[a-z0-9]{4})/u);

  invariant(typeof momentID === 'string', 'the model read the kept moment ID');

  await send(
    'Keep just the reply.',
    { name: 'moments_edit', input: { momentID, version: before.version, first: last, last } },
    'Updated.',
  );

  const after = await ctx.readOnlyMoment();

  expect(after.version).toBe(before.version + 1);
  expect(after.entries).toMatchObject([{ who: 'assistant', text: reply }]);

  await ctx.turn(
    'Try the route here.',
    { name: 'moments_keep', input: { first, last, title: 'A second stretch' } },
    'I tried.',
  );

  const refused = ctx.scripted.requests
    .flatMap((request) => request.messages)
    .findLast((message) => message.role === 'result' && message.name === 'moments_keep');

  expect(refused).toMatchObject({ isError: true });

  const afterRefusal = await ctx.readOnlyMoment();

  expect(afterRefusal).toStrictEqual(after);
});

test('it moves a moment to messages you pick from the log, and names its new ends by the IDs the log shows', async () => {
  const ctx = await setupTest();

  const threadID = field.id('conversation.thread').parse('conversation');

  const send = async (message: string, tool: ScriptedToolUse, words: string) => {
    ctx.scripted.push({ toolUses: [tool] }, { text: words });

    await ctx.you.act('conversation.send', { threadID, membershipVersion: 1, message });

    await waitFor(async () => {
      const history = await ctx.you.act('conversation.read-thread', { threadID });

      invariant(history.kind === 'done', 'the thread is readable');

      expect(history.value.messages.at(-1)?.text).toBe(words);
    });
  };

  await send('The gate sticks.', { name: 'log_read', input: {} }, 'Oil the hinge.');
  await send('It still sticks.', { name: 'log_read', input: {} }, 'Plane the edge.');

  const only = ctx.readLogMessageID('It still sticks.', 'user');

  await send(
    'Keep that.',
    { name: 'moments_keep', input: { first: only, last: only, title: 'The sticky gate' } },
    'Kept.',
  );

  const moment = await ctx.readOnlyMoment();

  const log = await ctx.you.act('threads.read', {
    threadID: moment.threadID,
    include: ['user', 'assistant', 'others'],
  });

  invariant(log.kind === 'done', `the log read ended ${log.kind}`);

  const messages = log.value.entries.filter((entry) => 'messageID' in entry);
  const first = messages.find((message) => message.text === 'The gate sticks.');
  const last = messages.find((message) => message.text === 'Plane the edge.');

  invariant(first !== undefined && last !== undefined, 'the log shows both messages');

  const moved = await ctx.you.actByName('moments.edit', {
    momentID: moment.momentID,
    version: moment.version,
    first: { type: 'threads.message', id: first.messageID },
    last: { type: 'threads.message', id: last.messageID },
  });

  const after = await ctx.readOnlyMoment();

  expect({
    log: messages.map((message) => message.text),
    moved: moved.kind,
    first: after.first.subject?.id,
    last: after.last.subject?.id,
  }).toStrictEqual({
    log: [
      'The gate sticks.',
      'Oil the hinge.',
      'It still sticks.',
      'Plane the edge.',
      'Keep that.',
      'Kept.',
    ],
    moved: 'done',
    first: first.messageID,
    last: last.messageID,
  });
});

test('it lists each message that an agent holds of a thread you started once, by the IDs that its moments name', async () => {
  const ctx = await setupTest();

  ctx.scripted.push({ text: 'Use the footbridge.' });

  const opened = await ctx.you.act('conversation.create-thread', {
    message: 'The north path is flooded.',
  });

  invariant(opened.kind === 'done', 'the thread opened');

  const threadID = field.id('conversation.thread').parse(opened.value.threadID);

  const waitForThreadReply = async (words: string) => {
    await waitFor(async () => {
      const history = await ctx.you.act('conversation.read-thread', { threadID });

      invariant(history.kind === 'done', 'the thread is readable');

      expect(history.value.messages.at(-1)?.text).toBe(words);
    });
  };

  await waitForThreadReply('Use the footbridge.');

  const guest = await ctx.you.act('agents.create', { name: 'Wren', tools: [] });

  invariant(guest.kind === 'done', `the agent's creation ended ${guest.kind}`);

  await ctx.you.act('conversation.add-agent', { threadID, agentID: guest.value.agentID });

  // one agent answers, which wakes the other, whose silence ends the exchange
  const silent = { toolUses: [{ name: 'turn_end_silently', input: {} }] };

  ctx.scripted.push({ text: 'It is dry now.' }, silent, silent);

  await ctx.you.act('conversation.send', {
    threadID,
    membershipVersion: 2,
    message: 'Is it still wet?',
  });

  await waitForThreadReply('It is dry now.');

  const thread = await ctx.you.act('conversation.read-thread', { threadID });

  invariant(thread.kind === 'done', 'the thread is readable');

  const readInbox = async (agentID: string | undefined) => {
    const inboxID = thread.value.thread.participants.find(
      (participant) => participant.agentID === agentID,
    )?.inboxID;

    invariant(inboxID !== undefined, 'the agent takes part in the thread');

    const inThread = { cause: [{ type: 'threads.thread', id: inboxID }] as const };

    const log = await ctx.you.act('threads.read', {
      threadID: field.id('threads.thread').parse(inboxID),
      include: ['user', 'assistant', 'others'],
    });

    invariant(log.kind === 'done', `the log read ended ${log.kind}`);

    const messages = log.value.entries.filter((entry) => 'messageID' in entry);
    const first = messages.at(0);
    const last = messages.at(-1);

    invariant(first !== undefined && last !== undefined, 'the log shows messages');

    const kept = await ctx.host
      .capability(getTestAgent(ctx), ['moments.keep'], inThread)
      .act('moments.keep', {
        first: { type: 'conversation.message', id: first.messageID },
        last: { type: 'conversation.message', id: last.messageID },
        title: 'The north path',
      });

    invariant(kept.kind === 'done', `the keep ended ${kept.kind}`);

    const moment = await ctx.you.act('moments.read', {
      momentID: kept.value.momentID,
      include: 'all',
    });

    invariant(moment.kind === 'done', `the read ended ${moment.kind}`);

    return {
      texts: messages.map((message) => message.text),
      namesEdges:
        moment.value.first.subject?.id === first.messageID &&
        moment.value.last.subject?.id === last.messageID,
    };
  };

  const original = thread.value.thread.participants.find(
    (participant) => participant.agentID !== guest.value.agentID,
  );

  expect({
    original: await readInbox(original?.agentID),
    joinedLater: await readInbox(guest.value.agentID),
  }).toStrictEqual({
    original: {
      texts: [
        'The north path is flooded.',
        'Use the footbridge.',
        'Is it still wet?',
        'It is dry now.',
      ],
      namesEdges: true,
    },
    joinedLater: { texts: ['Is it still wet?', 'It is dry now.'], namesEdges: true },
  });
});

test('it lists a message from before the thread kept its own that you shared with an agent, by the ID that its moment names', async () => {
  const ctx = await setupTest();

  await ctx.postSource();

  const threadID = field.id('conversation.thread').parse('conversation');

  const history = await ctx.you.act('conversation.read-thread', { threadID });

  invariant(history.kind === 'done', 'the thread is readable');

  const earlier = history.value.messages.find((message) => message.text === 'I moved the beans.');

  invariant(earlier !== undefined, 'the thread shows the earlier message');

  const guest = await ctx.you.act('agents.create', { name: 'Wren', tools: [] });

  invariant(guest.kind === 'done', `the agent's creation ended ${guest.kind}`);

  await ctx.you.act('conversation.add-agent', {
    threadID,
    agentID: guest.value.agentID,
    share: [field.id('conversation.message').parse(earlier.messageID)],
  });

  const thread = await ctx.you.act('conversation.read-thread', { threadID });

  invariant(thread.kind === 'done', 'the thread is readable');

  const inboxID = thread.value.thread.participants.find(
    (participant) => participant.agentID === guest.value.agentID,
  )?.inboxID;

  invariant(inboxID !== undefined, 'the agent takes part in the thread');

  const log = await ctx.you.act('threads.read', {
    threadID: field.id('threads.thread').parse(inboxID),
    include: ['user', 'assistant', 'others'],
  });

  invariant(log.kind === 'done', `the log read ended ${log.kind}`);

  const messages = log.value.entries.filter((entry) => 'messageID' in entry);

  expect(messages).toStrictEqual([
    {
      messageID: expect.any(String),
      who: 'user',
      atMs: expect.any(Number),
      text: 'I moved the beans.',
      isCut: false,
    },
  ]);

  const id = messages[0]?.messageID ?? '';

  const kept = await ctx.host
    .capability(getTestAgent(ctx), ['moments.keep'], {
      cause: [{ type: 'threads.thread', id: inboxID }],
    })
    .actByName('moments.keep', {
      first: { type: 'threads.message', id },
      last: { type: 'threads.message', id },
      title: 'The beans',
    });

  expect(kept.kind).toBe('done');

  const moment = await ctx.readOnlyMoment();

  expect([moment.first.subject?.id, moment.last.subject?.id]).toStrictEqual([id, id]);
});

test('it keeps a stretch that ends at a tool use, and shows a gap for a message of it that you forget', async () => {
  const ctx = await setupTest();
  const source = await ctx.postSource();

  const messageID = await ctx.turn(
    'The beans want shade.',
    {
      name: 'memory_remember',
      input: {
        subject: 'owner',
        text: 'The beans want shade.',
        gist: 'bean shade',
        topic: 'garden',
        sourceIDs: [source],
      },
    },
    'Noted.',
  );

  await ctx.turn(
    'Find it.',
    { name: 'actions_list', input: { query: 'bean shade' } },
    'One moment.',
  );

  const [last = null] = ctx.readShown(
    'actions_list',
    /"shortID":"(?<id>act_[a-z0-9]{4})","operation":"memory\.remember"/u,
  );

  await ctx.turn('And the start.', { name: 'log_read', input: {} }, 'Nearly.');

  const [first = null] = ctx.readShown(
    'log_read',
    /"(?<id>msg_[a-z0-9]{4})"[^{}]*"The beans want shade\."/u,
  );

  await ctx.turn(
    'Keep that.',
    { name: 'moments_keep', input: { first, last, title: 'The shady bed' } },
    'Kept.',
  );

  await ctx.you.act('conversation.forget', { messageID });

  const moment = await ctx.readOnlyMoment();

  expect(moment).toMatchObject({
    title: 'The shady bed',
    recordCount: 2,
    last: { subject: { type: 'kernel.action' } },
    entries: [
      { messageID, who: 'user', text: null },
      { name: 'memory_remember', outcome: 'done' },
    ],
  });
});

test('it opens a photo of a kept moment by the ID that the model reads in the moment', async () => {
  const ctx = await setupTest();

  await ctx.postPicture('This is the shelf.', 'Oak, I think.');
  await ctx.turn('Find it.', { name: 'log_read', input: {} }, 'One moment.');

  const [shelf = null] = ctx.readShown(
    'log_read',
    /"(?<id>msg_[a-z0-9]{4})"[^{}]*"This is the shelf\./u,
  );

  await ctx.turn(
    'Keep that.',
    { name: 'moments_keep', input: { first: shelf, last: shelf, title: 'The shelf photo' } },
    'Kept.',
  );

  const [momentID = null] = ctx.readShown('moments_keep', /(?<id>mom_[a-z0-9]{4})/u);

  await ctx.turn('Open it.', { name: 'moments_read', input: { momentID } }, 'Open.');

  const [fileID = null] = ctx.readShown('moments_read', /"file":"(?<id>fle_[a-z0-9]{4})"/u);

  await ctx.turn('Look again.', { name: 'files_look', input: { fileID } }, 'Still oak.');

  const looked = ctx.scripted.requests
    .flatMap((request) => request.messages)
    .findLast((message) => message.role === 'result' && message.name === 'files_look');

  expect(looked).toMatchObject({
    isError: false,
    pictures: [{ mediaType: 'image/png', data: expect.stringMatching(/^iVBORw0KGgo/u) }],
  });
});

test('it leaves what a model typed for a reflection in its stored transcript alone once you forget the moment, and keeps it in context', async () => {
  const ctx = await setupTest();

  await ctx.turn('The beans want shade.', { name: 'log_read', input: {} }, 'By the wall.');

  const [first = null] = ctx.readShown('log_read', /(?<id>msg_[a-z0-9]{4})/u);

  await ctx.turn(
    'Keep that.',
    { name: 'moments_keep', input: { first, last: first, title: 'The shady bed' } },
    'Kept.',
  );

  const [momentID = null] = ctx.readShown('moments_keep', /(?<id>mom_[a-z0-9]{4})/u);

  await ctx.turn(
    'Think it over.',
    {
      name: 'moments_reflect',
      input: { momentID, version: 1, text: 'They burn by noon.' },
    },
    'I did.',
  );

  const before = ctx.isInNewestRequest('They burn by noon.');

  const moment = await ctx.readOnlyMoment();

  await ctx.you.actByName('moments.forget', {
    momentID: moment.momentID,
    version: moment.version,
  });

  await ctx.turn('And now?', { name: 'log_read', input: {} }, 'Nothing.');

  const stored = await ctx.listKindsHolding('They burn by noon.');

  expect({ before, after: ctx.isInNewestRequest('They burn by noon.'), stored }).toStrictEqual({
    before: true,
    after: true,
    stored: expect.arrayContaining(['agent.tool-use-input']),
  });
});

test('it keeps the IDs and versions of a recall, shows you the words beside them, and loses those with the memory', async () => {
  const ctx = await setupTest();

  const words = 'Quince trees like chalk.';

  const source = await ctx.turn('I planted a tree.', { name: 'log_read', input: {} }, 'Which one?');

  const written = await buildAssistantMemory(ctx).act('memory.remember', {
    sourceIDs: [{ type: 'threads.message', id: source }],
    text: words,
    gist: words,
    topic: 'quince',
    subject: 'shared',
  });

  invariant(written.kind === 'done', `the write ended ${written.kind}`);

  await ctx.turn('What do you know?', { name: 'memory_recall', input: {} }, 'About one tree.');
  await ctx.turn('Find it.', { name: 'log_read', input: {} }, 'One moment.');

  const first = ctx.readLogMessageID('What do you know?', 'user');
  const last = ctx.readLogMessageID('About one tree.', 'assistant');

  await ctx.turn(
    'Keep that.',
    { name: 'moments_keep', input: { first, last, title: 'What I know' } },
    'Kept.',
  );

  const [momentID = null] = ctx.readShown('moments_keep', /(?<id>mom_[a-z0-9]{4})/u);

  await ctx.turn(
    'Open it.',
    { name: 'moments_read', input: { momentID, include: 'all' } },
    'Open.',
  );

  const shown = ctx.scripted.requests
    .flatMap((request) => request.messages)
    .findLast((message) => message.role === 'result' && message.name === 'moments_read');

  const yours = await ctx.readOnlyMoment();

  await ctx.you.act('memory.forget', {
    items: [{ itemID: written.value.itemID, version: 1, state: 'active' }],
  });

  const after = await ctx.readOnlyMoment();
  const stored = await ctx.listKindsHolding(words);

  const item = { itemID: expect.stringMatching(/^mem_/u), version: 1 };

  expect({
    yours: ctx.parseResult(yours, 'memory_recall'),
    isWordy: JSON.stringify(shown).includes(words),
    after: ctx.parseResult(after, 'memory_recall'),
    stored,
  }).toStrictEqual({
    yours: { items: [{ ...item, textNow: words }], missing: [], after: null },
    isWordy: false,
    after: { items: [item], missing: [], after: null },
    stored: expect.arrayContaining(['agent.tool-use-ended']),
  });
});
