import { join } from 'node:path';
import { browser } from '@wringer/browser';
import { createHostUploader, createWringer, local } from '@wringer/core';
import type { Wringer } from '@wringer/core';
import { db } from '@wringer/db';
import { http } from '@wringer/http';
import { stream } from '@wringer/stream';
import { terminal } from '@wringer/terminal';
import { z } from 'zod';
import { buildHostCLIArgv } from './build-host-cli-argv.ts';
import { checkHarness } from './check-harness.ts';
import { conversationRecordSchema } from './collect-conversation-records.ts';
import { refusalHint } from './constants.ts';
import { enrolCodeCommand } from './enrol-code-command.ts';
import { controlRoutes } from './harness/control-routes.ts';
import { modelInputCommand } from './model-input-command.ts';
import { postControl } from './post-control.ts';
import { readConversationTurn } from './read-conversation-turn.ts';
import { readHarnessReady } from './read-harness-ready.ts';
import { readModelReceived } from './read-model-received.ts';
import { refuseHarnessless } from './refuse-harnessless.ts';
import { signInCommand } from './sign-in-command.ts';
import { taskCommand } from './task-command.ts';
import { verifyFeatures } from './verify-features.ts';

const conversationTurnSchema = z.strictObject({ records: z.array(conversationRecordSchema) });
const harnessPath = join(import.meta.dir, 'harness', 'run-verify-harness.ts');

// The registry's name is not `nixie`: gunshi reads a command group named like the program as the
// program itself.
export function createVerifyRegistry(): Wringer {
  return createWringer({ name: 'nixie-verify' })
    .use(browser({}))
    .use(http({}))
    .use(stream({}))
    .use(terminal({ cols: 120, rows: 30 }))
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
        terminal: (ctx) => ({
          programs: {
            'enrol-code': { command: [...buildHostCLIArgv(ctx.endpoints, ['enrol-code'])] },
          },
        }),
        db: (ctx) => ({ via: 'sql', adapter: 'sqlite', url: String(ctx.endpoints['db']) }),
        stream: () => ({}),
      },
    })
    .hook(
      'upload',
      createHostUploader({ urlEnv: 'CLOUD_FILES_URL', tokenEnv: 'CLOUD_FILES_TOKEN' }),
    )
    .action({
      name: 'script-reply',
      summary:
        "Queue the scripted model's next reply. With --memory it first reads the log and saves that memory, citing the user's first message, with --reminder it first sets that reminder, due in that many minutes, with --rule-condition it first proposes a mandate with an allow rule for memory.remember that holds a condition and its note, with --task it first creates that task, whose first turn saves the JSON's memory when it has one, with --code-run it first runs that program, and sends the first file it wrote when the JSON's send is true, with --skill-read it first reads each of those skills, with --notebook it first writes 2 notes, one private, and links them, with --retire-note it first retires the note with that ID, and with --forget-note it first asks to forget the note with that ID",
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
      targets: ['local'],
      input: z.strictObject({}),
      data: z.strictObject({ commit: z.string() }),
      timeoutMs: 60_000,
      run: (_input, ctx) => checkHarness(ctx.drivers.http),
    })
    .feature(...verifyFeatures)
    .build();
}
