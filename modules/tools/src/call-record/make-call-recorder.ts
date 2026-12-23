import { buildGuardedForms, scrubMarkedText } from '@heynixie/egress/credential';
import type {
  ContentSource,
  Decision,
  Definitions,
  JSONObject,
  WriteTransaction,
} from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import type {
  CallDestination,
  EffectDeclaration,
  PolicyCall,
  PolicyDecision,
} from '@heynixie/policy/rules';
import invariant from 'tiny-invariant';
import type { ToolCallOptions } from '../call-record/tool-call-options';
import { countCapCalls } from '../cap/count-cap-calls';
import { chargePaidPlanInTransaction } from '../paid/charge-paid-plan-in-transaction';
import type { PaidGate, PaidPlan } from '../paid/types';
import { buildConditionNotice } from '../policy-call/build-condition-notice';
import { toStepKey } from '../policy-call/to-step-key';
import { buildMessage } from '../settle/build-message';
import { removeGuardedValues } from '../settle/remove-guarded-values';
import type { Settled } from '../settle/types';
import { toolCalledCodec } from '../tool-called-codec';
import { toolResultCodec } from '../tool-result-codec';
import { ToolResultRefusedError } from '../types';
import type { OpenRepeat, ToolCall, ToolRun } from '../types';
import type { WrittenResult } from './types';

interface CallPolicy {
  readonly policy: PolicyDecision;
  readonly stored: Decision;
  readonly destinations: readonly CallDestination[];

  // the arguments the decision read, which a replay of the stored decision reads again
  readonly args: JSONObject;

  // the frame the call ran under, which a no_rule ask records
  readonly frame: Pick<PolicyCall, 'context' | 'definitionID' | 'sources'>;

  // the time after which the call's action must not start, null when it has none
  readonly deadlineAt: number | null;

  // the open action that an earlier approval of this same call queued, which the call asks no
  // second time
  readonly repeatOf: OpenRepeat | null;

  // the hash of the operation the policy checked, which an open proposal for the same call carries
  readonly actionHash: string;

  // what the hash covers beyond the call's own fields, which the call's proposal keeps
  readonly expectURL?: string | undefined;
  readonly expectWindow?: JSONObject | undefined;

  // the name the decision point and an action proposal know the call by, which a variant extends
  readonly policyTool: string;

  // the declaration the decision point read: the variant's when the call picked one
  readonly declaration: EffectDeclaration | null;

  // whether the tool runs inside the turn, so the task's step runs the call once it is approved
  readonly runsInStep: boolean;

  // Sealed under the call record's key, for a card to show. Only a call that asks keeps them,
  // unless the tool keeps them for an allowed call too.
  readonly attachments?: readonly Uint8Array<ArrayBuffer>[];
  readonly isKeptWhenAllowed?: boolean;

  // what the call charges, taken in the transaction that writes the call record, unless the call is
  // over its task run's cap
  readonly paid?: PaidPlan;
}

// the call record as its transaction wrote it, before any result
export interface CalledRecord {
  readonly sequence: number;

  // the short ID of the action proposal that an ask wrote, and null for any other call
  readonly shortID: string | null;

  // whether the call is one more than its task run's cap on the tool
  readonly isCapped: boolean;

  // the short ID of the proposal that the owner declined earlier in the task run for this same
  // action, and null for any other call
  readonly declinedBy: string | null;

  // the approved action that the call repeats: the one the decision found, or one that an approval
  // queued while the call was being written
  readonly repeatOf: OpenRepeat | null;

  // whether the call's charge passed, null when the call took none
  readonly gate: PaidGate | null;
}

interface WrittenCall extends CalledRecord {
  // the result written in the call's own transaction, and null when the call settles later
  readonly result: WrittenResult | null;
}

export interface CallRecorder {
  // Writes the call record. When `settle` returns a result for the record, the same transaction
  // writes it, so a call whose result needs nothing more than the record commits once.
  readonly writeCall: (
    decided: CallPolicy | null,
    settle?: (called: CalledRecord, scrub: (text: string) => string) => Settled | null,
  ) => Promise<WrittenCall>;
  readonly writeSettled: (callSequence: number, settled: Settled) => Promise<WrittenResult>;

