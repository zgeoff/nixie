import type { ApplyTx, NewEvent, ReadTx, SubjectID } from '@heynixie/kernel';
import { done, refuse } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { EVENT_TARGET_TYPE, LINKED_KIND, NOTE_SUBJECT_TYPE } from '../constants.ts';
import { hasPartOfPath } from '../decide/has-part-of-path.ts';
import type { PartOfEdge } from '../decide/has-part-of-path.ts';
import { isNoteVisible } from '../decide/is-note-visible.ts';
import { collectLinkIssues } from '../inputs/checks/collect-link-issues.ts';
import type { LinkNotesInput } from '../inputs/note-id-input.ts';
import { linkNotesInput } from '../inputs/note-id-input.ts';
import { probePrivateVersionEvent } from '../reads/links/probe-private-version-event.ts';
import { readEventNote } from '../reads/links/read-event-note.ts';
import { readNoteContent } from '../reads/read-note-content.ts';
import { readVisibleNote } from '../reads/read-visible-note.ts';
import type { LinkTarget, NotebookContext, NotebookScope } from '../types.ts';
import { noteIDSchema } from '../views/note-view-schema.ts';
import { toNoteID } from '../views/to-note-id.ts';
import { describeLink } from './describe/describe-link.ts';

const noteIDs = z.array(noteIDSchema);
const linkOutput = z.strictObject({ kind: z.literal('linked'), linkID: z.string(), noteIDs });

const linkRefusal = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('already-linked'), linkID: z.string(), noteIDs }),
  z.strictObject({ kind: z.literal('not-found'), which: z.enum(['from', 'to']), noteIDs }),
  z.strictObject({ kind: z.literal('same-note'), noteIDs }),
  z.strictObject({ kind: z.literal('cycle'), noteIDs }),
]);

// A link to a note, or to an event of a note, carries a 'copies' reference to that note, so
// forgetting the note erases the link and its reason. Every outcome opens each note the actor
// may see, so forgetting either erases its result; a hidden note stays unopened and unnamed.
export function buildLinkNotes(context: NotebookContext) {
  return context.kit.operation({
    toolName: 'notebook_link',
    description:
      'Links a note to another note or to an event. Use it to record what a note rests on, replaces or disputes, because an ID in the text makes no link. A link that already stands stays as it is, with its first reason.',
    input: linkNotesInput,
    content: ['reason'],
    output: linkOutput,
    refusal: linkRefusal,
    describeRefusal: (refusal) =>
      match(refusal)
        .with({ kind: 'already-linked' }, () => 'The two are linked that way already.')
        .with(
          { kind: 'not-found', which: 'from' },
          () => 'No note has the ID in fromNoteID. Find it with notebook_find or notebook_list.',
        )
        .with({ kind: 'not-found' }, () => 'Nothing has the ID in to.')
        .with({ kind: 'same-note' }, () => 'A note cannot link to itself.')
        .with({ kind: 'cycle' }, () => 'A note cannot be part of itself through another note.')
        .exhaustive(),
    check: async (input, tx) => {
      const issues = collectLinkIssues(input);

      if (issues.length > 0) {
        return issues;
      }

      const found = await readLinkable(tx, input, context.isAssistant(tx.action.actor.id));

      return found.kind === 'refused' ? found : undefined;
    },
    impact: async (input, tx) => {
      const found = await readLinkable(tx, input, context.isAssistant(tx.action.actor.id));

      // An event goes when the note it belongs to is forgotten, so a link to one uses that note too.
      const usedIDs = found.kind === 'found' ? found.noteIDs : [input.fromNoteID, input.to.noteID];

      return {
        changesData: true,
        undoable: false,
        destinations: [],
        widensAccess: false,
        uses: usedIDs.flatMap((id) => (id === undefined ? [] : [{ type: NOTE_SUBJECT_TYPE, id }])),
      };
    },
    describe: (input, tx) => describeLink(tx, input),

    // A link's reason may cite a private note, so every link counts.
    isPrivate: () => true,
    apply: (tx, input) => writeLink(tx, input, context.isAssistant(tx.action.actor.id)),
  });
}

type Linkable =
  | {
      readonly kind: 'found';
      readonly fromNoteID: string;
      readonly to: LinkTarget;
      readonly ownerNoteID: string | null;
      readonly noteIDs: SubjectID<'notebook.note'>[];
    }
  | { readonly kind: 'refused'; readonly refusal: z.infer<typeof linkRefusal> };

