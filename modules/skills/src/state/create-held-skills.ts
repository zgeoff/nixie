import { UnreadableEventError } from '@heynixie/kernel';
import type { JsonObject, MemoryProjection } from '@heynixie/kernel';
import { parseVersionsClear } from '@heynixie/versions';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import type { ListedSkill, Skill } from '../types.ts';
import { parseSkillBody } from './parse-skill-body.ts';

export interface HeldSkills {
  readonly projection: MemoryProjection;

  // every skill of both layers, retired ones too
  readonly list: () => readonly ListedSkill[];
}

interface Held {
  readonly seq: number;
  readonly bodyEventID: string;

  // the actor of the item's first write, whose layer the skill is in
  readonly writerID: string;

  // true once the body it holds is erased, until a later version arrives
  readonly erased: boolean;
  readonly skill: Omit<ListedSkill, 'layer'>;
}

interface Unheld {
  readonly writerID: string;
  readonly state: 'active' | 'retired';
}

const PREFIX = `${SKILL_SUBJECT_TYPE}-`;

// Each skill's instructions and paths, held after each commit and rebuilt by the replay at start.
// The layer is the first writer's.
export function createHeldSkills(assistantActorID: string): HeldSkills {
  const held = new Map<string, Held>();

  // items whose first version the replay erased before any body arrived
  const unheld = new Map<string, Unheld>();

  return {
    list: () => {
      const listed: ListedSkill[] = [];

      for (const entry of held.values()) {
        if (entry.erased) {
          continue;
        }

        const layer = entry.writerID === assistantActorID ? 'assistant' : 'owner';

        listed.push({ ...entry.skill, layer });
      }

      return listed;
    },
    projection: {
      name: 'skills.skill-held',
      kinds: ['written', 'edited', 'retired', 'restored'].map((suffix) => `${PREFIX}${suffix}`),
      apply: (event) => {
        const before = held.get(event.subject.id);

        if (before !== undefined && event.seq <= before.seq) {
          return;
        }

        const number = parseVersionsClear(event.kind, event.clear).version;
        const change = event.kind.slice(PREFIX.length);

        if (change === 'retired' || change === 'restored') {
          const waiting = unheld.get(event.subject.id);

          if (before === undefined && waiting !== undefined) {
            unheld.set(event.subject.id, {
              ...waiting,
              state: change === 'retired' ? 'retired' : 'active',
            });
          }

          if (before !== undefined) {
            held.set(event.subject.id, {
              ...before,
              seq: event.seq,
              skill: {
                ...before.skill,
                number,
                state: change === 'retired' ? 'retired' : 'active',
              },
            });
          }

          return;
        }

        const skill = pickReadableSkill(event.kind, event.data);

        if (skill === null) {
          held.delete(event.subject.id);

          return;
        }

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
            number,
            name: skill.name,
            description: skill.description,
            version: skill.version,
            coveredTools: skill.coveredTools,
            body: skill.body,
            files: [...skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
          },
        });
      },

      // The replay feeds an erased version to forget alone, in its place among the others. The item
      // stays, hidden, so a later version keeps the first writer and the state it had live.
      forget: (event) => {
        const before = held.get(event.subject.id);
        const isBody = /-(?:written|edited)$/u.test(event.kind);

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
    },
  };
}

// Null for a version that this release can't read, or whose files no longer pass the checks. The
// index leaves that skill out and keeps the others.
function pickReadableSkill(eventKind: string, payload: JsonObject): Skill | null {
  try {
    const body = parseSkillBody(eventKind, payload);
    const checked = checkWrittenSkill(body.name, body.files);

    return checked.kind === 'checked' ? checked.skill : null;
  } catch (error) {
    if (error instanceof UnreadableEventError) {
      return null;
    }

    throw error;
  }
}
