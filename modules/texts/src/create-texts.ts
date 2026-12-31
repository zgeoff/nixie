import { defineFeature, isUseAllowed } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { secrets } from '@heynixie/secrets';
import { threads } from '@heynixie/threads';
import { buildPoll } from './arrivals/build-poll.ts';
import { formatArrivedMatch } from './arrivals/format-arrived-match.ts';
import { isTextMatch } from './arrivals/is-text-match.ts';
import { TEXT_OFFERS, textArrived } from './arrivals/text-offers.ts';
import type { ArrivedMatch } from './arrivals/text-offers.ts';
import { NUMBER_SUBJECT_TYPE } from './constants.ts';
import { buildConnectNumber } from './operations/build-connect-number.ts';
import { buildDisconnectNumber } from './operations/build-disconnect-number.ts';
import { buildForgetText } from './operations/build-forget-text.ts';
import { buildListTexts } from './operations/build-list-texts.ts';
import { buildReadNumber } from './operations/build-read-number.ts';
import { buildReadText } from './operations/build-read-text.ts';
import { buildSendText } from './operations/build-send-text.ts';
import { NO_NUMBER_WORDS } from './operations/no-number.ts';
import { toTextID } from './operations/to-text-id.ts';
import { TEXTS_MIGRATIONS } from './schema/texts-migrations.ts';
import { numberProjection } from './state/number-projection.ts';
import { openSendsProjection } from './state/open-sends-projection.ts';
import { readArrivedRows } from './state/read-arrived-rows.ts';
import { readHasNumber } from './state/read-has-number.ts';
import { readNumber } from './state/read-number.ts';
import { readTexts } from './state/read-texts.ts';
import { textsProjection } from './state/texts-projection.ts';
import type { TextsOptions, TextsScope, TextsTables } from './types.ts';

// The assistant's own phone number. It sends texts, keeps each one that arrives, and wakes whoever
// waits for one.
export function createTexts(options: TextsOptions) {
  const kit = defineFeature<TextsTables>()({
    name: 'texts',
    subjects: {
      text: { shortIDPrefix: 'txt', forget: 'plain' },

      // You disconnect a number, which removes its key with it.
      number: { shortIDPrefix: 'num', forget: 'never' },

      // One open send, which the look for a lost text reads. It ends with its send.
      send: { shortIDPrefix: 'tsn', forget: 'never' },
    },
    migrations: TEXTS_MIGRATIONS,
    uses: {
      messages: threads.messages.use({ arrived: textArrived }),
      triggers: threads.triggers.offer<TextsScope, typeof TEXT_OFFERS>({
        offers: TEXT_OFFERS,
        checkWait: async (tx) => {
          const hasNumber = await readHasNumber(tx);

          return hasNumber ? null : NO_NUMBER_WORDS;
        },
        readRecent: async (tx, asked) => {
          const number = await readNumber(tx);

          const isAllowed =
            number !== null &&
            isUseAllowed(asked.onlyUses, { type: NUMBER_SUBJECT_TYPE, id: number.numberID });

          return isAllowed ? readRecent(tx, { ...asked, numberID: number.numberID }) : [];
        },
        readMatchWords: (_tx, asked) => Promise.resolve(formatArrivedMatch(asked.match)),
        readMatchUses: async (tx) => {
          const number = await readNumber(tx);

          return number === null ? null : [{ type: NUMBER_SUBJECT_TYPE, id: number.numberID }];
        },
      }),
      keys: secrets.use({ type: 'provider-key' }),
    },
  });

  const keys = kit.uses.keys;

  const feature = kit.feature({
    about: 'connect a phone number for nixie, and send and read texts from it.',
    operations: {
      'texts.send': kit.operation(buildSendText(options, keys)),
      'texts.list': kit.operation(buildListTexts()),
      'texts.read': kit.operation(buildReadText()),
      'texts.read-number': kit.operation(buildReadNumber()),
      'texts.forget': kit.operation(buildForgetText()),
      'texts.connect': kit.operation(buildConnectNumber(options.provider, keys)),
      'texts.disconnect': kit.operation(buildDisconnectNumber(keys)),
    },
    projections: [
      kit.projection(numberProjection),
      kit.projection(textsProjection),
      kit.projection(openSendsProjection),
    ],
    workers: [kit.worker(buildPoll(options, keys, kit.uses.triggers.fire))],
  });

  return {
    feature,

    // The connected number, for the list of places that are yours.
    readOwnPlaces: kit.readPort(async (tx) => {
      const number = await readNumber(tx);

      return number === null ? [] : [{ place: number.number, sinceSeq: number.sinceSeq }];
    }),
  };
}

// The most texts of the last minutes that a new wait looks through.
const RECENT_ROWS = 200;

interface RecentQuery {
  readonly match: ArrivedMatch;

  // The connected number. The texts of one that you disconnected are no news to a wait on this one.
  readonly numberID: string;
  readonly sinceMs: number;
  readonly limit: number;
}

// The texts that a wait set now has just missed, newest first.
async function readRecent(tx: ReadTx<TextsScope>, query: RecentQuery) {
  const rows = await readArrivedRows(tx, {
    before: null,
    limit: RECENT_ROWS,
    sinceMs: query.sinceMs,
    numberID: query.numberID,
  });

  const texts = await readTexts(tx, rows);

  return texts
    .flatMap((text) =>
      text.from === null || text.body === null || !isTextMatch(query.match, text)
        ? []
        : [
            {
              atMs: text.atMs,
              name: 'arrived' as const,
              value: { textID: toTextID(text.textID), from: text.from, body: text.body },
            },
          ],
    )
    .slice(0, query.limit);
}
