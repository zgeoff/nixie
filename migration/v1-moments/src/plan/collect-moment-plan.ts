import type { MomentBody } from '@heynixie/moments/import';
import { match } from 'ts-pattern';
import { CONVERSATION_THREAD } from '../constants.ts';
import type {
  MomentPlan,
  PlannedChange,
  PlannedMoment,
  PlannedVersion,
  Refusal,
  SkippedMoment,
  V1Moment,
  V1MomentSource,
  V1ThreadRecord,
} from '../types.ts';
import { collectStretch } from './collect-stretch.ts';
import type { V1Span } from './collect-stretch.ts';
import { parseMomentChange } from './parse-moment-change.ts';
import type { MomentChange } from './parse-moment-change.ts';

// What each v1 moment becomes. Its words are replayed from v1's records, and the result is held
// against v1's own rows, so a record that this release misreads refuses the import.
export function collectMomentPlan(source: V1MomentSource): MomentPlan {
  const moments: PlannedMoment[] = [];
  const skipped: SkippedMoment[] = [];
  const refusals: Refusal[] = [];

  for (const moment of source.moments) {
    match(planMoment(source, moment))
      .with({ kind: 'planned' }, (planned) => moments.push(planned.moment))
      .with({ kind: 'skipped' }, (left) =>
        skipped.push({ momentID: moment.momentID, reason: left.reason }),
      )
      .with({ kind: 'refused' }, (refused) =>
        refusals.push({
          code: refused.code,
          detail: `v1 moment ${moment.shortID} (${moment.momentID}) ${refused.detail}`,
        }),
      )
      .exhaustive();
  }

  return { moments, skipped, refusals };
}

export const FORGOTTEN_REASON = 'moments that v1 forgot';
export const LOST_REASON = 'moments with words that v1 lost with their key';
export const LOST_LINK_REASON = 'links to memories that did not arrive';

type Planned =
  | { readonly kind: 'planned'; readonly moment: PlannedMoment }
  | { readonly kind: 'skipped'; readonly reason: string }
  | ({ readonly kind: 'refused' } & Refusal);

const BROKEN = {
  kind: 'refused',
  code: 'moment-records-broken',
  detail:
    'has records that disagree with its row. Restore the v1 data from a backup taken by v1, and import again.',
} as const;

function planMoment(source: V1MomentSource, moment: V1Moment): Planned {
  if (moment.state === 'destroyed') {
    return { kind: 'skipped', reason: FORGOTTEN_REASON };
  }

  if (moment.state === 'destroying') {
    return {
      kind: 'refused',
      code: 'moment-forget-open',
      detail:
        'is still being forgotten. Start v1 so it finishes the forget, stop it, and import again.',
    };
  }

  const read = source.changes
    .filter((record) => record.payload['momentID'] === moment.momentID)
    .map((record) => ({ record, change: parseMomentChange(record) }));

  if (read.some((one) => one.change?.kind === 'lost')) {
    return { kind: 'skipped', reason: LOST_REASON };
  }

  const changes = read.flatMap((one) =>
    one.change === null || one.change.kind === 'lost'
      ? []
      : [{ record: one.record, change: one.change }],
  );

  const [kept, ...later] = changes;

  if (kept?.change.kind !== 'kept' || changes.length !== read.length) {
    return BROKEN;
  }

  const replayed = replayChanges(source.stretches, moment, later, {
    ...toPlannedChange(kept.record),
    body: buildFirstBody(source.stretches, moment.thread, kept.change),
  });

  const span = replayed.span ?? kept.change;

  if (
    span.firstSequence !== moment.firstSequence ||
    span.lastSequence !== moment.lastSequence ||
    (replayed.retired === null ? 'active' : 'retired') !== moment.state
  ) {
    return BROKEN;
  }

  const stretch = collectStretch(source.stretches, { ...span, thread: moment.thread });
  const links = source.links.filter((link) => link.momentID === moment.momentID);

  return {
    kind: 'planned',
    moment: {
      momentID: moment.momentID,
      shortID: moment.shortID,
      versions: replayed.versions,
      toolUses: stretch.toolUses,
      links: links
        .filter((link) => link.isItemThere)
        .flatMap((link) => {
          const record = source.changes.find((one) => one.sequence === link.sequence);

          return record === undefined ? [] : [{ ...toPlannedChange(record), itemID: link.itemID }];
        }),
      retired: replayed.retired,
      unseenMessages: stretch.unseenMessages,
      lostLinks: links.filter((link) => !link.isItemThere).length,
    },
  };
}

