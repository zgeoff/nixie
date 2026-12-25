import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { createTestBrowser } from '@heynixie/notifications/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { enrolStoryDevice } from './enrol-story-device.ts';
import { readStoryQuestion } from './read-story-question.ts';
import type { StoryNixie, StoryPart } from './types.ts';
import { writeAskedReminders } from './write-asked-reminders.ts';
import { writeStoryAnswer } from './write-story-answer.ts';

const PUSH_ORIGIN = 'https://push.orchard.test';
const NOTIFY = 'notifications.notify';

// A phone that hears of a card and of its answer, a radio whose registration has ended, and a kettle
// that you turned off.
export const NOTIFICATIONS_STORY: StoryPart = {
  feature: 'notifications',
  origin: 'https://nixie.example',
  write: async (nixie) => {
    // The first round makes the push keys.
    await nixie.runWorker(NOTIFY);

    const phone = await signIn(nixie, 'phone-1');
    const radio = await signIn(nixie, 'radio-1');
    const kettle = await signIn(nixie, 'kettle-1');

    const registration = createTestBrowser(PUSH_ORIGIN).registration;

    await turnOn(nixie, phone, { ...registration, endpoint: `${PUSH_ORIGIN}/takes` });
    await turnOn(nixie, phone, { ...registration, endpoint: `${PUSH_ORIGIN}/takes` });
    await turnOn(nixie, radio, { ...registration, endpoint: `${PUSH_ORIGIN}/ended` });
    await turnOn(nixie, kettle, { ...registration, endpoint: `${PUSH_ORIGIN}/kettle` });

    await nixie.actOn(kettle, 'notifications.turn-off', {});

    await nixie.actOn(phone, 'notifications.change-settings', {
      quietHours: { from: '22:00', until: '07:00' },
      batchSeconds: 20,
      presenceSeconds: 100,
    });

    await nixie.actOn(phone, 'notifications.change-settings', { quietHours: null });

    await writeAskedReminders(nixie, [{ note: 'Net the cherries', hours: 40 }]);
    await writeNotice(nixie, 2);

    const question = await readStoryQuestion(nixie, 'Net the cherries');

    await writeStoryAnswer(nixie, question, { choice: 'reject' });
    await writeNotice(nixie, 1);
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

const WAIT_FOR_MORE_MS = 20_000;

// One round finds what is due, and the next, after the wait for more, decides and sends it. The story
// goes on once each push has its outcome.
async function writeNotice(nixie: StoryNixie, pushes: number): Promise<void> {
  const before = await countEndedPushes(nixie);

  await nixie.runWorker(NOTIFY);

  nixie.advance(WAIT_FOR_MORE_MS);

  await nixie.runWorker(NOTIFY);

  await waitFor(async () => {
    await waitForQuiet();

    const now = await countEndedPushes(nixie);

    invariant(now === before + pushes, 'a push has no outcome yet');
  });
}

const sendSchema = z.object({ outcome: z.string() });
const recordSchema = z.object({ operation: z.string(), sends: z.array(sendSchema) });
const activity = z.object({ records: z.array(recordSchema) });

async function countEndedPushes(nixie: StoryNixie): Promise<number> {
  const read = await nixie.act('kernel.activity', { newestFirst: true });

  return activity
    .parse(read)
    .records.filter((record) => record.operation === 'notifications.push')
    .filter((record) => record.sends.some((send) => send.outcome === 'done')).length;
}
