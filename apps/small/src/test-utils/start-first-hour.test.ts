import { expect, onTestFinished, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startFirstHour } from './start-first-hour.ts';

async function setupTest() {
  const small = await startFirstHour(Date.UTC(2031, 2, 3, 9));

  onTestFinished(() => small.dispose());

  const current: { threadID: string | null } = { threadID: null };

  const readMessages = async () => {
    const threadID = field.id('conversation.thread').parse(current.threadID);

    const read = await small.openClient().act('conversation.read-thread', { threadID });

    invariant(read.kind === 'done', `the thread read ended ${read.kind}`);

    return read.value.messages;
  };

  // Writes in the thread that the first message opens.
  const post = async (text: string) => {
    const client = small.openClient();

    const posted = await (current.threadID === null
      ? client.act('conversation.create-thread', { message: text }, { clientActionID: text })
      : client.act(
          'conversation.send',
          {
            threadID: field.id('conversation.thread').parse(current.threadID),
            membershipVersion: 1,
            message: text,
          },
          { clientActionID: text },
        ));

    invariant(posted.kind === 'done', `the post ended ${JSON.stringify(posted)}`);

    current.threadID = posted.value.threadID;

    return posted.value.messageID;
  };

  const listQuestions = async () => {
    const open = await small.openClient().act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

    return open.value;
  };

  const waitForText = async (text: string) => {
    // The script is in memory, while each read of the store holds up the work that it waits for.
    await waitFor(() => {
      invariant(small.model.countLeft() === 0, 'the model has answers left');
    });

    return waitFor(async () => {
      const messages = await readMessages();

      const found = messages.find((message) => message.text?.includes(text) === true);

      invariant(found !== undefined, `the conversation does not show: ${text}`);

      return found;
    });
  };

  return {
    ...small,
    readMessages,
    listQuestions,
    waitForText,
    post,

    // Whether the model or a line of the log got the carrier's key.
    isKeyHeard: () =>
      JSON.stringify([small.model.requests, small.lines]).includes(small.carrierKey),

    // You write, the assistant runs a script, and then says this.
    ask: async (text: string, code: string, reply: string): Promise<void> => {
      small.model.push({ toolUses: [{ name: 'execute', input: { code } }] }, { text: reply });

      await post(text);
      await waitForText(reply);
    },

    // Presses approve on the one open card.
    approve: async (): Promise<void> => {
      const [question] = await waitFor(async () => {
        const open = await listQuestions();

        invariant(open.length === 1, `${String(open.length)} questions are open`);

        return open;
      });

      invariant(question?.description.kind === 'drawn', 'the question has its words');

      const answered = await small.openClient().act(
        'kernel.answer',
        {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        },
        { clientActionID: question.id },
      );

      invariant(answered.kind === 'done', `the answer ended ${JSON.stringify(answered)}`);
    },
  };
}

test('it signs in to the small distribution with a host code, and asks nobody', async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');

  const devices = await ctx.openClient().act('devices.list', {});
  const questions = await ctx.listQuestions();

  expect({ devices, questions }).toMatchObject({
    devices: { kind: 'done', value: [{ deviceName: 'the kitchen tablet', isThisOne: true }] },
    questions: [],
  });
});

test('it starts with no thread, and lists each one that you open', async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');

  const client = ctx.openClient();

  const before = await client.act('conversation.list', {});

  ctx.model.push({ text: 'Noted.' }, { text: 'Noted.' });

  await client.act(
    'conversation.create-thread',
    { message: 'Prune the quince.' },
    { clientActionID: 'quince' },
  );

  await client.act(
    'conversation.create-thread',
    { message: 'Oil the gate.' },
    { clientActionID: 'gate' },
  );

  await waitFor(() => {
    expect(ctx.model.countLeft()).toBe(0);
  });

  await waitFor(async () => {
    const after = await client.act('conversation.list', {});

    invariant(after.kind === 'done', `the list ended ${after.kind}`);

    expect(after.value.items.map((thread) => thread.subject).toSorted()).toStrictEqual([
      'Oil the gate.',
      'Prune the quince.',
    ]);
  });

  expect(before).toMatchObject({ kind: 'done', value: { items: [] } });
});

test.each([
  ['another agent', { agentID: 'gardener' }],
  ['a model of your choice', { model: 'orchard' }],
])('it refuses to open a thread with %s', async (_case, choice) => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');

  const opened = await ctx
    .openClient()
    .act(
      'conversation.create-thread',
      { message: 'Prune the quince.', ...choice },
      { clientActionID: 'quince' },
    );

  expect(opened.kind).toBe('refused');
});

