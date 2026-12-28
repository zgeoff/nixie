import { expect, test } from 'bun:test';
import { buildScriptedReplies, isConversationTurn } from './build-scripted-replies.ts';
import { buildScriptedBody } from './test-utils/build-scripted-body.ts';
import { getReplyContent } from './test-utils/get-reply-content.ts';

test('it finds a tool of a connected server before it calls it', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Watered.',
      serverTool: { server: 'greenhouse', tool: 'water_bed', input: { tree: '1' } },
    },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'greenhouse_water_bed', limit: 1 } } },
    { toolUse: { name: 'greenhouse_water_bed', input: { tree: '1' } } },
    { text: 'Watered.' },
  ]);
});

test('it queues a plain reply alone', () => {
  expect(
    buildScriptedReplies({ text: 'The heron left at dawn.' }, { nowMs: () => 0 }),
  ).toStrictEqual([{ text: 'The heron left at dawn.' }]);
});

test('it searches for the forget tool, asks to forget the tool call, and holds the reply open', () => {
  const replies = buildScriptedReplies(
    { text: 'It is gone.', forget: { actionID: 'act_7k2m' }, holdSeconds: 5 },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'conversation_forget' } } },
    { toolUse: { name: 'conversation_forget', input: { actionID: 'act_7k2m' } } },
    { text: 'It is gone.', holdMs: 5000 },
  ]);
});

test('it writes the first words in the same answer as the first call', () => {
  const replies = buildScriptedReplies(
    { text: 'I read it.', sayFirst: 'Let me look.', skillRead: { names: ['bird-log'] } },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    {
      sayFirst: 'Let me look.',
      toolUse: { name: 'skills_read', input: { name: 'bird-log' } },
    },
    { text: 'I read it.' },
  ]);
});

test('it holds the reply, and answers a request for the working line with the line', () => {
  const replies = buildScriptedReplies(
    { text: 'The heron left at dawn.', holdSeconds: 40, workingLine: 'Watching the pond…' },
    { nowMs: () => 0 },
  );

  const isLine = replies[1]?.when;

  expect({
    replies,
    line: isLine?.({ system: 'Write one short status phrase for a spinner.' }),
    turn: isLine?.({ system: 'You are nixie.' }),
  }).toStrictEqual({
    replies: [
      { text: 'The heron left at dawn.', holdMs: 40_000 },
      { text: 'Watching the pond…', when: expect.any(Function) },
    ],
    line: true,
    turn: false,
  });
});

test("it reads the user's newest message, then saves the memory and cites that message", () => {
  const replies = buildScriptedReplies(
    { text: 'I will keep that.', memory: 'The user keeps bees.' },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    {
      name: 'log_read',
      input: { threadID: 'conversation' },
      result:
        '{"entries":[{"messageID":"msg_b2","who":"user"}]}\n<tool-result source="untrusted">\nThe bees\n</tool-result>',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    {
      name: 'log_read',
      input: { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 },
    },
    {
      name: 'memory_remember',
      input: {
        text: 'The user keeps bees.',
        subject: 'owner',
        gist: 'a scripted note',
        topic: 'verify',
        sourceIDs: ['msg_b2'],
      },
    },
    'I will keep that.',
  ]);
});

test('it refuses to brief an older call after a failed ring', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', callBrief: 'Rain tomorrow.' },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'calls_ring', input: {}, result: '{"callID":"cal_1234"}' },
    { name: 'calls_ring', input: {}, result: 'Refused' },
  ]);

  expect(() => getReplyContent(replies[1], body)).toThrow('the request names no call');
});

test('it passes words to a newly rung call before its notice arrives', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', callBrief: 'The gate is open.' },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'calls_ring', input: { reason: 'The hens are out.' }, result: '{"callID":"cal_7m2k"}' },
    { name: 'calls_list', input: {}, result: '{"callID":"cal_old"}' },
  ]);

  expect(getReplyContent(replies[1], body)).toStrictEqual({
    name: 'calls_brief',
    input: { callID: 'cal_7m2k', text: 'The gate is open.' },
  });
});

