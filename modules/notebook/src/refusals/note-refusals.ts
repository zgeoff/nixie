import { z } from 'zod';

const version = z.int();

// Every refusal of the notebook. An operation takes the ones it needs.
export const noteRefusals = {
  notFound: z.strictObject({ kind: z.literal('not-found') }),
  damaged: z.strictObject({ kind: z.literal('damaged') }),
  unchanged: z.strictObject({ kind: z.literal('unchanged') }),
  bodyAndChanges: z.strictObject({ kind: z.literal('body-and-changes') }),
  versionRequired: z.strictObject({ kind: z.literal('version-required') }),

  // the current version
  stale: z.strictObject({ kind: z.literal('stale'), version }),
  isChecklist: z.strictObject({ kind: z.literal('is-checklist') }),
  notChecklist: z.strictObject({ kind: z.literal('not-checklist') }),
  noItem: z.strictObject({ kind: z.literal('no-item'), item: z.int() }),

  // change is the place in changes of the one that failed, from 0
  noChangeMatch: z.strictObject({ kind: z.literal('no-match'), change: z.int() }),
  manyMatches: z.strictObject({
    kind: z.literal('many-matches'),
    change: z.int(),
    count: z.int(),
  }),
  tooLong: z.strictObject({ kind: z.literal('too-long'), maxChars: z.int() }),
  retired: z.strictObject({ kind: z.literal('retired') }),
  full: z.strictObject({ kind: z.literal('full'), maxNotes: z.int() }),
  noVersion: z.strictObject({ kind: z.literal('no-version'), version }),
  noTextMatch: z.strictObject({ kind: z.literal('no-match'), parts: z.int() }),
  noPart: z.strictObject({ kind: z.literal('no-part'), parts: z.int() }),
  noTarget: z.strictObject({ kind: z.literal('no-target') }),
  selfLink: z.strictObject({ kind: z.literal('self-link') }),
  wrongTarget: z.strictObject({ kind: z.literal('wrong-target') }),
  reasonRequired: z.strictObject({ kind: z.literal('reason-required') }),
  loop: z.strictObject({ kind: z.literal('loop') }),
  notPrivate: z.strictObject({ kind: z.literal('not-private') }),
} as const;

export const editRefusal = z.union([
  noteRefusals.notFound,
  noteRefusals.damaged,
  noteRefusals.unchanged,
  noteRefusals.bodyAndChanges,
  noteRefusals.versionRequired,
  noteRefusals.stale,
  noteRefusals.isChecklist,
  noteRefusals.noChangeMatch,
  noteRefusals.manyMatches,
  noteRefusals.tooLong,
  noteRefusals.retired,
]);

export type EditRefusal = z.infer<typeof editRefusal>;

export const linkRefusal = z.union([
  noteRefusals.notFound,
  noteRefusals.damaged,
  noteRefusals.noItem,
  noteRefusals.noTarget,
  noteRefusals.selfLink,
  noteRefusals.wrongTarget,
  noteRefusals.reasonRequired,
  noteRefusals.loop,
]);

export type LinkRefusal = z.infer<typeof linkRefusal>;

export type NoteRefusal = z.infer<(typeof noteRefusals)[keyof typeof noteRefusals]>;
