import type { Decision, JSONObject } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { CallDestination, NamingRule, PolicyDecision } from '@heynixie/policy/rules';
import {
  findConnectionDenial,
  makeFaultSafeDecisionPoint,
  toStoredDecision,
} from '@heynixie/policy/rules';
import type { CallToolResult } from '@modelcontextprotocol/server';
import invariant from 'tiny-invariant';
import { isDefinitionMoved } from './call-record/is-definition-moved';
import type { DefinitionVersion } from './call-record/is-definition-moved';
import { makeCallRecorder } from './call-record/make-call-recorder';
import { renderChangedSentence } from './call-record/render-changed-sentence';
import type { ToolCallOptions } from './call-record/tool-call-options';
import { writeDirectActs } from './call-record/write-direct-acts';
import { writeDirectResult } from './call-record/write-direct-result';
import { writeInvalidCall } from './call-record/write-invalid-call';
import { writeRefusedCall } from './call-record/write-refused-call';
import { renderCallCapRefusal } from './cap/render-call-cap-refusal';
import { findToolPins } from './connection/find-tool-pins';
import { catchFetchRefusal } from './failure/catch-fetch-refusal';
import { isPrepareRefusal } from './failure/is-prepare-refusal';
import { makeToolRunner } from './failure/make-tool-runner';
import { readRefusalMessage } from './failure/read-refusal-message';
import { runChargedCall, withCreditBeside } from './paid/run-charged-call';
import type { PaidState } from './paid/try-prepare-paid-call';
import { tryPreparePaidCall } from './paid/try-prepare-paid-call';
import type { PaidGate } from './paid/types';
import { buildConditionNotice } from './policy-call/build-condition-notice';
import { buildConnectionScope } from './policy-call/build-connection-scope';
import { buildBudgetCause, buildHoldCause } from './policy-call/build-hold-cause';
import { buildMemoryVerdict, isMemoryRuleAsk } from './policy-call/build-memory-verdict';
import { buildToolPolicyCall } from './policy-call/build-tool-policy-call';
import { joinEffects, pickCallDeclaration } from './policy-call/pick-call-declaration';
import { pickVariant } from './policy-call/pick-variant';
import { readAskedRepeat } from './policy-call/read-asked-repeat';
import { resolveCallDeadline } from './policy-call/resolve-call-deadline';
import { resolveCallDestinations } from './policy-call/resolve-call-destinations';
import { resolveCallPolicyFacts } from './policy-call/resolve-call-policy-facts';
import { withPreparedAmount } from './policy-call/with-prepared-amount';
import { buildDeclinedMessage } from './settle/build-declined-message';
import { buildMessage } from './settle/build-message';
import { buildTypedResult } from './settle/build-typed-result';
import { readQueuedResult } from './settle/read-queued-result';
import { toCallToolResult } from './settle/to-call-tool-result';
import type { Settled } from './settle/types';
import type {
  DirectResult,
  MemoryWriteVerdict,
  OpenRepeat,
  PrepareRefusal,
  Prepared,
  RegisteredTool,
  SchemaCheck,
  ToolCall,
  ToolOutcome,
  ToolRun,
} from './types';

export interface ToolCallRequest {
  readonly tool: string;
  readonly input: JSONObject;
  readonly toolUseID: string | null;

  // the record that the call's tool_called takes as its parent
  readonly parent?: number;
}

