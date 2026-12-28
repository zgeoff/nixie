import type { StandInGemini } from '@heynixie/listener-gemini/test-utils';
import type { StandInGrok, StandInReply } from '@heynixie/speech-xai/test-utils';
import type { StandInTwilio } from '@heynixie/texts-twilio/test-utils';
import type { AppClient } from './app-client.ts';
import { buildGoogleHandlers } from './build-google-handlers.ts';
import { buildScriptedReplies } from './build-scripted-replies.ts';
import { collectListedTasks } from './collect-listed-tasks.ts';
import { CODING_SERVICE_ORIGIN } from './constants.ts';
import type { BackupJob } from './create-backup-job.ts';
import type { Log } from './create-log.ts';
import type { NixieRunner } from './create-nixie-runner.ts';
import { hasText } from './has-text.ts';
import { pickTaskMove } from './pick-task-move.ts';
import { readLastModelInput, readLastSystemPrompt } from './read-last-model-input.ts';
import { runDatabaseClient } from './run-database-client.ts';
import type { ControlHandlers } from './serve-control.ts';
import type { CodingAPI } from './start-coding-api.ts';
import type { GoogleAPI } from './start-google-api.ts';
import type { MailAPI } from './start-mail-api.ts';
import type { ModelAPI } from './start-model-api.ts';
import type { SignInAPI } from './start-sign-in-api.ts';
import type { ToolServer } from './start-tool-server.ts';
import type { ModelKind } from './types.ts';
import type { SeenRecords } from './write-record-lines.ts';

// The program's own signed-in client of one store, and what it has seen there.
export interface AppSession {
  readonly app: AppClient;
  readonly seen: SeenRecords;
}

export interface ControlParts {
  readonly nixie: NixieRunner;
  readonly model: ModelAPI;
  readonly toolServer: ToolServer;

  // The stand-in for the provider of texts, or null where the real one answers.
  readonly texts: StandInTwilio | null;

  // The stand-in for the provider that a code signs in to, or null where the real one answers.
  readonly signIn: SignInAPI | null;

  // The stand-in for the service that listens to recordings, or null where the real one answers.
  readonly listener: StandInGemini | null;

  // The stand-in for the coding service that the user connects.
  readonly coding: CodingAPI;

  // The stand-in for the mail service, or null where the real one answers.
  readonly mail: MailAPI | null;

  // The stand-in for Google, or null where nixie reaches the real one.
  readonly google: GoogleAPI | null;

  // The stand-in for the service that speaks on a call, or null where the real one answers.
  readonly speech: StandInGrok | null;
  readonly log: Log;
  readonly commit: string | null;
  readonly isNixieRunning: () => boolean;
  readonly readSession: () => AppSession;

  // stops nixie, and starts it on the same store once its clock has moved
  readonly runOff: (skipMs: number) => Promise<void>;
  readonly runReset: (model: ModelKind | undefined) => Promise<ModelKind>;

  // null where nixie makes no backup
  readonly backupJob: BackupJob | null;
  readonly runRestore: (
    job: BackupJob,
    snapshotID: string,
    setsStoreAside: boolean,
  ) => Promise<void>;
}

const NO_STAND_IN_SPEECH = 'this target speaks through the real service';

