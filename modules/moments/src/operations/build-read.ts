import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, ReadTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE, findAskingThread } from '@heynixie/threads';
import { heldItemFields } from '@heynixie/versions';
import type { HeldQuery } from '@heynixie/versions';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { ACTION_TYPE, MESSAGE_TYPE, MOMENT_PAGE_BYTES, READS_MOMENTS } from '../constants.ts';
import { buildEdgeRef } from '../inputs/build-edge-ref.ts';
import { momentIDField } from '../inputs/constants.ts';
import { entryOutput } from '../page/entry-output.ts';
import { formatEntryCursor } from '../page/format-entry-cursor.ts';
import { measureJSON } from '../page/measure-json.ts';
import { pickMomentCursor } from '../page/pick-moment-cursor.ts';
import { pickReflections } from '../page/pick-reflections.ts';
import { readMomentEntries } from '../page/read-moment-entries.ts';
import { readAsker } from '../reads/read-asker.ts';
import { readChangeableMoment } from '../reads/read-changeable-moment.ts';
import { readHeldMoments } from '../reads/read-held-moments.ts';
import type { KeptMoment } from '../state/build-moment-items.ts';
import type { MomentParts, MomentScope } from '../types.ts';
import { momentIDOutput } from './moment-id-output.ts';
import { describeMomentRefusal, momentRefusal } from './moment-refusal.ts';

// A cursor after a reflection, or after a place in the log.
const CURSOR_PATTERN = /^(?:r[\w-]{0,64}|\d{1,15}(?:\.-?\d{1,9})?)$/u;

const readInput = z.strictObject({
  momentID: momentIDField,
  include: z
    .enum(['conversation', 'all'])
    .exactOptional()
    .describe(
      'What to read of the stretch: conversation for the messages alone, or all for each tool use too, with its input and result. Leave it out for conversation.',
    ),
  after: z
    .string()
    .regex(CURSOR_PATTERN)
    .exactOptional()
    .describe(
      'The next value of the page before, with the same include. Leave it out for the first page.',
    ),
});

export function buildRead(parts: MomentParts) {
  return parts.kit.operation({
    description:
      "Reads a kept moment in its own words: its title, {{ owner.name }}'s note, each reflection with the model that wrote it, and its past messages in order. Use it when the reason behind a fact matters, such as for a case that the fact doesn't cover. A long moment comes a page at a time: the note first, then the reflections, then the messages, so read on while next holds a value. A message with a null text was forgotten.",
    input: readInput,
    output: buildReadOutput(parts.options.messageReference),
    refusal: momentRefusal,
    describeRefusal: describeMomentRefusal,
    impact: () => READS_MOMENTS,
    describe: () => ({ sentence: 'Read a moment', fields: [] }),
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts.options, tx.action.actor);
      const found = await readChangeableMoment(tx, parts, { momentID: input.momentID, asker });

      if (found.kind === 'refused') {
        return refuse(found.refusal);
      }

      const page = await readPage(tx, parts, found.moment, {
        after: input.after,
        includesToolUses: input.include === 'all',
        action: tx.action,
        momentID: input.momentID,
        asker,
      });

      return done(page);
    },
  });
}

const reflection = z.strictObject({
  reflectionID: z.string(),
  model: z.string(),
  text: field.outsideText(),
  atMs: field.time(),
});

// What the moment links to. shortID and words are null for anyone but the user, and words is null when
// the item can't be read too.
const hiddenItem = z.strictObject({ type: z.string() });

const linkedItem = z.strictObject({
  // an item out of the reader's reach shows its type alone
  subject: z.union([field.subject(), hiddenItem]),
  isHidden: z.literal(true).exactOptional(),
  shortID: z.string().nullable(),
  words: z.string().nullable(),
});

function buildReadOutput(reference: MomentParts['options']['messageReference']) {
  // One end of the stretch. subject is null when nothing is there now.
  const edge = z.strictObject({
    subject: buildEdgeRef(reference).nullable(),
    atMs: field.time().nullable(),
  });

  return z.strictObject({
    ...heldItemFields,
    momentID: momentIDOutput,
    title: z.string(),

    // The user wrote the title. Left false, a model did.
    isTitleYours: z.boolean(),
    version: z.int(),
    state: z.enum(['active', 'retired']),
    threadID: field.id(THREAD_SUBJECT_TYPE),
    keptAtMs: field.time(),
    editedAtMs: field.time().nullable(),
    first: edge,
    last: edge,

    // How many messages and tool uses the stretch has.
    recordCount: z.int(),

    // The user's own, on the first page alone.
    note: z.strictObject({ text: field.ownerText(), atMs: field.time() }).nullable(),
    reflections: z.array(reflection),
    items: z.array(linkedItem),
    entries: z.array(entryOutput),
    next: z.string().nullable(),
  });
}

type MomentPage = z.input<ReturnType<typeof buildReadOutput>>;

interface PageRequest {
  readonly momentID: MomentPage['momentID'];
  readonly after: string | undefined;
  readonly includesToolUses: boolean;
  readonly action: ActionOrigin;
  readonly asker: HeldQuery;
}

// The longest cursor that a page carries.
const LONGEST_NEXT = `r${'9'.repeat(64)}`;