export async function runToolCall(
  request: ToolCallRequest,
  run: ToolRun,
  options: ToolCallOptions,
): Promise<CallToolResult> {
  const { parent, ...fields } = request;
  const requested: ToolCall = { ...fields, callID: crypto.randomUUID() };
  const definitions = options.definitions();
  const found = options.registry.findTool(requested.tool);
  const pinHash = found?.definition.pinHash;

  const recordedFields = {
    definitions,
    parent,
    pinHash,
    definitionsHash: found?.definition.definitionsHash,
  };

  const requestRecorder = makeCallRecorder(requested, run, options, recordedFields);
  const loaded = { pinHash, definitionsHash: found?.definition.definitionsHash };

  if (
    found !== null &&
    run.tools.includes(requested.tool) &&
    found.definition.definitionsHash !== undefined &&
    found.definition.definitionsHash !== definitions.snapshotHash
  ) {
    return writeRefusedCall(requestRecorder, renderChangedSentence(requested.tool));
  }

  const inputCheck = checkListedInput(found, requested, run);

  if (!inputCheck.isValid) {
    return writeInvalidCall(requestRecorder, inputCheck.errors);
  }

  const isListed = found !== null && run.tools.includes(requested.tool);
  const pinned = findToolPins(run.connectionPins, requested.tool);
  const inputResolver = found !== null && isListed ? found.definition.resolveInput : undefined;

  const inputResolution =
    inputResolver === undefined
      ? { status: 'ok' as const, input: requested.input }
      : await catchFetchRefusal(() =>
          inputResolver(requested.input, {
            run,
            ...(pinned === undefined ? {} : { pinned }),
          }),
        );

  if (inputResolution.status === 'error') {
    return writeInvalidCall(requestRecorder, readRefusalMessage(inputResolution, options));
  }

  const call: ToolCall = { ...requested, input: inputResolution.input };
  const recorder = makeCallRecorder(call, run, options, recordedFields);
  const variant = isListed ? pickVariant(found, call) : null;

  if (variant?.status === 'error') {
    return writeInvalidCall(recorder, variant.message);
  }

  const registered = variant?.status === 'picked' ? variant.registered : found;
  const policyTool = variant?.status === 'picked' ? variant.policyTool : call.tool;

  const connections = buildConnectionScope(run, {
    tool: policyTool,
    input: call.input,
    isJobDefiner: registered?.definition.definesJob === true,
  });

  // A call outside the connections of its run's list skips the tool's own reads, so nothing reaches
  // a connection the run may not use before the decision point denies the call at stage 2.
  const isReadable =
    registered !== null &&
    isListed &&
    findConnectionDenial({ tool: policyTool, args: call.input, connections }) === null;

  const resolution = isReadable
    ? await resolveCallDestinations(registered, call.input, run)
    : { status: 'ok' as const, destinations: [] };

  if (resolution.status === 'error') {
    return writeInvalidCall(recorder, resolution.message);
  }

  const refusal = isReadable ? await registered.definition.clear?.(call.input, { run }) : null;

  if (refusal !== null && refusal !== undefined) {
    return writeRefusedCall(recorder, refusal);
  }

  const prepare = isReadable ? registered.definition.prepare : undefined;

  const prepared =
    prepare === undefined ? null : await catchFetchRefusal(() => prepare(call.input, { run }));

  if (prepared !== null && isPrepareRefusal(prepared)) {
    return writeInvalidCall(recorder, readRefusalMessage(prepared, options));
  }

  if (prepared !== null && !isPrepared(prepared)) {
    invariant(registered, 'a prepare step belongs to a registered tool');

    return writeDirectResult(recorder, registered, prepared);
  }

  // what the tool read about the call's input stands in for the declared destinations
  const destinations =
    prepared === null
      ? resolution.destinations
      : prepared.destinations.map((value) => ({
          value: value.normalize('NFC'),
          replyTarget: prepared.replyTargets?.includes(value) ?? false,
        }));

  const effects = prepared?.effects;

  const deadline = isReadable
    ? await resolveCallDeadline(registered, call.input, run)
    : { status: 'ok' as const, deadlineAt: null };

  if (deadline.status === 'error') {
    return writeInvalidCall(recorder, deadline.message);
  }

  const deadlineAt = deadline.deadlineAt;
  const facts = isReadable ? await resolveCallPolicyFacts(registered, call.input, run) : null;

  if (facts?.status === 'error') {
    return writeInvalidCall(recorder, facts.message);
  }

  const decisionTimeout =
    options.decisionDeadlineMs === undefined ? {} : { deadlineMs: options.decisionDeadlineMs };

  const decide = makeFaultSafeDecisionPoint(options.decide, decisionTimeout);
  const policyArgs = withPreparedAmount(facts?.args ?? call.input, registered, prepared);

  const policyCall = buildToolPolicyCall(run, {
    tool: policyTool,
    input: policyArgs,
    destinations,
    definitions,
    at: options.log.writer.clock.now(),
    ...(connections === undefined ? {} : { connections }),
    ...(effects === undefined ? {} : { effects }),
    ...(prepared?.entryGroup === undefined ? {} : { entryGroup: prepared.entryGroup }),
    ...(prepared?.alwaysAsk === true ? { alwaysAsk: true } : {}),
    ...(prepared?.canLift === false ? { canLift: false } : {}),
    ...(prepared?.liftBudget === undefined ? {} : { liftBudget: prepared.liftBudget }),
    ...(facts === null ? {} : { sources: facts.sources }),
  });

  const policy = await decide(policyCall);

  const stored = toStoredDecision(policy.decision, policyCall);

  const actionHash = buildActionHash({
    tool: call.tool,
    input: call.input,
    destinations: destinations.map((destination) => destination.value),
    deadlineAt,
    expectURL: prepared?.expectURL,
    expectWindow: prepared?.expectWindow,
  });

  const repeatOf = await readAskedRepeat({
    registered,
    policy,
    call,
    run,
    queue: options.queue,
    actionHash,
  });

  const paid = await tryPreparePaidCall({
    policy,
    registered,
    call,
    run,
    budgets: options.budgets,
  });

  const plan = paid.status === 'plan' ? paid.plan : undefined;

  const written = await recorder
    .writeCall({
      policy,
      stored,
      destinations,
      args: policyArgs,
      frame: policyCall,
      deadlineAt,
      repeatOf,
      actionHash,
      expectURL: prepared?.expectURL,
      expectWindow: prepared?.expectWindow,
      policyTool,
      declaration: pickCallDeclaration(registered, effects),
      ...(prepared?.attachments === undefined ? {} : { attachments: prepared.attachments }),
      ...(plan === undefined ? {} : { paid: plan }),
    })
    .catch((error: unknown) => {
      plan?.release();
      throw error;
    });

  await prepared?.settleAttachments?.(written.sequence);

  if (written.isCapped) {
    plan?.release();
  } else if (registered?.definition.execution === 'direct') {
    await writeDirectActs({
      options,
      definitions,
      policy,
      effects: pickCallDeclaration(registered, effects)?.effects ?? [],
      call,
      thread: run.thread,
    });
  }

  const settled = written.isCapped
    ? buildMessage('denied', renderCallCapRefusal(run, call.tool), { source: 'owner_data' })
    : await runDecidedCall({
        paid,
        gate: written.gate,
        policy,
        stored,
        registered,
        call,
        run,
        callSequence: written.sequence,
        shortID: written.shortID,
        declinedBy: written.declinedBy,
        repeatOf: written.repeatOf,
        destinations,
        deadlineAt,
        prepared,
        loaded,
        options,
      });

  const recorded = await recorder.writeSettled(written.sequence, settled);

  const result = toCallToolResult(recorded.settled);

  const notices = [
    buildConditionNotice(policy.decision.conditionErrors ?? []),
    isProposedMemoryWrite(policy, recorded.settled) ? buildHoldCause(policy) : null,
  ].filter((notice) => notice !== null);

  return notices.length === 0
    ? result
    : {
        ...result,
        content: [
          ...result.content,
          ...notices.map((notice) => ({ type: 'text' as const, text: notice })),
        ],
      };
}