// What each control route does. The verify CLI and this program share the routes, so one command
// works on every target that runs this.
export function buildControlHandlers(parts: ControlParts): ControlHandlers {
  const nixie = parts.nixie;
  const model = parts.model;
  const readNowMs = () => Date.now() + nixie.readSkippedMs();

  return {
    health: () => ({
      isNixieRunning: parts.isNixieRunning(),
      commit: parts.commit,
      model: nixie.readModel(),
    }),
    resetData: async (reset) => ({ model: await parts.runReset(reset.model) }),
    logs: parts.log.readAfter,
    query: (query) => runDatabaseClient(nixie.dataPath, query.script),
    addReply: (reply) => {
      if (nixie.readModel() === 'real') {
        throw new Error(
          'the real model answers nixie, so no scripted reply would be used: run `action reset-data --model scripted` first',
        );
      }

      const replies = buildScriptedReplies(reply, { nowMs: readNowMs });

      model.addReplies(...replies);

      return { replies: replies.length };
    },
    sendUpload: async (upload) => {
      const file = new File([Uint8Array.fromBase64(upload.bytes)], upload.name, {
        type: upload.mediaType,
      });

      return { file: await parts.readSession().app.sendUpload(file, upload.text) };
    },
    postMessage: async (message) => ({
      messageID: await parts.readSession().app.writeMessage(message.text),
    }),
    advanceClock: async (advance) => {
      const skipMs = advance.minutes * 60_000;

      if (advance.off === true) {
        await parts.runOff(skipMs);
      } else {
        nixie.advanceClock(skipMs);
      }

      return { minutes: advance.minutes };
    },
    advanceToTask: async (task) => {
      const session = parts.readSession();

      const tasks = await session.app.readTasks();

      const move = pickTaskMove(tasks, task.name, readNowMs(), session.seen.events);

      if (move === null) {
        return { dueAt: null };
      }

      nixie.advanceClock(move.skipMs);

      return { dueAt: new Date(move.dueAtMs).toISOString() };
    },
    updateSandboxHost: async (host) => {
      await nixie.updateSandboxHost(host.state);

      // nixie asks the host about once a minute, so this makes it ask now
      nixie.advanceClock(60_000);

      return host;
    },
    toolServer: (asked) => {
      const server = parts.toolServer;

      if (asked.state !== undefined) {
        server.update(asked.state);
      }

      return { url: server.url, state: server.readState() };
    },
    deliverText: (text) => {
      requireTexts(parts).deliver(text);

      return text;
    },
    textProvider: () => {
      const texts = requireTexts(parts);

      return {
        number: texts.number,
        ...texts.account,
        sent: texts.messages
          .filter((message) => message.direction === 'outbound-api')
          .map((message) => ({ to: message.to, body: message.body })),
      };
    },
    updateDisk: async (disk) => {
      await nixie.updateDisk(disk.state);

      // nixie checks its disk twice a minute, so this makes it check now
      nixie.advanceClock(60_000);

      return disk;
    },
    shipBackup: async (ship) => {
      const shipped = await requireBackupJob(parts).ship(ship.storage ?? 'works');

      // nixie looks for the job's answer once a minute, so this makes it look now
      nixie.advanceClock(60_000);

      return { published: [...shipped.published], failed: [...shipped.failed] };
    },
    backups: async () => ({ backups: await requireBackupJob(parts).list() }),
    restoreBackup: async (restore) => {
      const job = requireBackupJob(parts);

      await parts.runRestore(job, restore.snapshot, restore.setStoreAside ?? false);

      return { restored: restore.snapshot };
    },
    updatePlanSignIn: (signIn) => {
      if (parts.signIn === null) {
        throw new Error('this target signs in at the real provider');
      }

      parts.signIn.update(signIn.state);

      return signIn;
    },
    answerRecording: (answer) => {
      requireListener(parts.listener).answerWith(answer.text);

      return answer;
    },
    listenerReceived: () => ({
      questions: requireListener(parts.listener).questions.map((question) => ({
        model: question.model,
        prompt: question.prompt,
        from: question.part.from,
        to: question.part.to,
        bytes: question.bytes.length,
      })),
    }),
    updateCodingService: (change) => {
      parts.coding.update(change);

      return { url: CODING_SERVICE_ORIGIN };
    },
    updateCodingSession: (change) => {
      parts.coding.updateSession(change);

      return { sessions: [...parts.coding.list()] };
    },
    codingSessions: () => ({ sessions: [...parts.coding.list()] }),
    deliverMail: (mail) => ({ messageID: requireMailAPI(parts).deliver(mail) }),
    answerSends: (answer) => {
      requireMailAPI(parts).update(answer.as);

      return answer;
    },
    mailService: () => requireMailAPI(parts).read(),
    speak: (spoken) => {
      const speech = parts.speech;

      if (speech === null) {
        throw new Error(NO_STAND_IN_SPEECH);
      }

      const tools: readonly StandInReply[] =
        spoken.tool === undefined ? [] : [{ use: [spoken.tool] }];

      const reply = spoken.reply === undefined ? [] : [{ say: spoken.reply }];

      speech.script(...tools, ...reply);
      speech.hear(spoken.text);

      return { text: spoken.text };
    },
    updateSpeechService: (service) => {
      if (parts.speech === null) {
        throw new Error(NO_STAND_IN_SPEECH);
      }

      parts.speech.setDown(service.state === 'off');

      return service;
    },
    updateModelService: (service) => {
      model.setDown(service.state === 'off');

      return service;
    },
    speechSessions: () => ({
      sessions: (parts.speech?.sessions ?? []).map((session) => ({
        voice: session.voice,
        tools: [...session.tools],
        told: [...session.told],
        results: [...session.results],
      })),
    }),
    modelReceived: async (received) => ({
      requests: await countModelRequests(model, received.text),
    }),
    modelInput: () => ({
      text: readLastModelInput(model.requests),
      system: readLastSystemPrompt(model.requests),
    }),
    tasks: async () => {
      const session = parts.readSession();

      const tasks = await session.app.readTasks();

      return { tasks: collectListedTasks(tasks, session.seen.events) };
    },
    actionProposals: async () => {
      const held = await parts.readSession().app.readHeldActions();

      return {
        proposals: held.map((action) => ({ proposalID: action.shortID, tool: action.operation })),
      };
    },
    devices: async () => {
      const names = await parts.readSession().app.readDeviceNames();

      return { devices: names.map((name) => ({ name })) };
    },
    ...buildGoogleHandlers(parts.google),
  };
}

function requireTexts(parts: Pick<ControlParts, 'texts'>): StandInTwilio {
  if (parts.texts === null) {
    throw new Error('this target reaches the real provider of texts');
  }

  return parts.texts;
}

function requireBackupJob(parts: Pick<ControlParts, 'backupJob'>): BackupJob {
  if (parts.backupJob === null) {
    throw new Error('this nixie makes no backup: start `local` with NIXIE_VERIFY_BACKUPS=1');
  }

  return parts.backupJob;
}

function requireListener(listener: StandInGemini | null): StandInGemini {
  if (listener === null) {
    throw new Error('on this target the real service listens to recordings');
  }

  return listener;
}

function requireMailAPI(parts: Pick<ControlParts, 'mail'>): MailAPI {
  if (parts.mail === null) {
    throw new Error('this target reaches the real mail service');
  }

  return parts.mail;
}

// how long a check waits for the model to receive text
const modelWaitMs = 10_000;

// A request that the model has not received yet counts too once it arrives, so the wait is for the
// turn that a record wakes.
async function countModelRequests(model: ModelAPI, text: string): Promise<number> {
  const deadlineMs = Date.now() + modelWaitMs;

  for (;;) {
    const count = model.requests.filter((body) => hasText(body, text)).length;

    if (count > 0 || Date.now() >= deadlineMs) {
      return count;
    }

    await Bun.sleep(100);
  }
}
