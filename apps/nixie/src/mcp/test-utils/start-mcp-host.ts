import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { resolveHostAddresses } from '@heynixie/network';
import { openTestNetwork } from '@heynixie/network/test-utils';
import { ruleBodySchema } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runLogExport } from '../../host/run-log-export.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { stopTestNixie } from '../../start/test-utils/stop-test-nixie.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { connectToolServer } from '../../test-utils/recover/connect-tool-server.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';
import type { SignInDoor } from './start-sign-in-door.ts';

const offeredSchema = z.object({
  reason: z.object({ detail: z.object({ always: ruleBodySchema }) }),
});

interface OrchardTask {
  readonly name: string;
  readonly actions: readonly string[];
  readonly places: readonly string[];
}

// The standard distribution as nixie start starts it, on the real network, signed in to one server on
// this machine under the name. The host stops when the test ends.
export async function startMCPHost(stack: AsyncDisposableStack, name: string, server: SignInDoor) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-mcp-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const origin = server.origin;
  const scripted = buildScriptedProvider([]);
  const lines: string[] = [];

  const start = async () => {
    const started = await startTestNixie({
      config: { dataPath: store.dataPath, rootKeyPath: store.rootKeyPath, homeZone: 'UTC' },
      deps: {
        clock: systemClock,
        origin: 'https://nixie.example',
        ids: systemIDs,
        log: (kind, fields) => {
          lines.push(JSON.stringify([kind, fields]));
        },
        networkSettings: {
          hostAddresses: [],
          deniedRanges: [],
          localOrigins: ['https://model.example'],
        },
        toolServerOrigins: [origin],
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
      },
      network: openTestNetwork(
        {
          hostAddresses: [],
          deniedRanges: [],
          localOrigins: [origin],
          resolveHost: resolveHostAddresses,
        },
        server.certificate,
      ),
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    return started.nixie;
  };

  let running = start();

  stack.defer(async () => {
    const current = await running;

    await stopTestNixie(current);
  });

  const restart = async () => {
    const current = await running;

    await stopTestNixie(current);

    return start();
  };

  let nixie = await running;

  const setup = await connectToolServer(nixie, {
    name,
    url: server.url,
    about: 'Looks after the trees.',
    clientID: 'nixie-orchard',
    scopes: ['trees.read'],
  });

  const readTurnsEnded = async () => {
    const transcript = await nixie.you.act('agent.transcript', {
      threadID: CONVERSATION_THREAD_ID,
    });

    invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

    return transcript.value.filter((entry) => entry.kind === 'turn-ended').length;
  };

  const readQuestions = async () => {
    const questions = await nixie.you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    return questions.value;
  };

  return {
    get you() {
      return nixie.you;
    },

    // Each line for the person who runs nixie.
    lines,

    // Each request the model got.
    requests: scripted.requests,

    // Queues replies, each for the thread that its test picks.
    script: scripted.push,
    countRepliesLeft: scripted.countLeft,

    // The operations whose name starts with the server's, as they are now.
    listTools: () =>
      [...nixie.host.effects().keys()].filter((operation) => operation.startsWith(`${name}.`)),
    replaceServer: async (url: string) => {
      const tapped = await setup.tap(nixie, 'mcp.connect');

      return nixie.youOn(setup.sessionID).act(
        'mcp.connect',
        {
          server: name,
          url,
          signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
          replaces: true,
        },
        tapped,
      );
    },
    writeRule: async (body: RuleBody) => {
      const tapped = await setup.tap(nixie, 'rules.change');

      const written = await nixie
        .youOn(setup.sessionID)
        .act('rules.change', { kind: 'write', body }, tapped);

      invariant(written.kind === 'done', `the rule write ended ${JSON.stringify(written)}`);
    },

    // Has the assistant load tools by search, as it does on a model that can.
    chooseSearchingModel: () =>
      nixie.you.act('models.choose', {
        conversation: { provider: 'shed', model: 'orchard-small' },
      }),

    // Has the assistant use the tools one after another in one turn, and waits for its end.
    runTurn: async (toolUses: readonly ScriptedToolUse[]) => {
      const endedBefore = await readTurnsEnded();

      scripted.push(...toolUses.map((use) => ({ toolUses: [use] })), { text: 'That is done.' });

      const posted = await nixie.you.act('conversation.post', { text: 'See to the orchard.' });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(() => {
        invariant(scripted.countLeft() === 0, 'the script has replies left');
      });

      await waitFor(async () => {
        invariant((await readTurnsEnded()) === endedBefore + 1, 'the turn has not ended');
      });
    },
    readQuestions,

    // Creates an ongoing task that rests until your message, with only the tools and the places given.
    createTask: async (task: OrchardTask) => {
      const created = await nixie.you.act('tasks.create', {
        name: task.name,
        brief: 'Look after the orchard.',
        ongoing: true,
        actions: [...task.actions],
        places: [...task.places],
        report: 'none',
      });

      invariant(created.kind === 'done', `the create ended ${JSON.stringify(created)}`);

      const taskID = created.value.taskID;

      return {
        // Has the task use the tool in a turn that your message starts, without waiting for its end.
        useTool: async (toolUse: ScriptedToolUse) => {
          scripted.push({ toolUses: [toolUse] }, { text: 'That is done.' });

          const posted = await nixie.you.act('tasks.post', {
            to: taskID,
            text: 'See to the orchard.',
          });

          invariant(posted.kind === 'done', `the post ended ${JSON.stringify(posted)}`);
        },
      };
    },

    // Your yes to the one open card as it is drawn now, to press at once or later.
    readApproval: async () => {
      const you = nixie.youOn(setup.sessionID);

      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const seen = { id: question.id, version: question.description.version };

      const tapped = await setup.tap(nixie, 'kernel.answer');

      return () =>
        you.act(
          'kernel.answer',
          {
            questionID: seen.id,
            choice: 'approve',
            seenDescriptionVersion: seen.version,
          },
          tapped,
        );
    },

    // The rule that the open card offers to allow the call from now on.
    readOfferedRule: async () => {
      const [question] = await readQuestions();

      return offeredSchema.parse(question?.reason).reason.detail.always;
    },

    storePath: store.dataPath,

    // Stops this host and starts another on the same store, and returns yours on it.
    restart: async () => {
      invariant(!stack.disposed, 'the host fixture has been disposed');

      running = restart();

      nixie = await running;

      return nixie.you;
    },

    // Writes the whole log to a file, as the host command does, and returns its path. After a restart it
    // is the log as the new host reads it.
    exportLog: async () => {
      const path = join(mkdtempSync(join(folder, 'exports-')), 'log.db');

      await runLogExport(nixie.hostCommands, path);

      return path;
    },
  };
}