// A tool missing from the run's list skips the schema, so its errors never show the tool to the
// model, and the decision point denies the call.
function checkListedInput(
  registered: RegisteredTool | null,
  call: ToolCall,
  run: ToolRun,
): SchemaCheck {
  return registered !== null && run.tools.includes(call.tool)
    ? registered.parseInput(call.input)
    : { isValid: true };
}

function isPrepared(value: Prepared | DirectResult | PrepareRefusal): value is Prepared {
  return 'destinations' in value;
}

interface DecidedCall {
  readonly paid: PaidState;
  readonly gate: PaidGate | null;
  readonly policy: PolicyDecision;
  readonly stored: Decision;
  readonly registered: RegisteredTool | null;
  readonly call: ToolCall;
  readonly run: ToolRun;
  readonly callSequence: number;
  readonly shortID: string | null;
  readonly declinedBy: string | null;
  readonly repeatOf: OpenRepeat | null;
  readonly destinations: readonly CallDestination[];
  readonly deadlineAt: number | null;
  readonly prepared: Prepared | null;
  readonly loaded: DefinitionVersion;
  readonly options: ToolCallOptions;
}

function runDecidedCall(decided: DecidedCall): Promise<Settled> {
  const { policy, stored, registered, shortID, declinedBy, repeatOf, ...rest } = decided;

  if (policy.decision.outcome === 'ask' && !isMemoryRuleAsk(policy)) {
    if (repeatOf !== null && registered !== null) {
      // an action that the task's step runs settles in no turn that repeats the call
      return readQueuedResult(registered, rest.options.queue, {
        actionID: repeatOf.actionID,
        timeoutMs: repeatOf.runsInStep ? 0 : rest.options.queuedWaitMs,
        reserveImages: rest.run.session?.reserveImages,
      });
    }

    if (declinedBy !== null) {
      return Promise.resolve(buildDeclinedMessage(declinedBy));
    }

    return Promise.resolve(buildAskMessage(shortID, buildHoldCause(policy)));
  }

  if (policy.decision.outcome === 'deny' || registered === null) {
    const sentence = policy.sentence ?? 'no rule allowed this call';

    // a deny of a rule or a fault prints its own sentence, and the others get a prefix
    const message = sentence.startsWith('Not allowed') ? sentence : `denied: ${sentence}`;

    // a registry or scope sentence repeats the tool name, which the model chose
    const isModelText = policy.decision.stage <= 2 && policy.decision.fault === undefined;

    return Promise.resolve(
      buildMessage('denied', message, { source: isModelText ? 'untrusted' : 'owner_data' }),
    );
  }

  const verdict = buildMemoryVerdict(policy);

  return tryRunAllowedCall({
    ...rest,
    registered,
    decision: stored,
    ...(verdict === undefined ? {} : { verdict }),
    ...(policy.namingRules === undefined ? {} : { namingRules: policy.namingRules }),
  });
}

