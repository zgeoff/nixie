import { operation } from '@heynixie/core';
import type { JsonObject, Operation, WriteTx } from '@heynixie/core';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { CITES_ROLE, EVENT_TARGET_TYPE, ITEM_SUBJECT_TYPE } from '../constants.ts';
import { parseUndoInput } from '../inputs/parse-undo-input.ts';
import { parseChangeRow } from '../state/parse-change-row.ts';
import type { ChangeRow, ItemRow, UndoInput, WriteOutput } from '../types.ts';
import { readItemContent } from './read-item-content.ts';
import { readItem } from './read-item.ts';
import { readPinnedCoreRefusal } from './read-pinned-core-refusal.ts';
import { readStateRefusal } from './read-state-refusal.ts';
import type { StateChange } from './read-state-refusal.ts';
import { readUndoState } from './read-undo-state.ts';

// Reverses a notice's change with a change of the caller's own that names it. A retry changes
// nothing and answers with the item's current version. A notice whose item changed since is
// refused.
export function buildUndo(pinnedCoreTokens: number): Operation<UndoInput, WriteOutput> {
  return operation<UndoInput, WriteOutput>({
    parse: parseUndoInput,

    run(tx, input) {
      const found = tx.get('SELECT * FROM memory_changes WHERE event_id = ?', input.notice);
      const change = found === undefined ? undefined : parseChangeRow(found);
      const item = change === undefined ? undefined : readItem(tx, change.itemID);

      if (
        change === undefined ||
        !change.isNotice ||
        item === undefined ||
        item.state === 'forgotten'
      ) {
        return {
          kind: 'refused',
          code: 'NOT_FOUND',
          message: `no notice ${input.notice}; list the notices to find its ID`,
        };
      }

      return match(readUndoState(tx, change))
        .returnType<WriteOutput>()
        .with('undone', () => toWritten(item, item.version))
        .with('changed-since', () => ({
          kind: 'refused',
          code: 'STALE_VERSION',
          message: `item ${item.shortID} changed after the notice, so nothing changed; open the item to change it`,
        }))
        .with('available', () => writeUndo(tx, { change, item, pinnedCoreTokens }))
        .exhaustive();
    },
  });
}

function toWritten(item: ItemRow, version: number): WriteOutput {
  return { kind: 'written', itemID: item.itemID, shortID: item.shortID, version };
}

interface UndoParts {
  readonly change: ChangeRow;
  readonly item: ItemRow;
  readonly pinnedCoreTokens: number;
}

// A new item is retired, a retire or a restore flips back, a pin flips back, and an edit gets a
// version with the text before it.
function writeUndo(tx: WriteTx, parts: UndoParts): WriteOutput {
  return match(parts.change.change)
    .returnType<WriteOutput>()
    .with('remembered', 'restored', () => writeStateUndo(tx, parts, 'retire'))
    .with('retired', () => writeStateUndo(tx, parts, 'restore'))
    .with('pinned', 'unpinned', (pinned) => writePinUndo(tx, parts, pinned === 'unpinned'))
    .with('edited', () => writeEarlierVersion(tx, parts))
    .exhaustive();
}

function writeStateUndo(tx: WriteTx, parts: UndoParts, change: StateChange): WriteOutput {
  const refusal = readStateRefusal(tx, change, parts.item, parts.pinnedCoreTokens);

  if (refusal !== undefined) {
    return refusal;
  }

  tx.append({
    kind: change === 'retire' ? 'memory.retired' : 'memory.restored',
    subject: { type: ITEM_SUBJECT_TYPE, id: parts.item.itemID },
    open: buildUndoOpen(tx, parts.change),
    payload: change === 'retire' ? { isLapse: false } : {},
  });

  return toWritten(parts.item, parts.item.version);
}

function buildUndoOpen(tx: WriteTx, change: ChangeRow): JsonObject {
  return { provenance: tx.actor.role === 'owner' ? 'owner' : 'untrusted', undoes: change.eventID };
}

// Only an active item can be pinned, and a pin is the item's newest change, so the item is active.
function writePinUndo(tx: WriteTx, parts: UndoParts, isPinned: boolean): WriteOutput {
  const item = parts.item;
  const content = item.contentEventID === null ? null : readItemContent(tx, item.contentEventID);

  const refusal = isPinned
    ? readPinnedCoreRefusal(tx, parts.pinnedCoreTokens, item.itemID, content?.text ?? '')
    : undefined;

  if (refusal !== undefined) {
    return refusal;
  }

  tx.append({
    kind: 'memory.pinned',
    subject: { type: ITEM_SUBJECT_TYPE, id: item.itemID },
    open: buildUndoOpen(tx, parts.change),
    payload: { isPinned },
  });

  return toWritten(item, item.version);
}

// The version before the edit comes back with its text, sources and provenance, so text another
// actor wrote stays marked as theirs.
function writeEarlierVersion(tx: WriteTx, parts: UndoParts): WriteOutput {
  const item = parts.item;

  const earlier = tx.get(
    `SELECT version.event_id, change.provenance FROM memory_versions AS version
      LEFT JOIN memory_changes AS change ON change.event_id = version.event_id
      WHERE version.item_id = ? AND version.version = ?`,
    item.itemID,
    parts.change.version - 1,
  );

  const eventID = earlier?.['event_id'];
  const content = typeof eventID === 'string' ? readItemContent(tx, eventID) : null;

  invariant(
    content !== null,
    'an edited item keeps the version before the edit until it is forgotten',
  );

  const refusal =
    item.isPinned && item.state === 'active'
      ? readPinnedCoreRefusal(tx, parts.pinnedCoreTokens, item.itemID, content.text)
      : undefined;

  if (refusal !== undefined) {
    return refusal;
  }

  const version = item.version + 1;
  const provenance = earlier?.['provenance'] === 'owner' ? 'owner' : 'untrusted';

  tx.append({
    kind: 'memory.edited',
    subject: { type: ITEM_SUBJECT_TYPE, id: item.itemID },
    references: content.eventIDs.map((cited) => ({
      role: CITES_ROLE,
      target: { type: EVENT_TARGET_TYPE, id: cited },
    })),
    open: { version, shortID: item.shortID, provenance, undoes: parts.change.eventID },
    payload: { ...content, version },
  });

  return toWritten(item, version);
}
