import { expect, test } from 'bun:test';
import { buildScriptedReplies, isConversationTurn } from './build-scripted-replies';

test('it queues a plain reply alone', () => {
  expect(buildScriptedReplies({ text: 'The heron left at dawn.' })).toStrictEqual([
    { text: 'The heron left at dawn.' },
  ]);
});

test('it queues the memory tool call before the reply', () => {
  expect(
    buildScriptedReplies({ text: 'I will ask first.', memory: 'The user keeps bees.' }),
  ).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__log_read', input: { thread: 'conversation' } } },
    {
      toolUse: {
        name: 'mcp__nixie__memory_remember',
        input: expect.toBeFunction(),
      },
    },
    { text: 'I will ask first.' },
  ]);
});

test('it queues the erase call for the record with the given event ID before the reply', () => {
  expect(
    buildScriptedReplies({ text: 'The erase waits for you.', forgetMessage: '4182' }),
  ).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__forget_message', input: { record: '4182' } } },
    { text: 'The erase waits for you.' },
  ]);
});

test('it queues the mandate call with its condition and note before the reply', () => {
  expect(
    buildScriptedReplies({
      text: 'The mandate waits for you.',
      ruleCondition: {
        title: 'Memory today',
        cel: 'args.subject == "owner"',
        note: 'Owner facts only.',
      },
    }),
  ).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__rule_propose_mandate',
        input: {
          title: 'Memory today',
          rules: [
            {
              outcome: 'allow',
              tools: ['memory.remember'],
              cel: 'args.subject == "owner"',
              note: 'Owner facts only.',
            },
          ],
        },
      },
    },
    { text: 'The mandate waits for you.' },
  ]);
});

test('it queues the mandate call with the exception blocks of its rule', () => {
  expect(
    buildScriptedReplies({
      text: 'The mandate waits for you.',
      ruleCondition: {
        title: 'Memory today',
        cel: 'args.subject == "owner"',
        note: 'Owner facts only.',
        except: [{ tasks: ['weekly-digest'] }],
      },
    }),
  ).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__rule_propose_mandate',
        input: {
          title: 'Memory today',
          rules: [
            {
              outcome: 'allow',
              tools: ['memory.remember'],
              cel: 'args.subject == "owner"',
              note: 'Owner facts only.',
              except: [{ tasks: ['weekly-digest'] }],
            },
          ],
        },
      },
    },
    { text: 'The mandate waits for you.' },
  ]);
});

test('it queues the atc start for the conversation before the reply, and no reply for a task', () => {
  const replies = buildScriptedReplies({
    text: 'I asked to start the session.',
    codingTask: {
      name: 'Login fix',
      brief: 'Fix the login test.',
      repo: { url: 'https://example.net/acme/app.git', ref: 'main' },
    },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };
  const taskBody = { tools: [{ name: 'mcp__nixie__memory_recall' }] };

  expect(
    replies.map((reply) => ({
      reply: { ...reply, when: undefined },
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskBody),
    })),
  ).toStrictEqual([
    {
      reply: {
        toolUse: {
          name: 'mcp__nixie__coding_start',
          input: {
            name: 'Login fix',
            brief: 'Fix the login test.',
            repo: { url: 'https://example.net/acme/app.git', ref: 'main' },
          },
        },
        when: undefined,
      },
      forConversation: true,
      forTask: false,
    },
    {
      reply: { text: 'I asked to start the session.', when: undefined },
      forConversation: true,
      forTask: false,
    },
  ]);
});

test('it queues the task start and the conversation reply for the conversation, and the task reply for the task', () => {
  const replies = buildScriptedReplies({
    text: 'I started the tide tables.',
    task: { name: 'Tide tables', brief: 'Write down the tides.', reply: 'Tides noted.' },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };
  const taskBody = { tools: [{ name: 'mcp__nixie__memory_recall' }] };

  expect(
    replies.map((reply) => ({
      reply: { ...reply, when: undefined },
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskBody),
    })),
  ).toStrictEqual([
    {
      reply: {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: { name: 'Tide tables', brief: 'Write down the tides.' },
        },
        when: undefined,
      },
      forConversation: true,
      forTask: false,
    },
    {
      reply: { text: 'I started the tide tables.', when: undefined },
      forConversation: true,
      forTask: false,
    },
    { reply: { text: 'Tides noted.', when: undefined }, forConversation: false, forTask: true },
  ]);
});