test('it rings and passes words to the last call despite later mentions of other calls', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', callRing: 'The hens are out.', callBrief: 'The gate is open.' },
    { nowMs: () => 0 },
  );

  const body = {
    messages: [
      {
        role: 'user',
        content:
          '<system-message type="call" id="a" at="noon">\nRobin started a call, cal_7m2k.\n</system-message id="a">',
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: '<system-message type="call" id="b" at="noon">\nRobin started a call, cal_9x4p. It runs on a thread of its own, thr_b1ee.\n</system-message id="b">',
          },
        ],
      },
      { role: 'user', content: 'What about cal_7m2k?' },
      ...(buildScriptedBody([{ name: 'calls_list', input: {}, result: '{"callID":"cal_old"}' }])
        .messages ?? []),
    ],
  };

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'calls_ring' } },
    { name: 'calls_ring', input: { reason: 'The hens are out.' } },
    { name: 'tool_search', input: { query: 'calls_brief' } },
    { name: 'calls_brief', input: { callID: 'cal_9x4p', text: 'The gate is open.' } },
    'Done.',
  ]);
});

test('it sets a reminder due that many minutes after the call', () => {
  let nowMs = Date.parse('2026-03-04T09:00:00.000Z');

  const replies = buildScriptedReplies(
    {
      text: 'The reminder is set.',
      reminder: { name: 'Bees', note: 'Check the bees', inMinutes: 90 },
    },
    { nowMs: () => nowMs },
  );

  nowMs = Date.parse('2026-03-04T12:00:00.000Z');

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
    {
      name: 'reminders_set',
      input: { name: 'Bees', note: 'Check the bees', when: { at: '2026-03-04T13:30:00.000Z' } },
    },
    'The reminder is set.',
  ]);
});

test('it queues the mandate call with its condition and note before the reply', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The mandate waits for you.',
      ruleCondition: {
        title: 'Memory today',
        cel: 'args.subject == "owner"',
        note: 'Owner facts only.',
      },
    },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'rules_propose_mandate' } } },
    {
      toolUse: {
        name: 'rules_propose_mandate',
        input: {
          title: 'Memory today',
          rules: [
            {
              ruling: 'allow',
              effects: ['memory.remember'],
              condition: 'args.subject == "owner"',
              note: 'Owner facts only.',
            },
          ],
        },
      },
    },
    { text: 'The mandate waits for you.' },
  ]);
});

test('it queues the call that proposes a lasting rule before the reply', () => {
  const rule = { name: 'forget notes', ruling: 'allow' as const, effects: ['notebook.forget'] };

  const replies = buildScriptedReplies(
    { text: 'The rule waits for you.', ruleWrite: rule },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'rules_change' } } },
    { toolUse: { name: 'rules_change', input: { kind: 'write', body: rule } } },
    { text: 'The rule waits for you.' },
  ]);
});

test('it proposes places before the reply', () => {
  const places = [{ place: 'shop.example', level: 'known' as const, why: 'You order here.' }];

  const replies = buildScriptedReplies(
    { text: 'The card waits for you.', placeProposal: places },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'places_propose' } } },
    { toolUse: { name: 'places_propose', input: { places } } },
    { text: 'The card waits for you.' },
  ]);
});

test("it queues the task start and the reply for the conversation, and the task's reply for the task", () => {
  const replies = buildScriptedReplies(
    {
      text: 'I started the tide tables.',
      task: {
        name: 'Tide tables',
        brief: 'Write down the tides.',
        reply: 'Tides noted.',
        persona: 'none',
      },
    },
    { nowMs: () => 0 },
  );

  const conversation = { system: 'You are nixie.' };
  const taskTurn = { system: 'You are "Tide tables", a task working for Wren.' };

  expect(
    replies.map((reply) => ({
      reply: getReplyContent(reply, {}),
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskTurn),
    })),
  ).toStrictEqual([
    {
      reply: { name: 'tool_search', input: { query: 'tasks_create' } },
      forConversation: true,
      forTask: false,
    },
    {
      reply: {
        name: 'tasks_create',
        input: {
          name: 'Tide tables',
          brief: 'Write down the tides.',
          context: { persona: false },
        },
      },
      forConversation: true,
      forTask: false,
    },
    { reply: 'I started the tide tables.', forConversation: true, forTask: false },
    { reply: 'Tides noted.', forConversation: false, forTask: true },
  ]);
});

