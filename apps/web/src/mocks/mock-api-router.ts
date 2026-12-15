// oxlint-disable new-cap -- oRPC names a procedure's typed errors by their upper-case codes
import { renderSessionCookie } from '@heynixie/contract';
import { match } from 'ts-pattern';
import { isForgettableKind } from './is-forgettable-kind';
import { mockAdminProcedures } from './mock-admin-procedures';
import { mockApprovalProcedures } from './mock-approval-procedures';
import { mockCallsProcedures } from './mock-calls-procedures';
import { mockClientLockProcedures } from './mock-client-lock-procedures';
import { mockComputerProcedures } from './mock-computer-procedures';
import { mockConnectionProcedures } from './mock-connection-procedures';
import { mockDefinitionProcedures } from './mock-definition-procedures';
import { mockDeviceProcedures } from './mock-device-procedures';
import { mockErasureProcedures } from './mock-erasure-procedures';
import { mockFileProcedures } from './mock-file-procedures';
import { mockImageProcedures } from './mock-image-procedures';
import { mockImplementer } from './mock-implementer';
import { mockLiveProcedures } from './mock-live-procedures';
import { mockMandateProcedures } from './mock-mandate-procedures';
import { mockMcpProcedures } from './mock-mcp-procedures';
import { mockMemoryRouter } from './mock-memory-router';
import { mockNotebookProcedures } from './mock-notebook-procedures';
import { mockPasskeyProcedures } from './mock-passkey-procedures';
import { mockPlaceProcedures } from './mock-place-procedures';
import { mockPushProcedures } from './mock-push-procedures';
import { mockReadPayloadProcedure } from './mock-read-payload-procedure';
import { mockReminderProcedures } from './mock-reminder-procedures';
import { mockRuleProcedures } from './mock-rule-procedures';
import { mockSpendProcedures } from './mock-spend-procedures';
import { mockVaultProcedures } from './mock-vault-procedures';
import { mockWalletProcedures } from './mock-wallet-procedures';
import { readMockBackupNotice } from './read-mock-backup-notice';
import { readMockDefinitions } from './read-mock-definitions';
import { readMockEndedRuns } from './read-mock-ended-runs';
import { readMockFeatures } from './read-mock-features';
import { readMockPause } from './read-mock-pause';
import { readMockRecordForgetPreview } from './read-mock-record-forget-preview';
import { readMockRecovery } from './read-mock-recovery';
import { readMockTaskActions } from './read-mock-task-actions';
import { readMockTaskList } from './read-mock-task-list';
import { readMockTriggerReport } from './read-mock-trigger-report';
import { requireMockSession } from './require-mock-session';
import { store } from './store';
import { surroundingsRows } from './surroundings-rows';
import { toClippedLogRecord } from './to-clipped-log-record';
import { toLogRecord } from './to-log-record';
import { writeMockForget } from './write-mock-forget';
import { writeMockNixieControl } from './write-mock-nixie-control';
import { writeMockRetry } from './write-mock-retry';
import type { MockTaskControl } from './write-mock-task-control';
import { writeMockTaskControl } from './write-mock-task-control';
import { writeMockTaskMark } from './write-mock-task-mark';

const os = mockImplementer;

