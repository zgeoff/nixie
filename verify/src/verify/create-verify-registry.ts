import { basename, join } from 'node:path';
import { browser } from '@wringer/browser';
import { createHostUploader, createWringer, local } from '@wringer/core';
import type { Wringer } from '@wringer/core';
import { db } from '@wringer/db';
import { http } from '@wringer/http';
import { stream } from '@wringer/stream';
import { z } from 'zod';
import { checkNixie } from './check-nixie.ts';
import { codingServiceAction } from './coding/coding-service-action.ts';
import { codingSessionAction } from './coding/coding-session-action.ts';
import { codingSessionsCommand } from './coding/coding-sessions-command.ts';
import { conversationRecordSchema } from './collect-conversation-records.ts';
import { refusalHint } from './constants.ts';
import { enrolCodeCommand } from './enrol-code-command.ts';
import { standInAccounts } from './harness/constants.ts';
import { controlRoutes } from './harness/control-routes.ts';
import { pickStartSwitches } from './harness/pick-start-switches.ts';
import { addStandInMicrophone } from './microphone/add-stand-in-microphone.ts';
import { modelInputCommand } from './model-input-command.ts';
import { modelServiceAction } from './model-service-action.ts';
import { postControl } from './post-control.ts';
import { previewDatabaseClient, previewLogReader } from './preview/constants.ts';
import { previewHost } from './preview/preview-host.ts';
import { readPreviewEndpoints } from './preview/read-preview-endpoints.ts';
import { readServedCommit } from './preview/read-served-commit.ts';
import { buildProdEndpoints } from './prod/build-prod-endpoints.ts';
import { buildProdMailCommand } from './prod/build-prod-mail-command.ts';
import { readProdCount } from './prod/read-prod-count.ts';
import { readProdErrors } from './prod/read-prod-errors.ts';
import { readProdHealth } from './prod/read-prod-health.ts';
import { readProdVersion } from './prod/read-prod-version.ts';
import { refuseOffProd } from './prod/refuse-off-prod.ts';
import type { Env } from './prod/types.ts';
import { addStandInPush } from './push/add-stand-in-push.ts';
import { readConversationTurn } from './read-conversation-turn.ts';
import { readHarnessReady } from './read-harness-ready.ts';
import { readModelReceived } from './read-model-received.ts';
import { answerRecordingAction } from './recordings/answer-recording-action.ts';
import { listenerReceivedCommand } from './recordings/listener-received-command.ts';
import { runGoogleConnect } from './run-google-connect.ts';
import { runHostCLI } from './run-host-cli.ts';
import { runTaskAdvance } from './run-task-advance.ts';
import { sendControlRequest } from './send-control-request.ts';
import { signInCommand } from './sign-in-command.ts';
import { speechServiceAction } from './speech-service-action.ts';
import { addGoogleStandIn } from './tabs/add-google-stand-in.ts';
import { addPasskeyHolder } from './tabs/add-passkey-holder.ts';
import { addTabSetups } from './tabs/add-tab-setups.ts';
import { taskCommand } from './task-command.ts';
import { toolServerAction } from './tool-server-action.ts';
import { verifyFeatures } from './verify-features.ts';

const downPartSchema = z.strictObject({ part: z.string(), reason: z.string() });

const prodHealthSchema = z.strictObject({
  status: z.string(),
  downParts: z.array(downPartSchema).readonly(),
});

const conversationTurnSchema = z.strictObject({ records: z.array(conversationRecordSchema) });

const googleAccountSchema = z
  .enum(standInAccounts.map((account) => account.address))
  .default(standInAccounts[0].address);

// every control route takes a POST, and the doctor's check, which may only read, sends this one
const healthGrant = { allow: [{ method: 'POST' as const, path: controlRoutes.health.path }] };
const harnessPath = join(import.meta.dir, 'harness', 'run-verify-harness.ts');