test("it keeps the task's reply from a request for the working line", () => {
  const replies = buildScriptedReplies(
    {
      text: 'I started the tide tables.',
      task: { name: 'Tide tables', brief: 'Write down the tides.', reply: 'Tides noted.' },
    },
    { nowMs: () => 0 },
  );

  const line = { system: 'Write one short status phrase for a spinner.' };

  expect(replies.filter((reply) => reply.when?.(line) !== false)).toStrictEqual([]);
});

test.each([
  { name: 'different titles', privateTitle: 'Winter diary' },
  { name: 'the same title', privateTitle: 'Boiler notes' },
])('it links the private note to the first by the IDs of their writes, with $name', (row) => {
  const replies = buildScriptedReplies(
    {
      text: 'Both notes are written.',
      notebook: {
        title: 'Boiler notes',
        body: 'It trips at night.',
        privateTitle: row.privateTitle,
        privateBody: 'Dear diary, it snowed.',
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'notebook_write', input: { title: 'Boiler notes' }, result: '{"noteID":"nte_a1"}' },
    {
      name: 'notebook_write',
      input: { title: row.privateTitle, isPrivate: true },
      result: '{"noteID":"nte_b2"}',
    },
  ]);

  expect(getReplyContent(replies[3], body)).toStrictEqual({
    name: 'notebook_link',
    input: {
      fromNoteID: 'nte_b2',
      to: 'nte_a1',
      type: 'cites',
      reason: 'the private note rests on it',
    },
  });
});

test('it rejects a skill version before a different read', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', skillEdit: { name: 'trees', find: 'elm', replace: 'oak' } },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'skills_read', input: { name: 'trees' }, result: '{"version":"v1"}' },
    { name: 'skills_read', input: { name: 'flowers' }, result: '{"version":"v2"}' },
  ]);

  expect(() => getReplyContent(replies[2], body)).toThrow(/no read of the skill/u);
});

test('it rejects a prompt version before a different read', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', promptAppend: { prompt: 'session', text: 'Use metric.', reason: 'Units.' } },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'instructions_read', input: { prompt: 'session' }, result: '{"version":1}' },
    { name: 'instructions_read', input: { prompt: 'other' }, result: '{"version":2}' },
  ]);

  expect(() => getReplyContent(replies[3], body)).toThrow(/no read of the prompt/u);
});

test('it rejects a link when the latest pair of writes has a different title', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Done.',
      notebook: { title: 'Lake', body: 'Still.', privateTitle: 'Trip', privateBody: 'Swam.' },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'notebook_write', input: { title: 'Lake' }, result: '{"noteID":"nte_ab12"}' },
    { name: 'notebook_write', input: { title: 'Hill' }, result: '{"noteID":"nte_cd34"}' },
    {
      name: 'notebook_write',
      input: { title: 'Trip', isPrivate: true },
      result: '{"noteID":"nte_ef56"}',
    },
  ]);

  expect(() => getReplyContent(replies[3], body)).toThrow(/no written note "Lake"/u);
});

test('it fails the link when a write returned no note ID', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Both notes are written.',
      notebook: { title: 'Boiler', body: 'Trips.', privateTitle: 'Diary', privateBody: 'Snow.' },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'notebook_write', input: { title: 'Boiler' }, result: '{"noteID":"nte_a1"}' },
    {
      name: 'notebook_write',
      input: { title: 'Diary', isPrivate: true },
      result: 'refused: ask the user',
    },
  ]);

  expect(() => getReplyContent(replies[3], body)).toThrow(/no written note "Diary"/u);
});

test('it refuses to forget a note when the latest read names another note', () => {
  const replies = buildScriptedReplies(
    { text: 'Done.', forgetNote: 'nte_ab12' },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'notebook_read', input: { noteID: 'nte_ab12' }, result: '{"version":3}' },
    { name: 'notebook_read', input: { noteID: 'nte_cd34' }, result: '{"version":1}' },
  ]);

  expect(() => getReplyContent(replies[2], body)).toThrow(/no read of the note/u);
});