export const mockAPIRouter = os.router({
  admin: mockAdminProcedures,
  approvals: mockApprovalProcedures,
  backups: {
    readNotice: os.backups.readNotice.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readMockBackupNotice();
    }),
  },
  calls: mockCallsProcedures,
  computer: mockComputerProcedures,
  connections: mockConnectionProcedures,
  vault: mockVaultProcedures,
  wallet: mockWalletProcedures,
  mcp: mockMcpProcedures,
  devices: mockDeviceProcedures,
  erasure: mockErasureProcedures,
  notebook: mockNotebookProcedures,
  files: mockFileProcedures,
  images: mockImageProcedures,
  reminders: mockReminderProcedures,
  surroundings: {
    read: os.surroundings.read.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return {
        agentName: 'Aster',
        ...(surroundingsRows.all().at(-1) ?? { hasCompany: false, version: 0 }),
      };
    }),
    set: os.surroundings.set.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const current = surroundingsRows.all().at(-1) ?? { hasCompany: false, version: 0 };

      if (
        options.input.version !== current.version ||
        options.input.hasCompany === current.hasCompany
      ) {
        return current;
      }

      const next = { hasCompany: options.input.hasCompany, version: current.version + 1 };

      await surroundingsRows.create(next);

      return next;
    }),
  },
  conversation: {
    read: os.conversation.read.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const limit = options.input.limit ?? 50;
      const before = options.input.beforeSequence ?? Number.POSITIVE_INFINITY;

      const page = store.records.findMany(
        (query) =>
          query.where(
            (record) => record.thread === options.input.thread && record.sequence < before,
          ),
        { orderBy: { sequence: 'asc' } },
      );

      const lastStepEnd = page.findLast((record) =>
        /^task\.(?:step_committed|step_errored|revived)$/u.test(record.kind),
      );

      return {
        hasEarlier: page.length > limit,
        readAtSequence: Math.max(0, ...store.records.all().map((record) => record.sequence)),
        records: page
          .slice(-limit)
          .map((record) => toClippedLogRecord(record, options.input.clipPayloads)),
        lastStepEnd: lastStepEnd === undefined ? null : toLogRecord(lastStepEnd),
      };
    }),

    send: os.conversation.send.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const input = options.input;

      const earlier = store.records.findFirst((query) =>
        query.where((record) => record.message?.clientMessageId === input.clientMessageId),
      );

      if (earlier === undefined) {
        const images = await Promise.all(
          (input.images ?? []).map((image) => readStoredImage(image)),
        );

        const record = await store.records.create({
          kind: 'owner_message',
          message: {
            clientMessageId: input.clientMessageId,
            spans: input.spans,
            text: input.text,
            ...(images.length === 0 ? {} : { images }),
            ...(input.audio === undefined || input.audio.length === 0
              ? {}
              : {
                  audio: input.audio.map((file) => ({
                    mediaType: 'audio/mpeg' as const,
                    bytes: file.size,
                    durationSeconds: 0,
                    name: file.name,
                  })),
                }),
          },
          thread: input.thread,
        });

        return { duplicate: false, sequence: record.sequence };
      }

      if (earlier.message?.text !== input.text || earlier.thread !== input.thread) {
        throw options.errors.CLIENT_ACTION_ID_REUSED();
      }

      return { duplicate: true, sequence: earlier.sequence };
    }),

    readImage: os.conversation.readImage.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const record = store.records.findFirst((query) =>
        query.where(
          (stored) =>
            stored.sequence === options.input.sequence && stored.thread === options.input.thread,
        ),
      );

      const image = record?.message?.images?.[options.input.position];

      if (image === undefined) {
        throw options.errors.IMAGE_NOT_FOUND();
      }

      return new File([Uint8Array.fromBase64(image.data)], `image-${options.input.position + 1}`, {
        type: image.mediaType,
      });
    }),

    previewForget: os.conversation.previewForget.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const target = store.records.findFirst((query) =>
        query.where(
          (record) =>
            record.sequence === options.input.sequence &&
            record.thread === options.input.thread &&
            isForgettableKind(record.kind),
        ),
      );

      if (target === undefined) {
        throw options.errors.RECORD_NOT_FOUND();
      }

      return readMockRecordForgetPreview(options.input.thread, options.input.sequence);
    }),

    forget: os.conversation.forget.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const result = await writeMockForget(options.input);

      if (result.status !== 'forgotten') {
        throw {
          not_found: options.errors.RECORD_NOT_FOUND,
          reused: options.errors.CLIENT_ACTION_ID_REUSED,
        }[result.status]();
      }

      return { forgottenAt: result.forgottenAt, backup: { state: 'off' } };
    }),

    retry: os.conversation.retry.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const result = await writeMockRetry(options.input);

      if (result.status !== 'retried') {
        throw options.errors.NOTHING_TO_RETRY();
      }

      return { retriedAt: result.retriedAt };
    }),
  },
  live: mockLiveProcedures,
  memory: mockMemoryRouter,
  nixie: {
    read: os.nixie.read.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { paused: readMockPause(), features: readMockFeatures() };
    }),
    pause: os.nixie.pause.handler((options) => runMockNixieControl('pause', options)),
    resume: os.nixie.resume.handler((options) => runMockNixieControl('resume', options)),
  },
  recovery: {
    read: os.recovery.read.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return { recovery: readMockRecovery() };
    }),
  },
  passkeys: mockPasskeyProcedures,
  push: mockPushProcedures,
  places: mockPlaceProcedures,
  spend: mockSpendProcedures,
  records: { readPayload: mockReadPayloadProcedure },
  rules: { ...mockRuleProcedures, ...mockMandateProcedures },
  sessions: {
    ...mockClientLockProcedures,
    enrol: os.sessions.enrol.handler(async (options) => {
      const input = options.input;
      const code = findUsableCode(input.code, input.clientActionID);

      if (code === undefined) {
        throw options.errors.ENROLMENT_CODE_INVALID();
      }

      const session = await claimEnrolmentCode({ ...input, sessionID: code.sessionID });

      if (input.tokenDelivery === 'bearer') {
        return { sessionID: session.sessionID, token: session.token };
      }

      options.context.resHeaders?.append('set-cookie', renderSessionCookie(session.token));

      return { sessionID: session.sessionID };
    }),

    issueCode: os.sessions.issueCode.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const code = await store.enrolmentCodes.create({});

      return { code: code.code, expiresAt: code.expiresAt };
    }),

    shown: os.sessions.shown.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return {};
    }),

    signOut: os.sessions.signOut.handler(async (options) => {
      const session = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const signedOutAt = new Date();

      await store.sessions.update(session, {
        data(draft) {
          draft.revokedAt = signedOutAt;
        },
      });

      return { signedOutAt };
    }),

    list: os.sessions.list.handler((options) => {
      const current = requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);
      const live = store.sessions.findMany((query) => query.where({ revokedAt: null }));

      return {
        sessions: live.map((session) => ({
          createdAt: session.createdAt,
          current: session.sessionID === current.sessionID,
          deviceName: session.deviceName,
          lastUsedAt: session.lastUsedAt,
          sessionID: session.sessionID,
        })),
      };
    }),

    revoke: os.sessions.revoke.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const session = store.sessions.findFirst((query) =>
        query.where({ sessionID: options.input.sessionID }),
      );

      if (session === undefined) {
        throw options.errors.SESSION_NOT_FOUND();
      }

      const revokedAt = session.revokedAt ?? new Date();

      await store.sessions.update(session, {
        data(draft) {
          draft.revokedAt = revokedAt;
        },
      });

      return { revokedAt };
    }),
  },
  triggers: {
    report: os.triggers.report.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readMockTriggerReport(options.input);
    }),
  },
  definitions: {
    ...mockDefinitionProcedures,
    listTasks: os.definitions.listTasks.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readMockDefinitions();
    }),
  },
  tasks: {
    listEnded: os.tasks.listEnded.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readMockEndedRuns(options.input);
    }),
    list: os.tasks.list.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      return readMockTaskList(options.input);
    }),
    read: os.tasks.read.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const task = readMockTaskList().tasks.find(
        (listed) => listed.taskID === options.input.taskID,
      );

      if (task === undefined) {
        throw options.errors.TASK_NOT_FOUND();
      }

      return task;
    }),
    readActions: os.tasks.readActions.handler((options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const actions = readMockTaskActions(options.input.taskID);

      if (actions === null) {
        throw options.errors.TASK_NOT_FOUND();
      }

      return actions;
    }),
    pause: os.tasks.pause.handler((options) => runMockControl('pause', options)),
    resume: os.tasks.resume.handler((options) => runMockControl('resume', options)),
    stop: os.tasks.stop.handler((options) => runMockControl('stop', options)),
    restart: os.tasks.restart.handler((options) => runMockControl('restart', options)),
    interrupt: os.tasks.interrupt.handler((options) => runMockControl('interrupt', options)),
    setDisposable: os.tasks.setDisposable.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const result = await writeMockTaskMark(options.input);

      return match(result)
        .with({ status: 'marked' }, (marked) => ({
          changedAt: marked.changedAt,
          disposable: marked.disposable,
          taskID: marked.taskID,
        }))
        .with({ status: 'task_not_found' }, () => {
          throw options.errors.TASK_NOT_FOUND();
        })
        .with({ status: 'no_mark' }, () => {
          throw options.errors.TASK_HAS_NO_MARK();
        })
        .with({ status: 'state_refused' }, (refused) => {
          throw options.errors.TASK_STATE_REFUSED({ data: { state: refused.state } });
        })
        .with({ status: 'reused' }, () => {
          throw options.errors.CLIENT_ACTION_ID_REUSED();
        })
        .exhaustive();
    }),
    close: os.tasks.close.handler(async (options) => {
      requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

      const result = await writeMockTaskControl('close', options.input);

      if (result.status === 'conversation_never_closes') {
        throw options.errors.CONVERSATION_NEVER_CLOSES();
      }

      if (result.status === 'definition_task_never_closes') {
        throw options.errors.DEFINITION_TASK_NEVER_CLOSES();
      }

      return toMockControlled(result, options.errors);
    }),
  },
});

