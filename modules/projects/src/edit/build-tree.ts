import { createHmac } from 'node:crypto';
import { createShortID } from '@heynixie/db/database';
import type { Change, Failure, PendingVersion, Tree, Version } from '../types';
import { isValidPath } from './is-valid-path';

export function buildTree(
  initial: readonly Version[],
  changes: readonly Change[],
  salt: string,
): Tree | Failure {
  const files = new Map(initial.map((file) => [file.path, file]));
  const known = new Map(initial.map((file) => [file.digest, file.blob]));

  const pending: PendingVersion[] = [];

  const issued = new Set(initial.map((file) => file.file));

  for (const change of changes) {
    if ('link' in change || 'symlink' in change) {
      return { error: 'invalid_path' };
    }

    const path = pickPath(change);

    if (!isValidPath(path)) {
      return { error: 'invalid_path' };
    }

    const held = files.get(path);

    if ('put' in change) {
      if (!held && hasCollision(files, path)) {
        return { error: 'conflict' };
      }

      const digest = createHmac('sha256', salt).update(change.bytes).digest('hex');
      const existing = known.get(digest);
      const blob = existing ?? crypto.randomUUID();

      if (existing === undefined) {
        pending.push({ blob, digest, bytes: new Uint8Array(change.bytes) });
        known.set(digest, blob);
      }

      const file = held?.file ?? createShortID();

      if (!held && issued.has(file)) {
        return { error: 'conflict' };
      }

      issued.add(file);

      files.set(path, {
        file,
        path,
        digest,
        blob,
        mediaType: change.mediaType,
        size: change.bytes.byteLength,
      });

      continue;
    }

    if (!held) {
      return { error: 'missing' };
    }

    files.delete(path);

    if ('move' in change) {
      if (!isValidPath(change.to)) {
        return { error: 'invalid_path' };
      }

      if (hasCollision(files, change.to)) {
        return { error: 'conflict' };
      }

      files.set(change.to, { ...held, path: change.to });
    }
  }

  const retained = new Set(Array.from(files.values(), (file) => file.blob));

  return { files: [...files.values()], pending: pending.filter((item) => retained.has(item.blob)) };
}

function pickPath(change: Change): string {
  if ('put' in change) {
    return change.put;
  }

  return 'remove' in change ? change.remove : change.move;
}

function hasCollision(files: ReadonlyMap<string, Version>, path: string): boolean {
  for (const other of files.keys()) {
    if (other === path || other.startsWith(`${path}/`) || path.startsWith(`${other}/`)) {
      return true;
    }
  }

  return false;
}
