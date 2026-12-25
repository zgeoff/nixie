import type { WorkerContext, WriteTx } from '@heynixie/kernel';
import { BACKUP_SET_SUBJECT_TYPE } from '../constants.ts';
import { readAskedSetID } from '../state/read-asked-set-id.ts';
import { readHighestNumber } from '../state/read-highest-number.ts';
import { readIsRestored } from '../state/read-is-restored.ts';
import { readLastCheck } from '../state/read-last-check.ts';
import { readRecordedSets } from '../state/read-recorded-sets.ts';
import { readSet } from '../state/read-set.ts';
import type { BackupsScope, NumberedSet } from '../types.ts';
import { collectFolderSteps } from './collect-folder-steps.ts';
import type { FolderStep } from './collect-folder-steps.ts';
import { logReceived } from './log-received.ts';
import { pickStage } from './pick-stage.ts';
import { runCopyCheck } from './run-copy-check.ts';
import type { RoundDeps } from './types.ts';
import { writeReceived } from './write-received.ts';
import type { AnsweredSet } from './write-received.ts';

type Context = WorkerContext<BackupsScope>;

// One look at the folder: it records what the job answered, takes back each set that a forget made
// stale, stages the set that is due, and moves the check of the newest pair along.
export async function runRound(context: Context, deps: RoundDeps): Promise<void> {
  try {
    await runFolderSteps(context, deps);
    await withdrawStaleSets(context, deps);
  } catch (error) {
    deps.memory.isLookGood = false;
    throw error;
  }

  deps.memory.isLookGood = true;

  const facts = await context.read(async (tx) => {
    const askedSetID = await readAskedSetID(tx);

    return {
      lastPublished: await readSet(tx, { states: ['published'], order: 'newest' }),
      lastCheck: await readLastCheck(tx),
      newest: await readSet(tx, { states: ['staged', 'published', 'failed'], order: 'newest' }),
      lastForgetSeq: await tx.readLastForgetSeq(),
      isAsked: askedSetID !== null,
      isRestored: await readIsRestored(tx),
      zone: await deps.readZone(tx.wired),
    };
  });

  deps.memory.zone = facts.zone;
  deps.memory.lastReceivedAtMs = facts.lastPublished?.receivedAtMs ?? null;
  deps.memory.lastCheck = facts.lastCheck?.outcome ?? null;

  if (context.closing.aborted) {
    return;
  }

  // Until the resume, a set would replace the only keys that fit the backup nixie came from.
  const why = facts.isRestored
    ? null
    : pickStage({ ...facts, nowMs: context.atMs, everyMs: deps.everyMs });

  if (why !== null) {
    await stageSet(context, deps, why);
  }

  if (!context.closing.aborted) {
    // The newest pair can be later than the backup nixie came from, and lacks each file you forgot in
    // between, so until the resume the check leaves the files out.
    const listKeptFiles = facts.isRestored ? null : deps.listKeptFiles;

    await runCopyCheck(context, { ...deps, listKeptFiles }, facts);
  }
}

// Brings the record of the sets and the folder together.
async function runFolderSteps(context: Context, deps: RoundDeps): Promise<void> {
  const first = await readFolderSteps(context, deps);

  const unrecorded = first.filter((step) => step.kind === 'record');

  for (const step of unrecorded) {
    await context.write((tx) => writeStaged(tx, step.manifest));

    context.log('backups.recorded', { set: step.manifest.set });
  }

  // The job may have answered for a set that nixie had not recorded.
  const steps = unrecorded.length === 0 ? first : await readFolderSteps(context, deps);

  for (const step of steps) {
    await runFolderStep(context, deps, step);
  }
}

async function readFolderSteps(context: Context, deps: RoundDeps): Promise<readonly FolderStep[]> {
  const found = await deps.staging.listSets();
  const lineID = await deps.readLineID();

  const numbers = found.map((entry) => entry.set);

  const recorded = await context.read((tx) => readRecordedSets(tx, numbers));

  return collectFolderSteps(found, recorded, lineID);
}

type StagedFacts = Pick<
  Extract<FolderStep, { kind: 'record' }>['manifest'],
  'set' | 'logSeq' | 'why'
