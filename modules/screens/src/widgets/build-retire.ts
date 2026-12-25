import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { INSTANCE_KINDS, INSTANCE_TYPE, REVISION_IMPACT, WIDGET_TYPE } from '../constants.ts';
import type { ScreensKit } from '../define-screens-kit.ts';
import { refusals } from '../operations/constants.ts';
import { describeScreensRefusal } from '../operations/describe-screens-refusal.ts';
import { readInstanceRows } from '../state/read-instance-rows.ts';
import type { ScreensParts, ScreensRead } from '../types.ts';
import { findTargetIssue } from './find-target-issue.ts';
import { readPlaces } from './read-places.ts';
import { readRevision } from './read-revision.ts';
import { targetInput } from './target-input.ts';
import type { Target } from './target-input.ts';
import { toTargetSubject } from './to-target-subject.ts';

const input = z.strictObject(targetInput);
const outputSchema = z.null();
const refusalSchema = z.discriminatedUnion('kind', [refusals.missing, refusals.inUse]);

export function buildRetire(kit: ScreensKit, parts: ScreensParts) {
  const readStep = async (tx: ScreensRead, target: Target) => {
    const found = await readTarget(tx, parts, target);

    if (found === null) {
      return refuse({ kind: 'missing' });
    }

    const places = await readPlaces(tx, parts);

    const uses = [
      ...found.activeNames.map((name) => `${name} is not retired`),
      ...places
        .filter((place) => found.instanceIDs.includes(place.instanceID))
        .map((place) => place.words),
    ];

    return uses.length === 0
      ? ({ kind: 'ready', found } as const)
      : refuse({ kind: 'in-use', places: [...new Set(uses)] });
  };

  return kit.operation({
    description:
      'Puts a widget or one instance out of the way. Use it for one that no screen should show again. Retire each instance of a widget before the widget. It refuses an instance that a screen or a saved layout still holds, and says where. Everything of it stays, and screens_restore brings it back.',
    input,
    output: outputSchema,
    refusal: refusalSchema,
    describeRefusal: describeScreensRefusal,
    check: async (given, tx) => {
      const issue = findTargetIssue(given);

      if (issue !== undefined) {
        return issue;
      }

      const step = await readStep(tx, given);

      return step.kind === 'refused' ? step : undefined;
    },
    impact: (given) => ({ ...REVISION_IMPACT, uses: [toTargetSubject(given)] }),
    describe: async (given, tx) => {
      const found = await readTarget(tx, parts, given);

      return { sentence: `Retire ${found?.name ?? 'a widget'}`, fields: [] };
    },
    apply: async (tx, given) => {
      const step = await readStep(tx, given);

      if (step.kind === 'refused') {
        return step;
      }

      const found = step.found;

      if (found.isRetired) {
        return done(null);
      }

      if (found.kind === 'instance') {
        await tx.append({
          kind: INSTANCE_KINDS.retired,
          subject: { type: INSTANCE_TYPE, id: found.id },
          clear: { widgetID: found.widgetID },
        });
      } else {
        await parts.versions.retire(tx, { type: WIDGET_TYPE, id: found.id }, found.revision);
      }

      return done(null);
    },
  });
}

type FoundTarget = {
  readonly id: string;
  readonly name: string;
  readonly isRetired: boolean;

  // those that count as a use of it
  readonly instanceIDs: readonly string[];

  // the instances of a widget that go before it does
  readonly activeNames: readonly string[];
} & (
  | { readonly kind: 'widget'; readonly revision: number }
  | { readonly kind: 'instance'; readonly widgetID: string }
);

async function readTarget(
  tx: ScreensRead,
  parts: Pick<ScreensParts, 'versions'>,
  target: Target,
): Promise<FoundTarget | null> {
  if (target.widgetID === undefined) {
    const [instance] = await readInstanceRows(tx, { instanceIDs: [target.instanceID ?? ''] });

    return instance === undefined
      ? null
      : {
          kind: 'instance',
          id: instance.instanceID,
          name: instance.name,
          isRetired: instance.isRetired,
          instanceIDs: [instance.instanceID],
          activeNames: [],
          widgetID: instance.widgetID,
        };
  }

  const revision = await readRevision(tx, parts.versions, target.widgetID);
  const instances = await readInstanceRows(tx, { widgetID: target.widgetID });

  return revision === null
    ? null
    : {
        kind: 'widget',
        id: target.widgetID,
        name: revision.body.name,
        isRetired: revision.isRetired,
        instanceIDs: instances.map((instance) => instance.instanceID),
        activeNames: instances
          .filter((instance) => !instance.isRetired)
          .map((instance) => instance.name),
        revision: revision.revision,
      };
}
