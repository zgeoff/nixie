import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { SYSTEM_FLAG } from '../constants.ts';
import type { TableShape, VersionedCore, VersionsScope, VersionsWriteTx } from '../types.ts';
import { pickMarkStep } from './pick-mark-step.ts';
import type { MarkStep, MarkedItem } from './pick-mark-step.ts';
import { readHeldItems } from './read-held-items.ts';
import type { AgentLookup, Reach } from './types.ts';

export interface MarkRequest {
  readonly agents: AgentLookup;
  readonly reach: Reach;
  readonly items: readonly MarkedItem[];
  readonly isSystem: boolean;
}

// What a mark of these items would change, or why it changes none.
export async function readMarkStep<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
  Flag extends string,
>(
  tx: ReadTx<VersionsScope<Owner, Type, Tables>>,
  versioned: VersionedCore<Owner, Type, Tables, Body, Flag>,
  request: MarkRequest,
): Promise<MarkStep> {
  const itemIDs = request.items.map((item) => item.itemID);

  const owners = await versioned.readOwners(tx, itemIDs);

  const held = await readHeldItems(tx.wired, owners, {
    agents: request.agents,
    reach: request.reach,
  });

  const heads = await versioned.list(tx, { state: 'any' });

  return pickMarkStep(request.items, {
    held,
    versions: new Map(heads.map((head) => [head.item.id, head.version])),
    isSystem: request.isSystem,
  });
}

export interface Marks {
  readonly items: readonly MarkedItem[];
  readonly isSystem: boolean;
}

// Marks each item of a step that applies, and returns them.
export async function writeMarks<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
  Body,
>(
  tx: VersionsWriteTx<VersionsScope<Owner, Type, Tables>>,
  versioned: VersionedCore<Owner, Type, Tables, Body, typeof SYSTEM_FLAG>,
  marks: Marks,
): Promise<readonly SubjectRef[]> {
  const subjects: SubjectRef[] = [];

  for (const item of marks.items) {
    const subject = { type: versioned.subjectType, id: item.itemID };

    const marked = await versioned.flag(tx, subject, {
      base: item.version,
      name: SYSTEM_FLAG,
      on: marks.isSystem,
    });

    invariant(marked.kind === 'applied', 'the step checked each item it marks');

    subjects.push(subject);
  }

  return subjects;
}
