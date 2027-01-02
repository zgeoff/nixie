import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { GuestUse, ModelUsage, PricedRequest } from '../../types.ts';
import type { AskRow } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { AGENT_ASK_TYPE, ASK_KINDS } from './constants.ts';
import { toAskKey } from './to-ask-key.ts';
import type { AskEnd, AskOutcome } from './types.ts';

export interface EndedAsk extends AskEnd {
  readonly ask: AskRow;
  readonly usage: ModelUsage | null;

  // Whether the provider refused it before it began to answer, so it cost nothing.
  readonly isFree: boolean;
}

export interface AskEndPorts {
  readonly guest: GuestUse | null;

  // It never throws.
  readonly tellPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;
}

// What cut an ask off, for whoever prices it.
const CUT_BY: Partial<Record<AskOutcome, NonNullable<PricedRequest['cutBy']>>> = {
  stopped: 'asker',
  interrupted: 'restart',
};

// Records how an ask ended and what it used, and gives its sandbox up with that record.
export async function writeAskEnd(
  tx: WriteTx<LoopScope>,
  ended: EndedAsk,
  ports: AskEndPorts,
): Promise<void> {
  const ask = ended.ask;
  const cutBy = CUT_BY[ended.outcome];

  await tx.append({
    kind: ASK_KINDS.ended,
    subject: { type: AGENT_ASK_TYPE, id: ask.request_id },
    clear: {
      feature: ask.feature,
      role: ask.role,
      requestID: ask.request_id,
      provider: ask.provider,
      model: ask.model,
      outcome: ended.outcome,
      ...(ended.error === null ? {} : { error: ended.error }),
      ...(ended.usage === null ? {} : { usage: { ...ended.usage } }),
    },
    payload: {},
  });

  await ports.guest?.remove(tx.wired, toAskKey(ask.request_id));

  await ports.tellPriced(tx.wired, {
    feature: ask.feature,
    purpose: 'ask',
    threadID: null,
    turnID: null,
    requestID: ask.request_id,
    startedAtMs: ask.started_at_ms,
    startedSeq: ask.started_seq,
    provider: ask.provider,
    model: ask.model,
    ...(ask.connection_id === null ||
    ask.grant_id === null ||
    ask.account_purpose === null ||
    ask.price_basis === null
      ? {}
      : {
          connectionID: ask.connection_id,
          grantID: ask.grant_id,
          accountPurpose: ask.account_purpose,
          priceBasis: ask.price_basis,
        }),
    error: ended.error,
    usage: ended.usage,
    isFree: ended.isFree,
    ...(cutBy === undefined ? {} : { cutBy }),
  });
}
