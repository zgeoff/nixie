import { legacyDestinations, toRuleForm } from '@heynixie/policy/rules';
import type { Kysely } from 'kysely';
import { isDefinitionsPath } from '../definition/is-definitions-path';
import { parseDefinitions } from '../definition/parse-definitions';
import { readDefinitionsInForce } from '../definition/read-definitions-in-force';
import { readSnapshotLegacy } from '../snapshot/read-snapshot-policy';
import type {
  ClosingDefinitionsExport,
  DefinitionRule,
  DefinitionsChange,
  DefinitionsChangeKind,
  DefinitionsRepo,
  DefinitionsTables,
  DueDefinitionsExport,
  ParsedDefinitions,
  RuntimeRule,
  StoredRule,
} from '../types';
import { buildRuleHash } from '../utils/build-rule-hash';
import { buildSHA256 } from '../utils/build-sha256';
import type { RuleStore } from '../utils/read-rule-store';
import { readRuleStore } from '../utils/read-rule-store';
import { toCanonicalJSON } from '../utils/to-canonical-json';
import { buildRuleExportChange, ruleExportBranch } from './build-rule-export-change';
import { writeRuleExportState } from './write-rule-export-state';

// Every runtime change in force goes into one pull request on one branch. Each export takes its ID
// from the changes it holds, so a new change or a resolution starts the next export, which
// rewrites the same pull request.
export function buildRuleChangeKind(): DefinitionsChangeKind {
  return {
    readDue: readDueRules,
    readClosing: readClosingRules,
    probeInForce: probeRuleExportInForce,
    probePullRequestHeld: probeRulePullRequestHeld,
    writeState: writeRuleExportState,
  };
}

async function readDueRules(db: Kysely<unknown>): Promise<readonly DueDefinitionsExport[]> {
  const current = await readRuleExport(db);

  if (current === null) {
    return [];
  }

  const row = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('rule_exports')
    .select(['state', 'attempt_started_at'])
    .where('export_id', '=', current.exportID)
    .executeTakeFirst();

  if (row !== undefined && row.state !== null && row.attempt_started_at === null) {
    return [];
  }

  return [
    {
      approvalID: current.exportID,
      branch: ruleExportBranch,
      baseHash: null,
      readSource: () =>
        Promise.resolve({
          readChange: (repo, revision) => readRuleChange(repo, revision, current.changes),
        }),
    },
  ];
}

interface RuleExport {
  readonly exportID: string;
  readonly changes: readonly RuntimeRule[];
}

async function readRuleExport(db: Kysely<unknown>): Promise<RuleExport | null> {
  const store = await readRuleStore(db);

  const left = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('runtime_rules')
    .select((eb) => eb.fn.countAll<number>().as('leftCount'))
    .where('state', '!=', 'in_force')
    .executeTakeFirstOrThrow();

  const inForce = await readDefinitionsInForce(db);

  const legacy = inForce === null ? null : await readSnapshotLegacy(db, inForce.snapshotHash);

  return buildRuleExport({
    store,
    leftCount: left.leftCount,
    seedSequence: inForce?.recordSequence ?? null,
    legacyRuleIDs: legacy?.legacyRules ?? [],
  });
}

interface RuleExportInput {
  readonly store: RuleStore;
  readonly leftCount: number;
  readonly seedSequence: number | null;

  // the allow rules that name no destinations and that the snapshot in force reads as the 3 keywords
  readonly legacyRuleIDs: readonly string[];
}

// A mandate lasts a day at most, so it never reaches the user's definitions. The ID also counts the
// changes that left force and names the seed in force, so a set or a repo that returns to an
// earlier state starts a new export in place of the closed one.
function buildRuleExport(input: RuleExportInput): RuleExport | null {
  const store = input.store;

  const legacy = new Set(input.legacyRuleIDs);

  // an allow rule that names no destinations goes to the repo with the destinations that the seed
  // reads it with, so the repo says what the rule means
  const runtime = store.runtime
    .filter((change) => change.rule?.rule.mandate === undefined)
    .map((change) => (legacy.has(change.ruleID) ? toLegacyChange(change) : change));

  const runtimeIDs = new Set(runtime.map((change) => change.ruleID));

  const named = store.definitions
    .filter((definition) => legacy.has(definition.rule.id) && !runtimeIDs.has(definition.rule.id))
    .map((definition) => buildLegacyChange(definition));

  const changes = [...runtime, ...named];

  if (changes.length === 0) {
    return null;
  }

  const paths = new Map(
    store.definitions.map((definition) => [definition.rule.id, definition.path]),
  );

  const exportID = buildSHA256(
    toCanonicalJSON({
      changes: changes.map((change) => ({
        changeID: change.changeID,
        base: change.base?.hash ?? null,
        beneath: change.beneath?.hash ?? null,
        path: paths.get(change.ruleID) ?? null,
      })),
      leftCount: input.leftCount,
      seedSequence: input.seedSequence,
    }),
  );

  return { exportID, changes };
}

