import type { EventEnvelope, EventLog } from '@heynixie/events';
import { importEvents } from '@heynixie/events/import';
import { SKILL_SUBJECT_TYPE } from '@heynixie/skills';
import { buildSkillVersion } from '@heynixie/skills/import';
import type { ReadTransaction } from '@heynixie/storage';
import type {
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  ImportReport,
  StagedStore,
  V1Source,
} from '@heynixie/v1-import/extension';
import { isRecord } from '@zgeoff/std';
import { DEFINITIONS_TABLES, collectDefinitionsPlan } from './collect-definitions-plan.ts';
import { collectSkillMismatches } from './collect-skill-mismatches.ts';
import type { StagedSkillRow } from './collect-skill-mismatches.ts';
import { SKILL_SHORT_ID_PREFIX } from './constants.ts';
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
    convert: (_source, session) => runConversion(options, session),
    verify: async (source, target) => {
      const plan = await readPlan(source, options);

      const staged = await target.read((tx, log) =>
        readStagedSkills(tx, log, target.actors.assistantID),
      );

      return collectSkillMismatches(plan.skills, staged);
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

  const shortIDs = new Set<string>();

  const records = plan.skills.flatMap((skill) =>
    buildSkillRecords(skill, {
      assistantID: target.actors.assistantID,
      eventIDOf: (sequence) => target.eventIDOf(sequence),
      newID: () => crypto.randomUUID(),
      newShortID: () => pickFreeShortID(shortIDs),
    }),
  );

  const result = await target.write((tx, log) => importEvents(tx, log, records));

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

const SHORT_ID_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

// v1 gave a written skill no short ID, so each gets a random one in the skills feature's form.
function pickFreeShortID(taken: Set<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4));

    const id = [...bytes].reduce(
      (built, byte) => built + SHORT_ID_ALPHABET.charAt(byte % SHORT_ID_ALPHABET.length),
      SKILL_SHORT_ID_PREFIX,
    );

    if (!taken.has(id)) {
      taken.add(id);

      return id;
    }
  }
}

async function runConversion(
  options: V1DefinitionsOptions,
  session: ConversionSession,
): Promise<ConversionReport> {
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

  const outcomes = await runActs(plan.acts, session);

  return {
    applied: outcomes.flatMap((outcome) => (outcome.bucket === 'applied' ? [outcome.item] : [])),
    pending: outcomes.flatMap((outcome) => (outcome.bucket === 'pending' ? [outcome.item] : [])),
    unrepresentable: [
      ...plan.unrepresentable,
      ...outcomes.flatMap((outcome) =>
        outcome.bucket === 'unrepresentable' ? [outcome.item] : [],
      ),
    ],
  };
}

// One act at a time, in plan order, so each later act sees what the earlier ones wrote.
async function runActs(
  acts: readonly ConversionAct[],
  session: ConversionSession,
): Promise<readonly ConversionOutcome[]> {
  const outcomes: ConversionOutcome[] = [];

  for (const act of acts) {
    const result = await session.act('owner', act.operation, act.input);

    outcomes.push(pickConversionOutcome(act.what, result));
  }

  return outcomes;
}

// Each skill in the assistant's layer, from the log: its name and content hash from its latest
// body, and whether its last retire or restore left it retired.
async function readStagedSkills(
  tx: ReadTransaction,
  log: EventLog,
  assistantID: string,
): Promise<readonly StagedSkillRow[]> {
  const events = await readSkillEvents(tx, log);

  const items = Map.groupBy(events, (envelope) => envelope.subject.id);
  const rows: StagedSkillRow[] = [];

  for (const itemEvents of items.values()) {
    if (itemEvents[0]?.actorID !== assistantID) {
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
  const body = read?.kind === 'present' ? read.payload['body'] : null;
  const name = isRecord(body) ? body['name'] : null;
  const files = isRecord(body) ? body['files'] : null;

  const checked =
    typeof name === 'string' &&
    isRecord(files) &&
    Object.values(files).every((text) => typeof text === 'string')
      ? buildSkillVersion(
          name,
          Object.fromEntries(
            Object.entries(files).flatMap(([path, text]) =>
              typeof text === 'string' ? [[path, text]] : [],
            ),
          ),
        )
      : null;

  return {
    name: typeof name === 'string' ? name : `unreadable ${events[0]?.subject.id ?? ''}`,
    version: checked?.kind === 'checked' ? checked.version : 'unreadable',
    state: flagEvent?.kind.endsWith('-retired') === true ? 'retired' : 'active',
  };
}
