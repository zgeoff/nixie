import { expect, test } from 'bun:test';
import { pickDoneValue } from '../../test-utils/pick-done-value.ts';
import { startThreadHost } from '../../test-utils/start-thread-host.ts';

function setupTest() {
  return startThreadHost();
}

test('it answers a message after the check finished in a follow-up that reports to nobody', async () => {
  const ctx = await setupTest();

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
    { text: 'There are 12 pears.' },
  );

  ctx.scriptCheck({ text: 'Twelve pears.' });
  ctx.scriptChat({ text: 'Yes, I left out the bruised ones.' });

  await ctx.post('How many pears are there?');
  await ctx.settle();

  const [thread] = await ctx.readThreads();

  const threadID = thread?.threadID ?? '';

  await ctx.send(threadID, 'Did you count the bruised ones?');
  await ctx.settle();

  const page = await ctx.readThread(threadID);
  const main = await ctx.readTexts();

  const prompt = JSON.stringify(ctx.requests.at(-1));

  expect({
    texts: page.items.map((item) => ('text' in item ? item.text : item.state)),
    state: page.state,
    main,
    isToldBefore: prompt.includes('Robin: Count the pears.') || prompt.includes('Twelve pears.'),
  }).toStrictEqual({
    texts: [
      'Count the pears.',
      'Twelve pears.',
      'Did you count the bruised ones?',
      'Yes, I left out the bruised ones.',
    ],
    state: 'finished',
    main: ['How many pears are there?', 'I am on it.', 'There are 12 pears.'],
    isToldBefore: true,
  });

  // The follow-up leaves the thread's link where the request was.
  const listed = await ctx.readThreads();

  expect(listed[0]?.origin).toStrictEqual(thread?.origin);
});

test('it gives a message to the check that runs, which answers it before it finishes', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();

  // Never released, so only your message can cut the answer off.
  const held = Promise.withResolvers<void>();

  ctx.scriptCheck(
    {
      text: 'Counting.',
      gate: held.promise,
      when: () => {
        entered.resolve();

        return true;
      },
    },
    { text: '12 pears, 2 bruised.' },
  );

  const created = await ctx.createThread('Count the pears.');

  await entered.promise;

  await ctx.send(created.threadID, 'Count the bruised ones too.');
  await ctx.settle();

  const page = await ctx.readThread(created.threadID);

  expect({
    state: page.state,
    texts: page.items.map((item) => ('text' in item ? item.text : item.state)),
    requests: ctx.requests.length,
  }).toStrictEqual({
    state: 'finished',
    texts: ['Count the pears.', 'Count the bruised ones too.', '12 pears, 2 bruised.'],
    requests: 2,
  });
});

test('it answers you in a check whose approval still waits, while the chat goes on', async () => {
  const ctx = await setupTest();

  ctx.asking.add('yard.mail');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Mail Sam the list.' } }] },
    { text: 'I am on it.' },
    { text: 'The beans go in tomorrow.' },
  );

  ctx.scriptCheck(
    { toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }] },
    { text: 'I asked you.' },
    { text: 'The list has the beans too.' },
  );

  await ctx.post('Get the seed list to Sam.');
  await ctx.settle();

  const [held] = await ctx.readThreads();

  const threadID = held?.threadID ?? '';

  await ctx.send(threadID, 'Are the beans on it?');
  await ctx.post('When do the beans go in?');
  await ctx.settle();

  const page = await ctx.readThread(threadID);
  const cards = await ctx.readQuestions();

  expect({
    state: page.state,
    texts: page.items.map((item) => ('text' in item ? item.text : item.state)),
    main: await ctx.readTexts(),
    isCardOpen: page.questionIDs?.join(',') === cards.map((card) => card.id).join(','),
    cards: cards.length,
    posted: ctx.jobs.posted,
  }).toStrictEqual({
    state: 'waiting',
    texts: [
      'Mail Sam the list.',
      'I asked you.',
      'Are the beans on it?',
      'The list has the beans too.',
    ],
    main: [
      'Get the seed list to Sam.',
      'I am on it.',
      'When do the beans go in?',
      'The beans go in tomorrow.',
    ],
    isCardOpen: true,
    cards: 1,
    posted: [],
  });
});

