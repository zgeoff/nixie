import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

// Messages that hold a file, a key and a time zone, one forgotten, a failed turn tried again, a
// fresh start and a stop. Tasks wait for the conversation to go quiet.
export const CONVERSATION_STORY: StoryPart = {
  feature: 'conversation',
  write: async (nixie) => {
    await writeMessages(nixie);
    await writeQuiet(nixie);
    await writeOrdinaryThread(nixie);
  },
  reads: [
    { operation: 'conversation.read', input: {} },
    { operation: 'conversation.read', input: { forgotten: true } },
    { operation: 'conversation.list', input: {} },

    // The next quiet window shows here.
    { operation: 'tasks.list', input: { include: 'all' } },
  ],
};

const CONVERSATION = 'threads.conversation-1';
const postedMessage = z.object({ messageID: z.string() });

async function writeMessages(nixie: StoryNixie): Promise<void> {
  const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const fileID = await nixie.upload({ name: 'bed.png', mediaType: 'image/png', bytes });

  await nixie.act('conversation.post', {
    text: 'What grows in this bed?',
    key: 'message-1',
    files: [fileID],
    zone: 'Europe/Lisbon',
    writtenAtMs: STORY_START_MS,
  });

  const sessionID = await enrolTablet(nixie);

  await nixie.actOn(sessionID, 'conversation.post', {
    text: 'And in the one beside it?',
    zone: 'Europe/Lisbon',
    writtenAtMs: STORY_START_MS,
  });

  const forgotten = await nixie.act('conversation.post', { text: 'The trowel is a surprise.' });

  await nixie.act('conversation.forget', { messageID: postedMessage.parse(forgotten).messageID });

  nixie.queueAnswers({ fail: { error: 'invalid_request', detail: 'the shed is shut' } });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.retry', {});

  nixie.queueAnswers({ text: 'Beans grow there.' });

  await nixie.runWorker(CONVERSATION);
  await nixie.act('conversation.start-fresh', {});
  await nixie.act('conversation.stop', { sendIDs: [] });
  await nixie.act('conversation.post', { text: 'Good morning.' });

  nixie.queueAnswers({ text: 'Good morning.' });

  await nixie.runWorker(CONVERSATION);
}

const issuedCode = z.object({ code: z.string() });
const enrolledDevice = z.object({ sessionID: z.string() });

// A message posted on a signed-in device keeps the device's name.
async function enrolTablet(nixie: StoryNixie): Promise<string> {
  const issued = await nixie.actAs('host', 'devices.issue-operator-code', {});

  const enrolled = await nixie.actAs('sign-in', 'devices.enrol', {
    clientActionID: 'tablet-1',
    deviceName: 'Greenhouse tablet',
    code: issuedCode.parse(issued).code,
  });

  return enrolledDevice.parse(enrolled).sessionID;
}

const DUE_TIMERS = 'timers.due-timers';

// The user writes just before the first window, so it looks again, and comes later in the window.
async function writeQuiet(nixie: StoryNixie): Promise<void> {
  await writeWaitingTask(nixie, 'Tidy the notes', {
    on: 'conversation.quiet',
    match: { from: '12:00', to: '16:00', quietMinutes: 90 },
  });

  const stopped = await writeWaitingTask(nixie, 'Plan the week', {
    on: 'conversation.quiet',
    match: { from: '01:00', to: '05:00', quietMinutes: 60, byDay: ['sun'] },
  });

  nixie.advance(2 * HOUR_MS);

  await nixie.act('conversation.post', { text: 'Sow the kale.' });

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);

  nixie.advance(HOUR_MS);

  await nixie.runWorker(DUE_TIMERS);
  await nixie.act('tasks.stop', { taskID: stopped });
}

const createdTask = z.object({ taskID: z.string() });

async function writeWaitingTask(
  nixie: StoryNixie,
  name: string,
  when: Readonly<Record<string, JsonValue>>,
): Promise<string> {
  const created = await nixie.act('tasks.create', {
    name,
    brief: 'Say how it went.',
    when,
    actions: ['conversation.quiet'],
  });

  return createdTask.parse(created).taskID;
}

const createdThread = z.object({ threadID: z.string() });
const listedParticipant = z.object({ agentID: z.string() });

const listedThread = z.object({
  threadID: z.string(),
  participants: z.tuple([listedParticipant]),
});

const listedThreads = z.object({ items: z.array(listedThread) });

async function writeOrdinaryThread(nixie: StoryNixie): Promise<void> {
  await nixie.act('models.choose', {
    agentModels: {
      quick: { choice: { provider: 'shed', model: 'orchard-small' }, about: 'For sketches.' },
    },
  });

  const created = await nixie.act('conversation.create-thread', {
    message: 'Sketch the raised bed.',
  });

  const threadID = createdThread.parse(created).threadID;

  const listed = await nixie.act('conversation.list', {});

  const threads = listedThreads.parse(listed).items;
  const opened = listedThread.parse(threads.find((item) => item.threadID === threadID));

  await nixie.act('conversation.change-model', {
    threadID,
    agentID: opened.participants[0].agentID,
    model: 'quick',
  });

  await nixie.act('conversation.change-model', {
    threadID,
    agentID: opened.participants[0].agentID,
    model: null,
  });

  await nixie.act('conversation.set-wake-limit', { times: 12 });

  nixie.addRead({ operation: 'conversation.read-thread', input: { threadID } });
  nixie.addRead({ operation: 'conversation.read-wake-limit', input: {} });
}
