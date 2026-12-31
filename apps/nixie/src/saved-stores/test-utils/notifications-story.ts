import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { HOUR_MS, STORY_START_MS } from './constants.ts';
import { createStoryPushWaiter } from './create-story-push-waiter.ts';
import { enrolStoryDevice } from './enrol-story-device.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeAskedSchedules } from './write-asked-schedules.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

const PUSH_ORIGIN = 'https://push.orchard.test';
const NOTIFY = 'notifications.notify';

// A phone that hears of a card once quiet hours end, and of its answer, and a radio whose registration
// has ended.
export const NOTIFICATIONS_STORY: StoryPart = {
  feature: 'notifications',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    // The first round makes the push keys.
    await nixie.runWorker(NOTIFY);

    const phone = await signIn(nixie, 'phone-1');
    const radio = await signIn(nixie, 'radio-1');

    const registration = createTestBrowser(PUSH_ORIGIN).registration;

    await turnOn(nixie, phone, { ...registration, endpoint: `${PUSH_ORIGIN}/takes` });
    await turnOn(nixie, phone, { ...registration, endpoint: `${PUSH_ORIGIN}/takes` });
    await turnOn(nixie, radio, { ...registration, endpoint: `${PUSH_ORIGIN}/ended` });

    // Quiet hours that hold at any time but one minute of the day.
    await nixie.actOn(phone, 'notifications.change-settings', {
      quietHours: { from: '00:00', until: '23:59' },
    });

    await writeAskedSchedules(nixie, [{ message: 'Net the cherries', hours: 40 }]);

    const question = await readStoryQuestion(nixie, 'Net the cherries');

    // A schedule's card is a silent one until the user puts it off, and quiet hours hold only an alert.
    await writeStoryAnswer(nixie, question, {
      choice: 'later',
      laterUntilMs: STORY_START_MS + HOUR_MS,
    });

    nixie.advance(HOUR_MS);

    await nixie.runWorker(NOTIFY);
    await nixie.actOn(phone, 'notifications.change-settings', { quietHours: null });

    await writeNotice(nixie, 2);
    await writeStoryAnswer(nixie, question, { choice: 'reject' });
    await writeNotice(nixie, 1);
    await writeMessage(nixie);
    await writeLateNotice(nixie);
  },
  reads: [{ operation: 'notifications.read', input: {} }],
};

async function signIn(nixie: StoryNixie, name: string): Promise<string> {
  const issued = await nixie.actAs('host', 'devices.issue-operator-code', {});

  const enrolled = await enrolStoryDevice(
    nixie,
    { clientActionID: name, deviceName: name },
    issued,
  );

  return enrolled.sessionID;
}

type StoryRegistration = ReturnType<typeof createTestBrowser>['registration'];

async function turnOn(
  nixie: StoryNixie,
  sessionID: string,
  registration: StoryRegistration,
): Promise<void> {
  await nixie.actOn(sessionID, 'notifications.turn-on', registration);
}

const WAIT_FOR_MORE_MS = 30_000;

// One round finds what is due, and the next, after the wait for more, decides and sends it. The story
// goes on once each push has its outcome.
async function writeNotice(nixie: StoryNixie, pushes: number): Promise<void> {
  const waitForPushes = await createStoryPushWaiter(nixie);

  await nixie.runWorker(NOTIFY);

  nixie.advance(WAIT_FOR_MORE_MS);

  await nixie.runWorker(NOTIFY);

  await waitForPushes(pushes);
}

// A message of the assistant, to the one browser left.
async function writeMessage(nixie: StoryNixie): Promise<void> {
  const waitForPushes = await createStoryPushWaiter(nixie);

  await nixie.actAs('assistant', 'notifications.send', { text: 'The cherries are netted.' });
  await nixie.runWorker(NOTIFY);

  await waitForPushes(1);
}

async function writeLateNotice(nixie: StoryNixie): Promise<void> {
  await writeAskedSchedules(nixie, [{ message: 'Water the mint', hours: 40 }]);

  const mint = await readStoryQuestion(nixie, 'Water the mint');

  await writeStoryAnswer(nixie, mint, {
    choice: 'later',
    laterUntilMs: STORY_START_MS + 2 * HOUR_MS,
  });

  await nixie.act('rules.change', {
    kind: 'write',
    body: { name: 'ask before a push', ruling: 'ask', effects: ['notifications.push'] },
  });

  const waitForPushes = await createStoryPushWaiter(nixie);

  nixie.advance(HOUR_MS);

  await nixie.runWorker(NOTIFY);

  nixie.advance(WAIT_FOR_MORE_MS);

  await nixie.runWorker(NOTIFY);

  const push = await readStoryQuestion(nixie, 'Send one of your browsers a notification');

  await writeAskedSchedules(nixie, [{ message: 'Move the fern', hours: 40 }]);
  await writeStoryAnswer(nixie, push, { choice: 'approve' });
  await waitForPushes(1);
}