async function readStoredImage(image: Blob) {
  const mediaType = mediaTypes.find((known) => known === image.type) ?? 'image/png';

  const bytes = await image.bytes();

  return { data: bytes.toBase64(), mediaType };
}

type MockNixieControlOptions = Parameters<Parameters<typeof os.nixie.pause.handler>[0]>[0];

async function runMockNixieControl(control: 'pause' | 'resume', options: MockNixieControlOptions) {
  requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

  const result = await writeMockNixieControl(control, options.input);

  if (result.status === 'reused') {
    throw options.errors.CLIENT_ACTION_ID_REUSED();
  }

  return { paused: result.paused };
}

function findUsableCode(code: string, clientActionID: string) {
  return store.enrolmentCodes.findFirst((query) =>
    query.where(
      (stored) =>
        stored.code === code &&
        stored.expiresAt.getTime() > Date.now() &&
        (stored.clientActionID === null || stored.clientActionID === clientActionID),
    ),
  );
}

interface EnrolInput {
  readonly clientActionID: string;
  readonly code: string;
  readonly deviceName: string;

  readonly sessionID: string | null;
}

type StoredSession = NonNullable<ReturnType<typeof store.sessions.findFirst>>;

async function claimEnrolmentCode(input: EnrolInput): Promise<StoredSession> {
  const earlier = store.sessions.findFirst((query) =>
    query.where({ sessionID: input.sessionID ?? '' }),
  );

  const enrolled =
    earlier === undefined
      ? store.sessions.create({ deviceName: input.deviceName })
      : Promise.resolve(earlier);

  const session = await enrolled;

  await store.enrolmentCodes.update((query) => query.where({ code: input.code }), {
    data(draft) {
      draft.clientActionID = input.clientActionID;
      draft.sessionID = session.sessionID;
    },
  });

  return session;
}

