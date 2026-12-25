import { UnreadableEventError, parseStored } from '@heynixie/kernel';
import type { JsonObject, MemoryProjection } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';
import { SKILL_SUBJECT_TYPE, SWITCHED_KIND } from '../constants.ts';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import { skillBodyClearSchema } from '../schema/skill-body-clear-schema.ts';
import type { SkillBodyClear } from '../schema/skill-body-clear-schema.ts';
import { skillStateClearSchema } from '../schema/skill-state-clear-schema.ts';
import { switchedClearSchema } from '../schema/switched-clear-schema.ts';
import type {
  AnySkill,
  IncludedSkill,
  ListedSkill,
  Skill,
  SkillChange,
  SkillToInclude,
  SkillWithChanges,
  SkillsOptions,
} from '../types.ts';
import { buildIncludedSkills } from './build-included-skills.ts';
import { parseSkillBody } from './parse-skill-body.ts';
import { toFileList } from './to-file-list.ts';

export interface HeldSkills {
  readonly projection: MemoryProjection;

  // every skill that somebody wrote, retired ones too
  readonly list: () => readonly ListedSkill[];

  // the same skills, and those that features bring
  readonly listAll: () => readonly AnySkill[];

  // the same skills, each with every change of it
  readonly listWithChanges: () => readonly SkillWithChanges[];
}

interface Held {
  readonly seq: number;
  readonly bodyEventID: string;

  // the actor of the item's first write, whose layer the skill is in
  readonly writerID: string;

  // true once the body it holds is erased, until a later version arrives
  readonly erased: boolean;
  readonly skill: Omit<ListedSkill, 'layer' | 'isOn'>;
  readonly changes: readonly SkillChange[];
}

interface Unheld {
  readonly writerID: string;
  readonly state: 'active' | 'retired';
}

interface Switch {
  readonly seq: number;
  readonly isOn: boolean;
}

type ProjectedEvent = Parameters<MemoryProjection['apply']>[0];

const PREFIX = `${SKILL_SUBJECT_TYPE}-`;