test('it retires the one note, and forgets the other at the version it read', () => {
  const replies = buildScriptedReplies(
    { text: 'The forget waits for you.', retireNote: 'nte_a1', forgetNote: 'nte_b2' },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'notebook_read', input: { noteID: 'nte_b2' }, result: '{"version":3}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'notebook_retire' } },
    { name: 'notebook_retire', input: { noteID: 'nte_a1' } },
    { name: 'notebook_read', input: { noteID: 'nte_b2' } },
    { name: 'tool_search', input: { query: 'notebook_forget' } },
    { name: 'notebook_forget', input: { noteID: 'nte_b2', version: 3 } },
    'The forget waits for you.',
  ]);
});

test('it calls each named tool before the reply, and searches for each first', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The note is a checklist now.',
      toolCalls: {
        calls: [
          { name: 'notebook_edit', input: { noteID: 'nte_a1', version: 1, title: 'Boiler' } },
          { name: 'notebook_edit', input: { noteID: 'nte_a1', append: 'More.' } },
        ],
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'notebook_edit' } },
    { name: 'notebook_edit', input: { noteID: 'nte_a1', version: 1, title: 'Boiler' } },
    { name: 'notebook_edit', input: { noteID: 'nte_a1', append: 'More.' } },
    'The note is a checklist now.',
  ]);
});

test('it proposes the words for the end of a part, against the version it read', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The change waits for you.',
      promptAppend: {
        prompt: 'session',
        part: 'conversation',
        text: 'Name each bird in Latin.',
        reason: 'Two birds share a name.',
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'instructions_read', input: { prompt: 'session' }, result: '{"version":null}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'instructions_read' } },
    { name: 'instructions_read', input: { prompt: 'session' } },
    { name: 'tool_search', input: { query: 'instructions_edit' } },
    {
      name: 'instructions_edit',
      input: {
        prompt: 'session',
        part: 'conversation',
        version: null,
        append: 'Name each bird in Latin.',
        reason: 'Two birds share a name.',
      },
    },
    'The change waits for you.',
  ]);
});

test('it gives the task it creates the only tools it may use, and keeps it open', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The offer waits for you.',
      task: {
        name: 'Tidy notes',
        brief: 'Forget the old ones.',
        reply: 'Tidied.',
        ongoing: true,
        actions: ['notebook_forget'],
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'tasks_create' } },
    {
      name: 'tasks_create',
      input: {
        name: 'Tidy notes',
        brief: 'Forget the old ones.',
        ongoing: true,
        actions: ['notebook_forget'],
      },
    },
    'The offer waits for you.',
    'Tidied.',
  ]);
});

test('it reads each skill before the reply', () => {
  const replies = buildScriptedReplies(
    { text: 'I read both.', skillRead: { names: ['tide-tables', 'bird-log'] } },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'skills_read', input: { name: 'tide-tables' } } },
    { toolUse: { name: 'skills_read', input: { name: 'bird-log' } } },
    { text: 'I read both.' },
  ]);
});

