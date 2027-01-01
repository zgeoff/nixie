import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { startFirstHour } from './start-first-hour.ts';

async function setupTest() {
  const small = await startFirstHour(Date.UTC(2031, 2, 3, 9));

  onTestFinished(() => small.dispose());

  const readMessages = async () => {
    const read = await small.openClient().act('conversation.read', {});

    invariant(read.kind === 'done', `the conversation read ended ${read.kind}`);

    return read.value;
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

      const found = messages.find(
        (message) => message.state === 'present' && message.text.includes(text),
      );

      invariant(found !== undefined, `the conversation does not show: ${text}`);

      return found;
    });
  };

  return {
    ...small,
    readMessages,
    listQuestions,
    waitForText,

    // Whether the model or a line of the log got the carrier's key.
    isKeyHeard: () =>
      JSON.stringify([small.model.requests, small.lines]).includes(small.carrierKey),

    // You write, the assistant runs a script, and then says this.
    ask: async (text: string, code: string, reply: string): Promise<void> => {
      small.model.push({ toolUses: [{ name: 'execute', input: { code } }] }, { text: reply });

      await small.openClient().act('conversation.post', { text }, { clientActionID: text });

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

  expect(
    messages.map((message) => (message.state === 'present' ? message.text : message.state)),
  ).toStrictEqual([
    'forgotten',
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
  await ctx.restoreBackup();
  await ctx.signIn('the kitchen tablet, again');
  await ctx.openClient().act('kernel.resume', {}, { clientActionID: 'resume' });

  ctx.model.push({ text: 'I am back.' });

  await ctx
    .openClient()
    .act('conversation.post', { text: 'Are you there?' }, { clientActionID: 'hello' });

  await ctx.waitForText('I am back.');

  const messages = await ctx.readMessages();

  expect({
    said: messages.map((message) => (message.state === 'present' ? message.text : message.state)),
    booked: ctx.carrier.bookings,
    redirects: ctx.carrier.asked,
    isKeyHeard: ctx.isKeyHeard(),
    isKeyOnDisk: ctx.readIsKeyOnDisk(),
  }).toStrictEqual({
    said: [
      'Have parcel GD48213 taken to 3 Fern Street.',
      'I asked you about the parcel.',
      'The carrier takes it there.',
      'Are you there?',
      'I am back.',
    ],
    booked: [{ reference: expect.any(String), parcel: 'GD48213', to: '3 Fern Street' }],
    redirects: [['POST /redirects', `Bearer ${ctx.carrierKey}`]],
    isKeyHeard: false,
    isKeyOnDisk: false,
  });
});

test("it forgets a message, and comes back from a backup once you resume, with the carrier's key off the disk", async () => {
  const ctx = await setupTest();

  await ctx.signIn('the kitchen tablet');
  await ctx.connectCarrier();

  ctx.model.push({ text: 'I will watch for the parcel.' });

  const posted = await ctx
    .openClient()
    .act(
      'conversation.post',
      { text: 'Parcel GD48213 comes today.' },
      { clientActionID: 'parcel' },
    );

  invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

  await ctx.waitForText('I will watch for the parcel.');

  await ctx
    .openClient()
    .act(
      'conversation.forget',
      { messageID: posted.value.messageID },
      { clientActionID: 'forget' },
    );

  await ctx.restoreBackup();
  await ctx.signIn('the kitchen tablet, again');

  const held = await ctx.openClient().act('kernel.status', {});

  await ctx.openClient().act('kernel.resume', {}, { clientActionID: 'resume' });

  ctx.model.push({ text: 'I am back.' });

  await ctx
    .openClient()
    .act('conversation.post', { text: 'Are you there?' }, { clientActionID: 'hello' });

  await ctx.waitForText('I am back.');

  const messages = await ctx.readMessages();

  expect({
    held: held.kind === 'done' ? held.value.holds : held,
    said: messages.map((message) => (message.state === 'present' ? message.text : message.state)),
    isKeyHeard: ctx.isKeyHeard(),
    isKeyOnDisk: ctx.readIsKeyOnDisk(),
  }).toStrictEqual({
    held: [
      expect.objectContaining({ subject: expect.objectContaining({ type: 'kernel.everything' }) }),
    ],
    said: ['forgotten', 'I will watch for the parcel.', 'Are you there?', 'I am back.'],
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