test("it starts a task with the start's persona and skills, and queues the task's skill reads before its reply", () => {
  const replies = buildScriptedReplies({
    text: 'I started a fresh reader.',
    task: {
      name: 'Fresh reader',
      brief: 'Read the tide skill.',
      reply: 'Read it.',
      persona: 'none',
      skills: ['tide-tables'],
      skillReads: ['bird-log'],
    },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };
  const taskBody = { tools: [{ name: 'mcp__nixie__skill_read' }] };

  expect(
    replies.map((reply) => ({
      reply: { ...reply, when: undefined },
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskBody),
    })),
  ).toStrictEqual([
    {
      reply: {
        toolUse: {
          name: 'mcp__nixie__task_start',
          input: {
            name: 'Fresh reader',
            brief: 'Read the tide skill.',
            persona: 'none',
            skills: ['tide-tables'],
          },
        },
        when: undefined,
      },
      forConversation: true,
      forTask: false,
    },
    {
      reply: { text: 'I started a fresh reader.', when: undefined },
      forConversation: true,
      forTask: false,
    },
    {
      reply: {
        toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'tide-tables' } },
        when: undefined,
      },
      forConversation: false,
      forTask: true,
    },
    {
      reply: {
        toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'bird-log' } },
        when: undefined,
      },
      forConversation: false,
      forTask: true,
    },
    { reply: { text: 'Read it.', when: undefined }, forConversation: false, forTask: true },
  ]);
});

test("it queues the task's report of the text its skill read returned after its reads, and the conversation's answer to the report last", () => {
  const replies = buildScriptedReplies({
    text: 'I started a fresh reader.',
    task: {
      name: 'Fresh reader',
      brief: 'Read the tide skill.',
      reply: 'Read it.',
      skills: ['tide-tables'],
      skillReport: { answer: 'The fresh reader says to read the table.' },
    },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };

  const taskBody = {
    tools: [{ name: 'mcp__nixie__skill_read' }],
    messages: [
      {
        role: 'assistant',
        content: [
          {
            type: 'tool_use',
            id: 'toolu_01',
            name: 'mcp__nixie__skill_read',
            input: { name: 'tide-tables' },
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_01',
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  skill: 'tide-tables',
                  version: 'sha256:abc',
                  text: '# Tides\nRead the table.',
                  files: [],
                }),
              },
            ],
          },
        ],
      },
    ],
  };

  expect(
    replies.map((reply) => {
      const input = 'toolUse' in reply ? reply.toolUse?.input : undefined;

      return {
        tool: 'toolUse' in reply ? reply.toolUse?.name : undefined,
        input: typeof input === 'function' ? input(taskBody) : input,
        text: 'text' in reply ? reply.text : undefined,
        forConversation: reply.when?.(conversation),
      };
    }),
  ).toStrictEqual([
    {
      tool: 'mcp__nixie__task_start',
      input: { name: 'Fresh reader', brief: 'Read the tide skill.', skills: ['tide-tables'] },
      text: undefined,
      forConversation: true,
    },
    {
      tool: undefined,
      input: undefined,
      text: 'I started a fresh reader.',
      forConversation: true,
    },
    {
      tool: 'mcp__nixie__skill_read',
      input: { name: 'tide-tables' },
      text: undefined,
      forConversation: false,
    },
    {
      tool: 'mcp__nixie__task_report',
      input: { summary: '# Tides\nRead the table.' },
      text: undefined,
      forConversation: false,
    },
    { tool: undefined, input: undefined, text: 'Read it.', forConversation: false },
    {
      tool: undefined,
      input: undefined,
      text: 'The fresh reader says to read the table.',
      forConversation: true,
    },
  ]);
});

test('it fails the report of a task whose request holds no read of its skill', () => {
  const replies = buildScriptedReplies({
    text: 'I started a fresh reader.',
    task: {
      name: 'Fresh reader',
      brief: 'Read the tide skill.',
      reply: 'Read it.',
      skills: ['tide-tables'],
      skillReport: { answer: 'The fresh reader read it.' },
    },
  });

  const report = replies.find(
    (reply) => 'toolUse' in reply && reply.toolUse?.name === 'mcp__nixie__task_report',
  );

  const input = report !== undefined && 'toolUse' in report ? report.toolUse?.input : undefined;

  expect(() =>
    typeof input === 'function' ? input({ messages: [{ role: 'user', content: '{}' }] }) : null,
  ).toThrow('holds no read of the skill tide-tables');
});

