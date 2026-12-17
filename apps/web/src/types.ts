import type { ContractClient, ContractOutputs } from '@heynixie/contract';
import type { createTanstackQueryUtils } from '@orpc/tanstack-query';
import type { StartTimer } from './utils/start-platform-timer.ts';

type QueryUtils = ReturnType<typeof createTanstackQueryUtils<ContractClient>>;

export interface NixieClient {
  readonly client: ContractClient;
  readonly queryUtils: QueryUtils;
  readonly now: () => number;
  readonly startTimer: StartTimer;
}

export type { Message } from '@heynixie/contract';

export type LiveEvent =
  ContractOutputs['live']['follow'] extends AsyncIterable<infer Event> ? Event : never;

export type Hold = ContractOutputs['approvals']['list']['holds'][number];

export type MemoryNotice = ContractOutputs['memory']['notices']['notices'][number];

export type MessageSource = ContractOutputs['conversation']['forget']['sources'][number];

type ReadMessage = ContractOutputs['conversation']['read']['messages'][number];

export type MessageFile = NonNullable<Extract<ReadMessage, { state: 'present' }>['file']>;

export type ActivityEntry = ContractOutputs['activity']['list']['entries'][number];

export type HoldAnswer = ContractOutputs['approvals']['answer'];
