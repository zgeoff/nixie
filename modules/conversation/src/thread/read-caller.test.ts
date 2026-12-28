import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startThreadHost } from '../test-utils/start-thread-host.ts';

async function setupTest() {
  const names: Record<string, string> = {
    threads_create: 'conversation.create',
    yard_mail: 'yard.mail',
  };

  // The tools of a server, by the names they go by there.
  const served: Record<string, string> = { garden_dig: 'garden.dig', garden_burn: 'garden.burn' };
  let isBound = true;

  const ctx = await startThreadHost({
    readAgentID: () => {
      const agentID = isBound ? 'agent-original' : null;

      return Promise.resolve(agentID);
    },
    findToolOperations: (_wired, tools) =>
      Promise.resolve({
        operations: tools.flatMap((tool) => names[tool] ?? []),
        onlyUses: [{ type: 'mcp', in: tools.flatMap((tool) => served[tool] ?? []) }],
      }),
  });

  // A check the chat starts, which starts one of its own and then finishes.
  const startNested = async () => {
    ctx.scriptMain(
      { toolUses: [{ name: 'threads_create', input: { message: 'Plan the beans.' } }] },
      { text: 'Started.' },
      { text: 'The beans are planned.' },
    );

    ctx.scriptCheck(
      {
        toolUses: [
          { name: 'threads_create', input: { message: 'Plan the peas.', returnOn: 'none' } },
        ],
        when: (request) => JSON.stringify(request.messages[0]).includes('Plan the beans.'),
      },
      {
        text: 'Peas in May.',
        when: (request) => JSON.stringify(request.messages[0]).includes('Plan the peas.'),
      },
      { text: 'Beans in June.' },
    );

    await ctx.post('Plan the garden.');
    await ctx.settle();

    const listed = await ctx.readThreads();

    const beans = listed.find((thread) => thread.subject === 'Plan the beans.');
    const peas = listed.find((thread) => thread.subject === 'Plan the peas.');
    const inbox = ctx.inboxes.find((each) => each.threadID === beans?.threadID);

    invariant(beans !== undefined && peas !== undefined && inbox !== undefined, 'both ran');

    return { beans, peas, inboxID: inbox.inboxID };
  };

  return {
    ...ctx,
    startNested,
    unbind: () => {
      isBound = false;
    },
  };
}

test('it gives work started after a check has ended no more tools than the check had', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Looked.' }, { text: 'Looked again.' });

  await ctx.you().act('conversation.create', { message: 'Look.', tools: ['threads_create'] });
  await ctx.settle();

  // What a script of the check asks once the check is over.
  const late = ctx.agentAt(ctx.inboxes[0]?.inboxID ?? '');

  const wider = await late.act('conversation.create', {
    message: 'Post it.',
    tools: ['yard_mail'],
  });

  await late.act('conversation.create', { message: 'Look again.' });
  await ctx.settle();

  const child = ctx.requests.find((request) =>
    JSON.stringify(request.messages[0]).includes('Look again.'),
  );

  expect({ wider, tools: child?.tools.map((tool) => tool.name) }).toMatchObject({
    wider: { kind: 'refused', refusal: { kind: 'unknown-tool' } },
    tools: ['threads_create', 'turn_end_silently'],
  });
});

test('it gives work started after a check has ended no other tool of a server', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Looked.' }, { text: 'Looked again.' });

  await ctx.you().act('conversation.create', {
    message: 'Look.',
    tools: ['threads_create', 'garden_dig'],
  });

  await ctx.settle();

  const late = ctx.agentAt(ctx.inboxes[0]?.inboxID ?? '');

  const started = await late.act('conversation.create', { message: 'Look again.' });

  await ctx.settle();

  const child = ctx.agentAt(ctx.inboxes.at(-1)?.inboxID ?? '');
  const wider = { message: 'Clear the bed.', tools: ['threads_create', 'garden_burn'] };
  const same = { message: 'Turn the bed.', tools: ['threads_create', 'garden_dig'] };

  const outcomes = {
    started,
    wider: await late.act('conversation.create', wider),
    widerFromChild: await child.act('conversation.create', wider),
    same: await child.act('conversation.create', same),
  };

  const refused = { kind: 'refused', refusal: { kind: 'unknown-tool' } };

  expect(outcomes).toMatchObject({
    started: { kind: 'done' },
    wider: refused,
    widerFromChild: refused,
    same: { kind: 'done' },
  });
});

test('it names no other chat to a blind review, in its brief or after it', async () => {
  const ctx = await setupTest();

  const blind = 'Shared memory and persona are off.';

  ctx.script(
    { text: 'Fine by me.', when: (request) => request.system.includes(blind) },
    { text: 'Still fine.', when: (request) => request.system.includes(blind) },
  );

  ctx.scriptMain({ text: 'Noted.' }, { text: 'Noted again.' });

  const chat = ctx.agentAt('conversation');

  const created = await chat.act('conversation.create', { message: 'Judge this.', blind: true });

  await ctx.settle();

  invariant(created.kind === 'done', 'the chat started the review');

  await chat.act('conversation.send', {
    threadID: created.value.threadID,
    message: 'Judge that too.',
  });

  await ctx.settle();

  const given = ctx.requests
    .filter((request) => request.system.includes(blind))
    .map((request) => JSON.stringify(request.messages));

  expect({
    requests: given.length,
    hasBrief: given.at(-1)?.includes('Judge that too.'),
    namesChat: given.some((messages) => messages.includes('thread conversation')),
  }).toStrictEqual({ requests: 2, hasBrief: true, namesChat: false });
});

