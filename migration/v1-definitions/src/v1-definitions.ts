import { UnreadableEventError } from '@heynixie/events';
import type { EventEnvelope, EventLog, JsonObject } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { mintImportShortIDs } from '@heynixie/kernel/import';
import { SKILL_SHORT_ID_PREFIX, SKILL_SUBJECT_TYPE } from '@heynixie/skills';
import { buildSkillVersion, parseSkillBody } from '@heynixie/skills/import';
import type { SkillBody } from '@heynixie/skills/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { DEFINITIONS_TABLES, collectDefinitionsPlan } from './collect-definitions-plan.ts';
import { collectSkillMismatches } from './collect-skill-mismatches.ts';
import type { StagedSkillRow } from './collect-skill-mismatches.ts';
import { buildSkillRecords } from './convert/build-skill-records.ts';
import { collectConversionPlan } from './convert/collect-conversion-plan.ts';
import { pickConversionOutcome } from './convert/pick-conversion-outcome.ts';
import type { ConversionOutcome } from './convert/pick-conversion-outcome.ts';
import { readDefinitionsFolder } from './read-definitions-folder.ts';
import { readV1DefinitionsSource } from './read-v1-definitions-source.ts';
import type { ConversionAct, DefinitionsPlan } from './types.ts';

export interface V1DefinitionsOptions {
  // The owner's definitions folder at the revision v1 last seeded, or null for a v1 that never
  // seeded any.
  readonly definitionsDir: string | null;
}

// Imports the skills the assistant wrote in v1 as history, and converts the owner's persona, prompt
// overrides and skills from the definitions folder through v2's own operations, as the owner. The
// folder must hold the files v1 last seeded, or the import refuses.
export function v1Definitions(options: V1DefinitionsOptions): FeatureImporter {
  return {
    name: 'definitions',
    tables: DEFINITIONS_TABLES,
    check: async (source) => {
      const plan = await readPlan(source, options);

      return plan.refusals;
    },
    run: async (source, target) => {
      const plan = await readPlan(source, options);

      return runDefinitionsImport(plan, target);
    },
    convert: async (source, session) => {
      const plan = await readPlan(source, options);

      return runConversion(options, plan, session);
    },
    verify: async (source, target) => {
      const plan = await readPlan(source, options);

      const staged = await target.read(async (tx, log) => ({
        written: await readStagedSkills(tx, log, target.actors.assistantID),
        owned: await readStagedSkills(tx, log, target.actors.ownerID),
      }));

      // The conversion writes the owner's other skills, so the rows of those aren't strays.
      const behind = staged.owned.filter((row) =>
        plan.stoodInFor.some((skill) => skill.name === row.name),
      );

      return [
        ...collectSkillMismatches(plan.skills, staged.written),
        ...collectSkillMismatches(plan.stoodInFor, behind),
      ];
    },
  };
}

// A source missing a column the importer reads, or holding a value of the wrong type, is damaged.
// Check reports it as a refusal, so the import stops before any write.
async function readPlan(source: V1Source, options: V1DefinitionsOptions): Promise<DefinitionsPlan> {
  const folder = await readDefinitionsFolder(options.definitionsDir);

  try {
    return collectDefinitionsPlan(readV1DefinitionsSource(source), folder);
  } catch (error) {
    if (
      !(error instanceof TypeError) &&
      !(error instanceof Error && error.name === 'SQLiteError')
    ) {
      throw error;
    }

    return {
      skills: [],
      stoodInFor: [],
      uncovered: [],
      refusals: [
        {
          code: 'source-damaged',
          detail: `the v1 definitions tables can't be read: ${error.message}. Restore the v1 data from a backup taken by v1, and import again.`,
        },
      ],
      excluded: [],
      accounted: {},
    };
  }
}

async function runDefinitionsImport(
  plan: DefinitionsPlan,
  target: StagedStore,
): Promise<ImportReport> {
  if (plan.refusals.length > 0) {
    throw new Error(
      `run called on a source that check refused: ${plan.refusals.map((refusal) => refusal.code).join(', ')}`,
    );
  }

  // v1 gave a written skill no short ID, so each gets a random one in the kernel's form.
  const result = await target.write(async (tx, log) => {
    const newShortID = await mintImportShortIDs(tx, log, {
      prefix: SKILL_SHORT_ID_PREFIX,
      count: plan.stoodInFor.length + plan.skills.length,
      ids: { bytes: (count) => crypto.getRandomValues(new Uint8Array(count)) },
    });

    const identity = {
      ownerID: target.actors.ownerID,
      eventIDOf: (sequence: number) => target.eventIDOf(sequence),
      newID: () => crypto.randomUUID(),
      newShortID,
    };

    const records = [
      ...plan.stoodInFor.flatMap((skill) =>
        buildSkillRecords(skill, { ...identity, writerID: target.actors.ownerID }),
      ),
      ...plan.skills.flatMap((skill) =>
        buildSkillRecords(skill, { ...identity, writerID: target.actors.assistantID }),
      ),
    ];

    return importEvents(tx, log, records);
  });

  if (result.kind === 'refused') {
    throw new Error(
      `the event log refused an imported skill event (${result.reason}): ${result.detail}`,
    );
  }

  return {
    counts: {
      writtenSkills: plan.skills.filter((skill) => skill.retiredAtMs === null).length,
      retiredSkills: plan.skills.filter((skill) => skill.retiredAtMs !== null).length,
    },
    accounted: plan.accounted,
    excluded: plan.excluded,
  };
}