test('it queues a draw, an edit of the drawn picture, and a list before the reply', () => {
  const replies = buildScriptedReplies({
    text: 'Here are both pictures.',
    draw: { prompt: 'A heron at dawn.', edit: 'Make the sky pink.' },
  });

  const body = {
    messages: [{ role: 'user', content: '{"result":{"image":"cm1abc","size":"1024x1024"}}' }],
  };

  const inputs = replies.map((reply) => {
    const input = 'toolUse' in reply ? reply.toolUse?.input : undefined;

    return typeof input === 'function' ? input(body) : input;
  });

  expect(inputs).toStrictEqual([
    { prompt: 'A heron at dawn.' },
    { prompt: 'Make the sky pink.', from: 'cm1abc' },
    {},
    undefined,
  ]);
});

test('it queues a handover ask with its reason before the reply, and an answer to the record of the ask after it', () => {
  const replies = buildScriptedReplies({
    text: 'I asked you to take over.',
    handover: { reason: 'itch.io asks for a CAPTCHA' },
  });

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__computer_handover',
        input: { reason: 'itch.io asks for a CAPTCHA' },
      },
    },
    { text: 'I asked you to take over.' },
    { text: 'I will wait for you to take over.' },
  ]);
});

test('it queues the handover ask for the conversation when the reply also starts a task', () => {
  const replies = buildScriptedReplies({
    text: 'I started the tide tables.',
    task: { name: 'Tide tables', brief: 'Write down the tides.', reply: 'Tides noted.' },
    handover: { reason: 'itch.io asks for a CAPTCHA' },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };

  const forConversation = replies
    .filter((reply) => reply.when?.(conversation) === true)
    .map(
      (reply) =>
        ('toolUse' in reply ? reply.toolUse?.name : undefined) ??
        ('text' in reply ? reply.text : undefined),
    );

  expect(forConversation).toStrictEqual([
    'mcp__nixie__computer_handover',
    'mcp__nixie__task_start',
    'I started the tide tables.',
    'I will wait for you to take over.',
  ]);
});

test('it queues a send of a picture after the list when the draw asks for it', () => {
  const replies = buildScriptedReplies({
    text: 'Here is the picture.',
    draw: { prompt: 'A heron at dawn.', edit: 'Make the sky pink.', send: true },
  });

  const body = {
    messages: [{ role: 'user', content: '{"result":{"image":"cm1abc","size":"1024x1024"}}' }],
  };

  const calls = replies.map((reply) => {
    const toolUse = 'toolUse' in reply ? reply.toolUse : undefined;
    const input = toolUse?.input;

    return { name: toolUse?.name, input: typeof input === 'function' ? input(body) : input };
  });

  expect(calls.at(-2)).toStrictEqual({ name: 'mcp__nixie__file_send', input: { file: 'cm1abc' } });
});

test('it queues a forget of the note with the given short ID before the reply', () => {
  const replies = buildScriptedReplies({ text: 'Forgotten.', forgetNote: 'n4w8k2c6rd' });

  expect(replies).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__notebook_forget', input: { id: 'n4w8k2c6rd' } } },
    { text: 'Forgotten.' },
  ]);
});

test('it queues a retire of the note with the given short ID before the reply', () => {
  const replies = buildScriptedReplies({ text: 'Retired.', retireNote: 'n4w8k2c6rd' });

  expect(replies).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__notebook_retire', input: { note: 'n4w8k2c6rd' } } },
    { text: 'Retired.' },
  ]);
});

test('it queues 2 note writes and a link from the private note to the first', () => {
  const replies = buildScriptedReplies({
    text: 'Both notes are written.',
    notebook: {
      title: 'Boiler notes',
      body: 'It trips at night.',
      privateTitle: 'Winter diary',
      privateBody: 'Dear diary, it snowed.',
    },
  });

  const names = replies.map((reply) => ('toolUse' in reply ? reply.toolUse.name : 'text'));

  const inputs = replies
    .slice(0, 2)
    .map((reply) => ('toolUse' in reply ? reply.toolUse.input : null));

  expect(names).toStrictEqual([
    'mcp__nixie__notebook_write',
    'mcp__nixie__notebook_write',
    'mcp__nixie__notebook_link',
    'text',
  ]);

  expect(inputs).toStrictEqual([
    { title: 'Boiler notes', body: 'It trips at night.', tags: ['verify'] },
    { title: 'Winter diary', body: 'Dear diary, it snowed.', isPrivate: true },
  ]);
});