// The registry's name is not `nixie`: gunshi reads a command group named like the program as the
// program itself.
export function createVerifyRegistry(env: Env): Wringer {
  const withTabSetups = addTabSetups(browser({}), [addPasskeyHolder, addGoogleStandIn]);
  const withMicrophone = addStandInMicrophone(withTabSetups);

  return createWringer({ name: 'nixie-verify' })
    .use(addStandInPush(withMicrophone))
    .use(http({ transport: sendControlRequest, timeoutMs: 120_000 }))
    .use(stream({}))
    .use(db({}))
    .target('local', {
      evidence: 'upload',
      mode: 'launch',
      access: 'read-write',
      refusalHint,
      host: local(),

      // `up` may first install the browser build, and the builds take longer on a loaded machine. The
      // first build of the drawing image downloads a browser and its fonts.
      readyTimeoutMs: pickStartSwitches(env).hasDrawing ? 1_800_000 : 240_000,
      launch: () => ({ command: [process.execPath, harnessPath], ready: readHarnessReady }),
      drivers: {
        browser: () => ({}),

        // the harness's control routes, which script the model and report nixie's state
        http: () => ({ endpoint: 'control', readOnly: healthGrant }),
        db: (ctx) => ({ via: 'sql', adapter: 'sqlite', url: String(ctx.endpoints['db']) }),
        stream: () => ({}),
      },
    })
    .target('preview', {
      // the pull request is public, and the evidence holds the preview's private address
      evidence: 'local',
      mode: 'attach',
      access: 'read-write',
      refusalHint,
      host: previewHost,
      endpoints: () => readPreviewEndpoints(),
      revision: (ctx) => readServedCommit(ctx.drivers.http),
      drivers: {
        browser: () => ({}),
        http: () => ({ healthPath: '/health/ready', readOnly: healthGrant }),

        // the preview's own program runs each of these, at the origin that comes next
        db: (ctx) => ({
          via: 'exec',
          dialect: 'sqlite',
          program: [previewDatabaseClient, String(ctx.endpoints['web'])],
          database: 'nixie.db',
        }),
        stream: (ctx) => ({
          sources: { app: { command: [previewLogReader, String(ctx.endpoints['web'])] } },
        }),
      },
    })
    .target('prod', {
      // the nixie that somebody uses, so its evidence never leaves this machine
      evidence: 'local',
      mode: 'attach',
      access: 'read-only',
      refusalHint,
      host: local(),
      endpoints: () => buildProdEndpoints(env),

      // No POST is granted, because one path takes every operation, reads and writes alike. With no
      // address, as in a deploy job, the target runs the doctor's cluster checks alone.
      drivers:
        (env['NIXIE_PROD_URL'] ?? '') === ''
          ? {}
          : { http: () => ({ healthPath: '/health/ready' }) },
    })
    .secret('NIXIE_PROD_TOKEN', 'NIXIE_PROD_KUBECONFIG')
    .hook(
      'upload',
      createHostUploader({ urlEnv: 'CLOUD_FILES_URL', tokenEnv: 'CLOUD_FILES_TOKEN' }),
    )
    .action({
      name: 'reset-data',
      summary:
        "Start nixie fresh, on an empty store and the real time, and sign every browser out, so run `sign-in` next. It drops the queued replies and the count of the model's requests too. --model picks the model that answers from then on: `scripted`, which is the only one on `local`, or `real`, which a preview starts with",
      effect: 'write',
      timeoutMs: 120_000,
      input: controlRoutes.resetData.input,
      data: controlRoutes.resetData.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.resetData, input),
    })
    .action({
      name: 'script-reply',
      summary:
        "Queue the scripted model's next reply. With --memory it first reads the log and saves that memory, citing the user's newest message, with --reminder it first sets that reminder, due in that many minutes or on that schedule, with --edit-reminder it first changes the reminder with that ID, with --skip-reminder it first skips the next time of the repeat with that ID, with --snooze-reminder it first moves the next time of the repeat with that ID to that many minutes from now, with --rule-condition it first proposes a mandate with an allow rule for memory.remember that holds a condition and its note, with --rule-write it first proposes that lasting rule, with --place-proposal it first proposes those places, with --contact-proposal it first proposes to know that one contact, with --block-place it first blocks that place, which has to be on the list, with --remove-place it first takes the place with that ID off the list, with --task it first creates that task, whose first turn saves the JSON's memory, or asks the JSON's askRecording question, when it has one, with --code-run it first runs that program, and sends the first file it wrote when the JSON's send is true, with --ask-recording it first asks the question in the JSON about the recording that the user sent last, or about the JSON's fileID, and only about the part between its `from` and `to`, with --computer it first uses the computer once for each step, whose use is a tool's name without computer_ and whose control is a control's name on the page last shown, with --gmail-watch it first waits for mail from that sender in the connected Google account, with --gmail-reply it first searches that account's mail and answers the newest mail it finds, with --calendar-create it first puts that event in the account's calendar, with --drive-create it first makes that file in its Drive, with --draw it first draws the JSON's prompt, or imports its file, then edits, names and pins that picture as the JSON's edit and pinAs say, with --server-tool it first finds and calls that tool of a connected server, with --web-search it first makes that search, with --web-fetches it then fetches each page of the JSON's list, by its url, its linkID or lastPage for the page before, with --skill-read it first reads each of those skills, with --skill-write it first writes that skill, with --skill-edit it first reads that skill and replaces a passage of it, with --skill-retire it first retires the skill with that name, with --backup it first asks for a backup and reads how the backups are, with --notebook it first writes 2 notes, one private, and links them, with --tool-calls it first calls each tool that the JSON's calls name, with its input, where {\"from\":\"<tool>\",\"where\":{\"name\":\"<name>\"},\"field\":\"<field>\"} stands for a value that an earlier result holds and $message stands for the ID of the user's newest message, with --retire-note it first retires the note with that ID, with --forget-note it first asks to forget the note with that ID, with --forget it first asks to forget the message or the tool call that the JSON names, with --keep-moment it first keeps the JSON's number of newest messages as a moment with its title, with --prompt-append it first reads that prompt, and proposes to add the text to the end of its part, with --call-ring it first rings you for that reason, and with --call-brief it first passes those words to the last call. With --silent in place of --text the turn ends with no words after its calls. With --as only the turns of the task with that name take the reply, with --in-thread only the turns of the side thread whose first message starts with those words, a follow-up there too, and with --in-conversation only the turns outside every side thread and task. With --say-first the model writes those words before its first call, with --hold-seconds the reply shows its words, then stays open for that long, and with --working-line the small model answers with that line when nixie asks what the turn is doing",
      effect: 'write',
      input: controlRoutes.addReply.input,
      data: controlRoutes.addReply.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.addReply, input),
    })
    .action({
      name: 'send-upload',
      summary:
        'Send the conversation a message with --text and the file at --path, as the web client does, because no browser command can pick a file. Queue a reply first',
      effect: 'write',
      input: z.strictObject({ path: z.string().min(1), text: z.string().min(1) }),
      data: controlRoutes.sendUpload.output,
      run: async (input, ctx) => {
        const file = Bun.file(input.path);

        const bytes = await file.bytes();

        const upload = {
          name: basename(input.path),
          mediaType: file.type,
          bytes: bytes.toBase64(),
          text: input.text,
        };

        return postControl(ctx.drivers.http, controlRoutes.sendUpload, upload);
      },
    })
    .action({
      name: 'post-message',
      summary:
        "Send the user's message --text with no page, for a check whose browser is signed in as a screen",
      effect: 'write',
      input: controlRoutes.postMessage.input,
      data: controlRoutes.postMessage.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.postMessage, input),
    })
    .action({
      name: 'advance-clock',
      summary:
        "Move nixie's clock forward by --minutes, so a reminder or a task comes due with no wait. With --off, nixie is off while its clock moves, so what came due in between is late when nixie starts",
      effect: 'write',
      timeoutMs: 120_000,
      input: controlRoutes.advanceClock.input,
      data: controlRoutes.advanceClock.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.advanceClock, input),
    })
    .action({
      name: 'advance-to-task',
      summary:
        "Move nixie's clock to the next time of the task named --name, so the task starts with no wait",
      effect: 'write',
      input: controlRoutes.advanceToTask.input,
      data: controlRoutes.advanceToTask.output,
      run: (input, ctx) => runTaskAdvance(ctx.drivers.http, input),
    })
    .action({
      name: 'sandbox-host',
      summary:
        "Make nixie's check of its sandbox host fail with --state off, so the failures page and the health page have something to show, or pass again with --state on. It moves the clock a minute, so nixie checks at once",
      effect: 'write',
      input: controlRoutes.updateSandboxHost.input,
      data: controlRoutes.updateSandboxHost.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.updateSandboxHost, input),
    })
    .action(toolServerAction)
    .action({
      name: 'deliver-text',
      summary:
        "Bring a text with the words --body from --from, a phone number or a sender name, to the assistant's number at the stand-in provider. nixie reads it within 20 seconds",
      effect: 'write',
      input: controlRoutes.deliverText.input,
      data: controlRoutes.deliverText.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverText, input),
    })
    .command({
      path: ['texts', 'provider'],
      summary:
        'Read what connects the number of the stand-in provider of texts, and each text that nixie sent there',
      effect: 'read',
      args: z.strictObject({}),
      data: controlRoutes.textProvider.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.textProvider, {}),
    })
    .action({
      name: 'disk',
      summary:
        'Make nixie read its disk as 93% full with --state full, or as it is again with --state real. It fills no disk. It moves the clock a minute, so nixie checks at once',
      effect: 'write',
      input: controlRoutes.updateDisk.input,
      data: controlRoutes.updateDisk.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.updateDisk, input),
    })
    .action({
      name: 'stage-backup',
      summary:
        'Ask for a backup on the host with `nixie stage-backup`, and return what it printed. When nixie refuses, the error holds its reason',
      effect: 'write',
      input: z.strictObject({}),
      data: z.strictObject({ printed: z.string() }),
      run: async (_input, ctx) => {
        const printed = await runHostCLI(ctx, ['stage-backup']);

        return { printed: printed.trim() };
      },
    })
    .action({
      name: 'ship-backup',
      summary:
        'Have the backup job make one pass into storage on this disk, which needs restic on the PATH. With --storage broken, storage refuses the copy. It moves the clock a minute, so nixie hears of it at once',
      effect: 'write',
      timeoutMs: 120_000,
      input: controlRoutes.shipBackup.input,
      data: controlRoutes.shipBackup.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.shipBackup, input),
    })
    .action({
      name: 'restore-backup',
      summary:
        'Stop nixie, put the backup whose data has the ID --snapshot in place, and start it again. nixie refuses a backup that the last restore left behind, taken after the restored one, unless --set-store-aside moves the store out of the way first. It signs every browser out, so run `sign-in` next',
      effect: 'write',
      timeoutMs: 120_000,
      input: controlRoutes.restoreBackup.input,
      data: controlRoutes.restoreBackup.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.restoreBackup, input),
    })
    .command({
      path: ['backups'],
      summary: 'List the backups in storage, each with its ID and the time the job shipped it',
      effect: 'read',
      args: z.strictObject({}),
      data: controlRoutes.backups.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.backups, {}),
    })
    .action({
      name: 'plan-sign-in',
      summary:
        'Say what the stand-in for the provider of the ChatGPT plan does: with --state approved the code that the page shows counts as typed, and with --state ended the provider refuses the sign-in from the next request on. Only `local` has the stand-in',
      effect: 'write',
      input: controlRoutes.updatePlanSignIn.input,
      data: controlRoutes.updatePlanSignIn.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.updatePlanSignIn, input),
    })
    .action(answerRecordingAction)
    .command(listenerReceivedCommand)
    .action(codingServiceAction)
    .action(codingSessionAction)
    .command(codingSessionsCommand)
    .action({
      name: 'deliver-mail',
      summary:
        "Bring a mail from --from with --subject, and --text or --html, to the assistant's mailbox at the stand-in for the mail service. With --attachment it carries a file of that name with those words, and with --reply it answers the newest mail that nixie sent. nixie reads it within 30 seconds. Only `local` has the stand-in",
      effect: 'write',
      input: controlRoutes.deliverMail.input,
      data: controlRoutes.deliverMail.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverMail, input),
    })
    .action({
      name: 'answer-sends',
      summary:
        'Say how the stand-in for the mail service answers each send from now on: with --as taken it takes the mail, with taken-in-silence it takes the mail and never answers, and with lost-in-silence it loses the mail and never answers. Only `local` has the stand-in',
      effect: 'write',
      input: controlRoutes.answerSends.input,
      data: controlRoutes.answerSends.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.answerSends, input),
    })
    .command({
      path: ['mail', 'service'],
      summary:
        'Read the address and the token that connect the mailbox of the stand-in for the mail service, and each mail that nixie sent there, with how often it was taken for delivery',
      effect: 'read',
      args: z.strictObject({}),
      data: controlRoutes.mailService.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.mailService, {}),
    })
    .action({
      name: 'connect-google',
      summary:
        'Connect the account --account of the stand-in for Google on the page of nixie, as the user does: set a client when none is set, add a passkey when the page asks for one, and allow the account. Run `sign-in` first',
      effect: 'write',
      targets: ['local'],
      timeoutMs: 60_000,
      input: z.strictObject({ account: googleAccountSchema }),
      data: z.strictObject({ account: z.string() }),
      run: (input, ctx) => runGoogleConnect(ctx.drivers.browser, input.account),
    })
    .action({
      name: 'deliver-gmail',
      summary:
        'Deliver a mail to the inbox of --account on the stand-in for Google, from --from with the subject --subject and the text --text. nixie reads it at its next look for new mail',
      effect: 'write',
      targets: ['local'],
      input: controlRoutes.deliverGmail.input,
      data: controlRoutes.deliverGmail.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.deliverGmail, input),
    })
    .command({
      path: ['gmail', 'sent'],
      summary: 'List each mail that nixie sent from an account of the stand-in for Google',
      effect: 'read',
      targets: ['local'],
      args: z.strictObject({}),
      data: controlRoutes.gmailSent.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.gmailSent, {}),
    })
    .command({
      path: ['calendar', 'written'],
      summary:
        'List each event that nixie wrote in a calendar of the stand-in for Google, with its guests and the mails that Google sent them',
      effect: 'read',
      targets: ['local'],
      args: z.strictObject({}),
      data: controlRoutes.calendarWritten.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.calendarWritten, {}),
    })
    .command({
      path: ['drive', 'files'],
      summary:
        'List each file that nixie made in a Drive of the stand-in for Google, with its text',
      effect: 'read',
      targets: ['local'],
      args: z.strictObject({}),
      data: controlRoutes.driveFiles.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.driveFiles, {}),
    })
    .action({
      name: 'speak',
      summary:
        'Say --text on the call that is open, as your voice does, and answer it with --reply. With --tool, JSON with a name and an input, the speech model first uses that tool. The stand-in for the speech service takes the key a-stand-in-speech-key. Only `local` has the stand-in',
      effect: 'write',
      input: controlRoutes.speak.input,
      data: controlRoutes.speak.output,
      run: (input, ctx) => postControl(ctx.drivers.http, controlRoutes.speak, input),
    })
    .action(speechServiceAction)
    .action(modelServiceAction)
    .command({
      path: ['speech', 'sessions'],
      summary:
        'List what the speech service was told in each session since `up`: the voice, the tools, the background, such as a brief, and what each tool returned',
      effect: 'read',
      args: z.strictObject({}),
      data: controlRoutes.speechSessions.output,
      run: (_args, ctx) => postControl(ctx.drivers.http, controlRoutes.speechSessions, {}),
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
      summary: 'Count the requests of the model that hold --text',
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
        const listed = await postControl(ctx.drivers.http, controlRoutes.actionProposals, {});

        return args.tool === undefined
          ? listed
          : { ...listed, proposals: listed.proposals.filter((call) => call.tool === args.tool) };
      },
    })
    .command(modelInputCommand)
    .command({
      path: ['prod', 'health'],
      summary: "Read whether prod's nixie reports itself ready, and each part that is down",
      effect: 'read',
      args: z.strictObject({}),
      data: prodHealthSchema,
      run: (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod health');

        return readProdHealth(env);
      },
    })
    .command({
      path: ['prod', 'conversation'],
      summary: "Read prod's newest messages with the read-only token, and count them",
      effect: 'read',
      args: z.strictObject({}),
      data: z.strictObject({ messageCount: z.int().nonnegative() }),
      run: async (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod conversation');

        return {
          messageCount: await readProdCount(env, ctx.endpoints, (client) =>
            client.readMessageCount(),
          ),
        };
      },
    })
    .command(buildProdMailCommand(env))
    .command({
      path: ['prod', 'tasks'],
      summary: "Read prod's open tasks with the read-only token, and count them",
      effect: 'read',
      args: z.strictObject({}),
      data: z.strictObject({ taskCount: z.int().nonnegative() }),
      run: async (_args, ctx) => {
        refuseOffProd(ctx.target, 'prod tasks');

        return {
          taskCount: await readProdCount(env, ctx.endpoints, (client) => client.readTaskCount()),
        };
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
      data: prodHealthSchema,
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
      data: z.strictObject({ commit: z.string(), model: z.string() }),
      timeoutMs: 15_000,
      run: (_input, ctx) => checkNixie(ctx.target, ctx.drivers.http),
    })
    .feature(...verifyFeatures)
    .build();
}
