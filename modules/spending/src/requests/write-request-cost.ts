import type { PricedRequest } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import { REQUEST_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import { toMicrosUp } from '../money/to-micros-up.ts';
import { readToday } from '../period/read-today.ts';
import type { FindPrice, ReadZone, SpendingScope } from '../types.ts';

export interface RequestDeps {
  readonly findPrice: FindPrice;
  readonly readZone: ReadZone;
}

// Counts what a model request cost, in the commit that records its end, so a restart counts it once.
export async function writeRequestCost(
  tx: WriteTx<SpendingScope>,
  deps: RequestDeps,
  end: PricedRequest,
): Promise<void> {
  const dollars = await readDollars(tx, deps.findPrice, end);
  const date = await readToday(tx, deps.readZone);

  const known = await tx.db
    .selectFrom('spending_requests')
    .select('subject_id')
    .where('provider', '=', end.provider)
    .where('model', '=', end.model)
    .orderBy('date', 'desc')
    .limit(1)
    .executeTakeFirst();

  await tx.append({
    kind: SPENDING_KINDS.requested,
    subject:
      known === undefined
        ? tx.newSubject(REQUEST_SUBJECT_TYPE)
        : { type: REQUEST_SUBJECT_TYPE, id: known.subject_id },
    clear: {
      date,
      inference:
        end.connectionID === undefined ||
        end.accountPurpose === undefined ||
        end.priceBasis === undefined
          ? null
          : {
              connectionID: end.connectionID,
              provider: end.provider,
              model: end.model,
              purpose: end.accountPurpose,
              priceBasis: end.priceBasis,
            },
      provider: end.provider,
      model: end.model,
      micros: dollars === null ? null : toMicrosUp(dollars),
    },
  });
}

// null when nixie can't tell: no price covers the model, or the request ended without saying what it
// used, as one that a restart cut. One that the provider refused cost nothing.
async function readDollars(
  tx: WriteTx<SpendingScope>,
  findPrice: FindPrice,
  end: PricedRequest,
): Promise<number | null> {
  if (end.isFree) {
    return 0;
  }

  if (end.usage === null) {
    return null;
  }

  const model = {
    provider: end.provider,
    model: end.model,
    ...(end.priceBasis === undefined ? {} : { priceBasis: end.priceBasis }),
  };

  const dollars = await findPrice(tx.wired, model, end.usage);

  return dollars;
}