test('it links the notes that the writes of this turn returned, not older notes', () => {
  const link = buildScriptedReplies({
    text: 'Both notes are written.',
    notebook: {
      title: 'Boiler notes',
      body: 'It trips at night.',
      privateTitle: 'Winter diary',
      privateBody: 'Dear diary, it snowed.',
    },
  }).at(2);

  const toolUse = link !== undefined && 'toolUse' in link ? link.toolUse : undefined;
  const input = toolUse?.input;

  const messages = [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'old1',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Boiler notes' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'old1',
          content: '{"result":{"note":"oldnoteone","version":3}}',
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'old2',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Winter diary' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'old2',
          content: '{"result":{"note":"oldnotetwo","version":1}}',
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'new1',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Boiler notes' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'new1',
          content: '{"result":{"note":"n4w8k2c6rd","version":4}}',
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'new2',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Winter diary' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'new2',
          content: '{"result":{"note":"d8p3q1z6mw","version":2}}',
        },
      ],
    },
  ];

  const linked = typeof input === 'function' ? input({ messages }) : input;

  expect(linked).toStrictEqual({
    from: 'd8p3q1z6mw',
    to: { note: 'n4w8k2c6rd' },
    type: 'cites',
    reason: 'the private note rests on it',
  });
});

test('it fails the link when a write was refused and an older note holds the title', () => {
  const link = buildScriptedReplies({
    text: 'Both notes are written.',
    notebook: {
      title: 'Boiler notes',
      body: 'It trips at night.',
      privateTitle: 'Winter diary',
      privateBody: 'Dear diary, it snowed.',
    },
  }).at(2);

  const toolUse = link !== undefined && 'toolUse' in link ? link.toolUse : undefined;
  const input = toolUse?.input;

  const messages = [
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'old1',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Boiler notes' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'old1',
          content: '{"result":{"note":"oldnoteone","version":3}}',
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'old2',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Winter diary' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'old2',
          content: '{"result":{"note":"oldnotetwo","version":1}}',
        },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'new1',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Boiler notes' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'new1', content: '{"error":{"code":"REFUSED"}}' },
      ],
    },
    {
      role: 'assistant',
      content: [
        {
          type: 'tool_use',
          id: 'new2',
          name: 'mcp__nixie__notebook_write',
          input: { title: 'Winter diary' },
        },
      ],
    },
    {
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 'new2',
          content: '{"result":{"note":"d8p3q1z6mw","version":2}}',
        },
      ],
    },
  ];

  const readInput = typeof input === 'function' ? input : () => input;

  expect(() => readInput({ messages })).toThrow(/returned no note ID/u);
});

test('it queues the note writes before the task start when the reply holds both', () => {
  const replies = buildScriptedReplies({
    text: 'Both notes are written and the task is started.',
    notebook: {
      title: 'Boiler notes',
      body: 'It trips at night.',
      privateTitle: 'Winter diary',
      privateBody: 'Dear diary, it snowed.',
    },
    task: { name: 'Check the boiler', brief: 'Look at it.', reply: 'Checked.' },
  });

  const names = replies.map((reply) => ('toolUse' in reply ? reply.toolUse.name : 'text'));

  expect(names).toStrictEqual([
    'mcp__nixie__notebook_write',
    'mcp__nixie__notebook_write',
    'mcp__nixie__notebook_link',
    'mcp__nixie__task_start',
    'text',
    'text',
  ]);
});

test('it queues a reminder, then a note that holds the short ID of the related memory the reminder named', () => {
  const replies = buildScriptedReplies({
    text: 'The reminder is set.',
    reminder: { name: 'Check the bees', note: 'Check on the bees.' },
  });

  const body = {
    messages: [
      {
        role: 'user',
        content: '{"result":{"reminder":"abc","related":[{"shortID":"k3m9q2xzab","text":"Bees"}]}}',
      },
    ],
  };

  const inputs = replies.map((reply) => {
    const input = 'toolUse' in reply ? reply.toolUse?.input : undefined;

    return typeof input === 'function' ? input(body) : input;
  });

  expect(inputs).toStrictEqual([
    {
      name: 'Check the bees',
      note: 'Check on the bees.',
      trigger: { at: '2099-01-01T09:00:00' },
    },
    { title: 'Related memory', body: 'k3m9q2xzab', tags: ['verify'] },
    undefined,
  ]);
});