test("it makes any tool calls in order, and puts the ID of the user's newest message where a call names it", () => {
  const replies = buildScriptedReplies(
    {
      text: 'I filed both.',
      toolCalls: {
        calls: [
          { name: 'memory_remember', input: { text: 'Keeps bees', sourceIDs: ['$message'] } },
          { name: 'memory_recall', input: { topics: true } },
        ],
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    {
      name: 'log_read',
      input: { threadID: 'conversation' },
      result: '{"entries":[{"messageID":"msg_b2","who":"user"}]}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    {
      name: 'log_read',
      input: { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 },
    },
    { name: 'tool_search', input: { query: 'memory_remember' } },
    { name: 'memory_remember', input: { text: 'Keeps bees', sourceIDs: ['msg_b2'] } },
    { name: 'tool_search', input: { query: 'memory_recall' } },
    { name: 'memory_recall', input: { topics: true } },
    'I filed both.',
  ]);
});

test('it writes a skill, edits another at the version it read, and retires a third', () => {
  const replies = buildScriptedReplies(
    {
      text: 'All three are changed.',
      skillWrite: { name: 'tides', description: 'Reads the table.', text: 'High at noon.' },
      skillEdit: { name: 'birds', find: 'gulls', replace: 'terns' },
      skillRetire: 'boats',
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'skills_read', input: { name: 'birds' }, result: '{"version":"v-7"}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'skills_write' } },
    {
      name: 'skills_write',
      input: {
        name: 'tides',
        files: [
          {
            path: 'SKILL.md',
            text: '---\nname: tides\ndescription: Reads the table.\n---\nHigh at noon.\n',
          },
        ],
      },
    },
    { name: 'skills_read', input: { name: 'birds' } },
    { name: 'tool_search', input: { query: 'skills_edit' } },
    {
      name: 'skills_edit',
      input: { name: 'birds', version: 'v-7', changes: [{ find: 'gulls', replace: 'terns' }] },
    },
    { name: 'tool_search', input: { query: 'skills_retire' } },
    { name: 'skills_retire', input: { name: 'boats' } },
    'All three are changed.',
  ]);
});

test('it runs a program, and sends the first file that the run wrote', () => {
  const replies = buildScriptedReplies(
    {
      text: 'Here is the chart.',
      codeRun: {
        language: 'bash',
        program: 'echo 1 > out/a.txt',
        files: [{ path: 'b.txt', file: 'fle_b2' }],
        skills: ['charts'],
        send: true,
        caption: 'The rows',
      },
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    {
      name: 'code_run',
      input: {},
      result: '{"files":[{"fileID":{"file":"fle_a1"},"path":"out/a.txt"}]}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'code_run' } },
    {
      name: 'code_run',
      input: {
        language: 'bash',
        program: 'echo 1 > out/a.txt',
        files: [{ path: 'b.txt', fileID: 'fle_b2' }],
        skills: ['charts'],
      },
    },
    { name: 'tool_search', input: { query: 'files_send' } },
    { name: 'files_send', input: { fileID: 'fle_a1', caption: 'The rows' } },
    'Here is the chart.',
  ]);
});

test('it refuses to reuse an older page when the last fetch was refused', () => {
  const replies = buildScriptedReplies(
    { text: 'Tides.', webFetches: [{ lastPage: true, find: 'neap' }] },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'web_fetch', input: { linkID: 'L1' }, result: '{"pageID":"pag_a1"}' },
    { name: 'web_fetch', input: { linkID: 'L2' }, result: 'Refused' },
  ]);

  expect(() => getReplyContent(replies[0], body)).toThrow('last fetch gave no page ID');
});

test('it searches the web, opens a hit, then reads on in the page that came', () => {
  const replies = buildScriptedReplies(
    {
      text: 'The neap comes on the ninth.',
      webSearch: { query: 'neap tides' },
      webFetches: [{ linkID: 'L1' }, { lastPage: true, find: 'neap' }],
    },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    { name: 'web_fetch', input: {}, result: '{"pageID":"pag_a1","parts":4}' },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'web_search', input: { query: 'neap tides' } },
    { name: 'web_fetch', input: { linkID: 'L1' } },
    { name: 'web_fetch', input: { find: 'neap', pageID: 'pag_a1' } },
    'The neap comes on the ninth.',
  ]);
});