test("it comes back at the time of a trigger that you approved, and a restore keeps the trigger's note", async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');

  await ctx.ask(
    'Come back to the ferns at half past nine.',
    "return nixie.triggers.set({ note: 'Water the ferns', when: { on: 'time.at', match: { at: '2031-03-03T09:30:00' } } })",
    'I asked you about the trigger.',
  );

  // The script asks for no card, and the trigger that it sets asks for one.
  ctx.model.push({ text: 'The trigger is set.' });

  await ctx.approve();
  await ctx.waitForText('The trigger is set.');

  ctx.model.push({ text: 'It is time for the ferns.' });
  ctx.clock.advance(30 * 60_000);

  await ctx.waitForText('It is time for the ferns.');

  const asked = await ctx.waitForText('Come back to the ferns at half past nine.');

  await ctx
    .openClient()
    .act('conversation.forget', { messageID: asked.messageID }, { clientActionID: 'forget' });

  await ctx.restoreBackup();
  await ctx.signIn('the kitchen tablet, again');
  await ctx.openClient().act('kernel.resume', {}, { clientActionID: 'resume' });

  const messages = await ctx.readMessages();

  expect(messages.map((message) => message.text)).toStrictEqual([
    null,
    'I asked you about the trigger.',
    'The trigger is set.',
    expect.stringContaining('Water the ferns'),
    'It is time for the ferns.',
  ]);
});

test('it redirects a parcel once you approve, and books it only once though a backup comes back and you resume', async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');

  // The carrier gets the key, and the model never does.
  await ctx.connectCarrier();

  await ctx.ask(
    'Have parcel GD48213 taken to 3 Fern Street.',
    "return nixie.parcels.redirect({ parcel: 'GD48213', to: '3 Fern Street' })",
    'I asked you about the parcel.',
  );

  ctx.model.push({ text: 'The carrier takes it there.' });

  await ctx.approve();
  await ctx.waitForText('The carrier takes it there.');

  ctx.model.push({ text: 'You are welcome.' });

  await ctx.post('Thank you.');
  await ctx.waitForText('You are welcome.');
  await ctx.restoreBackup();
  await ctx.signIn('the kitchen tablet, again');
  await ctx.openClient().act('kernel.resume', {}, { clientActionID: 'resume' });

  ctx.model.push({ text: 'I am back.' });

  await ctx.post('Are you there?');
  await ctx.waitForText('I am back.');

  const messages = await ctx.readMessages();

  expect({
    said: messages.map((message) => message.text),
    booked: ctx.carrier.bookings,
    redirects: ctx.carrier.asked,
    isKeyHeard: ctx.isKeyHeard(),
    isKeyOnDisk: ctx.readIsKeyOnDisk(),
  }).toStrictEqual({
    said: [
      'Have parcel GD48213 taken to 3 Fern Street.',
      'I asked you about the parcel.',
      'The carrier takes it there.',
      'Thank you.',
      'You are welcome.',
      'Are you there?',
      'I am back.',
    ],
    booked: [{ reference: expect.any(String), parcel: 'GD48213', to: '3 Fern Street' }],
    redirects: [['POST /redirects', `Bearer ${ctx.carrierKey}`]],
    isKeyHeard: false,
    isKeyOnDisk: false,
  });
});

test("it comes back from a backup held, with a forgotten message still forgotten and the carrier's key off the disk", async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');
  await ctx.connectCarrier();

  ctx.model.push({ text: 'I will watch for the parcel.' });

  const messageID = await ctx.post('Parcel GD48213 comes today.');

  await ctx.waitForText('I will watch for the parcel.');
  await ctx.openClient().act('conversation.forget', { messageID }, { clientActionID: 'forget' });
  await ctx.restoreBackup();
  await ctx.signIn('the kitchen tablet, again');

  const held = await ctx.openClient().act('kernel.status', {});

  invariant(held.kind === 'done', `the status read ended ${held.kind}`);

  const messages = await ctx.readMessages();

  expect({
    held: held.value.holds,
    said: messages.map((message) => message.text),
    isKeyHeard: ctx.isKeyHeard(),
    isKeyOnDisk: ctx.readIsKeyOnDisk(),
  }).toStrictEqual({
    held: [
      expect.objectContaining({ subject: expect.objectContaining({ type: 'kernel.everything' }) }),
    ],
    said: [null, 'I will watch for the parcel.'],
    isKeyHeard: false,
    isKeyOnDisk: false,
  });
});

test('it books one redirect for a script, though nixie stops before the carrier answers', async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');
  await ctx.connectCarrier();

  ctx.carrier.fallSilent();

  await ctx.ask(
    'Have parcel GD48213 taken to 3 Fern Street.',
    "return nixie.parcels.redirect({ parcel: 'GD48213', to: '3 Fern Street' })",
    'I asked you about the parcel.',
  );

  await ctx.approve();

  await waitFor(() => {
    expect(ctx.carrier.bookings).toHaveLength(1);
  });

  ctx.model.push({ text: 'It goes to Fern Street.' });

  await ctx.restart();

  // The time that the carrier has to show what it did.
  await waitFor(() => {
    ctx.clock.advance(5000);

    expect(ctx.carrier.asked.filter(([request]) => request.startsWith('GET'))).toHaveLength(1);
  });

  await ctx.waitForText('It goes to Fern Street.');

  expect({
    asked: ctx.carrier.asked,
    booked: ctx.carrier.bookings.map((booking) => booking.parcel),
    isKeyHeard: ctx.isKeyHeard(),
    isKeyOnDisk: ctx.readIsKeyOnDisk(),
  }).toStrictEqual({
    asked: [
      ['POST /redirects', `Bearer ${ctx.carrierKey}`],
      [expect.stringMatching(/^GET \/redirects\/./u), `Bearer ${ctx.carrierKey}`],
    ],
    booked: ['GD48213'],
    isKeyHeard: false,
    isKeyOnDisk: false,
  });
});