test('it fails the note of a reminder whose result names no related memory', () => {
  const replies = buildScriptedReplies({
    text: 'The reminder is set.',
    reminder: { name: 'Check the bees', note: 'Check on the bees.' },
  });

  const [, note] = replies;
  const input = note !== undefined && 'toolUse' in note ? note.toolUse?.input : undefined;

  expect(() =>
    typeof input === 'function' ? input({ messages: [{ role: 'user', content: '{}' }] }) : null,
  ).toThrow('names no related memory');
});

test('it queues the wake rule call of the mailbox before the reply', () => {
  expect(
    buildScriptedReplies({
      text: 'I will watch for it.',
      mailWatch: { from: '@library.example.org' },
    }),
  ).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__mail_wake_set',
        input: { from: ['@library.example.org'], window: '1m' },
      },
    },
    { text: 'I will watch for it.' },
  ]);
});

test('it queues the wake rule call of the phone before the reply', () => {
  expect(
    buildScriptedReplies({
      text: 'I will watch for it.',
      phoneWatch: { from: '+61422222222' },
    }),
  ).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__phone_wake_set',
        input: { from: ['+61422222222'], window: '1m' },
      },
    },
    { text: 'I will watch for it.' },
  ]);
});

test('it queues the text of the phone before the reply', () => {
  expect(
    buildScriptedReplies({
      text: 'I answered.',
      phoneSend: { to: '+61422222222', body: 'On my way.' },
    }),
  ).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__phone_send',
        input: { to: '+61422222222', body: 'On my way.' },
      },
    },
    { text: 'I answered.' },
  ]);
});

test('it opens the text that the list of texts named', () => {
  const replies = buildScriptedReplies({
    text: 'I read it.',
    phoneRead: { from: '+61422222222' },
  });

  const [, open] = replies;
  const openCall = open !== undefined && 'toolUse' in open ? open.toolUse : null;
  const readInput = openCall?.input;

  const listed = {
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_list',
            content: JSON.stringify({ texts: [{ text: 'k3x9a2m1', at: 'now' }] }),
          },
        ],
      },
    ],
  };

  const opened = typeof readInput === 'function' ? readInput(listed) : readInput;

  expect(opened).toStrictEqual({ text: 'k3x9a2m1' });
});

test('it keeps the Gmail wake rule call and the reply for a request that offers the wake tool', () => {
  const replies = buildScriptedReplies({
    text: 'I will watch for it.',
    gmailWatch: { from: '@library.example.org' },
  });

  const checker = { tools: [{ name: 'StructuredOutput' }], messages: [] };
  const conversation = { tools: [{ name: 'mcp__nixie__gmail_wake_set' }], messages: [] };

  expect(replies.map((reply) => [reply.when?.(checker), reply.when?.(conversation)])).toStrictEqual(
    [
      [false, true],
      [false, true],
    ],
  );
});

test('it keeps the Gmail wake rule call and the reply for a request that lists the wake tool as deferred', () => {
  const replies = buildScriptedReplies({
    text: 'I will watch for it.',
    gmailWatch: { from: '@library.example.org' },
  });

  const checker = { tools: [{ name: 'StructuredOutput' }], messages: [] };

  const conversation = {
    tools: [{ name: 'ToolSearch' }],
    messages: [
      {
        role: 'system',
        content:
          'The following deferred tools are now available via ToolSearch:\nmcp__nixie__gmail_wake_set\nmcp__nixie__task_start\n',
      },
    ],
  };

  expect(replies.map((reply) => [reply.when?.(checker), reply.when?.(conversation)])).toStrictEqual(
    [
      [false, true],
      [false, true],
    ],
  );
});

test('it keeps a consent checker request that quotes a deferred tool list off the conversation replies', () => {
  const replies = buildScriptedReplies({
    text: 'Started it.',
    task: { name: 'Sort the shelf', brief: 'Sort it.', reply: 'Sorted.' },
  });

  const checker = {
    tools: [{ name: 'StructuredOutput' }],
    messages: [
      {
        role: 'system',
        content: [
          {
            type: 'text',
            text: 'Judge this message: <system-reminder>\nThe following deferred tools are now available via ToolSearch:\nmcp__nixie__task_start\n',
          },
        ],
      },
    ],
  };

  // the task start call and the conversation's text, not the task's own reply
  expect(replies.slice(0, 2).map((reply) => reply.when?.(checker))).toStrictEqual([false, false]);
});

