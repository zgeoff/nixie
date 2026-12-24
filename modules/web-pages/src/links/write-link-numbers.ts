import type { WriteTx } from '@heynixie/kernel';
import { LINKS_SUBJECT_TYPE, WEB_KINDS } from '../constants.ts';
import type { WebScope } from '../types.ts';
import { splitChunks } from '../utils/split-chunks.ts';

// Gives each URL that the transcript has not shown the next number, and returns every URL's number.
// No two transcripts that still have their links share a number, so a number names one URL.
export async function writeLinkNumbers(
  tx: WriteTx<WebScope>,
  transcriptID: string,
  urls: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const keys = new Map(urls.map((url) => [url, tx.fingerprint(url)]));

  const known = await readKnownNumbers(tx, transcriptID, [...keys.values()]);

  const newLinks = [...keys].filter(([, key]) => !known.has(key));

  if (newLinks.length > 0) {
    const last = await tx.db
      .selectFrom('web_links')
      .select((builder) => builder.fn.max('number').as('number'))
      .executeTakeFirst();

    const firstNumber = (last?.number ?? 0) + 1;

    await tx.append({
      kind: WEB_KINDS.linked,
      subject: await readLinksSubject(tx, transcriptID),
      clear: { transcriptID, firstNumber, urlKeys: newLinks.map(([, key]) => key) },
      payload: { urls: newLinks.map(([url]) => url) },
    });

    for (const [index, [, key]] of newLinks.entries()) {
      known.set(key, firstNumber + index);
    }
  }

  return new Map(
    [...keys].flatMap(([url, key]) => {
      const number = known.get(key);

      return number === undefined ? [] : [[url, number] as const];
    }),
  );
}

async function readKnownNumbers(
  tx: WriteTx<WebScope>,
  transcriptID: string,
  keys: readonly string[],
): Promise<Map<string, number>> {
  const known = new Map<string, number>();

  for (const chunk of splitChunks(keys)) {
    const rows = await tx.db
      .selectFrom('web_links')
      .select(['url_key', 'number'])
      .where('transcript_id', '=', transcriptID)
      .where('url_key', 'in', chunk)
      .execute();

    for (const row of rows) {
      known.set(row.url_key, row.number);
    }
  }

  return known;
}

// The links of one transcript are one record, which goes when the transcript does.
async function readLinksSubject(
  tx: WriteTx<WebScope>,
  transcriptID: string,
): Promise<{ readonly type: typeof LINKS_SUBJECT_TYPE; readonly id: string }> {
  const row = await tx.db
    .selectFrom('web_links')
    .select('links_id')
    .where('transcript_id', '=', transcriptID)
    .executeTakeFirst();

  return row === undefined
    ? tx.newSubject(LINKS_SUBJECT_TYPE)
    : { type: LINKS_SUBJECT_TYPE, id: row.links_id };
}
