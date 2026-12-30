import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { BacklinkView, LinkView } from '../links/link-view.ts';
import { toSubject } from '../links/to-subject.ts';
import { toNoteID } from '../notes/to-note-id.ts';
import type { LinksTable, NoteContent, NoteRow, NotebookOptions, NotebookScope } from '../types.ts';
import { readAsker } from './read-asker.ts';
import { readIsTargetHidden } from './read-is-target-hidden.ts';
import type { LinkReason } from './read-link-reasons.ts';
import { readLinkReasons } from './read-link-reasons.ts';
import { readNoteContents } from './read-note-contents.ts';
import { readShownLinks } from './read-shown-links.ts';
import { readTarget } from './read-target.ts';

export interface NoteLinksQuery {
  readonly action: ActionOrigin;
  readonly noteID: string;

  // the most links each way, or null for all of them
  readonly limit: number | null;
}

export interface NoteLinks {
  readonly links: readonly LinkView[];
  readonly linkCount: number;
  readonly linkedFrom: readonly BacklinkView[];
  readonly linkedFromCount: number;
}

type LinkOptions = Pick<NotebookOptions, 'describeRecord' | 'readIsHidden' | 'agents'>;

// The links from a note and to it, with what stands at the other end of each.
export async function readNoteLinks(
  tx: ReadTx<NotebookScope>,
  options: LinkOptions,
  query: NoteLinksQuery,
): Promise<NoteLinks> {
  const asker = await readAsker(tx, options, query.action.actor);
  const shown = await readShownLinks(tx, query.noteID, asker);

  const rows = shown.rows;
  const limit = query.limit ?? Number.POSITIVE_INFINITY;
  const links = shown.outgoing.slice(0, limit);
  const linkedFrom = shown.incoming.slice(0, limit);

  const reasons = await readLinkReasons(tx, [...links, ...linkedFrom]);

  const endIDs = [
    ...links.filter((link) => link.to_type === NOTE_SUBJECT_TYPE).map((link) => link.to_id),
    ...linkedFrom.map((link) => link.from_id),
  ].filter((id) => rows.has(id));

  const contents = await readNoteContents(tx, [...new Set(endIDs)]);

  const words = { action: query.action, rows, contents, reasons };
  const linkViews: LinkView[] = [];

  for (const link of links) {
    const view = await readLinkView(tx, options, words, link);

    linkViews.push(view);
  }

  return {
    links: linkViews,
    linkCount: shown.outgoing.length,
    linkedFrom: linkedFrom.map((link) => toBacklinkView(words, link)),
    linkedFromCount: shown.incoming.length,
  };
}

interface LinkWords {
  readonly action: ActionOrigin;
  readonly rows: ReadonlyMap<string, NoteRow>;
  readonly contents: ReadonlyMap<string, NoteContent | null>;
  readonly reasons: ReadonlyMap<string, LinkReason>;
}

async function readLinkView(
  tx: ReadTx<NotebookScope>,
  options: LinkOptions,
  words: LinkWords,
  link: LinksTable,
): Promise<LinkView> {
  const to = toSubject({ type: link.to_type, id: link.to_id });

  const base = {
    type: link.type,
    item: link.item,
    ...(words.reasons.get(link.event_id) ?? { reason: null }),
    to,
  };

  if (link.to_type === NOTE_SUBJECT_TYPE) {
    const target = words.rows.get(link.to_id);

    // a note that isn't among the rows is forgotten, or out of reach either way
    const isOutOfReach =
      target === undefined ? await readIsTargetHidden(tx, options, words.action.actor, to) : false;

    if (isOutOfReach) {
      // the reason can quote the target, so it goes with the rest
      return {
        ...base,
        reason: null,
        to: { type: to.type },
        title: null,
        isGone: false,
        isPrivate: false,
        isHidden: true,
      };
    }

    return {
      ...base,
      title: words.contents.get(link.to_id)?.title ?? null,
      isGone: target === undefined,
      isPrivate: target?.isPrivate === true,
    };
  }

  const target = await readTarget(tx, options, words.action, to);

  if (target.isHidden === true) {
    return { ...base, ...target, reason: null, to: { type: to.type }, isPrivate: false };
  }

  return { ...base, ...target, to, isPrivate: false };
}

function toBacklinkView(words: LinkWords, link: LinksTable): BacklinkView {
  return {
    type: link.type,
    item: link.item,
    ...(words.reasons.get(link.event_id) ?? { reason: null }),
    fromNoteID: toNoteID(link.from_id),
    title: words.contents.get(link.from_id)?.title ?? null,
    isPrivate: words.rows.get(link.from_id)?.isPrivate === true,
  };
}