test('it posts the same message once when the same send is asked twice', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Done.' });
  ctx.scriptChat({ text: 'Sure.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const send = () =>
    ctx
      .you()
      .act(
        'conversation.send',
        { threadID: created.threadID, message: 'Again?' },
        { once: 'send-again' },
      );

  const first = await send();

  await ctx.settle();

  const second = await send();

  await ctx.settle();

  const page = await ctx.readThread(created.threadID);

  expect({ second, count: page.items.length }).toStrictEqual({ second: first, count: 4 });
});

test('it refuses a send to a thread that is not there', async () => {
  const ctx = await setupTest();
  const result = await ctx.you().act('conversation.send', { threadID: 'nowhere', message: 'Hi.' });

  expect(result).toMatchObject({ kind: 'refused', refusal: { kind: 'not-found' } });
});

test('it finishes a waiting check once the thread it asked has answered', async () => {
  const ctx = await setupTest();

  // The chat learns the check's thread from the question it gets.
  const answer = { threadID: '', message: 'The north bed.' };

  ctx.scriptCheck(
    {
      toolUses: [
        {
          name: 'threads_send',
          input: { threadID: 'conversation', message: 'Which bed?', wait: true },
        },
      ],
    },
    { text: 'I will wait to hear.' },
    { text: 'The north bed it is.' },
  );

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Plan the digging.' } }] },
    { text: 'Planning.' },
    {
      toolUses: [{ name: 'threads_send', input: answer }],
      when: (request) => {
        const asked = /From thread (?<asker>[\w-]+), written in thread conversation/u.exec(
          JSON.stringify(request.messages),
        );

        answer.threadID = asked?.groups?.['asker'] ?? '';

        return asked !== null;
      },
    },
    { text: 'Told it.' },
    { text: 'The plan is in.' },
  );

  await ctx.post('Plan the digging.');
  await ctx.settle();

  const [thread] = await ctx.readThreads();
  const page = await ctx.readThread(thread?.threadID ?? '');

  expect({
    state: thread?.state,
    texts: page.items.map((item) => ('text' in item ? item.text : item.state)),
  }).toStrictEqual({
    state: 'finished',
    texts: ['Plan the digging.', 'I will wait to hear.', 'The north bed.', 'The north bed it is.'],
  });
});

test('it lets only work that can finish wait for a reply', async () => {
  const ctx = await setupTest();

  ctx.scriptCheck({ text: 'Counted.' });

  const created = await ctx.createThread('Count the pears.');

  await ctx.settle();

  const result = await ctx
    .you()
    .act('conversation.send', { threadID: created.threadID, message: 'Well?', wait: true });

  const page = await ctx.readThread(created.threadID);

  expect({ result, count: page.items.length }).toMatchObject({
    result: { kind: 'refused', refusal: { kind: 'wait-without-check' } },
    count: 2,
  });
});

test('it refuses to let two pieces of work wait for each other', async () => {
  const ctx = await setupTest();

  const down = { threadID: '', message: 'Which bed did you pick?', wait: true };
  const up = { threadID: '', message: 'Which one do you want?', wait: true };

  ctx.asking.add('yard.mail');

  // The check starts one of its own, which stays open on its card, and waits to hear from it.
  ctx.scriptCheck(
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Plan the peas.' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Plan the beans.'),
    },
    {
      toolUses: [{ name: 'threads_send', input: down }],
      when: (request) => {
        const started = /threadID\W+(?<child>[0-9a-f-]{36})/u.exec(
          JSON.stringify(request.messages),
        );

        down.threadID = started?.groups?.['child'] ?? '';

        return JSON.stringify(request.messages[0]).includes('Plan the beans.') && started !== null;
      },
    },
    {
      text: 'Asked.',
      when: (request) => JSON.stringify(request.messages[0]).includes('Plan the beans.'),
    },
    {
      toolUses: [{ name: 'yard_mail', input: { to: 'Sam' } }],
      when: (request) => JSON.stringify(request.messages[0]).includes('Plan the peas.'),
    },
    {
      toolUses: [{ name: 'threads_send', input: up }],
      when: (request) => {
        const asked = /From thread (?<asker>[\w-]+), written in thread/u.exec(
          JSON.stringify(request.messages),
        );

        up.threadID = asked?.groups?.['asker'] ?? '';

        return JSON.stringify(request.messages[0]).includes('Plan the peas.') && asked !== null;
      },
    },
    { text: 'Noted.' },
    { text: 'Noted again.' },
    { text: 'Noted once more.' },
  );

  await ctx.createThread('Plan the beans.');
  await ctx.settle();

  expect(JSON.stringify(ctx.requests.map((request) => request.messages))).toContain(
    'That thread waits to hear from you, so you cannot wait for it.',
  );
});

