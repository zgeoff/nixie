import { join } from 'node:path';
import { browser } from '@wringer/browser';
import { createHostUploader, createWringer, local } from '@wringer/core';
import type { Wringer } from '@wringer/core';
import { db } from '@wringer/db';
import { http } from '@wringer/http';
import { stream } from '@wringer/stream';
import { terminal } from '@wringer/terminal';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { buildFeatureFiles, ignoredPaths } from './build-feature-files';
import { buildHostCLIArgv } from './build-host-cli-argv';
import { calendarWrittenCommand } from './calendar-written-command';
import { callFeatures, callStepSummary } from './call-features';
import { checkHarness } from './check-harness';
import { codingFeatures } from './coding-features';
import { conversationRecordSchema } from './collect-conversation-records';
import { computerFeatures } from './computer-features';
import { prodReadPaths, refusalHint, taskListSchema } from './constants';
import { driveFilesCommand } from './drive-files-command';
import { enrolCodeCommand } from './enrol-code-command';
import { gmailRequestsCommand } from './gmail-requests-command';
import { gmailSentCommand } from './gmail-sent-command';
import { controlRoutes } from './harness/control-routes';
import { lastFeatures } from './last-features';
import { liveOpensCommand } from './live-opens-command';
import { modelInputCommand } from './model-input-command';
import { pageFeatures } from './page-features';
import { postControl } from './post-control';
import { checkPreviewCommit } from './preview/check-preview-commit';
import { createPreviewHost } from './preview/create-preview-host';
import { makeCachedRead } from './preview/make-cached-read';
import { readPreviewEndpoints } from './preview/read-preview-endpoints';
import { readPullRequest } from './preview/read-pull-request';
import { readServedCommit } from './preview/read-served-commit';
import { buildProdEndpoints } from './prod/build-prod-endpoints';
import { readProdCall } from './prod/read-prod-call';
import { readProdErrors } from './prod/read-prod-errors';
import { readProdHealth } from './prod/read-prod-health';
import { readProdVersion } from './prod/read-prod-version';
import { readConversationTurn } from './read-conversation-turn';
import { readHarnessReady } from './read-harness-ready';
import { readModelReceived } from './read-model-received';
import { readSessionCheck } from './read-session-check';
import { refuseHarnessless } from './refuse-harnessless';
import { refuseOffProd } from './refuse-off-prod';
import { runHostCLI } from './run-host-cli';
import { runPauseFromHost } from './run-pause-from-host';
import { sessionsSchema } from './sessions-schema';
import { signInCommand } from './sign-in-command';
import { startFeatures } from './start-features';
import { taskCommand } from './task-command';
import { waitForProposals } from './wait-for-proposals';

const conversationTurnSchema = z.strictObject({ records: z.array(conversationRecordSchema) });
const harnessPath = join(import.meta.dir, 'harness', 'run-verify-harness.ts');