test('it never names you to a blind review that reports to you, or to its follow-up', async () => {
  const ctx = await setupTest();

  ctx.script({ text: 'Fine by me.' }, { text: 'Still fine.' });

  const created = await ctx.you().act('conversation.create', {
    message: 'Judge this.',
    blind: true,
    report: { threadID: 'conversation' },
  });

  await ctx.settle();

  invariant(created.kind === 'done', 'you started the review');

  await ctx.send(created.value.threadID, 'Judge that too.');
  await ctx.settle();

  const given = ctx.requests.map((request) => JSON.stringify(request));

  expect({
    requests: given.length,
    hasEarlier: given.at(-1)?.includes('your human: Judge this.'),
    namesYou: given.some((request) => request.includes('Robin')),
  }).toStrictEqual({ requests: 2, hasEarlier: true, namesYou: false });
});

test('it gives a follow-up no look into the checks that the check before it started', async () => {
  const ctx = await setupTest();
  const nested = await ctx.startNested();

  ctx.scriptChat({ text: 'In May, I believe.' });

  await ctx.send(nested.beans.threadID, 'When do the peas go in?');
  await ctx.settle();

  const followUp = ctx.inboxes.find((inbox) => inbox.isFollowUp);

  invariant(followUp !== undefined, 'the thread has a follow-up');

  const later = ctx.agentAt(followUp.inboxID);
  const first = ctx.agentAt(nested.inboxID);

  const list = await later.act('conversation.find', {});
  const page = await later.act('conversation.history', { threadID: nested.peas.threadID });

  const forgot = await later.act('conversation.forget', {
    messageID: nested.peas.messageID ?? '',
  });

  const own = await later.act('conversation.history', { threadID: nested.beans.threadID });

  // It may still write there, and forget what it wrote itself.
  const wrote = await later.act('conversation.send', {
    threadID: nested.peas.threadID,
    message: 'Still May?',
  });

  const unsaid = await later.act('conversation.forget', {
    messageID: wrote.kind === 'done' ? wrote.value.messageID : '',
  });

  const asStarter = await first.act('conversation.history', { threadID: nested.peas.threadID });

  expect({
    listed: JSON.stringify(list).includes(nested.peas.threadID),
    page,
    forgot,
    own: own.kind,
    asStarter: asStarter.kind,
    wrote: wrote.kind,
    unsaid: unsaid.kind,
  }).toMatchObject({
    listed: false,
    page: { kind: 'refused', refusal: { kind: 'not-found' } },
    forgot: { kind: 'refused', refusal: { kind: 'not-found' } },
    own: 'done',
    asStarter: 'done',
    wrote: 'done',
    unsaid: 'done',
  });
});

test('it answers a repeated start with the first one, though the asker has lost its binding', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Looked.' });

  const chat = ctx.agentAt('conversation');
  const input = { message: 'Look.', returnOn: 'none' } as const;

  const first = await chat.act('conversation.create', input, { once: 'look' });

  await ctx.settle();

  ctx.unbind();

  const repeat = await chat.act('conversation.create', input, { once: 'look' });
  const fresh = await chat.act('conversation.create', input, { once: 'look-again' });
  const listed = await ctx.readThreads();

  expect({ repeat, fresh, started: listed.length }).toMatchObject({
    repeat: { kind: 'done', value: first.kind === 'done' ? first.value : {} },
    fresh: { kind: 'refused', refusal: { kind: 'unavailable' } },
    started: 1,
  });
});

test('it answers a repeated stop with the first outcome, once the check is over', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.scriptCheck(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { text: 'Waiting.' },
  );

  const created = await ctx.createThread('Post it.');

  await ctx.settle();

  const stop = { threadID: created.threadID, messageID: created.startMessageID };

  const first = await ctx.you().act('conversation.stop-check', stop, { once: 'stop' });
  const repeat = await ctx.you().act('conversation.stop-check', stop, { once: 'stop' });
  const fresh = await ctx.you().act('conversation.stop-check', stop, { once: 'stop-again' });

  expect({ first, repeat, fresh }).toMatchObject({
    first: { kind: 'done' },
    repeat: { kind: 'done' },
    fresh: { kind: 'refused', refusal: { kind: 'stale' } },
  });
});

test('it gives one assignment of the agent nothing another started for it to read', async () => {
  const ctx = await setupTest();
  const nested = await ctx.startNested();

  // The chat started the beans, and the beans started the peas.
  const chat = ctx.agentAt('conversation');

  const beans = await chat.act('conversation.history', { threadID: nested.beans.threadID });
  const peas = await chat.act('conversation.history', { threadID: nested.peas.threadID });

  const stopped = await chat.act('conversation.stop-check', {
    threadID: nested.peas.threadID,
    messageID: 'none',
  });

  expect({ beans: beans.kind, peas, stopped }).toMatchObject({
    beans: 'done',
    peas: { kind: 'refused', refusal: { kind: 'not-found' } },
    stopped: { kind: 'refused', refusal: { kind: 'not-found' } },
  });
});