// The two ends as they stand, or why no link can join them.
async function readLinkable(
  tx: ReadTx<NotebookScope>,
  input: LinkNotesInput,
  isAssistant: boolean,
): Promise<Linkable> {
  const from = await readVisibleNote(tx, input.fromNoteID, isAssistant);

  if (from === undefined || from.state === 'forgotten') {
    return refuse({ kind: 'not-found', which: 'from', noteIDs: [] });
  }

  const fromID = toNoteID(from.noteID);

  await readNoteContent(tx, from);

  const resolved = await resolveTarget(tx, input, isAssistant);

  if (resolved.kind === 'hidden') {
    return refuse({ kind: 'not-found', which: 'to', noteIDs: [fromID] });
  }

  const to = resolved.to;

  if (to.kind === 'note' && to.noteID === from.noteID) {
    return refuse({ kind: 'same-note', noteIDs: [fromID] });
  }

  if (to.kind === 'note' && input.type === 'part-of') {
    const edges = await readPartOfEdges(tx);

    if (hasPartOfPath(edges, to.noteID, from.noteID)) {
      return refuse({ kind: 'cycle', noteIDs: [fromID, toNoteID(to.noteID)] });
    }
  }

  const ownerID = to.kind === 'note' ? to.noteID : resolved.ownerNoteID;
  const linkedIDs = [fromID, ...(ownerID === null ? [] : [toNoteID(ownerID)])];
  const targetID = to.kind === 'note' ? to.noteID : to.eventID;

  const existing = await tx.db
    .selectFrom('notebook_links')
    .select('link_id')
    .where('from_note_id', '=', from.noteID)
    .where('target_kind', '=', to.kind)
    .where('target_id', '=', targetID)
    .where('type', '=', input.type)
    .executeTakeFirst();

  return existing === undefined
    ? { kind: 'found', fromNoteID: from.noteID, to, ownerNoteID: ownerID, noteIDs: linkedIDs }
    : refuse({ kind: 'already-linked', linkID: existing.link_id, noteIDs: linkedIDs });
}

type ResolvedTarget =
  | { readonly kind: 'hidden' }
  | { readonly kind: 'shown'; readonly to: LinkTarget; readonly ownerNoteID: string | null };

// A note target must be one the actor sees. An event target of a note the actor may not see, or of
// a version written while its note was private, reads as missing to anyone but the assistant.
async function resolveTarget(
  tx: ReadTx<NotebookScope>,
  input: LinkNotesInput,
  isAssistant: boolean,
): Promise<ResolvedTarget> {
  if (input.to.kind === 'note') {
    const target = await readVisibleNote(tx, input.to.noteID ?? '', isAssistant);

    if (target === undefined || target.state === 'forgotten') {
      return { kind: 'hidden' };
    }

    await readNoteContent(tx, target);

    return {
      kind: 'shown',
      to: { kind: 'note', noteID: target.noteID },
      ownerNoteID: target.noteID,
    };
  }

  const eventID = (input.to.eventID ?? '').trim();

  const owner = await readEventNote(tx, eventID);
  const isPrivateVersion = await probePrivateVersionEvent(tx, eventID);

  if (
    owner !== undefined &&
    (owner.state === 'forgotten' ||
      !isNoteVisible(isAssistant, owner) ||
      (!isAssistant && isPrivateVersion))
  ) {
    return { kind: 'hidden' };
  }

  if (owner !== undefined) {
    await readNoteContent(tx, owner);
  }

  return {
    kind: 'shown',
    to: { kind: 'event', eventID },
    ownerNoteID: owner?.noteID ?? null,
  };
}

async function readPartOfEdges(tx: ReadTx<NotebookScope>): Promise<PartOfEdge[]> {
  const rows = await tx.db
    .selectFrom('notebook_links')
    .select(['from_note_id', 'target_id'])
    .where('type', '=', 'part-of')
    .where('target_kind', '=', 'note')
    .execute();

  return rows.map((row) => ({ fromNoteID: row.from_note_id, toNoteID: row.target_id }));
}

async function writeLink(
  tx: ApplyTx<NotebookScope, never>,
  input: LinkNotesInput,
  isAssistant: boolean,
) {
  const found = await readLinkable(tx, input, isAssistant);

  if (found.kind === 'refused') {
    return found;
  }

  const to = found.to;
  const ownerID = found.ownerNoteID;

  const references: NonNullable<NewEvent['references']>[number][] = [
    ...(to.kind === 'event'
      ? [{ role: 'cites', target: { type: EVENT_TARGET_TYPE, id: to.eventID } }]
      : []),
    ...(ownerID === null
      ? []
      : [{ role: 'copies', target: { type: NOTE_SUBJECT_TYPE, id: ownerID } }]),
  ];

  const appended = await tx.append({
    kind: LINKED_KIND,
    subject: { type: NOTE_SUBJECT_TYPE, id: found.fromNoteID },
    references,
    payload: { to: { ...to }, type: input.type, reason: input.reason ?? null },
  });

  return done({ kind: 'linked', linkID: appended.eventID, noteIDs: found.noteIDs });
}