// The registry's name is not `nixie`: gunshi reads a command group named like the program as the
// program itself.
export function createVerifyRegistry(): Wringer {
  const env = process.env;
  const pullRequest = makeCachedRead(readPullRequest);
  const previewHost = createPreviewHost(env, pullRequest);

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

      // `up` may first install the browser build, and the test build can take 2 minutes to start
      // on a loaded machine.
      readyTimeoutMs: 240_000,
      launch: () => ({
        command: [process.execPath, '--define', 'NIXIE_TEST_BUILD=true', harnessPath],
        ready: readHarnessReady,
      }),
      drivers: {
        browser: () => ({}),

        // the harness's control routes, which script the model and report nixie's state
        http: () => ({ endpoint: 'control', healthPath: controlRoutes.health.path }),
        terminal: (ctx) => ({
          programs: {
            'enrol-code': {
              command: [...buildHostCLIArgv('local', ctx.endpoints, ['enrol-code'])],
            },
            'enrol-device-code': {
              command: [...buildHostCLIArgv('local', ctx.endpoints, ['enrol-code', 'device'])],
            },
          },
        }),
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
    .target('prod', {
      mode: 'attach',
      access: 'read-only',
      refusalHint,
      host: local(),
      endpoints: () => buildProdEndpoints(env),

      // With no web origin, as in the deploy job, the target runs the doctor's cluster checks alone.
      drivers:
        buildProdEndpoints(env)['web'] === undefined
          ? {}
          : {
              http: () => ({
                healthPath: '/health/ready',
                readOnly: { allow: prodReadPaths.map((path) => ({ method: 'POST', path })) },
              }),
            },
    })
    .hook(
      'upload',
      createHostUploader({ urlEnv: 'CLOUD_FILES_URL', tokenEnv: 'CLOUD_FILES_TOKEN' }),
    )
    .secret('NIXIE_PREVIEW_SSH', 'NIXIE_PREVIEW_IMP_EXEC')
    .secret('NIXIE_PROD_TOKEN', 'NIXIE_PROD_KUBECONFIG')
    .action({
      name: 'pause-from-host',
      summary: 'Pause nixie with `nixie pause`, or resume it with `nixie resume`',
      effect: 'write',
      input: z.strictObject({ state: z.enum(['paused', 'running']) }),
      data: z.strictObject({}),
      run: (input, ctx) => runPauseFromHost(ctx, input.state),
    })
    .action({
      name: 'script-reply',
      summary:
        "Queue the scripted model's next reply. With --memory it first proposes that memory, with --reminder it first sets that reminder and writes a note of the memory that the result names as related, with --forget-message it first asks to erase the record with that event ID, with --rule-condition it first proposes a mandate with an allow rule for memory.remember that holds a condition and its note, with --task it first starts that task, whose first turn proposes the JSON's memory when it has one, with --coding-task it first starts that coding task on atc, with --mail-watch it first sets a wake rule on the assistant's mailbox for mail from that address, with --mail-read it first lists the unread mail from that address and opens the newest, with --mcp-call it first calls that tool of an MCP server, named server.tool, with that input, with --skill-read it first reads each of those skills, with --phone-watch it first sets a wake rule on the assistant's phone for texts from that number, with --phone-read it first lists the texts from that number and opens the newest, with --phone-send it first queues a text to the number --to with the body --body, with --gmail-watch it first sets a wake rule on the connected Google account's mail for mail from that address, with --gmail-reply it first searches the connected Google account's mail, opens the first mail and replies to it, with --calendar-invite it first lists the connected Google account's events and invites a guest to a new one, with --drive-create it first searches the connected Google account's files and creates a text file, with --handover it first asks the user to take over the computer, for that reason, with --notebook it first writes 2 notes, one private, and links them, with --retire-note it first retires the note with that short ID, and with --forget-note it first forgets the note with that short ID, and with --output-tokens the closing reply reports that many output tokens, which a spending gateway prices",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.addReply.input,
      data: controlRoutes.addReply.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.addReply, input),
    })
    .action({
      name: 'deliver-mail',
      summary:
        "Deliver a mail to the assistant's own mailbox, which a start with NIXIE_VERIFY_MAIL=1 gives it, on a host in memory: from --from, with the subject --subject, the text --text, and an HTML body --html in place of the text",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.deliverMail.input,
      data: controlRoutes.deliverMail.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverMail, input),
    })
    .action({
      name: 'deliver-text',
      summary:
        "Deliver a text to the assistant's own number, which a start with NIXIE_VERIFY_PHONE=1 gives it, on a provider in memory: from --from, with the body --body. The next poll of the number reads it",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.deliverText.input,
      data: controlRoutes.deliverText.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverText, input),
    })
    .action({
      name: 'deliver-gmail',
      summary:
        "Deliver a mail to the connected Google account's inbox on the fake Gmail, from --from with the subject --subject; the next poll of the account reads it",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.deliverGmail.input,
      data: controlRoutes.deliverGmail.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverGmail, input),
    })
    .action({
      name: 'set-session-state',
      summary:
        "Set the state of every session on the coding gateway double to --state: working, blocked (the session waits on you) or done (the agent finished its turn). nixie reads the state within a second or two, and the task's session state moves. Needs a start with NIXIE_VERIFY_CODING=1",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.setSessionState.input,
      data: controlRoutes.setSessionState.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.setSessionState, input),
    })
    .action({
      name: 'show-on-device',
      summary:
        'Send the owner message with a photo, and queue the scripted model turn that keeps the photo and shows it on the device named --device, or on the first device enrolled with a code, with the fit --fit and the closing reply --text',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.showOnDevice.input,
      data: controlRoutes.showOnDevice.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.showOnDevice, input),
    })
    .action({
      name: 'listen-to-audio',
      summary:
        "Queue the scripted model turn that listens to the audio file of the owner's next message with the question --question, between --from and --to when they are given, and closes with the reply --text. Needs a start with the listen section, which the test build has. The test build drops its MP3 into the message box when the browser presses Control+Shift+Y",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.listenToAudio.input,
      data: controlRoutes.listenToAudio.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.listenToAudio, input),
    })
    .action({
      name: 'layout-on-device',
      summary:
        'Send an owner message, and queue the scripted model turn that works on the first device enrolled with a code: --step set lays its screen out in 3 regions and fills them, the first for 1 minute, and --step update replaces the text of the second region, --step save saves the layout as evening, --step change lays the screen out again in 2 regions, the second on a teal background, --step restore restores evening, --step preview previews its screen, and --step install asks for the package ripple-count 1.0.0, --step approve-install approves that held call as the owner would and returns once the package is stored, --step package fills the second region with a page that loads it and reads the declared fetch of https://tides.test/today, and --step approve approves the held device.region call as the owner would. --text is the closing reply',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.layoutOnDevice.input,
      data: controlRoutes.layoutOnDevice.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.layoutOnDevice, input),
    })
    .action({
      name: 'trust-site',
      summary:
        'Trust the site --domain at the level --trust, read unless it says act, as the places page will: it adds the entry or raises the one the site has. Returns the short ID of the entry',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.trustSite.input,
      data: controlRoutes.trustSite.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.trustSite, input),
    })
    .action({
      name: 'approve-held-mandate',
      summary: 'Approve the pending mandate cards as the owner would, with no passkey',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.approveHeldMandate.input,
      data: controlRoutes.approveHeldMandate.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.approveHeldMandate, input),
    })
    .action({
      name: 'approve-held-mcp',
      summary:
        'Approve the pending MCP cards that carry the label --label, Add the server, as the owner would, which a journey browser cannot because the answer takes a passkey. Needs a start with NIXIE_VERIFY_MCP=1',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.approveHeldMcp.input,
      data: controlRoutes.approveHeldMcp.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.approveHeldMcp, input),
    })
    .action({
      name: 'probe-route',
      summary:
        "Send one model request to the spending gateway's route --route, and read its answer: a route at its limit, or on a provider at its limit, answers 403 with the error limit_reached, which names the route and its provider. Needs a start with NIXIE_VERIFY_SPEND=1",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.probeRoute.input,
      data: controlRoutes.probeRoute.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.probeRoute, input),
    })
    .action({
      name: 'advance-clock',
      summary:
        "Move nixie's clock forward by --minutes, so content that lasts minutes ends with no wait",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.advanceClock.input,
      data: controlRoutes.advanceClock.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.advanceClock, input),
    })
    .action({
      name: 'call-step',
      summary: callStepSummary,
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.callStep.input,
      data: controlRoutes.callStep.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.callStep, input),
    })
    .action({
      name: 'sign-in-to-account',
      summary:
        "Add the vault entry `library card` for the harness page, which the vault page adds only after a passkey tap, send the owner message that asks the assistant to sign in to it, and queue the scripted model turn: open the harness's /login page, call account.sign_in on the entry, then the closing reply --text. Returns the entry's short ID. Needs a start with NIXIE_VERIFY_VAULT=1",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.signInToAccount.input,
      data: controlRoutes.signInToAccount.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.signInToAccount, input),
    })
    .action({
      name: 'sign-up-for-account',
      summary:
        "Send the owner message that asks the assistant to sign up for the garden forum, and queue the scripted model turn: open the harness's /join page, call account.sign_up with the label `garden forum`, then the closing reply --text. Needs a start with NIXIE_VERIFY_VAULT=1",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.signUpForAccount.input,
      data: controlRoutes.signUpForAccount.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.signUpForAccount, input),
    })
    .action({
      name: 'use-computer',
      summary:
        "Send the owner message and queue the scripted model turn that uses the assistant's browser (--kind browser: opens the harness page; --kind browser-two-tabs: opens it and its next page in 2 tabs; --kind browser-navigate: sends the open tab to the harness's next page and reloads it; --kind fetch-and-open: fetches the harness page with web.fetch, then opens it), shell (--kind shell: writes a file and reads it back), shell-processes (--kind shell-processes: runs ps -e in the shell, which waits for approval) or screen (--kind screen: takes a screenshot of the desktop and clicks its middle), with the closing reply --text",
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.useComputer.input,
      data: controlRoutes.useComputer.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.useComputer, input),
    })
    .action({
      name: 'reset-data',
      summary:
        "Reset the preview's data with `nixie reset --keep-sessions`, which keeps each signed-in browser",
      effect: 'write',
      targets: ['preview'],
      input: z.strictObject({}),
      data: z.strictObject({ printed: z.string() }),
      timeoutMs: 120_000,
      run: async (_input, ctx) => ({
        printed: await runHostCLI(ctx, ['reset', '--keep-sessions', '--yes']),
      }),
    })
    .action({
      name: 'reset-conversations-from-host',
      summary:
        "Reset the conversation with `nixie reset --only conversations`, which forgets each of its messages and restarts the server's next turn with no history",
      effect: 'write',
      targets: ['local'],
      input: z.strictObject({}),
      data: z.strictObject({ printed: z.string() }),
      timeoutMs: 120_000,
      run: async (_input, ctx) => ({
        printed: await runHostCLI(ctx, ['reset', '--only', 'conversations', '--yes']),
      }),
    })
    .command({
      path: ['sessions'],
      summary: 'Check with `nixie sessions` that a signed-in session has the device name --device',
      effect: 'read',
      args: z.strictObject({ device: z.string().min(1) }),
      data: z.strictObject({ sessions: sessionsSchema }),
      run: (args, ctx) => readSessionCheck(ctx, args.device),
    })
    .command({
      path: ['conversation', 'turn'],
      summary:
        'Check that the records since `use` hold the owner message --message, then the reply --reply, waiting up to --wait-ms (10000 by default)',
      effect: 'read',
      args: z.strictObject({
        message: z.string().min(1),
        reply: z.string().min(1),
        waitMs: z.int().positive().optional(),
      }),
      data: conversationTurnSchema,
      run: (args, ctx) => readConversationTurn(ctx.drivers.stream, args),
    })
    .command(taskCommand)
    .command(signInCommand)
    .command(enrolCodeCommand)
    .command({
      path: ['model', 'received'],
      summary: 'Check that a request of the scripted model holds --text, waiting up to 10 seconds',
      effect: 'read',
      args: z.strictObject({ text: z.string().min(1) }),
      data: controlRoutes.modelReceived.output,
      run: (args, ctx) => readModelReceived(ctx, args.text),
    })
    .command({
      path: ['proposals'],
      summary:
        'Check that one call of the tool --tool waits for your answer (--waiting pending), or none does (--waiting none), waiting up to --wait-ms (no wait by default)',
      effect: 'read',
      args: z.strictObject({
        tool: z.string().min(1),
        waiting: z.enum(['pending', 'none']),
        waitMs: z.int().positive().optional(),
      }),
      data: controlRoutes.actionProposals.output,
      run: (args, ctx) => {
        refuseHarnessless(ctx.target, 'proposals');

        return waitForProposals(
          () => postControl(ctx.drivers.http, controlRoutes.actionProposals, {}),
          args,
        );
      },
    })
    .command(modelInputCommand)
    .command(calendarWrittenCommand)
    .command(driveFilesCommand)
    .command(gmailRequestsCommand)
    .command(gmailSentCommand)
    .command(liveOpensCommand)
    .command({
      path: ['prod', 'conversation'],
      summary:
        "Check that prod's conversation answers a read with the read-only token, and count the records it returned",
      effect: 'read',
      args: z.strictObject({}),
      data: z.strictObject({ recordCount: z.int().nonnegative() }),
      run: async (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod conversation');

        const answer = await readProdCall(ctx.drivers.http, env, '/rpc/conversation/read', {
          thread: 'conversation',
          limit: 5,
        });

        const page = z.object({ records: z.array(z.unknown()) }).parse(answer);

        return { recordCount: page.records.length };
      },
    })
    .command({
      path: ['prod', 'tasks'],
      summary:
        "Check that prod's task list answers a read with the read-only token, and count its tasks",
      effect: 'read',
      args: z.strictObject({}),
      data: z.strictObject({ taskCount: z.int().nonnegative() }),
      run: async (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod tasks');

        const answer = await readProdCall(ctx.drivers.http, env, '/rpc/tasks/list', {});

        const listed = taskListSchema.parse(answer);

        return { taskCount: listed.tasks.length };
      },
    })
    .command({
      path: ['prod', 'health'],
      summary: "Check that prod's nixie reports itself ready",
      effect: 'read',
      args: z.strictObject({}),
      data: z.strictObject({ status: z.string() }),
      run: (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod health');

        return readProdHealth(env);
      },
    })
    .check({
      name: 'prod-version',
      targets: ['prod'],
      input: z.strictObject({}),
      data: z.strictObject({ version: z.string() }),
      timeoutMs: 30_000,
      run: () => readProdVersion(env),
    })
    .check({
      name: 'prod-health',
      targets: ['prod'],
      input: z.strictObject({}),
      data: z.strictObject({ status: z.string() }),
      timeoutMs: 30_000,
      run: () => readProdHealth(env),
    })
    .check({
      name: 'prod-errors',
      targets: ['prod'],
      input: z.strictObject({}),
      data: z.strictObject({ errorLines: z.int().nonnegative() }),
      timeoutMs: 30_000,
      run: () => readProdErrors(env),
    })
    .check({
      name: 'nixie',
      targets: ['local', 'preview'],
      input: z.strictObject({}),
      data: z.strictObject({ commit: z.string() }),

      // the preview's container hashes each source file it holds
      timeoutMs: 60_000,
      run: (_input, ctx) =>
        match(ctx.target)
          .with('preview', () => checkPreviewCommit(previewHost))
          .otherwise(() => checkHarness(ctx.drivers.http)),
    })
    .feature(
      ...startFeatures,
      {
        name: 'task-control',
        summary: 'Pause and resume a task',
        ...buildFeatureFiles('task-control'),
      },
      {
        name: 'coding-session',
        summary: 'Start a coding session from chat',
        ...buildFeatureFiles('coding-session'),
      },
      ...codingFeatures,
      ...callFeatures,
      ...pageFeatures,
      ...computerFeatures,
      ...lastFeatures,
    )
    .ignore(...ignoredPaths)
    .build();
}
