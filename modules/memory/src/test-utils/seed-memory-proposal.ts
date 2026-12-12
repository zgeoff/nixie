import {
  createRecordKey,
  removeRecordKey,
  withWriteTransaction,
  writeRecords,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import {
  buildProposeDeps,
  proposeInTransaction,
  readProposal,
  writeSettlement,
} from '@heynixie/proposals';
import invariant from 'tiny-invariant';
import { readCurrentItemKey } from '../item-key/read-current-item-key';
import { proposalLabelsCodec } from '../label/proposal-labels-codec';
import { encodeProposalText } from '../proposal/encode-proposal-text';
import type { Labels, QuoteEvidence, VersionRef } from '../types';
import { buildSettlementDeps } from '../upgrade/build-settlement-deps';
import type { TestMemory } from './start-test-memory';
import { writeOwnerMessageRecord } from './write-owner-message-record';

export interface SeedProposalRequest {
  readonly text: string;

  // the version of an item that the proposal edits; without it, the proposal makes a new item
  readonly target?: VersionRef;

  // the words the proposal quoted, and the place of the quote in the message it quoted
  readonly quote?: string;
  readonly evidence?: QuoteEvidence;

  // the labels the proposal would give the item, which it carries as a record of their own
  readonly labels?: Labels;

  readonly thread?: string;

  // the notice that the proposal joins
  readonly noticeKey?: string;
}

export interface SeededProposal {
  readonly proposalID: string;
  readonly itemID: string;

  // the short ID that the proposal's card showed
  readonly shortID: string;

  // true when the proposal makes a new item, whose key is the proposal's own
  readonly isNewItem: boolean;
}

const proposalLapseMs = 14 * 24 * 60 * 60 * 1000;

// Writes a memory proposal as an older release did, which nothing writes now: the records, the
// sealed text and the shared row that an upgrade finds open.
export async function seedMemoryProposal(
  memory: Pick<TestMemory, 'log'>,
  request: SeedProposalRequest,
): Promise<SeededProposal> {
  const log = memory.log;
  const thread = request.thread ?? 'conversation';
  const proposalID = crypto.randomUUID();
  const itemID = request.target?.itemID ?? crypto.randomUUID();
  const definitions = { snapshotHash: 'sha256:test' };

  const key = await readProposalKey(memory, itemID, request.target !== undefined);

  const sealed = await encodeProposalText(key, proposalID, {
    text: request.text,
    quote: request.quote ?? null,
    checkerReason: null,
    salt: 'c2VlZGVkLXNhbHQ=',
  });

  const actionHash = `sha256:${proposalID}`;

  const sealedLabels =
    request.labels === undefined
      ? undefined
      : await proposalLabelsCodec.encode(key, proposalID, request.labels);

  const shortID = await withWriteTransaction(log.writer, async (tx) => {
    const proposed = await proposeInTransaction(
      buildProposeDeps({ log, clock: { now: () => Date.now() }, definitions: () => definitions }),
      tx,
      {
        proposalID,
        family: 'memory',
        kind: 'memory_write',
        cause: 'no_quote',
        riskClass: 'routine',
        actionHash,
        ruleHash: null,
        thread,
        taskID: thread,
        deadlineAt: null,
        sameThing: null,
        intervalMs: proposalLapseMs,
      },
    );

    await writeRecordsInTransaction(tx, log, [
      {
        kind: 'memory.proposed',
        definitions,
        thread,
        contentSource: 'untrusted',
        payload: {
          proposalID,
          itemID,
          isNewItem: request.target === undefined,
          operation: 'remember',
          targetVersion: request.target?.version ?? null,
          isPinned: false,
          reviewReason: 'no_quote',
          actionHash,
          sealed,
          evidence: request.evidence === undefined ? null : { ...request.evidence },
          origin: 'conversation',
          source: 'untrusted',
          taskID: thread,
          capGroup: `seed/${proposalID}`,
          checks: {},
          model: null,
          noticeKey: request.noticeKey ?? null,
          lapseAt: proposed.lapsesAt,
        },
      },
      ...(sealedLabels === undefined
        ? []
        : [
            {
              kind: 'memory.proposal_labelled' as const,
              definitions,
              thread,
              contentSource: 'untrusted' as const,
              payload: {
                proposalID,
                itemID,
                sealed: sealedLabels,
                targetRevision: request.target?.version ?? null,
                isLabelOnly: false,
              },
            },
          ]),
    ]);

    return proposed.shortID;
  });

  return { proposalID, itemID, shortID, isNewItem: request.target === undefined };
}

async function readProposalKey(
  memory: Pick<TestMemory, 'log'>,
  itemID: string,
  isExisting: boolean,
): Promise<CryptoKey> {
  if (!isExisting) {
    const created = await createRecordKey(memory.log, itemID);

    return created.key;
  }

  const current = await readCurrentItemKey(memory.log, itemID);

  invariant(current.status === 'readable', 'the item of the proposal has a key');

  return current.key;
}

// Closes a seeded proposal as a decline, as an older release did when the user rejected it: the
// shared settlement writes the record that closes the row, and a proposal for a new item loses its
// key.
export async function declineMemoryProposal(
  memory: Pick<TestMemory, 'log'>,
  proposal: SeededProposal,
  reason: string | null = null,
): Promise<void> {
  const log = memory.log;

  const deps = buildSettlementDeps({
    log,
    clock: { now: () => Date.now() },
    definitions: () => ({ snapshotHash: 'sha256:test' }),
  });

  await withWriteTransaction(log.writer, async (tx) => {
    const row = await readProposal(tx, proposal.proposalID);

    invariant(row, 'the seeded proposal has its shared row');

    await writeSettlement(deps, tx, {
      row,
      outcome: 'declined',
      answeredBy: 'host',
      usedBy: null,
      reason,
      detail: null,
      otherStakes: [],
      byProposer: false,
    });
  });

  if (proposal.isNewItem) {
    await removeRecordKey(log, proposal.itemID);
  }
}

export interface QuotedProposalRequest {
  // the message of the user that the proposal quotes
  readonly message: string;
  readonly text: string;
  readonly quote: string;

  readonly target?: VersionRef;
  readonly labels?: Labels;
}

export interface QuotedProposal {
  readonly proposal: SeededProposal;

  // the sequence of the message that the proposal quotes
  readonly recordSequence: number;
}

// Writes the message of the user, and a proposal that quotes it, as an older release held one.
export async function seedQuotedProposal(
  memory: Pick<TestMemory, 'log'>,
  request: QuotedProposalRequest,
): Promise<QuotedProposal> {
  const recordSequence = await writeOwnerMessageRecord(memory.log, {
    thread: 'conversation',
    text: request.message,
    spans: [{ start: 0, end: request.message.length, source: 'typed' }],
  });

  const start = request.message.indexOf(request.quote);

  invariant(start !== -1, 'the message holds the quote');

  const proposal = await seedMemoryProposal(memory, {
    text: request.text,
    quote: request.quote,
    evidence: { recordSequence, start, end: start + request.quote.length },
    ...(request.target === undefined ? {} : { target: request.target }),
    ...(request.labels === undefined ? {} : { labels: request.labels }),
  });

  return { proposal, recordSequence };
}

// Writes the record of a write from another thread that merged into an open proposal, as an older
// release did when two writes proposed the same memory.
export async function seedProposalMerge(
  memory: Pick<TestMemory, 'log'>,
  proposal: SeededProposal,
  thread: string,
): Promise<void> {
  await writeRecords(memory.log, [
    {
      kind: 'memory.proposal_merged',
      definitions: { snapshotHash: 'sha256:test' },
      thread,
      payload: {
        mergeID: crypto.randomUUID(),
        proposalID: proposal.proposalID,
        itemID: proposal.itemID,
        origin: 'task',
        taskID: thread,
        model: 'claude-test-1',
        noticeKey: null,
        lapseAt: Date.now() + proposalLapseMs,
      },
    },
  ]);
}
