import type {
  AttemptCheck,
  AttemptCheckInput,
  AttemptVerdict,
  ToolVersion,
} from '@heynixie/actions';
import type { Clock } from '@heynixie/clock';
import { buildPreparedDisplay, buildPreparedPreview, pageTools } from '@heynixie/devices';
import type { Definitions, JSONObject, Log } from '@heynixie/log/records';
import type {
  AskCause,
  CallDestination,
  Effect,
  EffectDeclaration,
  PolicyCall,
  PolicyDecision,
} from '@heynixie/policy/rules';
import { effectNames, makeFaultSafeDecisionPoint } from '@heynixie/policy/rules';
import type { ToolRegistry } from '@heynixie/tools/definition';
import { findToolDeclaration, pickPolicyToolName } from '@heynixie/tools/registry';
import invariant from 'tiny-invariant';
import type { DecisionPointFactory } from '../utils/make-server-decisions';
import { buildReplayArguments } from './build-replay-arguments';
import { isCallVersionMoved } from './is-call-version-moved';
import type { StoredCall } from './read-stored-call';
import { readStoredCall } from './read-stored-call';

export interface AttemptCheckOptions {
  readonly log: Log;
  readonly clock: Pick<Clock, 'now'>;
  readonly definitions: () => Definitions;
  readonly decisions: DecisionPointFactory;
  readonly registry: ToolRegistry;

  // the declaration of an action that a runner queues, which no model's tool list holds
  readonly findRunnerDeclaration: (tool: string) => EffectDeclaration | null;
}

// Decides an action again before each attempt, on its queued arguments, which an approval may have
// edited, against the rules in force now. A call from before the full decision point holds no
// inputs, so it goes ahead as it was decided.
export function makeAttemptCheck(options: AttemptCheckOptions): AttemptCheck {
  return async (input) => {
    if (input.action.is_runner === 1) {
      return decideRunnerAction(options, input);
    }

    const sequence = input.action.call_sequence;
    const stored = sequence === null ? null : await readStoredCall(options.log, sequence);

    if (stored === null) {
      return { kind: 'go', destinations: [] };
    }

    const policyTool = pickPolicyToolName(options.registry, stored.tool, input.arguments);
    const declaration = findToolDeclaration(options.registry, policyTool);

    const effects =
      input.version.pinHash === undefined ? pickAttemptEffects(stored, input.arguments) : undefined;

    const decide = makeFaultSafeDecisionPoint(
      options.decisions((name) => findToolDeclaration(options.registry, name)),
    );

    const policy = await decide({
      tool: policyTool,
      toolList: stored.inputs.toolList,
      context: stored.inputs.context,
      definitionID: stored.inputs.definitionID,
      ...(stored.inputs.definitionHash === undefined
        ? {}
        : { definitionHash: stored.inputs.definitionHash }),
      ...(stored.inputs.connections === undefined
        ? {}
        : { connections: stored.inputs.connections }),
      args: buildReplayArguments(input.arguments, declaration, stored.liftAmountMicros),
      destinations: stored.destinations,
      sources: stored.inputs.sources,
      ...(stored.inputs.entryGroup === undefined ? {} : { entryGroup: stored.inputs.entryGroup }),
      ...(stored.inputs.alwaysAsk === true ? { alwaysAsk: true } : {}),
      at: options.clock.now(),
      turnMessageSequence: stored.inputs.turnMessageSequence,
      snapshot: options.definitions().snapshotHash,
      ...(effects === undefined ? {} : { effects }),
    });

    // An action asks again once its tool has another pin than the one that its call, or the last
    // question about it, was decided on: a rule or an approval covers only that form. A rule or a
    // declaration that changed is decided again above, under what stands now.
    const current = options.registry.findTool(stored.tool)?.definition;

    const currentVersion = {
      ...(current?.pinHash === undefined ? {} : { pinHash: current.pinHash }),
      ...(current?.definitionsHash === undefined
        ? {}
        : { definitionsHash: current.definitionsHash }),
    };

    const isMoved = isCallVersionMoved(input.version, currentVersion);

    return buildVerdict(options, {
      policy,
      policyTool,
      declaration,
      input,
      destinations: stored.destinations,
      frame: stored.inputs,
      isMoved,
      currentVersion,
    });
  };
}

const runnerFrame = { context: 'task', definitionID: null, sources: ['task'] } as const;

