import type {
  ContractClient,
  ContractInputs,
  ContractOutputs,
  Span,
  buildQueryUtils,
} from '@heynixie/contract';
import type { QueryClient } from '@tanstack/react-query';

type QueryUtils = ReturnType<typeof buildQueryUtils>;

export interface NixieClient {
  readonly client: ContractClient;
  readonly queryUtils: QueryUtils;
}

export interface RouterContext extends NixieClient {
  readonly queryClient: QueryClient;
}

export type ReadonlyDeep<T> = unknown extends T
  ? T
  : T extends Date | ((...args: readonly never[]) => unknown)
    ? T
    : { readonly [Key in keyof T]: ReadonlyDeep<T[Key]> };

export interface OutboxMessage {
  readonly clientMessageId: string;
  readonly spans: readonly Readonly<Span>[];
  readonly text: string;
  readonly thread: string;

  readonly timeZone?: string | undefined;

  readonly writtenAt?: string | undefined;

  // the files the message carries, images and audio, which their types tell apart
  readonly images?: readonly File[] | undefined;

  readonly unreadImages?: number | undefined;
}

export type PauseCause = NonNullable<ContractOutputs['nixie']['read']['paused']>['cause'];

export type AdminHealth = ContractOutputs['admin']['readHealth'];

export type ModelKey = ContractOutputs['admin']['readModelKeys']['keys'][number];

export type SpendStop = ContractOutputs['spend']['read'];

export type SpendTrip = Extract<SpendStop, { readonly state: 'tripped' }>;

export type SpendRouteTrip = SpendStop['routes'][number];

export type SpendProviderTrip = SpendStop['providers'][number];

export type SpendCountsRead = ContractOutputs['spend']['counts'];

export type SpendPeriodCount = ContractOutputs['spend']['counts']['routes'][number]['day'];

export type SpendRaiseInput = ContractInputs['spend']['raise'];

export type SpendSetCountInput = ContractInputs['spend']['setCount'];

export type SpendSetCountOutput = ContractOutputs['spend']['setCount'];

export type MemoryItem = ContractOutputs['memory']['listItems']['items'][number];

export type GalleryImage = ReadonlyDeep<ContractOutputs['images']['read']>;

export type ForgetBackup = ReadonlyDeep<ContractOutputs['conversation']['forget']['backup']>;

export type ForgetPreview = ReadonlyDeep<ContractOutputs['memory']['previewForget']>;

export type RetiredForgetItem = ReadonlyDeep<
  ContractOutputs['memory']['previewForgetRetired']['items'][number]
>;

export type MemoryVersion = ReadonlyDeep<ContractOutputs['memory']['readItem']['versions'][number]>;

export type UnknownOutcomeItem = ReadonlyDeep<
  ContractOutputs['approvals']['listItems']['unknownOutcomes'][number]
>;

export type LockedHoldItem = ReadonlyDeep<
  ContractOutputs['approvals']['listItems']['lockedHolds'][number]
>;

export type ApprovalItem = ReadonlyDeep<ContractOutputs['approvals']['listItems']['items'][number]>;

export type ApprovalRead = ReadonlyDeep<
  ContractOutputs['approvals']['readProposals']['proposals'][number]
>;

export type ApprovalBody = ApprovalItem['body'];

export type MemoryProposal = NonNullable<ApprovalBody['memory']>;

export type MemoryNotice = ReadonlyDeep<
  ContractOutputs['memory']['listNotices']['notices'][number]
>;

export type MemoryNoticeEntry = MemoryNotice['entries'][number];

export type MomentSummary = ReadonlyDeep<
  ContractOutputs['memory']['listMoments']['moments'][number]
>;

export type MomentDetail = ReadonlyDeep<ContractOutputs['memory']['readMoment']>;

export type MomentSpanRecord = ReadonlyDeep<
  ContractOutputs['memory']['readMomentSpan']['records'][number]
>;

export type MomentDestroyPreview = ReadonlyDeep<ContractOutputs['memory']['previewMomentDestroy']>;

export type VaultEntry = ContractOutputs['vault']['list']['entries'][number];

export type WalletPurchase = ContractOutputs['wallet']['purchases']['purchases'][number];

export type SpendRaiseOutput = ContractOutputs['spend']['raise'];

export type Note = ReadonlyDeep<
  Extract<ContractOutputs['notebook']['readNote'], { title: string }>
>;

export type NoteLink = Note['links'][number];

export type NoteCheck = ReadonlyDeep<ContractOutputs['notebook']['readCheck']>;

export type ListedConnection = ReadonlyDeep<ContractOutputs['connections']['list'][number]>;

export type ConnectionForgetStatus = ReadonlyDeep<
  ContractOutputs['connections']['readForgetStatus'][number]
>;

export type SetupReading = ReadonlyDeep<ContractOutputs['connections']['readSetup']>;