type MockControlOptions = Parameters<Parameters<typeof os.tasks.pause.handler>[0]>[0];

async function runMockControl(control: MockTaskControl, options: MockControlOptions) {
  requireMockSession(options.context.sessionToken, options.errors.UNAUTHORIZED);

  const result = await writeMockTaskControl(control, options.input);

  return toMockControlled(result, options.errors);
}

type MockControlResult = Awaited<ReturnType<typeof writeMockTaskControl>>;

function toMockControlled(result: MockControlResult, errors: MockControlOptions['errors']) {
  return match(result)
    .with({ status: 'controlled' }, (controlled) => ({
      controlledAt: controlled.controlledAt,
      isPauseRequested: controlled.isPauseRequested,
      state: controlled.state,
      taskID: controlled.taskID,
    }))
    .with({ status: 'task_not_found' }, () => {
      throw errors.TASK_NOT_FOUND();
    })
    .with({ status: 'state_refused' }, (refused) => {
      throw errors.TASK_STATE_REFUSED({
        data: { isPauseRequested: refused.isPauseRequested, state: refused.state },
      });
    })
    .with({ status: 'reused' }, () => {
      throw errors.CLIENT_ACTION_ID_REUSED();
    })
    .with({ status: 'runner_lacks_control' }, () => {
      throw errors.RUNNER_LACKS_CONTROL();
    })
    .with(
      { status: 'conversation_never_closes' },
      { status: 'definition_task_never_closes' },
      () => {
        throw new Error('only a close refuses the conversation or a definition task');
      },
    )
    .exhaustive();
}

const mediaTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