function buildAskMessage(shortID: string | null, cause: string | null = null): Settled {
  invariant(shortID !== null && shortID !== '', 'an ask wrote an action proposal');

  const waiting = `Waiting for approval as \`${shortID}\`. You can keep working; you will hear the answer in your inbox.`;
  const text = cause === null ? waiting : `${waiting} ${cause}`;

  return buildMessage('queued', text, { isError: false });
}

interface AllowedCall {
  readonly paid: PaidState;
  readonly gate: PaidGate | null;
  readonly registered: RegisteredTool;
  readonly decision: Decision;
  readonly call: ToolCall;
  readonly run: ToolRun;

  readonly callSequence: number;
  readonly destinations: readonly CallDestination[];
  readonly deadlineAt: number | null;
  readonly prepared: Prepared | null;
  readonly loaded: DefinitionVersion;
  readonly options: ToolCallOptions;

  readonly verdict?: MemoryWriteVerdict;
  readonly namingRules?: readonly NamingRule[];
}

async function tryRunAllowedCall(allowed: AllowedCall): Promise<Settled> {
  // A relist can move the pin, and a seed can move the declaration, while the decision was pending.
  // The call's input was read against the form and the declaration it loaded, so it runs only under
  // those.
  const current = allowed.options.registry.findTool(allowed.call.tool);

  if (
    isDefinitionMoved(
      allowed.loaded,
      {
        pinHash: current?.definition.pinHash,
        definitionsHash: current?.definition.definitionsHash,
      },
      allowed.options.definitions().snapshotHash,
    )
  ) {
    return buildMessage('error', renderChangedSentence(allowed.call.tool), {
      source: 'owner_data',
    });
  }

  try {
    return await runAllowedCall(allowed);
  } catch (error) {
    const message = `the tool ${allowed.registered.definition.name} failed: ${String(error)}`;

    return buildMessage('error', message, { source: 'untrusted' });
  }
}

