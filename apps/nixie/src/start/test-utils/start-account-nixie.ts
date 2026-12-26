import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeDesktop } from '@heynixie/computer/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { SubjectID } from '@heynixie/kernel';
import { ruleBodySchema } from '@heynixie/rules';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createAccountSite } from '../../computer/test-utils/create-account-site.ts';
import { buildJourneyClock } from '../../test-utils/build-journey-clock.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import { systemIDs } from '../system-ids.ts';
import { startTestNixie } from './start-test-nixie.ts';

const detail = z.object({ always: ruleBodySchema, alwaysWords: z.string() });
const OFFERED = z.object({ reason: z.object({ detail }) });

interface AskedFill {
  readonly entryID: SubjectID<'vault.entry'>;
  readonly submit: string;
}

// The standard distribution with a desktop in memory, whose browser finds a site with accounts, and
// the assistant in the conversation, which signs in there. Nothing takes a tap, because it has no page.
export async function startAccountNixie() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-accounts-'));

  const stack = createTestStack();

  stack.defer(() => rm(folder, { recursive: true, force: true }));

  const store = await writeInstalledStore(folder);
  const desktop = await createFakeDesktop();

  const started = await startTestNixie({
    config: { dataPath: store.dataPath, rootKeyPath: store.rootKeyPath, homeZone: 'UTC' },
    deps: {
      clock: buildJourneyClock(Date.now()),
      ids: systemIDs,
      log: throwHookFailure,
      computer: { runtime: desktop.runtime, image: 'computer:1' },
    },
  });

  invariant(started.kind === 'started', () => `the start was refused: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  stack.defer(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const you = nixie.you;
  const site = createAccountSite(desktop);

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['computer.browser-open', 'vault.sign-in', 'vault.change-password'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const readRules = async () => {
    const listed = await you.act('rules.list', {});

    invariant(listed.kind === 'done', `the rules read ended ${listed.kind}`);

    return listed.value;
  };

  return {
    you,
    readRules,

    // Has the assistant sign in or change a password, on a page that it opens for that.
    act: async (
      operation: 'vault.sign-in' | 'vault.change-password',
      url: string,
      asked: AskedFill,
    ) => {
      const opened = await assistant.act('computer.browser-open', { url });

      invariant(opened.kind === 'done', () => `the page ended ${JSON.stringify(opened)}`);

      return assistant.act(operation, { viewID: opened.value.viewID, ...asked });
    },

    // An account of the assistant, which signs in at both addresses of the site.
    addAccount: async (username: string) => {
      const password = `orchard-gate-${username}`;

      site.passwords.set(username, password);

      const added = await you.act('vault.add', {
        kind: 'password',
        label: `Library card of ${username}`,
        sites: ['https://library.example', 'https://login.library.example'],
        username,
        password,
        isAssistantOwned: true,
      });

      invariant(added.kind === 'done', () => `the entry ended ${JSON.stringify(added)}`);

      return added.value.entryID;
    },
    addGroup: async (name: string) => {
      const added = await you.act('vault.add-group', { name });

      invariant(added.kind === 'done', () => `the group ended ${JSON.stringify(added)}`);

      return added.value.groupID;
    },
    retireRule: async (name: string) => {
      const rules = await readRules();

      const rule = rules.find((one) => one.body?.name === name);

      invariant(rule !== undefined, `no rule is named ${name}`);

      await you.act('rules.change', { kind: 'retire', rule: rule.rule, base: rule.version });
    },

    // Presses "Always allow" on the newest card, and gives the words that the card said it in.
    alwaysAllow: async (): Promise<string> => {
      const cards = await you.act('kernel.questions', { state: 'open' });

      const card = cards.kind === 'done' ? cards.value.at(-1) : undefined;

      invariant(card?.description.kind === 'drawn', 'a card waits');

      const offered = OFFERED.parse(card.reason).reason.detail;

      const answer = await you.act('kernel.answer', {
        questionID: card.id,
        choice: 'approve',
        seenDescriptionVersion: card.description.version,
      });

      invariant(
        answer.kind === 'done' &&
          (answer.value.kind === 'answered' || answer.value.kind === 'held'),
        'the approval stands',
      );

      const saved = await you.act('rules.change', { kind: 'write', body: offered.always });

      invariant(saved.kind === 'done', 'the rule was saved');

      return offered.alwaysWords;
    },
  };
}
