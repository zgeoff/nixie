import { alwaysAskEffects } from '../effect/always-ask-effects';
import { isActionHeldMemoryTool } from '../memory/is-action-held-memory-tool';
import { pickEntriesOfCall } from '../memory/pick-entries-of-call';
import { isReadingCall } from '../place/is-reading-call';
import type {
  AllowingRule,
  AskCause,
  ConditionError,
  DecisionDetail,
  DecisionPoint,
  EffectDeclaration,
  NamingRule,
  PolicyCall,
  PolicyDecision,
  PolicyInputs,
  PolicyOutcome,
  PolicyStage,
  Rule,
  RuleCall,
  RuleEntry,
  RuleOutcome,
  StageProgress,
} from '../types';
import { collectDestinationFacts } from './collect-destination-facts';
import { findConnectionDenial } from './find-connection-denial';
import { getFixedRules } from './get-fixed-rules';
import type { DestinationFacts } from './is-rule-destination-match';
import { isRuleMatch, matchRule } from './is-rule-match';
import { isToolNamed } from './is-tool-named';
import { legacyDestinations } from './legacy-destinations';
import { pickRuleOutcome } from './pick-rule-outcome';
import { renderDenySentence } from './render-deny-sentence';

export interface DecisionPointOptions {
  // the declarations in code, which a snapshot's declaration overrides
  readonly findDeclaration: (tool: string) => EffectDeclaration | null;
  readonly readInputs: (snapshot: string) => Promise<PolicyInputs>;

  // the destination patterns of the job definition version that a task run started on
  readonly readTaskDestinations: (definitionHash: string) => Promise<readonly string[]>;
}

export function makeDecisionPoint(options: DecisionPointOptions): DecisionPoint {
  return async (call, progress = makeProgress()) => {
    progress.stage = 1;

    const inputs = await options.readInputs(call.snapshot);

    const declared = inputs.tools.get(call.tool) ?? options.findDeclaration(call.tool);

    const declaration =
      declared === null || call.effects === undefined
        ? declared
        : { ...declared, effects: [...new Set([...declared.effects, ...call.effects])] };

    if (declaration === null || declaration.effects.length === 0) {
      return buildStageDenial(
        call,
        1,
        `The tool ${call.tool} is unknown or has no effect declaration.`,
      );
    }

    progress.stage = 2;

    // a variant such as task.start/sandbox is on the list when its tool is
    const [listed = call.tool] = call.tool.split('/', 1);

    if (!call.toolList.includes(call.tool) && !call.toolList.includes(listed)) {
      return buildStageDenial(call, 2, `The tool ${call.tool} is not on this run's tool list.`);
    }

    const unlisted = findConnectionDenial(call);

    if (unlisted !== null) {
      return buildStageDenial(call, 2, unlisted);
    }

    return runRuleStages({ options, call, inputs, declaration, progress });
  };
}

function makeProgress(): StageProgress {
  return { stage: 1 };
}

function buildStageDenial(call: PolicyCall, stage: PolicyStage, sentence: string): PolicyDecision {
  return {
    decision: {
      outcome: 'deny',
      stage,
      rule: null,
      destinations: call.destinations.map((destination) => ({ value: destination.value })),
      snapshot: call.snapshot,
    },
    sentence,
  };
}

interface StageInput {
  readonly options: DecisionPointOptions;
  readonly call: PolicyCall;
  readonly inputs: PolicyInputs;
  readonly declaration: EffectDeclaration;
  readonly progress: StageProgress;
}

interface StageRun extends StageInput {
  readonly entries: readonly RuleEntry[];
  readonly ruleCall: RuleCall;
}