// Each skill's instructions, paths and changes, and the switches, held after each commit and rebuilt by
// the replay at start. The layer is the first writer's.
export function createHeldSkills(
  isOwner: SkillsOptions['isOwner'],
  brought: readonly SkillToInclude[] = [],
): HeldSkills {
  const included = buildIncludedSkills(brought);

  const held = new Map<string, Held>();

  // items whose first version the replay erased before any body arrived
  const unheld = new Map<string, Unheld>();

  // The last press for each skill, by its ID or the name of one that a feature brings. With none, a
  // written skill is on, and one that a feature brings is off.
  const switches = new Map<string, Switch>();

  const listWithChanges = (): readonly SkillWithChanges[] =>
    [...held.values()]
      .filter((entry) => !entry.erased)
      .map((entry) => ({
        skill: {
          ...entry.skill,
          layer: isOwner({ id: entry.writerID }) ? 'yours' : 'assistant',
          isOn: switches.get(entry.skill.item.id)?.isOn ?? true,
        },
        changes: entry.changes,
      }));

  const applySwitch = (event: ProjectedEvent) => {
    const clear = parseStored(event.kind, switchedClearSchema, event.clear);

    for (const key of [
      ...clear.skillIDs,
      ...(clear.included === undefined ? [] : [clear.included]),
    ]) {
      if (event.seq > (switches.get(key)?.seq ?? -1)) {
        switches.set(key, { seq: event.seq, isOn: clear.isOn });
      }
    }
  };

  // A retirement or a restore keeps the version and its text.
  const applyState = (event: ProjectedEvent, before: Held | undefined) => {
    const clear = parseVersionsClear(event.kind, event.clear);
    const isRetired = clear.change === 'retire';
    const state = isRetired ? 'retired' : 'active';

    // The assistant can't retire a skill with your words, and can't restore one that you retired. So
    // when it brings one back, it wrote the skill anew.
    const isWrittenAnew = !isRetired && !isOwner({ id: event.actorID });
    const waiting = unheld.get(event.subject.id);

    if (before === undefined && waiting !== undefined) {
      unheld.set(event.subject.id, { ...waiting, state });
    }

    if (before !== undefined) {
      held.set(event.subject.id, {
        ...before,
        seq: event.seq,
        skill: {
          ...before.skill,
          number: clear.version,
          state,
          isUserWorded: before.skill.isUserWorded && !isWrittenAnew,
          isRetiredByYou: isRetired ? isOwner({ id: event.actorID }) : before.skill.isRetiredByYou,
        },
        changes: [...before.changes, buildStateChange(event, before.skill.version)],
      });
    }
  };

  const applyBody = (event: ProjectedEvent, before: Held | undefined) => {
    const skill = pickReadableSkill(event.kind, event.data);

    if (skill === null) {
      held.delete(event.subject.id);

      return;
    }

    const clear = parseStored(event.kind, skillBodyClearSchema, event.clear);
    const change = buildBodyChange(event, clear, skill.version);
    const waiting = unheld.get(event.subject.id);

    unheld.delete(event.subject.id);

    held.set(event.subject.id, {
      seq: event.seq,
      bodyEventID: event.eventID,
      erased: false,
      writerID: before?.writerID ?? waiting?.writerID ?? event.actorID,
      skill: {
        item: event.subject,
        state: before?.skill.state ?? waiting?.state ?? 'active',
        number: change.number,
        name: skill.name,
        description: skill.description,
        version: skill.version,
        coveredTools: skill.coveredTools,
        body: skill.body,
        files: [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
        isUserWorded: clear.isUserWorded || before?.skill.isUserWorded === true,
        isRetiredByYou: before?.skill.isRetiredByYou ?? false,
      },
      changes: [...(before?.changes ?? []), change],
    });
  };

  const list = () => listWithChanges().map((entry) => entry.skill);

  const withSwitch = (skill: Omit<IncludedSkill, 'isOn'>): IncludedSkill => ({
    ...skill,
    isOn: switches.get(skill.name)?.isOn ?? false,
  });

  return {
    list,
    listAll: () => [...list(), ...[...included.values()].map((skill) => withSwitch(skill))],
    listWithChanges,
    projection: {
      name: 'skills.skill-held',
      kinds: [
        ...['written', 'edited', 'retired', 'restored'].map((suffix) => `${PREFIX}${suffix}`),
        SWITCHED_KIND,
      ],
      apply: (event) => {
        if (event.kind === SWITCHED_KIND) {
          applySwitch(event);

          return;
        }

        const before = held.get(event.subject.id);

        if (before !== undefined && event.seq <= before.seq) {
          return;
        }

        if (isBodyKind(event.kind)) {
          applyBody(event, before);
        } else {
          applyState(event, before);
        }
      },

      // The replay feeds an erased version to forget alone, in its place among the others. The item
      // stays, hidden, so a later version keeps the first writer and the state it had live.
      forget: (event) => {
        const before = held.get(event.subject.id);
        const isBody = isBodyKind(event.kind);

        if (before === undefined && isBody && !unheld.has(event.subject.id)) {
          unheld.set(event.subject.id, { writerID: event.actorID, state: 'active' });
        }

        if (
          before !== undefined &&
          isBody &&
          (before.bodyEventID === event.eventID || event.seq > before.seq)
        ) {
          held.set(event.subject.id, {
            ...before,
            seq: Math.max(before.seq, event.seq),
            erased: true,
          });
        }
      },

      clear: () => {
        held.clear();
        unheld.clear();
        switches.clear();
      },
    },
  };
}

function buildStateChange(event: ProjectedEvent, version: string): SkillChange {
  const clear = parseStored(event.kind, skillStateClearSchema, event.clear);

  return {
    ...buildChange(event, version),
    actionID: clear.actionID ?? null,
    isAsked: clear.isAsked ?? false,
    isNew: false,
  };
}

// version is the content hash of what the change wrote or kept.
function buildChange(event: ProjectedEvent, version: string) {
  const clear = parseVersionsClear(event.kind, event.clear);

  // The skill type declares no flags, so versions never writes one.
  const kind = clear.change === 'flag' ? 'edit' : clear.change;

  return {
    changeID: event.eventID,
    seq: event.seq,
    atMs: event.atMs,
    actorID: event.actorID,
    kind,
    number: clear.version,
    version,
  };
}

// Null for a version that this release can't read, or whose files no longer pass the checks. The
// index leaves that skill out and keeps the others.
function pickReadableSkill(eventKind: string, payload: JsonObject): Skill | null {
  try {
    const body = parseSkillBody(eventKind, payload);
    const checked = checkWrittenSkill(body.name, toFileList(body.files));

    return checked.kind === 'checked' ? checked.skill : null;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}

function buildBodyChange(
  event: ProjectedEvent,
  clear: SkillBodyClear,
  version: string,
): SkillChange {
  return {
    ...buildChange(event, version),
    actionID: clear.actionID,
    isAsked: clear.isAsked,
    isNew: clear.isNew,
  };
}

function isBodyKind(kind: string): boolean {
  return /-(?:written|edited)$/u.test(kind);
}