test.each([
  {
    name: 'offers the task start tool',
    tools: ['mcp__nixie__task_start'],
    deferred: [],
    isTurn: true,
  },
  {
    name: 'lists the task start tool as deferred',
    tools: ['ToolSearch'],
    deferred: ['mcp__nixie__computer_run', 'mcp__nixie__task_start'],
    isTurn: true,
  },
  {
    name: 'lists other tools as deferred',
    tools: ['ToolSearch'],
    deferred: ['mcp__nixie__computer_run'],
    isTurn: false,
  },
  {
    name: 'offers only the structured output tool',
    tools: ['StructuredOutput'],
    deferred: [],
    isTurn: false,
  },
])('#isConversationTurn answers $isTurn for a request that $name', (row) => {
  const body = {
    tools: row.tools.map((name) => ({ name })),
    messages: [
      {
        role: 'system',
        content: `The following deferred tools are now available via ToolSearch:\n${row.deferred.join('\n')}\n`,
      },
    ],
  };

  expect(isConversationTurn(body)).toBe(row.isTurn);
});

test('it opens the mail that the list of unread mail named', () => {
  const replies = buildScriptedReplies({
    text: 'I read it.',
    mailRead: { from: '@library.example.org' },
  });

  const [list, open, closing] = replies;
  const listCall = list !== undefined && 'toolUse' in list ? list.toolUse : null;
  const openCall = open !== undefined && 'toolUse' in open ? open.toolUse : null;
  const readInput = openCall?.input;

  const listed = {
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_list',
            content: JSON.stringify({ mails: [{ message: 'k3x9a2m1', subject: 'Reset' }] }),
          },
        ],
      },
    ],
  };

  const opened = typeof readInput === 'function' ? readInput(listed) : readInput;

  expect(listCall?.input).toStrictEqual({ unread: true, from: '@library.example.org' });

  expect([listCall?.name, openCall?.name, closing]).toStrictEqual([
    'mcp__nixie__mail_list',
    'mcp__nixie__mail_read',
    { text: 'I read it.' },
  ]);

  expect(opened).toStrictEqual({ message: 'k3x9a2m1' });
});

test('it fails the open of a mail when the newest list is empty, though an older list named a mail', () => {
  const replies = buildScriptedReplies({
    text: 'I read it.',
    mailRead: { from: '@library.example.org' },
  });

  const [, open] = replies;
  const openCall = open !== undefined && 'toolUse' in open ? open.toolUse : null;
  const readInput = openCall?.input;

  const body = {
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_list',
            content: JSON.stringify({ mails: [{ message: 'k3x9a2m1', subject: 'Reset' }] }),
          },
        ],
      },
      {
        role: 'user',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_again',
            content: JSON.stringify({ mails: [] }),
          },
        ],
      },
    ],
  };

  expect(() => (typeof readInput === 'function' ? readInput(body) : null)).toThrow('names no mail');
});

test('it gives the reply the output tokens that price it', () => {
  expect(buildScriptedReplies({ text: 'The heron left.', outputTokens: 125_000 })).toStrictEqual([
    { text: 'The heron left.', usage: { input_tokens: 10, output_tokens: 125_000 } },
  ]);
});

test('it lists the events of the span, then invites the guest to the new event', () => {
  const replies = buildScriptedReplies({
    text: 'The invitation waits for your approval.',
    calendarInvite: {
      title: 'Lunch',
      start: '2026-12-02T12:00:00+11:00',
      end: '2026-12-02T13:00:00+11:00',
      guest: 'lee@example.org',
    },
  });

  expect(replies).toStrictEqual([
    {
      toolUse: {
        name: 'mcp__nixie__calendar_list_events',
        input: { from: '2026-12-02T12:00:00+11:00', to: '2026-12-02T13:00:00+11:00' },
      },
    },
    {
      toolUse: {
        name: 'mcp__nixie__calendar_create_event_with_guests',
        input: {
          title: 'Lunch',
          start: '2026-12-02T12:00:00+11:00',
          end: '2026-12-02T13:00:00+11:00',
          guests: ['lee@example.org'],
        },
      },
    },
    { text: 'The invitation waits for your approval.' },
  ]);
});