async function runRuleStages(input: StageInput): Promise<PolicyDecision> {
  const call = input.call;
  const declaration = input.declaration;
  const progress = input.progress;

  const legacy = new Set(input.inputs.legacyRules);

  // an allow rule that names no destinations and that an older release read as the three keywords
  // keeps that reading for a call that does more than read
  const isReading = isReadingCall(declaration.effects);

  const entries = pickEntriesOfCall([...getFixedRules(), ...input.inputs.rules], call).map(
    (entry) => (legacy.has(entry.id) && !isReading ? toLegacyEntry(entry) : entry),
  );

  const taskDestinations =
    call.definitionHash === undefined || call.definitionHash === null
      ? []
      : await input.options.readTaskDestinations(call.definitionHash);

  const facts = collectDestinationFacts(call.destinations, input.inputs.places, taskDestinations);
  const ruleCall = buildRuleCall(input, facts);
  const run: StageRun = { ...input, entries, ruleCall };
  const pickEntry = makeEntryPicker(entries, ruleCall);

  progress.stage = 3;

  const denied = pickEntry('deny');

  if (denied !== null) {
    return buildDecision(
      run,
      3,
      { outcome: 'deny', verdict: denied },
      renderDenySentence(denied.entry),
    );
  }

  progress.stage = 4;

  const asking = declaration.effects.filter((effect) => alwaysAskEffects.has(effect));

  if (call.alwaysAsk === true || asking.length > 0) {
    return buildDecision(run, 4, { outcome: 'ask', cause: 'always_ask' }, null);
  }

  progress.stage = 6;

  // a deny whose condition errored never refuses the call unseen: this stage counts it as an ask
  // rule with the cause condition_error
  const asked = pickAskVerdict(entries, ruleCall);

  if (asked !== null) {
    return buildDecision(
      run,
      6,
      {
        outcome: 'ask',
        cause: asked.isErroredDeny ? 'condition_error' : 'ask_rule',
        verdict: asked.verdict,
      },
      null,
    );
  }

  progress.stage = 7;

  // a tool whose act lands where its destination says is never allowed with no destination
  const isDestinationless =
    declaration.requiresDestination === true && call.destinations.length === 0;

  const allowed = isDestinationless ? null : pickEntry('allow');

  if (allowed !== null) {
    return buildDecision(run, 7, { outcome: 'allow', verdict: allowed }, null);
  }

  progress.stage = 8;

  if (declaration.effects.includes('memory_write') && !isActionHeldMemoryTool(call.tool)) {
    return buildDecision(run, 8, { outcome: 'gate' }, null);
  }

  progress.stage = 9;

  return buildDecision(run, 9, { outcome: 'ask', cause: 'no_rule' }, null);
}

function toLegacyEntry(entry: RuleEntry): RuleEntry {
  return { ...entry, rule: { ...entry.rule, destinations: [...legacyDestinations] } };
}