function toLegacyChange(change: RuntimeRule): RuntimeRule {
  const stored = change.rule;

  if (stored === null || stored.rule.destinations !== undefined) {
    return change;
  }

  return { ...change, rule: withLegacyDestinations(stored) };
}

function withLegacyDestinations(stored: StoredRule): StoredRule {
  const rule = toRuleForm({ ...stored.rule, destinations: [...legacyDestinations] });

  return { rule, hash: buildRuleHash(rule) };
}

function buildLegacyChange(definition: DefinitionRule): RuntimeRule {
  return {
    changeID: `legacy:${definition.rule.id}`,
    ruleID: definition.rule.id,
    rule: withLegacyDestinations(definition),
    base: definition,
    beneath: definition,
    changedBy: 'nixie',
    reason: 'Wrote the destinations that the rule has always covered',
    changedAt: 0,
  };
}

async function readRuleChange(
  repo: DefinitionsRepo,
  revision: string,
  changes: readonly RuntimeRule[],
): Promise<DefinitionsChange> {
  const sizes = await repo.readFileSizes(revision);

  const paths = [...sizes.keys()].filter((path) => isDefinitionsPath(path));

  const read = await Promise.all(
    paths.map(async (path): Promise<[string, string]> => {
      const text = await repo.readFile(path, revision);

      return [path, text ?? ''];
    }),
  );

  const texts = new Map(read);
  const ruleFiles = new Map([...texts].filter(([path]) => /^rules\/.+\.ya?ml$/u.test(path)));

  const change = buildRuleExportChange({ changes, files: ruleFiles });

  // The seed refuses the whole snapshot when one file fails to parse, so a change that leaves the
  // definitions unparsable, or in a format that applies no rule file, never reaches a pull request.
  const parsed = parseTexts(new Map([...texts, ...change.files]), revision);

  if (parsed.formatVersion < 3) {
    throw new Error(
      `the definitions repo reads format ${String(parsed.formatVersion)}, which applies no rule file`,
    );
  }

  // A prompt part may sit under rules/, and its text must never take a rule block.
  if (!Bun.deepEquals(parsed.prompts, parseTexts(texts, revision).prompts)) {
    throw new Error('the rule export would change a prompt part file under rules/');
  }

  return change;
}

function parseTexts(
  texts: ReadonlyMap<string, string | null>,
  revision: string,
): ParsedDefinitions {
  const encoder = new TextEncoder();

  return parseDefinitions(
    {
      contentHash: '',
      files: new Map(
        [...texts].flatMap(([path, text]): [string, Uint8Array][] =>
          text === null ? [] : [[path, encoder.encode(text)]],
        ),
      ),
      revision,
      repository: null,
      skipped: [],
    },
    null,
  );
}

async function readClosingRules(
  db: Kysely<unknown>,
  exportID: string | null,
): Promise<readonly ClosingDefinitionsExport[]> {
  const current = await readRuleExport(db);

  const query = db
    .$extendTables<DefinitionsTables>()
    .selectFrom('rule_exports')
    .select('export_id')
    .where('export_id', '!=', current?.exportID ?? '')
    .where((eb) => eb.or([eb('state', '=', 'opened'), eb('attempt_started_at', 'is not', null)]));

  const rows = await (
    exportID === null ? query : query.where('export_id', '=', exportID)
  ).execute();

  // While a later export holds runtime changes, it rewrites the same pull request, so a close
  // leaves the branch to it. Once no change is left, the user merged them or dropped them, so only
  // a pull request still open on the branch closes.
  return rows.map((row) => ({
    approvalID: row.export_id,
    branch: ruleExportBranch,
    recordedPullRequest: null,
    isBranchRead: current === null,
  }));
}

async function probeRuleExportInForce(db: Kysely<unknown>, exportID: string): Promise<boolean> {
  const current = await readRuleExport(db);

  return current?.exportID === exportID;
}

async function probeRulePullRequestHeld(
  db: Kysely<unknown>,
  pullRequestNumber: number,
  exportID: string,
): Promise<boolean> {
  const holder = await db
    .$extendTables<DefinitionsTables>()
    .selectFrom('rule_exports')
    .select('export_id')
    .where('state', '=', 'opened')
    .where('pull_request_number', '=', pullRequestNumber)
    .where('export_id', '!=', exportID)
    .executeTakeFirst();

  return holder !== undefined;
}