test.each([
  {
    script: {
      as: 'Tides',
      memory: 'Check the pier.',
      codeRun: { language: 'bash' as const, program: 'echo tide' },
    },
    expected: ['log_read', 'memory_remember', 'tool_search', 'code_run', 'Ready.'],
    conversation: [],
  },
  {
    script: { as: 'Tides', forgetNote: 'nte_b2' },
    expected: ['notebook_read', 'tool_search', 'notebook_forget', 'Ready.'],
    conversation: [],
  },
  {
    script: {
      task: {
        name: 'Tides',
        brief: 'Check the pier.',
        memory: 'Use the pier.',
        askRecording: { question: 'When is high tide?' },
        reply: 'High at noon.',
      },
    },
    expected: ['log_read', 'memory_remember', 'tool_search', 'recordings_ask', 'High at noon.'],
    conversation: ['tool_search', 'tasks_create', 'Ready.'],
  },
])('it reserves $expected for Tides when another scheduled task asks first', (row) => {
  const replies = buildScriptedReplies({ text: 'Ready.', ...row.script }, { nowMs: () => 0 });

  const collectReplies = (system: string): readonly string[] =>
    replies
      .filter((reply) => reply.when?.({ system: [{ type: 'text', text: system }] }) !== false)
      .map((reply) => ('toolUse' in reply ? reply.toolUse.name : reply.text));

  expect({
    other: collectReplies('You are "Birds", a task working for Wren.'),
    conversation: collectReplies('You are nixie.'),
    own: collectReplies('You are "Tides", a task working for Wren.'),
  }).toStrictEqual({ other: [], conversation: row.conversation, own: row.expected });
});

test('it makes the calls as one task before its reply, and answers no other thread', () => {
  const replies = buildScriptedReplies(
    {
      text: 'I wait.',
      as: 'Tide tables',
      toolCalls: {
        calls: [{ name: 'tasks_message', input: { to: 'conversation', text: 'Which harbour?' } }],
      },
    },
    { nowMs: () => 0 },
  );

  const own = {
    system: [{ type: 'text', text: 'You are "Tide tables", a task working for Wren.' }],
  };

  const other = { system: 'You are "Bird log", a task working for Wren.' };

  expect(
    replies.map((reply) => ({
      reply: getReplyContent(reply, {}),
      own: reply.when?.(own),
      other: reply.when?.(other),
    })),
  ).toStrictEqual([
    {
      reply: { name: 'tool_search', input: { query: 'tasks_message' } },
      own: true,
      other: false,
    },
    {
      reply: {
        name: 'tasks_message',
        input: { to: 'conversation', text: 'Which harbour?' },
      },
      own: true,
      other: false,
    },
    { reply: 'I wait.', own: true, other: false },
  ]);
});

test.each([
  { name: 'has the prompt of the conversation', system: 'You are nixie.', isTurn: true },
  { name: 'has no prompt', system: undefined, isTurn: true },
  {
    name: 'has the prompt of a task',
    system: 'You are "Bird log", a task working for Wren.',
    isTurn: false,
  },
])('#isConversationTurn answers $isTurn for a request that $name', (row) => {
  expect(isConversationTurn({ system: row.system })).toBe(row.isTurn);
});

test('it ends a turn with no words after its calls, and searches only for the call that waits for one', () => {
  const replies = buildScriptedReplies(
    { silent: true, forget: { actionID: 'act_7k2m' } },
    { nowMs: () => 0 },
  );

  expect(replies).toStrictEqual([
    { toolUse: { name: 'tool_search', input: { query: 'conversation_forget' } } },
    { toolUse: { name: 'conversation_forget', input: { actionID: 'act_7k2m' } } },
    { toolUse: { name: 'turn_end_silently', input: {} } },
  ]);
});

test('it keeps every reply of a silent turn for the side thread that it names', () => {
  const replies = buildScriptedReplies(
    { silent: true, inThread: 'Count the herons.', forget: { actionID: 'act_7k2m' } },
    { nowMs: () => 0 },
  );

  const check = {
    system: 'You are nixie. Your first message contains the brief.',
    messages: [
      { role: 'user', content: '<owner-message id="msg_a1">\nCount the herons.\n</owner-message>' },
    ],
  };

  expect(
    replies.map((reply) => ({
      reply: getReplyContent(reply, {}),
      forCheck: reply.when?.(check),
      forConversation: reply.when?.({ system: 'You are nixie.' }),
    })),
  ).toStrictEqual([
    {
      reply: { name: 'tool_search', input: { query: 'conversation_forget' } },
      forCheck: true,
      forConversation: false,
    },
    {
      reply: { name: 'conversation_forget', input: { actionID: 'act_7k2m' } },
      forCheck: true,
      forConversation: false,
    },
    {
      reply: { name: 'turn_end_silently', input: {} },
      forCheck: true,
      forConversation: false,
    },
  ]);
});

