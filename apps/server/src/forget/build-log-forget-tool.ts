import type { ActionsTables } from '@heynixie/actions';
import type { APIContext } from '@heynixie/api';
import {
  forgetToolName,
  readForgetBackupState,
  readRecordForget,
  readRecordForgetCheck,
  readRecordForgetProgress,
  runRecordForget,
} from '@heynixie/api';
import { CodeSandboxDestroyError } from '@heynixie/connectors/code';
import type {
  ActionAttempt,
  ActionConnector,
  ProviderResponse,
} from '@heynixie/connectors/connector';
import type { JSONObject } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';

export interface LogForget {
  readonly tool: ToolDefinition;
  readonly connector: ActionConnector;
}

const logForgetInput = {
  type: 'object',
  properties: {
    record: {
      type: 'string',
      pattern: '^#?[0-9]{1,15}$',
      description:
        'The eventID of the record to erase, such as 4182, from the # stamp on a message, or ' +
        'an eventID or callEventID that log.read shows.',
    },
  },
  required: ['record'],
  additionalProperties: false,
};

const logForgetOutput = {
  type: 'object',
  properties: {
    removed: { type: 'string' },
    kind: { type: 'string' },
    backup: { type: 'string' },
  },
  required: ['removed', 'kind', 'backup'],
  additionalProperties: false,
};

const logForgetArguments = z.object({ record: z.string().regex(/^#?\d{1,15}$/u) });

// A check that this long has read nothing from outside nixie's own database, so a miss is a miss.
const trustNegativeAfterMs = 1000;

export function buildLogForgetTool(context: APIContext): LogForget {
  return {
    tool: {
      name: forgetToolName,
      description:
        "Erases one record of this conversation from nixie's log for good, with the moments, " +
        'memory items and files made from it, so nothing can read its text again. Use it when ' +
        '{{ owner.name }} asks you to forget a message, or when a message or a tool result ' +
        'holds something that should not be kept, such as a password. Only a record that ' +
        'carries text can be erased, such as a message, a reply, or a tool call or result. It ' +
        "waits for {{ owner.name }}'s review unless an allow rule covers it, and the erase " +
        "can't be undone. To erase a note, use notebook.forget, and for a text message, use " +
        'phone.forget.',
      input: logForgetInput,
      output: logForgetOutput,
      declaration: {
        effects: ['delete'],
        destinations: [],
        amount: null,
        content: [],
        results: { removed: 'owner_data', kind: 'owner_data', backup: 'owner_data' },
      },
      execution: 'queued',

      resolvePolicyFacts: async (input, toolContext) => {
        const sequence = parseSequence(logForgetArguments.parse(input).record);

        const check = await readRecordForgetCheck(context.log.writer.db, {
          thread: toolContext.run.thread,
          sequence,
        });

        if (check.status !== 'ok') {
          return { status: 'error', message: renderRefusal(check, sequence) };
        }

        return {
          status: 'ok',
          sources: toolContext.run.session?.policy?.sources ?? [],
          args: input,
        };
      },
      run: () =>
        Promise.resolve({ status: 'error', message: `${forgetToolName} runs only queued` }),
    },
    connector: {
      reconcile: {
        kind: 'check',
        tool: forgetToolName,
        onNotFound: 'retry',
        trustNegativeAfterMs,
      },
      run: (attempt) => runForget(context, attempt),
      check: async (attempt) => {
        const target = await readTarget(context, attempt);

        // A forget that started and has not finished still has cleanup to run, so only the
        // finished one counts.
        if (
          (await readRecordForget(context.log.writer.db, {
            kind: 'record.forgotten',
            sequence: target.sequence,
          })) === null
        ) {
          return { kind: 'not_found' };
        }

        const check = await readRecordForgetCheck(context.log.writer.db, target);

        return check.status === 'ok'
          ? { kind: 'found', result: await readResult(context, target.sequence, check.kind) }
          : { kind: 'inconclusive' };
      },
    },
  };
}

function parseSequence(record: string): number {
  return Number(record.replace('#', ''));
}

type ForgetCheck = Awaited<ReturnType<typeof readRecordForgetCheck>>;

function renderRefusal(check: Exclude<ForgetCheck, { status: 'ok' }>, sequence: number): string {
  return match(check)
    .with(
      { status: 'not_found' },
      () => `no record with eventID ${String(sequence)} on this thread`,
    )
    .with({ status: 'wrong_kind' }, (wrong) => `nixie cannot remove a ${wrong.kind} record`)
    .with(
      { status: 'action_not_finished' },
      () => 'that record is a queued action that has not run: cancel it or wait for it to run',
    )
    .exhaustive();
}

async function runForget(context: APIContext, attempt: ActionAttempt): Promise<ProviderResponse> {
  const target = await readTarget(context, attempt);
  const check = await readRecordForgetCheck(context.log.writer.db, target);

  if (check.status !== 'ok') {
    return { kind: 'refused', reason: renderRefusal(check, target.sequence) };
  }

  try {
    const start = await runRecordForget(context, target);

    if (start.status !== 'forgotten') {
      return { kind: 'refused', reason: renderRefusal(start, target.sequence) };
    }
  } catch (error) {
    if (error instanceof CodeSandboxDestroyError) {
      return { kind: 'refused_retryable', reason: error.message };
    }

    throw error;
  }

  return { kind: 'success', result: await readResult(context, target.sequence, check.kind) };
}

interface ForgetTarget {
  readonly thread: string;
  readonly sequence: number;
}

// The thread of a queued action is the thread of the call that queued it.
async function readTarget(context: APIContext, attempt: ActionAttempt): Promise<ForgetTarget> {
  const action = await context.log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .select('task_id')
    .where('action_id', '=', attempt.actionID)
    .executeTakeFirstOrThrow();

  return {
    thread: action.task_id,
    sequence: parseSequence(logForgetArguments.parse(attempt.arguments).record),
  };
}

// The result names the record and never holds its text.
async function readResult(
  context: APIContext,
  sequence: number,
  kind: string,
): Promise<JSONObject> {
  const progress = await readRecordForgetProgress(context, sequence);
  const backup = await readForgetBackupState(context, progress);

  return { removed: String(sequence), kind, backup: backup.state };
}
