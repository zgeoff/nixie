import invariant from 'tiny-invariant';
import { z } from 'zod';
import type {
  ReadTransaction,
  Store,
  SubjectRef,
  WriteTransaction,
} from '../../core-tier/types.ts';
import type { Actions, KernelContext, KernelParts, KernelWriteTx } from '../../kernel-parts.ts';
import type { ActionID, ActionResult, Actor, Description, Question } from '../../types.ts';
import { QUESTION_SCHEMAS } from '../question-schemas.ts';
import { HARNESS_OWNER } from './harness-owner.ts';
import { seedActionChange, seedActionRemoval, seedActionRow } from './seed-action-row.ts';

interface FakeOperation {
  readonly describe: (input: unknown) => Description;
  readonly input: z.ZodType;
}

interface ActionDraft {
  readonly operation: string;
  readonly actor: Actor;
  readonly cause: readonly SubjectRef[];
  readonly input: unknown;
}

export interface FakeActions {
  readonly define: (operation: string, spec: FakeOperation) => void;
  readonly insert: (ktx: KernelWriteTx, draft: ActionDraft) => Promise<ActionID>;
  readonly eraseInput: (actionID: ActionID) => Promise<void>;
  readonly forget: (actionID: ActionID) => Promise<void>;
  readonly readRuns: (actionID: ActionID) => Promise<number>;
  readonly readHeldInput: (actionID: ActionID) => Promise<unknown>;
  readonly readResult: (actionID: ActionID) => Promise<ActionResult>;
  readonly setResult: (actionID: ActionID, result: ActionResult) => Promise<void>;
  readonly draw: (operation: string, input: unknown) => Question['description'];
  readonly setPrepare: (prepare: ((actionID: ActionID) => Promise<void>) | null) => void;
  readonly bind: (context: KernelContext, parts: KernelParts) => Actions;
}

const actorSchema = z.object({ id: z.string(), label: z.string() });
const subjectType = z.templateLiteral([z.string(), '.', z.string()]);
const causeSchema = z.array(z.object({ type: subjectType, id: z.string() }));

