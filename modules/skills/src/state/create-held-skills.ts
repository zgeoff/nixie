import type { MemoryProjection } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';
import { checkWrittenSkill } from '../definitions/check-written-skill.ts';
import { skillBodySchema } from '../schema/skill-body-schema.ts';
import type { ListedSkill } from '../types.ts';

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
// The layer is the first writer's; the replay can run before the assistant's actor is bound, so each
// list reads the actor's ID afresh.
export function createHeldSkills(readAssistantActorID: () => string): HeldSkills {
  const held = new Map<string, Held>();

  // items whose first version the replay erased before any body arrived
  const unheld = new Map<string, Unheld>();

  return {
    list: () => {
      const assistantActorID = readAssistantActorID();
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

        const number = pickVersionNumber(event.clear);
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
                number: number ?? before.skill.number,
                state: change === 'retired' ? 'retired' : 'active',
              },
            });
          }

          return;
        }

        const data = isRecord(event.data) ? event.data['body'] : null;
        const parsed = skillBodySchema.safeParse(data);

        const checked = parsed.success
          ? checkWrittenSkill(parsed.data.name, parsed.data.files)
          : null;

        if (checked?.kind !== 'checked' || number === null) {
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
            name: checked.skill.name,
            description: checked.skill.description,
            version: checked.skill.version,
            coveredTools: checked.skill.coveredTools,
            body: checked.skill.body,
            files: [...checked.skill.files.keys()].filter((path) => path !== 'SKILL.md').toSorted(),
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

function pickVersionNumber(clear: unknown): number | null {
  const versions = isRecord(clear) ? clear['versions'] : null;
  const version = isRecord(versions) ? versions['version'] : null;

  return typeof version === 'number' ? version : null;
}