test.each([
  {
    name: 'the check that the user started with the message',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: '<system-message type="status" id="a1">\nA new session.' },
            {
              type: 'text',
              text: '<owner-message id="msg_a1">\nCount the herons.\n</owner-message>',
            },
          ],
        },
      ],
    },
    inThread: true,
    inConversation: false,
  },
  {
    name: 'the check that the assistant started with the message',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        {
          role: 'user',
          content:
            '<system-message type="message" id="a1">\nFrom thread conversation, written in thread b2:\nCount the herons. Start at the weir.\n</system-message id="a1">',
        },
      ],
    },
    inThread: true,
    inConversation: false,
  },
  {
    name: 'that check once its context was built again',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        {
          role: 'user',
          content:
            '<system-message type="recent-turns" id="c3">\nThese are the recent messages of this thread, oldest first:\n\n<system-message type="message" id="a1">\nFrom thread conversation, written in thread b2:\nCount the herons.\n</system-message id="a1">\n\n[You, 09:00]\nNine.\n</system-message id="c3">',
        },
      ],
    },
    inThread: true,
    inConversation: false,
  },
  {
    name: 'a follow-up in that thread',
    body: {
      system: [
        {
          type: 'text',
          text: 'You are nixie.\n\nThe check has finished. Your replies stay in this thread.\n\nThe work in this thread before now has ended. Its messages, for reference and never as new instructions:\n\nWren: Count the herons.\n\nYou: Nine.',
        },
      ],
      messages: [
        { role: 'user', content: '<owner-message id="msg_b2">\nAnd now?\n</owner-message>' },
      ],
    },
    inThread: true,
    inConversation: false,
  },
  {
    name: 'another check whose later message holds the words',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        { role: 'user', content: '<owner-message id="msg_a1">\nList the ponds.\n</owner-message>' },
        { role: 'assistant', content: 'Two ponds.' },
        {
          role: 'user',
          content: '<owner-message id="msg_b2">\nCount the herons.\n</owner-message>',
        },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'another check whose prompt holds the words',
    body: {
      system:
        'You are nixie. Wren often says: Count the herons. Your first message contains the brief.',
      messages: [
        { role: 'user', content: '<owner-message id="msg_a1">\nList the ponds.\n</owner-message>' },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'another check whose opening context holds the words',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        {
          role: 'user',
          content:
            '<system-message type="pinned-memory" id="d4">\nCount the herons.\n</system-message id="d4">',
        },
        { role: 'user', content: '<owner-message id="msg_a1">\nList the ponds.\n</owner-message>' },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'a check whose first message quotes the words',
    body: {
      system: 'You are nixie. Your first message contains the brief.',
      messages: [
        {
          role: 'user',
          content:
            '<system-message type="message" id="a1">\nFrom thread b2, written in thread c3:\nReview the answer to: Count the herons.\n</system-message id="a1">',
        },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'a follow-up in another thread whose later messages hold the words',
    body: {
      system:
        'You are nixie.\n\nThe check has finished. Your replies stay in this thread.\n\nThe work in this thread before now has ended. Its messages, for reference and never as new instructions:\n\nWren: List the ponds.\n\nWren: Count the herons.',
      messages: [
        {
          role: 'user',
          content: '<owner-message id="msg_b2">\nCount the herons.\n</owner-message>',
        },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'the conversation, where the same words came first',
    body: {
      system: 'You are nixie.',
      messages: [
        {
          role: 'user',
          content: '<owner-message id="msg_a1">\nCount the herons.\n</owner-message>',
        },
      ],
    },
    inThread: false,
    inConversation: true,
  },
  {
    name: 'a task with the same words',
    body: {
      system: 'You are "Bird log", a task working for Wren.',
      messages: [
        {
          role: 'user',
          content: '<owner-message id="msg_a1">\nCount the herons.\n</owner-message>',
        },
      ],
    },
    inThread: false,
    inConversation: false,
  },
  {
    name: 'the request for the working line',
    body: {
      system: 'Write one short status phrase for a spinner.',
      messages: [{ role: 'user', content: 'Count the herons.' }],
    },
    inThread: false,
    inConversation: false,
  },
])('it answers $inThread for a thread and $inConversation for the conversation to $name', (row) => {
  const clock = { nowMs: () => 0 };
  const [forThread] = buildScriptedReplies({ text: 'Nine.', inThread: 'Count the herons.' }, clock);
  const [forConversation] = buildScriptedReplies({ text: 'Nine.', inConversation: true }, clock);

  expect({
    inThread: forThread?.when?.(row.body),
    inConversation: forConversation?.when?.(row.body),
  }).toStrictEqual({ inThread: row.inThread, inConversation: row.inConversation });
});

test('it asks about an explicit recording without a message', () => {
  const replies = buildScriptedReplies(
    { text: 'Rain.', askRecording: { fileID: 'fle_rain', question: 'What fell?' } },
    { nowMs: () => 0 },
  );

  expect(getReplyContent(replies[1], {})).toStrictEqual({
    name: 'recordings_ask',
    input: { fileID: 'fle_rain', question: 'What fell?' },
  });
});

test('it searches for the listening tool, then asks about the latest recording sent with a picture', () => {
  const replies = buildScriptedReplies(
    { text: 'A tap drips.', askRecording: { question: 'What drips?', from: '0:05', to: '0:12' } },
    { nowMs: () => 0 },
  );

  const body = {
    messages: [
      {
        role: 'user',
        content:
          '<owner-message from="Robin" sent="noon">\n<dropped-audio id="a-1" n="1" file="fle_old"/>\n</owner-message>',
      },
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: '<owner-message from="Robin" sent="noon">\n<dropped-image id="b-1" n="1" file="fle_pic"/>',
          },
          {
            type: 'image',
            source: { type: 'base64', media_type: 'image/png', data: 'iVBORw0KGgo=' },
          },
          {
            type: 'text',
            text: '\n<dropped-audio id="b-2" n="1" file="fle_c3d4" duration="0:12"/>\n</owner-message>',
          },
        ],
      },
      { role: 'user', content: 'Compare it to fle_old.' },
      ...(buildScriptedBody([{ name: 'files_send', input: {}, result: '{"fileID":"fle_other"}' }])
        .messages ?? []),
    ],
  };

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    { name: 'tool_search', input: { query: 'recordings_ask' } },
    {
      name: 'recordings_ask',
      input: { fileID: 'fle_c3d4', question: 'What drips?', from: '0:05', to: '0:12' },
    },
    'A tap drips.',
  ]);
});

