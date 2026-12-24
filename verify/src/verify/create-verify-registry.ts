import { join } from 'node:path';
import { browser } from '@wringer/browser';
import { createHostUploader, createWringer, local } from '@wringer/core';
import type { Wringer } from '@wringer/core';
import { db } from '@wringer/db';
import { http } from '@wringer/http';
import { stream } from '@wringer/stream';
import { z } from 'zod';
import { checkHarness } from './check-harness.ts';
import { conversationRecordSchema } from './collect-conversation-records.ts';
import { refusalHint } from './constants.ts';
import { enrolCodeCommand } from './enrol-code-command.ts';
import { controlRoutes } from './harness/control-routes.ts';
import { modelInputCommand } from './model-input-command.ts';
import { addSoftwarePasskeys } from './passkeys/add-software-passkeys.ts';
import { postControl } from './post-control.ts';
import { checkPreviewCommit } from './preview/check-preview-commit.ts';
import { createPreviewHost } from './preview/create-preview-host.ts';
import { makeCachedRead } from './preview/make-cached-read.ts';
import { readPreviewEndpoints } from './preview/read-preview-endpoints.ts';
import { readPullRequest } from './preview/read-pull-request.ts';
import { readServedCommit } from './preview/read-served-commit.ts';
import { runDataReset } from './preview/run-data-reset.ts';
import { readConversationTurn } from './read-conversation-turn.ts';
import { readHarnessReady } from './read-harness-ready.ts';
import { readModelReceived } from './read-model-received.ts';
import { refuseHarnessless } from './refuse-harnessless.ts';
import { runTaskAdvance } from './run-task-advance.ts';
import { signInCommand } from './sign-in-command.ts';
import { taskCommand } from './task-command.ts';
import { verifyFeatures } from './verify-features.ts';

const conversationTurnSchema = z.strictObject({ records: z.array(conversationRecordSchema) });
const harnessPath = join(import.meta.dir, 'harness', 'run-verify-harness.ts');

// The registry's name is not `nixie`: gunshi reads a command group named like the program as the
// program itself.
export function createVerifyRegistry(): Wringer {
  const pullRequest = makeCachedRead(readPullRequest);
  const previewHost = createPreviewHost(process.env, pullRequest);

  return createWringer({ name: 'nixie-verify' })
    .use(addSoftwarePasskeys(browser({})))
    .use(http({}))
    .use(stream({}))
    .use(db({}))
    .target('local', {
      evidence: 'upload',
      mode: 'launch',
      access: 'read-write',
      refusalHint,
      host: local(),

      // `up` may first install the browser build, and the builds take longer on a loaded machine.
      readyTimeoutMs: 240_000,
      launch: () => ({ command: [process.execPath, harnessPath], ready: readHarnessReady }),
      drivers: {
        browser: () => ({}),

        // the harness's control routes, which script the model and report nixie's state
        http: () => ({ endpoint: 'control', healthPath: controlRoutes.health.path }),
        db: (ctx) => ({ via: 'sql', adapter: 'sqlite', url: String(ctx.endpoints['db']) }),
        stream: () => ({}),
      },
    })
    .target('preview', {
      evidence: 'upload',
      mode: 'attach',
      access: 'read-write',
      refusalHint,
      host: previewHost,
      endpoints: () => readPreviewEndpoints(pullRequest),
      revision: () => readServedCommit(previewHost),
      drivers: {
        browser: () => ({}),
        http: () => ({ healthPath: '/health/ready' }),
      },
    })
    .hook(
      'upload',
      createHostUploader({ urlEnv: 'CLOUD_FILES_URL', tokenEnv: 'CLOUD_FILES_TOKEN' }),
    )
    .secret('NIXIE_PREVIEW_SSH', 'NIXIE_PREVIEW_IMP_EXEC')
    .action({
      name: 'script-reply',
      summary:
        "Queue the scripted model's next reply. With --memory it first reads the log and saves that memory, citing the user's newest message, with --reminder it first sets that reminder, due in that many minutes, with --rule-condition it first proposes a mandate with an allow rule for memory.remember that holds a condition and its note, with --task it first creates that task, whose first turn saves the JSON's memory when it has one, with --code-run it first runs that program, and sends the first file it wrote when the JSON's send is true, with --skill-read it first reads each of those skills, with --notebook it first writes 2 notes, one private, and links them, with --retire-note it first retires the note with that ID, and with --forget-note it first asks to forget the note with that ID",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.addReply.input,
      data: controlRoutes.addReply.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.addReply, input),
    })
    .action({
      name: 'advance-clock',
      summary:
        "Move nixie's clock forward by --minutes, so a reminder or a task comes due with no wait",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.advanceClock.input,
      data: controlRoutes.advanceClock.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.advanceClock, input),
    })
    .action({
      name: 'advance-to-task',
      summary:
        "Move nixie's clock to the next time of the task named --name, so the task starts with no wait",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.advanceToTask.input,
      data: controlRoutes.advanceToTask.output,
      run: (input, ctx) => runTaskAdvance(ctx.drivers.http, input),
    })
    .action({
      name: 'sandbox-host',
      summary:
        "Make nixie's check of its sandbox host fail with --state off, so the failures page has something to show, or pass again with --state on. It moves the clock a minute, so nixie checks at once",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.updateSandboxHost.input,
      data: controlRoutes.updateSandboxHost.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.updateSandboxHost, input),
    })
    .action({
      name: 'reset-data',
      summary:
        'Empty the preview: nixie restarts on an empty store. It signs the browser out, so run `sign-in` again',
      effect: 'write',
      targets: ['preview'],
      input: z.strictObject({}),
      data: z.strictObject({}),
      timeoutMs: 180_000,
      run: async (_input, ctx) => {
        await runDataReset(ctx);

        return {};
      },
    })
    .command({
      path: ['conversation', 'turn'],
      summary:
        'List the conversation records since `use`, with each message, reply, tool call and its outcome',
      effect: 'read',
      args: z.strictObject({}),
      data: conversationTurnSchema,
      run: (_args, ctx) => readConversationTurn(ctx.drivers.stream),
    })
    .command(taskCommand)
    .command(signInCommand)
    .command(enrolCodeCommand)
    .command({
      path: ['model', 'received'],
      summary: 'Count the requests of the scripted model that hold --text',
      effect: 'read',
      args: z.strictObject({ text: z.string().min(1) }),
      data: controlRoutes.modelReceived.output,
      run: (args, ctx) => readModelReceived(ctx, args.text),
    })
    .command({
      path: ['proposals'],
      summary: 'List the calls that wait for your answer, of the tool --tool when given',
      effect: 'read',
      args: z.strictObject({ tool: z.string().min(1).optional() }),
      data: controlRoutes.actionProposals.output,
      run: async (args, ctx) => {
        refuseHarnessless(ctx.target, 'proposals');

        const listed = await postControl(ctx.drivers.http, controlRoutes.actionProposals, {});

        return args.tool === undefined
          ? listed
          : { ...listed, proposals: listed.proposals.filter((call) => call.tool === args.tool) };
      },
    })
    .command(modelInputCommand)
    .check({
      name: 'nixie',
      targets: ['local', 'preview'],
      input: z.strictObject({}),
      data: z.strictObject({ commit: z.string() }),

      // the preview's container hashes each source file it holds
      timeoutMs: 60_000,
      run: (_input, ctx) =>
        ctx.target === 'preview' ? checkPreviewCommit(previewHost) : checkHarness(ctx.drivers.http),
    })
    .feature(...verifyFeatures)
    .build();
}