  // the step check that each write of a keyed call runs in its transaction; it does nothing for a
  // call with no call key
  readonly requireKeyedStepHeld: (tx: WriteTransaction) => Promise<void>;
}

export interface CallRecordFields {
  readonly definitions: Definitions;
  readonly parent: number | undefined;
  readonly priorDecision?: Decision | null;

  // the version of the tool that the call loaded, which its record keeps
  readonly pinHash?: string | undefined;

  // the snapshot that supplied the declaration the call loaded, when one did
  readonly definitionsHash?: string | undefined;

  // the key that finds the call after a crash, when a step records it under one
  readonly callKey?: string | undefined;
}

const unknownTool = 'unknown';

export function makeCallRecorder(
  call: ToolCall,
  run: ToolRun,
  options: ToolCallOptions,
  fields: CallRecordFields,
): CallRecorder {
  const definitions = fields.definitions;
  const parent = fields.parent;

  const ids = {
    callID: call.callID,
    runID: run.runID,
    toolUseID: call.toolUseID,
    ...(run.taskRun === undefined ? {} : { taskRunID: run.taskRun.runID }),
  };

  const found = options.registry.findTool(call.tool);
  const recordInput = found?.definition.recordInput;
  const callKey = fields.callKey;
  let conditionNotice = buildConditionNotice(fields.priorDecision?.conditionErrors ?? []);

  const withNotice = (settled: Settled): Settled =>
    conditionNotice === null ? settled : { ...settled, conditionNotice };

  // A keyed call's name is the model's own text, so its payload names only a tool the host knows.
  const recordedTool = callKey !== undefined && found === null ? unknownTool : call.tool;
  const requireStepHeld = options.requireStepHeld;

  invariant(
    callKey === undefined || requireStepHeld !== undefined,
    'a call with a call key needs requireStepHeld, which checks its step lease in each write',
  );

  // A call with a call key writes nothing once its step has lost the lease.
  const requireKeyedStepHeld = async (tx: WriteTransaction): Promise<void> => {
    if (callKey !== undefined) {
      await requireStepHeld?.(tx, run);
    }
  };

  const writeKeyedBeside = async (tx: WriteTransaction, written: WrittenResult): Promise<void> => {
    if (callKey !== undefined) {
      await options.writeBesideResult?.(tx, callKey, { ...written, tool: call.tool });
    }
  };

  const writeResultInTransaction = async (
    tx: WriteTransaction,
    callSequence: number,
    toWrite: Settled,
  ): Promise<number> => {
    const contentSource = pickLeastTrusted(Object.values(toWrite.sources));

    const [written] = await writeRecordsInTransaction(tx, options.log, [
      {
        kind: 'tool_result',
        definitions,
        thread: run.thread,
        parent: callSequence,
        payload: toolResultCodec.encode({
          ...ids,
          outcome: toWrite.outcome,
          actionID: toWrite.actionID,
          sources: toWrite.sources,
        }),
        erasable: toWrite.content,
        ...(toWrite.attachments === undefined ? {} : { attachments: toWrite.attachments }),
        ...(contentSource === null ? {} : { contentSource }),
      },
    ]);

    invariant(written, 'the log wrote no record for the tool result');

    return written.sequence;
  };

  return {
    requireKeyedStepHeld,
    writeCall: async (decided, settle) => {
      conditionNotice = buildConditionNotice(decided?.policy.decision.conditionErrors ?? []);

      const guarded = settle === undefined ? [] : await readGuardedValues(options);
      const proposed: { shortID: string | null } = { shortID: null };

      const writeCallRecord = async (tx: WriteTransaction): Promise<CalledRecord> => {
        const recorded = decided?.args ?? call.input;
        const input = recordInput?.(recorded) ?? recorded;
        const destinations = decided?.destinations ?? [];

        const [written] = await writeRecordsInTransaction(tx, options.log, [
          {
            kind: 'tool_called',
            definitions,
            thread: run.thread,
            ...(parent === undefined ? {} : { parent }),
            payload: toolCalledCodec.encode({
              ...ids,
              tool: recordedTool,
              model: run.model.model,
              profile: run.model.profile,
              ...(fields.pinHash === undefined ? {} : { pinHash: fields.pinHash }),
              ...(fields.definitionsHash === undefined
                ? {}
                : { definitionsHash: fields.definitionsHash }),
              ...(decided === null || decided.deadlineAt === null
                ? {}
                : { deadlineAt: decided.deadlineAt }),
              ...(callKey === undefined ? {} : { callKey }),
            }),
            erasable: {
              input,
              ...(recordedTool === call.tool ? {} : { requestedTool: call.tool }),

              // a plain hash of the arguments, so it goes when their key goes
              ...(callKey === undefined || !isAllowedOrAsked(decided)
                ? {}
                : { actionHash: decided.actionHash }),
              ...(destinations.length === 0
                ? {}
                : {
                    destinations: destinations.map((destination) => ({
                      value: destination.value,
                    })),
                  }),
            },
            ...(decided === null ? {} : { decision: decided.stored }),
            ...(decided?.attachments === undefined ||
            !isAttached(decided.policy.decision.outcome, decided.isKeptWhenAllowed)
              ? {}
              : { attachments: decided.attachments }),
          },
        ]);

        invariant(written, 'the log wrote no record for the tool call');

        const cap = decided === null ? undefined : run.taskRun?.calls[call.tool];

        if (cap !== undefined && run.taskRun !== undefined) {
          const earlier = await countCapCalls(tx, {
            thread: run.thread,
            taskRunID: run.taskRun.runID,
            tool: call.tool,
            beforeSequence: written.sequence,
          });

          if (earlier >= cap) {
            return {
              sequence: written.sequence,
              shortID: null,
              isCapped: true,
              declinedBy: null,
              repeatOf: decided?.repeatOf ?? null,
              gate: null,
            };
          }
        }

        const gate =
          decided?.paid === undefined ? null : await chargePaidPlanInTransaction(tx, decided.paid);

        const cause = decided?.policy.decision.cause;

        if (
          decided === null ||
          decided.policy.decision.outcome !== 'ask' ||
          cause === undefined ||
          decided.repeatOf !== null
        ) {
          return {
            sequence: written.sequence,
            shortID: null,
            isCapped: false,
            declinedBy: null,
            repeatOf: decided?.repeatOf ?? null,
            gate,
          };
        }

        const declaration = decided.declaration;

        invariant(declaration, 'a tool that asks is registered');

        // A call that repeats a question the owner has not answered asks nothing more, and a call
        // beside an approval no run has used proposes nothing; an approval can commit after the
        // repeat read.
        const open = await options.queue.readOpenAsk(tx, {
          run,
          tool: call.tool,
          input: call.input,
          actionHash: decided.actionHash,
        });

        if (open?.kind === 'action') {
          return {
            sequence: written.sequence,
            shortID: null,
            isCapped: false,
            declinedBy: null,
            repeatOf: open.repeat,
            gate: null,
          };
        }

        if (open?.kind === 'declined') {
          return {
            sequence: written.sequence,
            shortID: null,
            isCapped: false,
            declinedBy: open.shortID,
            repeatOf: null,
            gate: null,
          };
        }

        if (open?.kind === 'proposal') {
          return {
            sequence: written.sequence,
            shortID: open.shortID,
            isCapped: false,
            declinedBy: null,
            repeatOf: null,
            gate: null,
          };
        }

        await options.requireStepHeld?.(tx, run);

        const shortID = await writeActionProposal(
          tx,
          {
            log: options.log,
            clock: options.log.writer.clock,
            definitions: options.definitions,
            proposalConfig: options.proposalConfig,
          },
          {
            definitions,
            thread: run.thread,
            callSequence: written.sequence,
            tool: decided.policyTool,
            actionHash: decided.actionHash,
            expectURL: decided.expectURL,
            expectWindow: decided.expectWindow,
            effects: declaration.effects,
            cause,
            conditionErrors: decided.policy.decision.conditionErrors ?? [],
            input: call.input,
            destinations,
            content: declaration.content,
            frame: decided.frame,
            deadlineAt: decided.deadlineAt,
            runsInStep: decided.runsInStep,
            ...(run.stepRunID === undefined ? {} : { stepKey: toStepKey(run.stepRunID) }),
          },
        );

        proposed.shortID = shortID;

        return {
          sequence: written.sequence,
          shortID,
          isCapped: false,
          declinedBy: null,
          repeatOf: null,
          gate: null,
        };
      };

      const result = await withWriteTransaction(options.log.writer, async (tx) => {
        await requireKeyedStepHeld(tx);

        const called = await writeCallRecord(tx);

        // A call that writes a new ask commits before its result, so a crash between the two
        // leaves the ask that a rerun of the step finds and asks no second time.
        const settled =
          proposed.shortID === null
            ? (settle?.(called, (text) => scrubMarkedText(text, guarded)) ?? null)
            : null;

        if (settled === null) {
          return { ...called, result: null };
        }

        invariant(
          settled.writeBeside === undefined && settled.writeCharge === undefined,
          'a result written with its call writes nothing beside it',
        );

        const clean = removeGuardedValues(settled, guarded);

        const sequence = await writeResultInTransaction(tx, called.sequence, clean);

        const written = { sequence, settled: withNotice(clean) };

        await writeKeyedBeside(tx, written);

        return { ...called, result: written };
      });

      if (NIXIE_TEST_BUILD && proposed.shortID !== null) {
        await options.afterProposalCommit?.({ thread: run.thread, shortID: proposed.shortID });
      }

      return result;
    },
    writeSettled: async (callSequence, raw) => {
      const guarded = await readGuardedValues(options);

      const settled = withNotice(removeGuardedValues(raw, guarded));

      // only the tool's own writeBeside refuses its result; a refusal the hook throws fails the call
      const toolRefusal: { error: ToolResultRefusedError | null } = { error: null };

      const writeSettled = (toWrite: Settled): Promise<number> =>
        withWriteTransaction(options.log.writer, async (tx) => {
          await requireKeyedStepHeld(tx);

          const sequence = await writeResultInTransaction(tx, callSequence, toWrite);

          try {
            await toWrite.writeBeside?.(tx, sequence);
          } catch (error) {
            if (error instanceof ToolResultRefusedError) {
              toolRefusal.error = error;
            }

            throw error;
          }

          await toWrite.writeCharge?.(tx);

          await writeKeyedBeside(tx, { sequence, settled: toWrite });

          return sequence;
        });

      try {
        return { sequence: await writeSettled(settled), settled };
      } catch (error) {
        const refusal = toolRefusal.error;

        if (refusal === null || error !== refusal) {
          throw error;
        }

        const refused: Settled = withNotice(
          removeGuardedValues(
            {
              ...buildMessage('error', refusal.message, { source: 'untrusted' }),
              ...(settled.writeCharge === undefined ? {} : { writeCharge: settled.writeCharge }),
            },
            guarded,
          ),
        );

        return { sequence: await writeSettled(refused), settled: refused };
      }
    },
  };
}

const trustOrder: readonly ContentSource[] = ['untrusted', 'owner_data', 'owner'];

function pickLeastTrusted(sources: readonly ContentSource[]): ContentSource | null {
  return trustOrder.find((source) => sources.includes(source)) ?? null;
}

// The forms of every guarded value, read before the write transaction opens: a transaction holds
// the one writer, and the vault reads through it
async function readGuardedValues(options: Pick<ToolCallOptions, 'guarded'>) {
  if (options.guarded === undefined) {
    return [];
  }

  const values = await options.guarded.readValues();

  return buildGuardedForms(values, options.guarded.minChars);
}

function isAllowedOrAsked(decided: CallPolicy | null): decided is CallPolicy {
  return decided?.policy.decision.outcome === 'allow' || decided?.policy.decision.outcome === 'ask';
}

function isAttached(outcome: string, isKeptWhenAllowed: boolean | undefined): boolean {
  return outcome === 'ask' || (outcome === 'allow' && isKeptWhenAllowed === true);
}