>;

// A set that the user asked for is the next one staged, whatever it was staged for.
async function writeStaged(tx: WriteTx<BackupsScope>, staged: StagedFacts): Promise<void> {
  const askedSetID = await readAskedSetID(tx);

  await tx.append({
    kind: 'backups.staged',
    subject: askedSetID === null ? tx.newSubject(BACKUP_SET_SUBJECT_TYPE) : toSubject(askedSetID),
    copies: [],
    payload: { set: staged.set, logSeq: staged.logSeq, why: staged.why },
  });
}

function toSubject(setID: string) {
  return { type: BACKUP_SET_SUBJECT_TYPE, id: setID } as const;
}

async function runFolderStep(context: Context, deps: RoundDeps, step: FolderStep): Promise<void> {
  const staging = deps.staging;

  if (step.kind === 'receive') {
    await runReceive(context, { set: step.recorded.set, receipt: step.receipt });

    // After its record, so a receipt is never lost. While the job runs, a later round removes it.
    await staging.removeSet(step.recorded.set);
  }

  if (step.kind === 'withdraw') {
    await writeWithdrawn(context, step.recorded);
  }

  if (step.kind === 'remove') {
    if (step.isBelowFloor) {
      await writeRaisedFloor(deps, step.set);
    }

    await staging.removeSet(step.set);
  }
}

async function runReceive(context: Context, answered: AnsweredSet): Promise<void> {
  const received = await context.write((tx) => writeReceived(tx, answered));

  if (received !== null) {
    logReceived(context.log, answered.set, received);
  }
}

async function writeWithdrawn(context: Context, recorded: NumberedSet): Promise<void> {
  const isWithdrawn = await context.write(async (tx) => {
    const waiting = await readRecordedSets(tx, []);

    // An ask for a backup may have recorded the job's answer since the round read the set.
    if (!waiting.some((set) => set.set === recorded.set)) {
      return false;
    }

    await tx.append({
      kind: 'backups.withdrawn',
      subject: toSubject(recorded.setID),
      copies: [],
      payload: { set: recorded.set },
    });

    return true;
  });

  if (isWithdrawn) {
    context.log('backups.withdrawn', { set: recorded.set });
  }
}

async function writeRaisedFloor(deps: RoundDeps, set: number): Promise<void> {
  const floor = await deps.staging.readFloor();

  if (set > floor) {
    await deps.staging.writeFloor(set);
  }
}

// A set copied before the last forget still holds the keys of what was forgotten. The floor goes
// first, so from then on the job publishes none of them.
async function withdrawStaleSets(context: Context, deps: RoundDeps): Promise<void> {
  const stale = await context.read(async (tx) => {
    const lastForgetSeq = await tx.readLastForgetSeq();
    const waiting = await readRecordedSets(tx, []);

    return waiting.filter((set) => set.logSeq < lastForgetSeq);
  });

  for (const recorded of stale) {
    await writeRaisedFloor(deps, recorded.set);
    await writeWithdrawn(context, recorded);

    await deps.staging.removeSet(recorded.set);
  }
}

async function stageSet(context: Context, deps: RoundDeps, why: StagedFacts['why']): Promise<void> {
  const staging = deps.staging;

  const found = await staging.listSets();
  const floor = await staging.readFloor();
  const highest = await context.read((tx) => readHighestNumber(tx));

  // Above the floor, or a restore of an old copy would end backups for good.
  const set = Math.max(highest, floor, ...found.map((entry) => entry.set)) + 1;
  const copied = { logSeq: 0 };

  await staging.writeSet(set, async (folder) => {
    const mark = await deps.copyStore(folder);
    const lacksFiles = await deps.probeLacksFiles();

    copied.logSeq = mark.logSeq;

    return {
      format: 1,
      set,
      why,
      stagedAtMs: context.atMs,
      hasFilesFolder: deps.listKeptFiles !== null,
      lacksFiles,
      ...mark,
    };
  });

  await context.write((tx) => writeStaged(tx, { set, why, logSeq: copied.logSeq }));

  context.log('backups.staged', { set, why });
}
