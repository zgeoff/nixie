import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ActAnswerOf, NixieClient } from '@heynixie/contract';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import { signInDevice } from '../../start/test-utils/sign-in-device.ts';
import type { InstalledStore } from '../write-installed-store.ts';
import { buildNixieBeforeAgents } from './build-nixie-before-agents.ts';
import { buildOldTaskMatcher } from './build-old-task-matcher.ts';
import { readOldInstall } from './read-old-install.ts';
import type { OldInstallFacts } from './read-old-install.ts';
import { startUpgradeNixie } from './start-upgrade-nixie.ts';
import { writeOldStore } from './write-old-store.ts';

export interface OldInstall {
  readonly store: InstalledStore;

  // The session of the device that used the old installation.
  readonly token: string;

  // The time the old installation stopped, which the next start must not go back from.
  readonly stoppedAtMs: number;

  // What nixie answered each press that a device may send again.
  readonly answers: {
    readonly post: ActAnswerOf<'conversation.post'>;
    readonly create: ActAnswerOf<'tasks.create'>;
  };

  // The tools the daily check's model held, by name.
  readonly checkTools: string[];
  readonly seen: OldInstallFacts;
}

// Installs nixie in the folder, uses it through the web contract with a scripted model, clock and
// IDs, and stops it. It leaves a changed persona, a finished task, a daily check that may only write
// notes, and the two cards that the check left open.
export async function writeOldInstall(folder: string): Promise<OldInstall> {
  const store = await writeOldStore(folder);

  const clock = manualClock(STORY_START_MS);
  const scripted = buildScriptedProvider();

  const upgrade = await startUpgradeNixie({
    store,
    clock,
    ids: createTestIDs(),
    provider: scripted.provider,
    buildNixie: buildNixieBeforeAgents,
  });

  try {
    const session = await signInDevice(upgrade.nixie, 'Old phone');

    const client = upgrade.connect(session.token);

    const answered = () =>
      waitFor(() => {
        invariant(scripted.countLeft() === 0, `${scripted.countLeft()} replies are left`);
      });

    await writeSettings(client);

    scripted.push({ text: 'Water the beans tonight.', when: buildOldTaskMatcher(null) });

    const post = await client.act(
      'conversation.post',
      { text: 'When do the beans want water?' },
      { clientActionID: 'press-beans' },
    );

    await answered();

    scripted.push(
      { text: 'Twelve packets.', when: buildOldTaskMatcher('Seed count') },
      { text: 'Twelve packets of seed.', when: buildOldTaskMatcher(null) },
    );

    const create = await client.act(
      'tasks.create',
      { name: 'Seed count', brief: 'Count the seed packets.', actions: [] },
      { clientActionID: 'press-seeds' },
    );

    await answered();

    scripted.push(
      {
        toolUses: [
          {
            name: 'tasks_create',
            input: {
              name: 'Greenhouse check',
              brief: 'Note how warm the greenhouse is.',
              actions: ['notebook_write'],
              when: {
                on: 'time.repeats',
                match: { schedule: { repeat: { frequency: 'daily', at: ['19:00'] } } },
              },
            },
          },
        ],
        when: buildOldTaskMatcher(null),
      },
      { text: 'I will check each evening.', when: buildOldTaskMatcher(null) },
    );

    await client.act(
      'conversation.post',
      { text: 'Check the greenhouse each evening.' },
      { clientActionID: 'press-greenhouse' },
    );

    await answered();

    scripted.push(
      {
        toolUses: [{ name: 'notebook_write', input: { title: 'Greenhouse', body: 'Warm.' } }],
        when: buildOldTaskMatcher('Greenhouse check'),
      },
      { text: 'I asked to write it down.', when: buildOldTaskMatcher('Greenhouse check') },
    );

    // 19:00 on the first day.
    clock.advance(10 * 60 * 60 * 1000);

    await answered();

    await waitFor(async () => {
      const questions = await client.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);
      invariant(questions.value.length === 2, `${questions.value.length} cards are open`);
    });

    const checkRequest = scripted.requests.find((request) =>
      buildOldTaskMatcher('Greenhouse check')(request),
    );

    invariant(checkRequest !== undefined, 'the daily check asked the model');

    return {
      store,
      token: session.token,
      stoppedAtMs: clock.now(),
      answers: { post, create },
      checkTools: checkRequest.tools.map((tool) => tool.name).toSorted(),
      seen: await readOldInstall(client),
    };
  } finally {
    await upgrade.stop();
  }
}

// Your persona, and your rule that asks before any note.
async function writeSettings(client: NixieClient): Promise<void> {
  const edited = await client.act(
    'instructions.edit',
    { prompt: 'persona', version: null, body: 'You are brisk, and you name the bed you mean.' },
    { clientActionID: 'press-persona' },
  );

  const ruled = await client.act(
    'rules.change',
    {
      kind: 'write',
      body: { name: 'ask before a note', ruling: 'ask', effects: ['notebook.write'] },
    },
    { clientActionID: 'press-rule' },
  );

  invariant(edited.kind === 'done', `the edit ended ${edited.kind}`);
  invariant(ruled.kind === 'done', `the rule ended ${ruled.kind}`);
}
