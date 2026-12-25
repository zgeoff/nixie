import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedToolUse } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createMCP } from '@heynixie/mcp';
import { ruleBodySchema } from '@heynixie/rules';
import type { RuleBody } from '@heynixie/rules';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { runLogExport } from '../../host/run-log-export.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { createTestStack } from '../../test-utils/create-test-stack.ts';
import { writeInstalledStore } from '../../test-utils/write-installed-store.ts';

const offeredSchema = z.object({
  reason: z.object({ detail: z.object({ always: ruleBodySchema }) }),
});

// The standard distribution as nixie start starts it, on the real network, with the MCP feature
// added. origins are the servers on this machine that it may reach. The host stops when the test ends.
export async function startMCPHost(origins: readonly string[]) {
  const stack = createTestStack();
  const folder = mkdtempSync(join(tmpdir(), 'nixie-mcp-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const store = await writeInstalledStore(folder);

  const scripted = buildScriptedProvider([]);
  const lines: string[] = [];

  const start = async () => {
    const started = await startTestNixie({
      config: { dataPath: store.dataPath, rootKeyPath: store.rootKeyPath, homeZone: 'UTC' },
      add: () => ({
        features: [createMCP({ usableBy: ['you', 'conversation'], clock: systemClock }).feature],
        rows: { 'mcp.connect': ['you'], 'mcp.disconnect': ['you'] },
      }),
      deps: {
        clock: systemClock,
        ids: systemIDs,
        log: (kind, fields) => {
          lines.push(JSON.stringify([kind, fields]));
        },
        networkSettings: { hostAddresses: [], deniedRanges: [], localOrigins: origins },
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
      },
    });

    invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  let nixie = await start();

  const you = nixie.you;

  const readTurnsEnded = async () => {
    const transcript = await you.act('agent.transcript', { threadID: CONVERSATION_THREAD_ID });

    invariant(transcript.kind === 'done', `the transcript read ended ${transcript.kind}`);

    return transcript.value.filter((entry) => entry.kind === 'turn-ended').length;
  };

  const readQuestions = async () => {
    const questions = await you.act('kernel.questions', { state: 'open' });

    invariant(questions.kind === 'done', `the questions read ended ${questions.kind}`);

    return questions.value;
  };

  return {
    you,

    // Each line for the person who runs nixie.
    lines,

    // Each request the model got.
    requests: scripted.requests,

    // The operations whose name starts with the server's, as they are now.
    listTools: (server: string) =>
      [...nixie.host.effects().keys()].filter((name) => name.startsWith(`${server}.`)),
    writeRule: async (body: RuleBody) => {
      const written = await you.act('rules.change', { kind: 'write', body });

      invariant(written.kind === 'done', `the rule write ended ${written.kind}`);
    },

    // Has the assistant load tools by search, as it does on a model that can.
    chooseSearchingModel: () =>
      you.act('models.choose', { conversation: { provider: 'shed', model: 'orchard-small' } }),

    // Has the assistant use the tools one after another in one turn, and waits for its end.
    runTurn: async (toolUses: readonly ScriptedToolUse[]) => {
      const endedBefore = await readTurnsEnded();

      scripted.push(...toolUses.map((use) => ({ toolUses: [use] })), { text: 'That is done.' });

      const posted = await you.act('conversation.post', { text: 'See to the orchard.' });

      invariant(posted.kind === 'done', `the post ended ${posted.kind}`);

      await waitFor(() => {
        invariant(scripted.countLeft() === 0, 'the script has replies left');
      });

      await waitFor(async () => {
        invariant((await readTurnsEnded()) === endedBefore + 1, 'the turn has not ended');
      });
    },
    readQuestions,

    // Your yes to the one open card as it is drawn now, to press at once or later.
    readApproval: async () => {
      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'one open question has its description');

      const seen = { id: question.id, version: question.description.version };

      return () =>
        you.act('kernel.answer', {
          questionID: seen.id,
          choice: 'approve',
          seenDescriptionVersion: seen.version,
        });
    },

    // The rule that the open card offers to allow the call from now on.
    readOfferedRule: async () => {
      const [question] = await readQuestions();

      return offeredSchema.parse(question?.reason).reason.detail.always;
    },

    storePath: store.dataPath,

    // Stops this host and starts another on the same store, and returns yours on it.
    restart: async () => {
      await nixie.stop({ graceMs: 0 });

      nixie = await start();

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