// The action area as its seam promises it, kept in harness tables in the kernel's store so a
// rolled-back transaction rolls the action back too. resume prepares outside any transaction, then
// claims first in its commit, and a prepare that throws leaves the question open.
export function createFakeActions(store: Store): FakeActions {
  const operations = new Map<string, FakeOperation>();

  let prepare: ((actionID: ActionID) => Promise<void>) | null = null;
  let count = 0;

  const readOperation = (name: string): FakeOperation => {
    const operation = operations.get(name);

    invariant(operation !== undefined, `the operation ${name} is defined`);

    return operation;
  };

  return {
    define: (operation, spec) => {
      operations.set(operation, spec);
    },
    insert: async (ktx, draft) => {
      count += 1;

      const actionID = QUESTION_SCHEMAS.actionID.parse(`action-${ktx.newID()}`);

      await seedActionRow(ktx.tx, {
        action_id: actionID,
        short_id: `a${count}`,
        operation: draft.operation,
        actor_json: JSON.stringify(draft.actor),
        cause_json: JSON.stringify(draft.cause),
        asked_at_ms: ktx.nowMs,
        input_json: JSON.stringify(draft.input),
        result_json: JSON.stringify({ kind: 'failed', actionID, reason: 'not asked yet' }),
        runs: 0,
      });

      return actionID;
    },
    eraseInput: async (actionID) => {
      await store.withWriteTransaction((tx) =>
        seedActionChange(tx, actionID, { input_json: null }),
      );
    },
    forget: async (actionID) => {
      await store.withWriteTransaction((tx) => seedActionRemoval(tx, actionID));
    },
    readHeldInput: (actionID) =>
      store.withReadTransaction(async (tx) => {
        const row = await readActionRow(tx, actionID);

        const input: unknown =
          row?.input_json === null || row === undefined ? null : JSON.parse(row.input_json);

        return input;
      }),
    readRuns: (actionID) =>
      store.withReadTransaction(async (tx) => {
        const row = await readActionRow(tx, actionID);

        return row?.runs ?? 0;
      }),
    readResult: (actionID) => store.withReadTransaction((tx) => readActionResult(tx, actionID)),
    setResult: (actionID, result) =>
      store.withWriteTransaction((tx) => settleAction(tx, actionID, result)),
    draw: (operation, input) => {
      const value = readOperation(operation).describe(input);

      return { kind: 'drawn', value, version: JSON.stringify(value) };
    },
    setPrepare: (next) => {
      prepare = next;
    },
    bind: (context, parts) => ({
      readEdits: () => Promise.resolve([]),
      readRaised: () => Promise.resolve(null),
      resume: async (request) => {
        try {
          await prepare?.(request.actionID);
        } catch (error) {
          return {
            kind: 'not-run',
            result: {
              kind: 'failed',
              actionID: request.actionID,
              reason: error instanceof Error ? error.message : 'prepare failed',
            },
          };
        }

        return context.write(async (ktx) => {
          const claim = await parts().questions.claim(ktx, {
            questionID: request.answer.questionID,
            answerer: request.answerer,
            answer: request.answer,
            input: request.input,
          });

          if (claim.kind === 'stale') {
            return { kind: 'closed', result: { kind: 'stale', current: claim.current } } as const;
          }

          if (claim.kind === 'closed') {
            return {
              kind: 'closed',
              result: {
                kind: 'closed',
                state: claim.state,
                result: await readActionResult(ktx.tx, request.actionID),
              },
            } as const;
          }

          const row = await readActionRow(ktx.tx, request.actionID);

          const runs = (row?.runs ?? 0) + 1;

          const result: ActionResult = {
            kind: 'done',
            actionID: request.actionID,
            value: { ran: request.input, by: request.answerer.actor.id },
          };

          await seedActionChange(ktx.tx, request.actionID, { runs });
          await settleAction(ktx.tx, request.actionID, result);
          await parts().notices.notifyLate(ktx, request.actionID);

          return result;
        });
      },
      checkEdited: () => Promise.resolve(null),
      redraw: async (ktx, actionID, input) => {
        const row = await readActionRow(ktx.tx, actionID);

        invariant(row !== undefined, `the action ${actionID} exists`);

        const value = readOperation(row.operation).describe(input);

        return { kind: 'drawn', value, version: JSON.stringify(value) };
      },
      readInput: async (ktx, actionID) => {
        const row = await readActionRow(ktx.tx, actionID);

        if (row?.input_json === null || row === undefined) {
          return { kind: 'erased' };
        }

        const schema = readOperation(row.operation).input;

        return {
          kind: 'present',
          input: JSON.parse(row.input_json),
          parse: (value) => {
            const parsed = schema.safeParse(value);

            return parsed.success
              ? { ok: true, value: parsed.data }
              : {
                  ok: false,
                  issues: parsed.error.issues.map((issue) => ({
                    path: issue.path.filter((part) => typeof part !== 'symbol'),
                    message: issue.message,
                  })),
                };
          },
        };
      },
      readResult: (ktx, actionID) => readActionResult(ktx.tx, actionID),
      checkPolicy: () => {
        throw new Error('the questions tests run no policy check');
      },
      readAction: async (ktx, actionID) => {
        const row = await readActionRow(ktx.tx, actionID);

        if (row === undefined) {
          return null;
        }

        return {
          id: actionID,
          shortID: row.short_id,
          operation: row.operation,
          once: null,
          actor: actorSchema.parse(JSON.parse(row.actor_json)),
          cause: causeSchema.parse(JSON.parse(row.cause_json)),
          onlyUses: [],
          askedAtMs: row.asked_at_ms,
          startedSeq: 0,
          input:
            row.input_json === null
              ? { kind: 'erased' }
              : { kind: 'present', value: JSON.parse(row.input_json) },
          state: 'asked',
          value: null,
        };
      },
      featureWriteTx: () => {
        throw new Error('the questions tests record no sends');
      },
      featureReadTx: () => {
        throw new Error('the questions tests run no send attempts');
      },
      settle: (ktx, actionID, result) => settleAction(ktx.tx, actionID, result),
      forget: () => {
        throw new Error('the questions tests forget nothing');
      },
    }),
  };
}

function readActionRow(tx: ReadTransaction, actionID: string) {
  return HARNESS_OWNER.toTables(tx)
    .selectFrom('test_actions')
    .selectAll()
    .where('action_id', '=', actionID)
    .executeTakeFirst();
}

async function readActionResult(tx: ReadTransaction, actionID: ActionID): Promise<ActionResult> {
  const row = await readActionRow(tx, actionID);

  const result: unknown = row === undefined ? null : JSON.parse(row.result_json);

  invariant(isActionResult(result), `the action ${actionID} has a result`);

  return result;
}

function isActionResult(value: unknown): value is ActionResult {
  return (
    typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'string'
  );
}

function settleAction(
  tx: WriteTransaction,
  actionID: ActionID,
  result: ActionResult,
): Promise<void> {
  return seedActionChange(tx, actionID, { result_json: JSON.stringify(result) });
}