test('it answers your message while a check is in the middle of a request', async () => {
  const ctx = await setupTest();

  const entered = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();

  ctx.scriptCheck({
    text: 'Counting.',
    gate: held.promise,
    when: () => {
      entered.resolve();

      return true;
    },
  });

  await ctx.createThread('Count the pears.');

  await entered.promise;

  ctx.scriptMain({ text: 'Yes?' });

  await ctx.post('Are you there?');
  await ctx.settle();

  const whileHeld = await ctx.readTexts();

  held.resolve();

  await ctx.settle();

  expect(whileHeld).toStrictEqual(['Are you there?', 'Yes?']);
});

test('it names the thread on the card that writes in it', async () => {
  const ctx = await setupTest();

  ctx.asking.add('conversation.send');

  const next = { threadID: '', message: 'And the plums?' };

  ctx.scriptMain(
    {
      toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.\nAll of them.' } }],
    },
    { text: 'I am on it.' },
    {
      toolUses: [{ name: 'threads_send', input: next }],
      when: (request) => {
        const started = /threadID\W+(?<thread>[0-9a-f-]{36})/u.exec(
          JSON.stringify(request.messages),
        );

        next.threadID = started?.groups?.['thread'] ?? '';

        return started !== null;
      },
    },
    { text: 'It waits for your Send.' },
  );

  ctx.scriptCheck({ text: 'Twelve pears.' });

  await ctx.post('How many pears are there?');
  await ctx.settle();

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      fields: [
        { label: 'Thread', value: 'Count the pears.' },
        { label: 'Message', value: 'And the plums?' },
      ],
    },
  });
});

test('it names a thread that began with only a file as untitled, not as forgotten', async () => {
  const ctx = await setupTest();

  ctx.asking.add('conversation.send');
  ctx.scriptCheck({ text: 'It shows a robin.' });

  const created = await ctx.you().act('conversation.create', { message: '', files: ['file-1'] });

  await ctx.settle();

  const threadID = pickDoneValue(created).threadID;

  await ctx
    .agentAt('conversation')
    .act('conversation.send', { threadID, message: 'Which bird is it?' });

  const page = await ctx.readThread(threadID);
  const [card] = await ctx.readQuestions();

  expect({ subject: page.subject, card: card?.description }).toMatchObject({
    subject: '',
    card: {
      value: {
        fields: [
          { label: 'Thread', value: 'Untitled thread' },
          { label: 'Message', value: 'Which bird is it?' },
        ],
      },
    },
  });
});

test('it names your chat on the card of a check that writes there', async () => {
  const ctx = await setupTest();

  ctx.asking.add('conversation.send');

  ctx.scriptMain(
    { toolUses: [{ name: 'threads_create', input: { message: 'Count the pears.' } }] },
    { text: 'I am on it.' },
  );

  ctx.scriptCheck(
    {
      toolUses: [
        { name: 'threads_send', input: { threadID: 'conversation', message: 'Which tree?' } },
      ],
    },
    { text: 'It waits.' },
  );

  await ctx.post('How many pears are there?');
  await ctx.settle();

  const [card] = await ctx.readQuestions();

  expect(card?.description).toMatchObject({
    value: {
      fields: [
        { label: 'Thread', value: 'Your chat' },
        { label: 'Message', value: 'Which tree?' },
      ],
    },
  });
});