type ReadChange = Exclude<MomentChange, { readonly kind: 'lost' }>;

interface Replayed {
  readonly versions: readonly [PlannedVersion, ...PlannedVersion[]];
  readonly retired: PlannedChange | null;

  // The edges as they were last moved, or null when they never were.
  readonly span: Omit<V1Span, 'thread'> | null;
}

// v1 counted a link and a retirement as a version, and v2 counts neither, so the versions number anew.
function replayChanges(
  stretches: readonly V1ThreadRecord[],
  moment: V1Moment,
  changes: readonly { readonly record: V1ThreadRecord; readonly change: ReadChange }[],
  first: PlannedVersion,
): Replayed {
  const versions: [PlannedVersion, ...PlannedVersion[]] = [first];
  let body = first.body;
  let retired: PlannedChange | null = null;
  let span: Replayed['span'] = null;

  for (const entry of changes) {
    const record = entry.record;
    const change = entry.change;

    if (change.kind === 'retired') {
      retired = change.isRetired ? toPlannedChange(record) : null;
      continue;
    }

    if (change.kind === 'linked') {
      continue;
    }

    if (change.kind === 'edges') {
      span = change;
    }

    body = pickEditedBody(body, change, record.atMs, (edges) =>
      pickEdges(stretches, { ...edges, thread: moment.thread }),
    );

    versions.push({ ...toPlannedChange(record), body });
  }

  return { versions, retired, span };
}

// v1 kept the thread of a model on each record it caused, and none on the user's.
function toPlannedChange(record: V1ThreadRecord): PlannedChange {
  return { sequence: record.sequence, atMs: record.atMs, isByUser: record.thread === null };
}

type Edit = Exclude<ReadChange, { readonly kind: 'retired' | 'linked' }>;

// The model that v1 named on a reflection came with no provider, so no model of v2 passes for it and
// rewrites it.
const V1_PROVIDER = 'v1';

function pickEditedBody(
  body: MomentBody,
  edit: Edit,
  atMs: number,
  moveEdges: (span: Omit<V1Span, 'thread'>) => Partial<MomentBody>,
): MomentBody {
  return match(edit)
    .returnType<MomentBody>()
    .with({ kind: 'edges' }, (edges) => ({ ...body, ...moveEdges(edges) }))
    .with({ kind: 'kept' }, { kind: 'title' }, (title) => ({
      ...body,
      title: title.title,
      isTitleYours: title.isByUser,
    }))
    .with({ kind: 'note' }, (note) => ({
      ...body,
      note: note.text.trim() === '' ? null : { text: note.text, atMs },
    }))
    .with({ kind: 'reflection' }, (reflection) => {
      const written = {
        reflectionID: reflection.reflectionID,
        provider: V1_PROVIDER,
        model: reflection.model,
        text: reflection.text,
        atMs,
      };

      const isRewrite = body.reflections.some(
        (one) => one.reflectionID === reflection.reflectionID,
      );

      return {
        ...body,
        reflections: isRewrite
          ? body.reflections.map((one) =>
              one.reflectionID === reflection.reflectionID ? written : one,
            )
          : [...body.reflections, written],
      };
    })
    .with({ kind: 'reflection_removed' }, (removed) => ({
      ...body,
      reflections: body.reflections.filter((one) => one.reflectionID !== removed.reflectionID),
    }))
    .exhaustive();
}

function pickEdges(stretches: readonly V1ThreadRecord[], span: V1Span) {
  const stretch = collectStretch(stretches, span);

  return {
    threadID: span.thread === CONVERSATION_THREAD ? CONVERSATION_THREAD : `tasks/${span.thread}`,
    firstSeq: stretch.firstSeq,
    lastSeq: stretch.lastSeq,
    recordCount: stretch.recordCount,
  };
}

function buildFirstBody(
  stretches: readonly V1ThreadRecord[],
  thread: string,
  kept: Extract<ReadChange, { kind: 'kept' }>,
): MomentBody {
  return {
    title: kept.title,
    isTitleYours: kept.isByUser,
    note: null,
    reflections: [],
    ...pickEdges(stretches, { ...kept, thread }),
  };
}