async function runConversion(
  options: V1DefinitionsOptions,
  definitions: DefinitionsPlan,
  session: ConversionSession,
): Promise<ConversionReport> {
  const imported = new Set(definitions.stoodInFor.map((skill) => skill.name));

  const folder = await readDefinitionsFolder(options.definitionsDir);

  if (folder.kind === 'unreadable') {
    return {
      applied: [],
      pending: [],
      unrepresentable: [],
      refusals: [
        {
          code: 'definitions-folder-unreadable',
          detail: `the definitions folder ${folder.path} can't be read (${folder.reason}). Give a folder the import can read, at the revision v1 last seeded.`,
        },
      ],
    };
  }

  const plan =
    folder.kind === 'read'
      ? collectConversionPlan(folder.files)
      : { acts: [], unrepresentable: [] };

  const outcomes = await runActs(plan.acts, imported, session);

  return {
    applied: outcomes.flatMap((outcome) => (outcome.bucket === 'applied' ? [outcome.item] : [])),
    pending: outcomes.flatMap((outcome) => (outcome.bucket === 'pending' ? [outcome.item] : [])),
    unrepresentable: [
      ...definitions.uncovered,
      ...plan.unrepresentable,
      ...outcomes.flatMap((outcome) =>
        outcome.bucket === 'unrepresentable' ? [outcome.item] : [],
      ),
    ],
  };
}

// One act at a time, in plan order, so each later act sees what the earlier ones wrote. A skill that the
// import already wrote as history needs no act.
async function runActs(
  acts: readonly ConversionAct[],
  imported: ReadonlySet<string>,
  session: ConversionSession,
): Promise<readonly ConversionOutcome[]> {
  const outcomes: ConversionOutcome[] = [];

  for (const act of acts) {
    if (act.operation === 'skills.write' && imported.has(act.input.name)) {
      outcomes.push({ bucket: 'applied', item: { what: act.what, detail: 'converted' } });
      continue;
    }

    const result = await session.act('owner', act.operation, act.input);

    outcomes.push(pickConversionOutcome(act.what, result));
  }

  return outcomes;
}

// Each skill that one actor wrote first, from the log: its name and content hash from its latest
// body, and whether its last retire or restore left it retired.
async function readStagedSkills(
  tx: ReadTransaction,
  log: EventLog,
  writerID: string,
): Promise<readonly StagedSkillRow[]> {
  const events = await readSkillEvents(tx, log);

  const items = Map.groupBy(events, (envelope) => envelope.subject.id);
  const rows: StagedSkillRow[] = [];

  for (const itemEvents of items.values()) {
    if (itemEvents[0]?.actorID !== writerID) {
      continue;
    }

    const row = await readStagedSkill(tx, log, itemEvents);

    rows.push(row);
  }

  return rows;
}

async function readSkillEvents(
  tx: ReadTransaction,
  log: EventLog,
): Promise<readonly EventEnvelope[]> {
  const events: EventEnvelope[] = [];
  let afterSeq = 0;

  for (;;) {
    const page = await log.read(tx, { afterSeq, limit: 500 });

    events.push(...page.filter((envelope) => envelope.subject.type === SKILL_SUBJECT_TYPE));

    const last = page.at(-1);

    if (last === undefined) {
      return events;
    }

    afterSeq = last.seq;
  }
}

async function readStagedSkill(
  tx: ReadTransaction,
  log: EventLog,
  events: readonly EventEnvelope[],
): Promise<StagedSkillRow> {
  const bodyEvent = events.findLast((envelope) => /-(?:written|edited)$/u.test(envelope.kind));
  const flagEvent = events.findLast((envelope) => /-(?:retired|restored)$/u.test(envelope.kind));
  const read = bodyEvent === undefined ? null : await log.readPayload(tx, bodyEvent.eventID);

  const body =
    bodyEvent !== undefined && read?.kind === 'present'
      ? pickReadableBody(bodyEvent.kind, read.payload)
      : null;

  const checked = body === null ? null : buildSkillVersion(body.name, body.files);

  return {
    name: body?.name ?? `unreadable ${events[0]?.subject.id ?? ''}`,
    version: checked?.kind === 'checked' ? checked.version : 'unreadable',
    state: flagEvent?.kind.endsWith('-retired') === true ? 'retired' : 'active',
  };
}

// Null for a body that skills can't read, which the check then reports as a mismatch.
function pickReadableBody(eventKind: string, payload: JsonObject): SkillBody | null {
  try {
    return parseSkillBody(eventKind, payload);
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