// An action that a runner queued has no call of its own, so its attempt meets the decision point
// under its own tool, with its task as the caller.
async function decideRunnerAction(
  options: AttemptCheckOptions,
  input: AttemptCheckInput,
): Promise<AttemptVerdict> {
  const tool = input.action.tool;

  const declaration =
    options.findRunnerDeclaration(tool) ?? findToolDeclaration(options.registry, tool);

  if (declaration === null) {
    return { kind: 'deny', rule: null, message: `no tool declares the effects of ${tool}` };
  }

  const destinations = collectRunnerDestinations(declaration, input);

  const decide = makeFaultSafeDecisionPoint(
    options.decisions((name) => (name === tool ? declaration : null)),
  );

  // A snapshot's declaration of the same name, such as the tool that only queues this action, wins
  // in the decision point, so the call carries the action's own effects to join them.
  const policy = await decide({
    tool,
    toolList: [tool],
    effects: declaration.effects,
    ...runnerFrame,
    sources: [...runnerFrame.sources],
    args: input.arguments,
    destinations,
    at: options.clock.now(),
    turnMessageSequence: null,
    snapshot: options.definitions().snapshotHash,
  });

  return buildVerdict(options, {
    policy,
    policyTool: tool,
    declaration,
    input,
    destinations,
    frame: runnerFrame,
  });
}

// Each argument that the declaration names holds one destination, as a call's does.
function collectRunnerDestinations(
  declaration: EffectDeclaration,
  input: AttemptCheckInput,
): CallDestination[] {
  return declaration.destinations.flatMap((argument) => {
    const value = input.arguments[argument];

    return typeof value === 'string' ? [{ value: value.normalize('NFC') }] : [];
  });
}

interface VerdictFacts {
  readonly policy: PolicyDecision;
  readonly policyTool: string;
  readonly declaration: EffectDeclaration | null;
  readonly input: AttemptCheckInput;
  readonly destinations: readonly CallDestination[];
  readonly frame: Pick<PolicyCall, 'context' | 'definitionID' | 'sources'>;

  // true when the tool has another version than the call loaded, so an allow asks instead
  readonly isMoved?: boolean;
  readonly currentVersion?: ToolVersion;
}

function buildVerdict(options: AttemptCheckOptions, facts: VerdictFacts): AttemptVerdict {
  const decision = facts.policy.decision;
  const destinations = facts.destinations.map((destination) => destination.value);

  if (decision.outcome === 'deny') {
    return {
      kind: 'deny',
      rule:
        decision.rule === null ? null : { id: decision.rule.id, revision: decision.rule.revision },
      message:
        decision.rule === null
          ? (facts.policy.sentence ?? 'no rule allowed this call')
          : `rule ${decision.rule.id} (r${String(decision.rule.revision)})`,
    };
  }

  const isAsked = decision.outcome === 'ask' || facts.isMoved === true;

  if (!isAsked || facts.declaration === null) {
    return {
      kind: 'go',
      destinations,
    };
  }

  const cause: AskCause = decision.cause ?? (facts.isMoved === true ? 'always_ask' : 'no_rule');
  const action = facts.input.action;

  return {
    kind: 'ask',
    cause,
    destinations,
    proposalID: facts.input.proposalID,
    ...(facts.currentVersion === undefined ? {} : { version: facts.currentVersion }),
    proposal: {
      definitions: options.definitions(),
      thread: action.task_id,
      callSequence: invariantSequence(action.call_sequence),
      tool: facts.policyTool,
      actionHash: action.action_hash,
      effects: facts.policy.effects ?? facts.declaration.effects,
      cause,
      input: facts.input.arguments,
      destinations: facts.destinations,
      content: facts.declaration.content,
      frame: {
        context: facts.frame.context,
        definitionID: facts.frame.definitionID,
        sources: facts.frame.sources,
      },
      deadlineAt: action.deadline_at,
      runsInStep: action.runs_in_step === 1,
      reopen: { proposalID: facts.input.proposalID, actionID: action.action_id },
    },
  };
}

function invariantSequence(sequence: number | null): number {
  invariant(
    sequence !== null,
    'a call that was read again, or a runner action, has the sequence of its cause',
  );

  return sequence;
}

// Use the current effects for the approved display hosts and the queued save flag.
// Looking up the widget again here could substitute hosts the user never saw.
function pickAttemptEffects(stored: StoredCall, input: JSONObject): readonly Effect[] | undefined {
  if (stored.tool === 'device.preview') {
    return buildPreparedPreview(input).effects;
  }

  if (pageTools.has(stored.tool)) {
    return buildPreparedDisplay(stored.destinations.map((destination) => destination.value))
      .effects;
  }

  return stored.inputs.effects?.filter(isEffect);
}

function isEffect(name: string): name is Effect {
  return effectNames.some((effect) => effect === name);
}
