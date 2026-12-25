import type { WriteTx } from '@heynixie/kernel';
import { LINKS_SUBJECT_TYPE, WEB_KINDS } from '../constants.ts';
import type { WebScope } from '../types.ts';
import { splitChunks } from '../utils/split-chunks.ts';
import { toLinkHref } from './to-link-href.ts';

// Gives each URL that the transcript has not shown the next number, and returns every URL's number.
// Two ways to write one URL share a number, and no number ever comes back.
export async function writeLinkNumbers(
  tx: WriteTx<WebScope>,
  transcriptID: string,
  urls: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const hrefs = new Map(urls.map((url) => [url, toLinkHref(url)]));
  const keys = new Map([...hrefs.values()].map((href) => [href, tx.fingerprint(href)]));

  const known = await readKnownNumbers(tx, transcriptID, [...keys.values()]);

  const newLinks = [...keys].filter(([, key]) => !known.has(key));

  if (newLinks.length > 0) {
    const last = await tx.db.selectFrom('web_last_link').select('number').executeTakeFirst();

    const firstNumber = (last?.number ?? 0) + 1;

    await tx.append({
      kind: WEB_KINDS.linked,
      subject: await readLinksSubject(tx, transcriptID),
      clear: { transcriptID, firstNumber, urlKeys: newLinks.map(([, key]) => key) },

      // A forget of what showed a link ends the transcript, and the addresses go with it.
      copies: [],
      payload: { urls: newLinks.map(([href]) => href) },
    });

    for (const [index, [, key]] of newLinks.entries()) {
      known.set(key, firstNumber + index);
    }
  }

  return new Map(
    [...hrefs].flatMap(([url, href]) => {
      const number = known.get(keys.get(href) ?? '');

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