function buildRuleCall(run: StageInput, facts: readonly DestinationFacts[]): RuleCall {
  return {
    tool: run.call.tool,
    effects: run.declaration.effects,
    context: run.call.context,
    task: run.call.definitionID,
    args: run.call.args,
    contentArgs: run.declaration.content.map((name) => name.split(/[.[]/u, 1)[0] ?? name),
    destinations: run.call.destinations.map((destination) => destination.value),
    destinationFacts: facts,
    sources: run.call.sources,
    ...(run.call.entryGroup === undefined ? {} : { entryGroup: run.call.entryGroup }),
    at: run.call.at,
  };
}

interface EntryVerdict {
  readonly entry: RuleEntry;
  readonly others: readonly string[];
}

function makeEntryPicker(
  entries: readonly RuleEntry[],
  ruleCall: RuleCall,
): (outcome: RuleOutcome) => EntryVerdict | null {
  return (outcome) => {
    const rules: readonly Rule[] = entries
      .filter((entry) => entry.rule.outcome === outcome)
      .map((entry) => entry.rule);

    const verdict = pickRuleOutcome(rules, ruleCall);
    const entry = entries.find((candidate) => candidate.id === verdict?.ruleID);

    return verdict === null || entry === undefined ? null : { entry, others: verdict.others };
  };
}

interface Verdict {
  readonly outcome: PolicyOutcome;
  readonly verdict?: EntryVerdict;
  readonly cause?: AskCause;
}

function buildDecision(
  run: StageRun,
  stage: PolicyStage,
  verdict: Verdict,
  sentence: string | null,
): PolicyDecision {
  const call = run.call;
  const conditionErrors = collectConditionErrors(run.entries, run.ruleCall);

  const detail: DecisionDetail = {
    outcome: verdict.outcome,
    stage,
    rule:
      verdict.verdict === undefined
        ? null
        : {
            id: verdict.verdict.entry.id,
            revision: verdict.verdict.entry.revision,
            others: verdict.verdict.others,
          },
    ...(verdict.cause === undefined ? {} : { cause: verdict.cause }),
    destinations: call.destinations.map((destination) => ({ value: destination.value })),
    snapshot: call.snapshot,
    ...(conditionErrors.length === 0 ? {} : { conditionErrors }),
  };

  const naming =
    verdict.outcome === 'allow' && verdict.verdict !== undefined ? listNamingRules(run) : [];

  return {
    decision: detail,
    sentence,
    ...(verdict.outcome === 'ask' ? { effects: run.declaration.effects } : {}),
    ...(naming.length === 0 ? {} : { namingRules: naming }),
    ...(run.declaration.effects.includes('memory_write')
      ? {
          memoryWrite: {
            allowing: listAllowingRules(run),
            ...(isActionHeldMemoryTool(run.call.tool) ? { holdsAsAction: true as const } : {}),
          },
        }
      : {}),
  };
}

// Every rule whose condition errored on the call, whatever its outcome, by ID.
function collectConditionErrors(
  entries: readonly RuleEntry[],
  ruleCall: RuleCall,
): readonly ConditionError[] {
  return entries
    .toSorted((left, right) => (left.id < right.id ? -1 : 1))
    .flatMap((entry) => {
      const matched = entry.rule.cel === undefined ? null : matchRule(entry.rule, ruleCall);

      return matched?.kind === 'error'
        ? [
            {
              ruleID: entry.id,
              outcome: entry.rule.outcome,
              revision: entry.revision,
              code: matched.code,
              ...(matched.missing === undefined || ruleCall.contentArgs.includes(matched.missing)
                ? {}
                : { missing: matched.missing }),
            },
          ]
        : [];
    });
}

// A pattern such as * matches every tool, so only the exact name lets a rule speak for one tool.
function listNamingRules(run: StageRun): readonly NamingRule[] {
  return listMatchedAllowEntries(run)
    .filter((entry) => isToolNamed(entry.rule, run.call.tool))
    .map((entry) => ({ id: entry.id, revision: entry.revision }));
}

function listMatchedAllowEntries(run: StageRun): readonly RuleEntry[] {
  const matched = run.entries.filter(
    (entry) => entry.rule.outcome === 'allow' && isRuleMatch(entry.rule, run.ruleCall),
  );

  return matched
    .map((entry) => entry.id)
    .toSorted()
    .flatMap((id) => matched.find((entry) => entry.id === id) ?? []);
}

// In the order pickRuleOutcome names a rule, so the first is the rule the decision names.
function listAllowingRules(run: StageRun): readonly AllowingRule[] {
  return listMatchedAllowEntries(run).map((entry) => ({
    id: entry.id,
    revision: entry.revision,
    checks: entry.rule.checks ?? [],
  }));
}

interface AskVerdict {
  readonly verdict: EntryVerdict;
  readonly isErroredDeny: boolean;
}

// A deny rule whose condition errored decides the ask ahead of any ask rule, whatever the IDs. The
// lowest ID among those decides, or among the matching ask rules when no deny errored, and the
// others are listed.
function pickAskVerdict(entries: readonly RuleEntry[], ruleCall: RuleCall): AskVerdict | null {
  const erroredDenies = entries
    .filter(
      (entry) => entry.rule.outcome === 'deny' && matchRule(entry.rule, ruleCall).kind === 'error',
    )
    .toSorted(compareByID);

  const asks = entries
    .filter((entry) => entry.rule.outcome === 'ask' && isRuleMatch(entry.rule, ruleCall))
    .toSorted(compareByID);

  const [first, ...rest] = [...erroredDenies, ...asks];

  return first === undefined
    ? null
    : {
        verdict: { entry: first, others: rest.map((entry) => entry.id) },
        isErroredDeny: erroredDenies.length > 0,
      };
}

function compareByID(left: RuleEntry, right: RuleEntry): number {
  return left.id < right.id ? -1 : 1;
}