function runAllowedCall(allowed: AllowedCall): Promise<Settled> {
  return allowed.registered.definition.execution === 'direct'
    ? runDirect(allowed)
    : runQueued(allowed);
}

async function runDirect(allowed: AllowedCall): Promise<Settled> {
  const registered = allowed.registered;
  const paid = allowed.paid;

  if (paid.status === 'failed') {
    throw paid.error;
  }

  const runTool = makeToolRunner(registered, allowed);

  if (paid.status === 'ended') {
    return settleOutcome(registered, paid.outcome);
  }

  if (paid.status === 'free') {
    const outcome = await runTool();

    return settleOutcome(registered, outcome);
  }

  invariant(allowed.gate, 'a paid call was charged in the transaction of its call record');

  if (allowed.gate.status !== 'passed') {
    paid.plan.release();

    // a budget that is reached tells the model so as a denial
    return allowed.gate.status === 'capped'
      ? buildMessage('error', allowed.gate.message, { source: 'untrusted' })
      : buildMessage('denied', allowed.gate.message, { source: 'owner_data' });
  }

  const charged = await runChargedCall(paid.plan, runTool);

  return withCreditBeside(settleOutcome(registered, charged.outcome), charged.credit);
}

function settleOutcome(registered: RegisteredTool, outcome: ToolOutcome): Settled {
  // a tool's error can quote what an outside service said, so it counts as outside content
  return outcome.status === 'error'
    ? buildMessage('error', outcome.message, { source: 'untrusted', hidden: outcome.hidden })
    : buildTypedResult(registered, outcome, null);
}

async function runQueued(allowed: AllowedCall): Promise<Settled> {
  const enqueued = await allowed.options.queue.enqueue({
    call: allowed.call,
    run: allowed.run,
    decision: allowed.decision,
    callSequence: allowed.callSequence,
    actionHash: buildActionHash({
      tool: allowed.call.tool,
      input: allowed.call.input,
      destinations: allowed.destinations.map((destination) => destination.value),
      deadlineAt: allowed.deadlineAt,
      expectURL: allowed.prepared?.expectURL,
      expectWindow: allowed.prepared?.expectWindow,
    }),
    deadlineAt: allowed.deadlineAt,
    effects: joinEffects(
      allowed.registered.definition.declaration.effects,
      allowed.prepared?.effects ?? [],
    ),
    destinations: allowed.destinations,
    content: allowed.registered.definition.declaration.content,
    ...(allowed.prepared?.expectURL === undefined ? {} : { expectURL: allowed.prepared.expectURL }),
    ...(allowed.prepared?.expectWindow === undefined
      ? {}
      : { expectWindow: allowed.prepared.expectWindow }),
  });

  if (enqueued.status === 'asked') {
    const cause =
      enqueued.budgetReached === undefined ? null : buildBudgetCause(enqueued.budgetReached);

    return buildAskMessage(enqueued.shortID, cause);
  }

  if (enqueued.status === 'declined') {
    return buildDeclinedMessage(enqueued.shortID);
  }

  return readQueuedResult(allowed.registered, allowed.options.queue, {
    actionID: enqueued.actionID,
    timeoutMs: allowed.options.queuedWaitMs,
    reserveImages: allowed.run.session?.reserveImages,
  });
}

// An ask rule on a memory write holds it as a memory proposal, which the memory tool reports in its
// own result, so only a result that names a proposal got held.
function isProposedMemoryWrite(policy: PolicyDecision, settled: Settled): boolean {
  return (
    isMemoryRuleAsk(policy) &&
    settled.reply.kind === 'typed' &&
    settled.reply.isError !== true &&
    'proposalID' in settled.reply.result
  );
}