test('it searches the files, then creates the text file once the search listed a file', () => {
  const replies = buildScriptedReplies({
    text: 'The file is made.',
    driveCreate: { query: 'plan', name: 'Packing list', text: 'Passport.' },
  });

  const body = {
    messages: [
      {
        role: 'user',
        content:
          '{"result":{"files":[{"file":"d1.abc","name":"Trip plan","type":"doc"}],"next":null,"note":null}}',
      },
    ],
  };

  const inputs = replies.map((reply) => {
    const input = 'toolUse' in reply ? reply.toolUse?.input : undefined;

    return typeof input === 'function' ? input(body) : input;
  });

  expect(inputs).toStrictEqual([
    { query: 'plan' },
    { name: 'Packing list', text: 'Passport.', as: 'text' },
    undefined,
  ]);
});

test.each([
  ['an empty list', '{"result":{"files":[],"next":null,"note":"no files"}}'],
  ['an error', '{"error":"the search failed"}'],
])('it fails the create of a drive file when the search returned %s', (_title, content) => {
  const replies = buildScriptedReplies({
    text: 'The file is made.',
    driveCreate: { query: 'plan', name: 'Packing list', text: 'Passport.' },
  });

  const [, create] = replies;
  const input = create !== undefined && 'toolUse' in create ? create.toolUse?.input : undefined;

  expect(() =>
    typeof input === 'function' ? input({ messages: [{ role: 'user', content }] }) : null,
  ).toThrow('lists no file');
});

test('it reads each named skill before the closing reply', () => {
  const replies = buildScriptedReplies({
    text: 'I read them.',
    skillRead: { names: ['tide-tables', 'bird-log'] },
  });

  expect(replies).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'tide-tables' } } },
    { toolUse: { name: 'mcp__nixie__skill_read', input: { name: 'bird-log' } } },
    { text: 'I read them.' },
  ]);
});

test('it calls the named tool of an MCP server before the closing reply', () => {
  const replies = buildScriptedReplies({
    text: 'It is item 7.',
    mcpCall: { tool: 'tracker.lookup', input: { number: 7 } },
  });

  expect(replies).toStrictEqual([
    { toolUse: { name: 'mcp__nixie__tracker_lookup', input: { number: 7 } } },
    { text: 'It is item 7.' },
  ]);
});

test('it starts the task with the memory read and the remember tool when it saves a memory', () => {
  const replies = buildScriptedReplies({
    text: 'I started the tide tables.',
    task: {
      name: 'Tide tables',
      brief: 'Write down the tides.',
      reply: 'Tides noted.',
      memory: 'The harbour wall floods at spring tides',
    },
  });

  const start = replies.find(
    (reply) => 'toolUse' in reply && reply.toolUse.name === 'mcp__nixie__task_start',
  );

  expect(start).toMatchObject({
    toolUse: {
      input: {
        name: 'Tide tables',
        brief: 'Write down the tides.',
        memory: 'read',
        tools: ['memory.remember'],
      },
    },
  });
});

test('it starts the task with no memory grant when it proposes none', () => {
  const replies = buildScriptedReplies({
    text: 'I started the tide tables.',
    task: { name: 'Tide tables', brief: 'Write down the tides.', reply: 'Tides noted.' },
  });

  const start = replies.find(
    (reply) => 'toolUse' in reply && reply.toolUse.name === 'mcp__nixie__task_start',
  );

  expect(start).not.toMatchObject({ toolUse: { input: { memory: 'read' } } });
});

test('it queues the memory write of a started task before its reply, for the task alone', () => {
  const replies = buildScriptedReplies({
    text: 'I started the tide tables.',
    task: {
      name: 'Tide tables',
      brief: 'Write down the tides.',
      reply: 'Tides noted.',
      memory: 'The harbour wall floods at spring tides',
    },
  });

  const conversation = { tools: [{ name: 'mcp__nixie__task_start' }] };
  const taskBody = { tools: [{ name: 'mcp__nixie__memory_recall' }] };

  expect(
    replies.map((reply) => ({
      name: 'toolUse' in reply ? reply.toolUse.name : 'text',
      forConversation: reply.when?.(conversation),
      forTask: reply.when?.(taskBody),
    })),
  ).toStrictEqual([
    { name: 'mcp__nixie__task_start', forConversation: true, forTask: false },
    { name: 'text', forConversation: true, forTask: false },
    { name: 'mcp__nixie__log_read', forConversation: false, forTask: true },
    { name: 'mcp__nixie__memory_remember', forConversation: false, forTask: true },
    { name: 'text', forConversation: false, forTask: true },
  ]);
});