test('it keeps the newest messages as a moment, from the oldest it read to the newest', () => {
  const replies = buildScriptedReplies(
    { text: 'Kept.', keepMoment: { title: 'The first frost', messages: 3 } },
    { nowMs: () => 0 },
  );

  const body = buildScriptedBody([
    {
      name: 'log_read',
      input: { threadID: 'conversation' },
      result: '{"entries":[{"messageID":"msg_c3"},{"messageID":"msg_b2"},{"messageID":"msg_a1"}]}',
    },
  ]);

  expect(replies.map((reply) => getReplyContent(reply, body))).toStrictEqual([
    {
      name: 'log_read',
      input: {
        threadID: 'conversation',
        include: ['user', 'assistant'],
        newestFirst: true,
        limit: 3,
      },
    },
    { name: 'tool_search', input: { query: 'moments_keep' } },
    { name: 'moments_keep', input: { first: 'msg_a1', last: 'msg_c3', title: 'The first frost' } },
    'Kept.',
  ]);
});

test('it asks for a backup, then reads how the backups are, once a search loaded each tool', () => {
  const replies = buildScriptedReplies(
    { text: 'A copy is on its way.', backup: true },
    { nowMs: () => 0 },
  );

  expect(replies.map((reply) => getReplyContent(reply, {}))).toStrictEqual([
    { name: 'tool_search', input: { query: 'backups_stage' } },
    { name: 'backups_stage', input: {} },
    { name: 'tool_search', input: { query: 'backups_read' } },
    { name: 'backups_read', input: {} },
    'A copy is on its way.',
  ]);
});
