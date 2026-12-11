import { requireUnforgottenQuote } from '../evidence/require-unforgotten-quote';
import { requireImageSource } from '../image/require-image-source';
import { writeRememberedItem } from '../item/write-remembered-item';
import { readNewestMessage } from '../message/read-newest-message';
import { requireItemNotPurging } from '../purge/require-item-not-purging';
import { readCitedSources } from '../source/read-cited-sources';
import { requireSelfNoteOnlyWrite } from '../subject/require-self-note-only-write';
import type { MemoryTables, StoreParts } from '../types';
import { getRowSubject } from '../utils/get-row-subject';
import { requireItem } from '../utils/item/require-item';
import { buildWriteNoticeKey } from './build-write-notice-key';
import { requireNoInvisibleCharacters } from './require-no-invisible-characters';
import type { RememberOutcome, RememberWrite } from './types';

// Applies a memory write at once. The decision point already ruled on the call, so nothing here
// asks again. Code reads each cited event, and the version keeps the sources it finds.
export async function writeRemember(
  parts: StoreParts,
  request: RememberWrite,
): Promise<RememberOutcome> {
  const log = parts.context.log;

  const item =
    request.target === undefined
      ? null
      : await requireItem(log.writer.db.$extendTables<MemoryTables>(), {
          target: request.target,
          operation: 'edit',
          states: ['active', 'retired'],
        });

  const subject = item === null ? (request.subject ?? 'owner') : getRowSubject(item);

  const newSubject =
    item === null || request.subject === undefined || request.subject === subject
      ? null
      : request.subject;

  if (request.image !== undefined) {
    await requireImageSource(log, { thread: request.caller.thread, image: request.image });
  }

  const touchedSubjects = newSubject === null ? [subject] : [subject, newSubject];

  requireSelfNoteOnlyWrite(request.caller, touchedSubjects);

  requireNoInvisibleCharacters([
    { name: 'text', text: request.text },
    ...(request.labels === undefined
      ? []
      : [
          { name: 'gist', text: request.labels.gist },
          { name: 'topic', text: request.labels.topic },
          ...request.labels.triggers.map((trigger, index) => ({
            name: `triggers[${String(index)}]`,
            text: trigger,
          })),
        ]),
  ]);

  const cited = await readCitedSources(log, request.eventIDs);

  if (cited.status === 'unknown') {
    return { status: 'unknown_event', eventIDs: cited.eventIDs };
  }

  const caller = request.caller;

  const newest = await readNewestMessage(log, caller.thread);

  const ref = await writeRememberedItem(
    parts,
    {
      text: request.text,
      provenance: {
        origin: caller.origin,
        source: 'untrusted',
        taskID: caller.taskID,
        proposalID: null,
        checks:
          request.image === undefined
            ? null
            : {
                image: {
                  messageSequence: request.image.messageSequence,
                  image: request.image.image,
                },
              },
        thread: caller.thread,
        model: caller.model,
      },
      sources: cited.sources,
      ...(request.target === undefined
        ? { subject }
        : { target: request.target, ...(newSubject === null ? {} : { subject: newSubject }) }),
      ...(request.labels === undefined ? {} : { labels: request.labels }),
      ...(request.until === undefined ? {} : { until: request.until }),
    },
    {
      noticeKey: buildWriteNoticeKey(caller, newest),
      requireInTransaction: async (db) => {
        if (request.target !== undefined) {
          await requireItemNotPurging(db, request.target.itemID);
        }

        for (const source of cited.sources) {
          await requireUnforgottenQuote(db, source.eventID);
        }
      },
    },
  );

  return { status: 'applied', itemID: ref.itemID, version: ref.version };
}
