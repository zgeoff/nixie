import { spyOn } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentSurface } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import type { Feature, PolicyInput, Ruling } from '@heynixie/kernel';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { openTestProcess } from '@heynixie/script-replay/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildSmall } from '../build-small.ts';
import { ROLES } from '../constants.ts';
import { installSmall } from '../install-small.ts';
import { startOnStore } from '../start-small.ts';
import type { SmallExecute } from '../types.ts';

export interface PickedSmall {
  // The surfaces in place of the small distribution's own.
  readonly listSurfaces: (execute: SmallExecute) => readonly AgentSurface[];

  // Takes scripts out, as whoever wants no execute does.
  readonly hasScripts: boolean;

  // What you rule on an action, ahead of the small distribution's own policy, or null to leave it to
  // that. It has no rules feature, so whoever wants a rule of their own writes it into the policy.
  readonly rule?: (input: PolicyInput) => Ruling | null;

  // A row that the capabilities table lacks, though its operation is installed.
  readonly missingRow?: string;
}

// The small distribution as someone else might ship it, with a scripted model. Disposing of it stops
// the host and removes its folder.
export async function startPickedSmall(picked: PickedSmall) {
  const stack = new AsyncDisposableStack();

  const folder = mkdtempSync(join(tmpdir(), 'small-picked-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  try {
    const files = { dataPath: join(folder, 'small.db'), rootKeyPath: join(folder, 'root.key') };

    writeFileSync(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

    const scripted = buildScriptedProvider();

    const parts = {
      files,
      clock: manualClock(Date.UTC(2031, 2, 3, 9)),
      ids: createTestIDs(),
      log: throwHookFailure,
      homeZone: 'UTC',
      origin: null,
      network: null,
      model: {
        chosen: {
          kind: 'ready',
          provider: 'shed',
          choice: { provider: 'shed', model: 'orchard', effort: 'medium' },
          model: 'orchard',
          contextWindow: 200_000,
          profile: null,
          reaches: [],
          send: () => Promise.reject(new Error('the scripted model sends nothing')),
        },
        harness: () => scripted.provider,
        runtime: createFakeRuntime().runtime,
        scripts: await openTestProcess(),
      },
    } as const;

    const installed = await installSmall(parts);

    invariant(installed.kind === 'installed', `the install ended ${JSON.stringify(installed)}`);

    const started = await startOnStore(parts, ROLES, (actors, options) => {
      const small = buildSmall(actors, options, picked.listSurfaces);
      const isKept = (name: string) => picked.hasScripts || !name.startsWith('scripts');
      const features: readonly Feature[] = small.plan.features;
      const readReach = small.capabilities.forKind;

      // Threads take their reach from the table, so whoever takes scripts out takes their rows out too.
      spyOn(small.capabilities, 'forKind').mockImplementation((kind) =>
        readReach(kind).filter((name) => isKept(name)),
      );

      return {
        ...small,
        plan: {
          ...small.plan,
          features: features.filter((feature) => isKept(feature.name)),
          policy: (wired, input) => {
            const ruling = picked.rule?.(input) ?? null;

            return ruling === null ? small.plan.policy(wired, input) : Promise.resolve(ruling);
          },
          capabilities: {
            ...small.capabilities,
            rows: small.capabilities.rows.filter((row) => isKept(row) && row !== picked.missingRow),
          },
        },
      };
    });

    invariant(started.kind === 'started', () => `the start ended ${JSON.stringify(started)}`);

    const host = started.host;

    stack.defer(async () => {
      await host.stop({ graceMs: 0 });
    });

    const you = host.capability(started.actors.owner, [
      'conversation.create-thread',
      'conversation.send',
      'health.read',
      'kernel.answer',
      'kernel.questions',
      'threads.list-waits',
    ]);

    const current: { threadID: string | null } = { threadID: null };

    const listQuestions = async () => {
      const open = await you.act('kernel.questions', { state: 'open' });

      invariant(open.kind === 'done', `the questions read ended ${open.kind}`);

      return open.value;
    };

    return {
      script: (...replies: readonly ScriptedReply[]) => {
        scripted.push(...replies);
      },

      // Writes to the assistant, in the thread that the first message opens, and waits until the script has no answer left.
      tell: async (text: string): Promise<void> => {
        const posted = await (current.threadID === null
          ? you.actByName('conversation.create-thread', { message: text })
          : you.actByName('conversation.send', {
              threadID: current.threadID,
              membershipVersion: 1,
              message: text,
            }));

        invariant(posted.kind === 'done', `the post ended ${JSON.stringify(posted)}`);

        current.threadID = z.object({ threadID: z.string() }).parse(posted.value).threadID;

        await waitFor(() => {
          invariant(scripted.countLeft() === 0, 'the model has answers left');
        });
      },

      // Each open platform issue, after half a minute more, so a round of health checks has come.
      readIssuesLater: async () => {
        parts.clock.advance(30_000);

        const read = await you.actByName('health.read', {});

        invariant(read.kind === 'done', `the health read ended ${read.kind}`);

        return read.value;
      },

      // The sentence of each open card.
      listCards: async () => {
        const open = await listQuestions();

        return open.map((one) =>
          one.description.kind === 'drawn' ? one.description.value.sentence : one.description.kind,
        );
      },
      listTriggers: async () => {
        const read = await you.actByName('threads.list-waits', {});

        invariant(read.kind === 'done', `the triggers read ended ${read.kind}`);

        return read.value;
      },

      // Presses approve on the open card that starts with these words, and waits until the script has no answer left.
      approve: async (sentence: string): Promise<void> => {
        const open = await listQuestions();

        const question = open.find(
          (one) => one.description.kind === 'drawn' && one.description.value.sentence === sentence,
        );

        invariant(question?.description.kind === 'drawn', `no open card says ${sentence}`);

        await you.act('kernel.answer', {
          questionID: question.id,
          choice: 'approve',
          seenDescriptionVersion: question.description.version,
        });

        await waitFor(() => {
          invariant(scripted.countLeft() === 0, 'the model has answers left');
        });
      },

      // The surfaces' tools in the last request. The agent adds its own way to end a turn.
      readTools: () =>
        (scripted.requests.at(-1)?.tools ?? []).filter((tool) => tool.name !== 'turn_end_silently'),
      readWords: () => JSON.stringify(scripted.requests.at(-1)?.messages),
      readResults: () =>
        (scripted.requests.at(-1)?.messages ?? []).flatMap((message) =>
          message.role === 'result' ? [message.text] : [],
        ),
      dispose: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
