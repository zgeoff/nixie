import type { WriteTx } from '@heynixie/kernel';
import { LOOP_KINDS } from '../constants.ts';
import type { LoopRecord } from '../state/types.ts';
import type { LoopScope } from '../types.ts';
import { collectOfferedNames } from './collect-offered-names.ts';
import { dropOmittedTurns } from './drop-omitted-turns.ts';
import { pickWords } from './pick-words.ts';
import type { OtherAgent } from './types.ts';

export interface ToldLists {
  readonly tools: readonly string[];

  // null when the record names no agents.
  readonly otherAgents: readonly OtherAgent[] | null;
}

// The tools and the other agents that the model last heard of, from the newest record that lists them
// and still has its words: the news, or an opening, which names every one. null when none does.
export async function readToldLists(
  tx: WriteTx<LoopScope>,
  records: readonly LoopRecord[],
): Promise<ToldLists | null> {
  const kept = dropOmittedTurns(records);

  const told = [
    kept.findLast((record) => record.kind === 'news' && !record.erased),
    kept.findLast((record) => record.kind === 'opened' && !record.erased),
  ]
    .flatMap((record) => record ?? [])
    .toSorted((left, right) => right.seq - left.seq);

  const payloads = await tx.readPayloads(told.map((record) => record.eventID));

  const lists = told.flatMap((record): ToldLists[] => {
    const payload = payloads.get(record.eventID);

    if (record.kind === 'news') {
      const news = pickWords(LOOP_KINDS.news, payload);

      return news === null ? [] : [{ tools: news.tools, otherAgents: news.otherAgents ?? null }];
    }

    const opened = pickWords(LOOP_KINDS.opened, payload);

    return opened === null
      ? []
      : [
          {
            tools: collectOfferedNames({
              loaded: opened.tools,
              carried: [],
              groups: opened.groups,
            }),
            otherAgents: opened.otherAgents ?? null,
          },
        ];
  });

  return lists[0] ?? null;
}