async function readPage(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  moment: KeptMoment,
  request: PageRequest,
): Promise<MomentPage> {
  const body = moment.body;
  const cursor = pickMomentCursor(request.after);

  const head = await readHead(tx, parts, moment, request);

  const note = cursor.kind === 'start' ? body.note : null;

  // The words of a linked item go to the user alone and stand on every page, so they take none of
  // the room. Six long ones would otherwise leave each page a single entry.
  const items = head.items.map((item) => ({ ...item, words: null }));
  const shell = { ...head, items, note, reflections: [], entries: [], next: LONGEST_NEXT };
  const room = MOMENT_PAGE_BYTES - measureJSON(shell);

  const picked = pickReflections(body.reflections, cursor, {
    maxBytes: room,
    isFirstForced: note === null,
  });

  const page = {
    ...head,
    note,
    reflections: picked.shown.map((one) => ({
      reflectionID: one.reflectionID,
      model: one.model,
      text: one.text,
      atMs: one.atMs,
    })),
  };

  if (picked.next !== null) {
    return { ...page, entries: [], next: picked.next };
  }

  const entries = await readMomentEntries(tx, parts, {
    momentID: moment.item.id,

    stretch: { threadID: body.threadID, firstSeq: body.firstSeq, lastSeq: body.lastSeq },

    // A cursor names only where to go on, and never reads outside the stretch.
    after: cursor.kind === 'entry' && cursor.after.seq >= body.firstSeq ? cursor.after : null,
    includesToolUses: request.includesToolUses,
    readerID: findAskingThread(request.action.cause),
    action: request.action,
    maxBytes: room - picked.usedBytes,
    isFirstForced: note === null && picked.shown.length === 0,
  });

  return {
    ...page,
    entries: [...entries.entries],
    next: entries.next === null ? null : formatEntryCursor(entries.next),
  };
}

type PageHead = Omit<MomentPage, 'note' | 'reflections' | 'entries' | 'next'>;

const threadIDOutput = field.id(THREAD_SUBJECT_TYPE);

async function readHead(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  moment: KeptMoment,
  request: PageRequest,
): Promise<PageHead> {
  const body = moment.body;

  const row = await tx.db
    .selectFrom('moments_stretches')
    .select(['kept_at_ms', 'edited_at_ms'])
    .where('moment_id', '=', moment.item.id)
    .executeTakeFirstOrThrow();

  const links = await tx.db
    .selectFrom('moments_links')
    .select(['item_type', 'item_id'])
    .where('moment_id', '=', moment.item.id)
    .orderBy('item_id')
    .execute();

  const held = await readHeldMoments(tx, parts, request.asker, [moment.item.id]);

  const item = held.get(moment.item.id);

  invariant(item !== undefined, 'a moment that was found is within reach');

  return {
    agentID: item.agentID,
    isSystem: item.isSystem,
    momentID: request.momentID,
    title: body.title,
    isTitleYours: body.isTitleYours,
    version: moment.version,
    state: moment.state,
    threadID: threadIDOutput.parse(body.threadID),
    keptAtMs: row.kept_at_ms,
    editedAtMs: row.edited_at_ms,
    first: await readEdge(tx, parts, moment, body.firstSeq),
    last: await readEdge(tx, parts, moment, body.lastSeq),
    recordCount: body.recordCount,
    items: await readItems(tx, parts, request.action, links),
  };
}

type Edge = MomentPage['first'];

async function readEdge(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  moment: KeptMoment,
  seq: number,
): Promise<Edge> {
  const [message] = await parts.options.readRecord(tx.wired, moment.body.threadID, {
    fromSeq: seq,
    toSeq: seq,
    limit: 1,
  });

  if (message !== undefined) {
    const reference = parts.options.messageReference;

    const shownID = await reference?.readMessageID(tx.wired, moment.body.threadID, message.id);

    // the ID that the log shows, so a reader finds the message there
    const subject: Edge['subject'] =
      reference === undefined || shownID === undefined || shownID === null
        ? { type: MESSAGE_TYPE, id: message.id }
        : { type: reference.type, id: shownID };

    return { subject, atMs: message.atMs };
  }

  const toolUse = await tx.db
    .selectFrom('moments_tool_uses')
    .select(['action_id', 'at_ms'])
    .where('moment_id', '=', moment.item.id)
    .where('seq', '=', seq)
    .orderBy('position')
    .executeTakeFirst();

  const actionID = toolUse?.action_id ?? null;

  return {
    subject: actionID === null ? null : { type: ACTION_TYPE, id: actionID },
    atMs: toolUse?.at_ms ?? null,
  };
}

interface LinkRow {
  readonly item_type: string;
  readonly item_id: string;
}

// The linked items in the order given, each with its short ID and its words for the user alone.
async function readItems(
  tx: ReadTx<MomentScope>,
  parts: MomentParts,
  action: ActionOrigin,
  links: readonly LinkRow[],
): Promise<MomentPage['items']> {
  const itemID = field.subject(parts.options.linksTo);
  const linked = parts.options.linked;
  const items: MomentPage['items'] = [];

  for (const link of links) {
    const subject = itemID.parse({ type: link.item_type, id: link.item_id });

    const isHidden = await linked?.readIsHidden(tx.wired, action.actor, subject);

    if (isHidden === true) {
      items.push({
        subject: { type: subject.type },
        isHidden: true,
        shortID: null,
        words: null,
      });

      continue;
    }

    const described = linked === null ? null : await linked.describe(tx.wired, action, subject);

    items.push({
      subject,
      shortID: described?.shortID ?? null,
      words: described?.words ?? null,
    });
  }

  return items;
}
