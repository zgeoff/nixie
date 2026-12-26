import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import type { V1Attachment, V1Record } from '../types.ts';

export interface V1DatabaseContents {
  readonly records: readonly V1Record[];
  readonly attachments: readonly V1Attachment[];
  readonly keys: readonly { readonly keyID: string; readonly wrapped: Uint8Array }[];
  readonly schemaVersion?: number;

  // v1 runs its databases in write-ahead-log mode; a clean stop leaves the mode in the header.
  readonly journalMode?: 'delete' | 'wal';

  // SQL run on nixie.db after the records, such as a feature's tables and rows.
  readonly extraSQL?: readonly string[];
}

// Writes a synthetic v1 source, at schema version 133 unless told otherwise, into a directory: `nixie.db` with the
// record tables, and `keys.db` with the wrapped keys. Both are closed when this returns.
export function createV1Database(directory: string, contents: V1DatabaseContents): void {
  const nixie = new Database(join(directory, 'nixie.db'), { create: true, strict: true });

  // Each statement commits on its own, and a commit that waits for a disk took about 10 ms. The
  // file doesn't keep this setting.
  nixie.run('pragma synchronous = off');
  nixie.run(`pragma journal_mode = ${contents.journalMode ?? 'delete'}`);
  nixie.run('create table schema_version (id integer primary key, version integer not null)');

  nixie.run('insert into schema_version (id, version) values (1, ?)', [
    contents.schemaVersion ?? 133,
  ]);

  nixie.run(`create table records (
    sequence integer primary key, recorded_at integer not null, kind text not null, thread text,
    step_key text, parent integer, content_source text, decision text, prompt_cause text,
    snapshot_hash text not null, persona_version text, job_version text, proposal_id text,
    approval_id text, action_hash text, payload text not null, key_id text, sealed blob)`);

  nixie.run(
    'create table record_attachments (sequence integer not null, position integer not null, sealed blob not null, primary key (sequence, position))',
  );

  const insertRecord = nixie.prepare(
    'insert into records values ($sequence, $recordedAt, $kind, $thread, $stepKey, $parent, $contentSource, $decision, $promptCause, $snapshotHash, $personaVersion, $jobVersion, $proposalID, $approvalID, $actionHash, $payload, $keyID, $sealed)',
  );

  for (const record of contents.records) {
    insertRecord.run({
      sequence: record.sequence,
      recordedAt: record.recordedAtMs,
      kind: record.kind,
      thread: record.thread,
      stepKey: record.stepKey,
      parent: record.parent,
      contentSource: record.contentSource,
      decision: record.decision,
      promptCause: record.promptCause,
      snapshotHash: record.snapshotHash,
      personaVersion: record.personaVersion,
      jobVersion: record.jobVersion,
      proposalID: record.proposalID,
      approvalID: record.approvalID,
      actionHash: record.actionHash,
      payload: record.payload,
      keyID: record.keyID,
      sealed: record.sealed,
    });
  }

  const insertAttachment = nixie.prepare(
    'insert into record_attachments values ($sequence, $position, $sealed)',
  );

  for (const attachment of contents.attachments) {
    insertAttachment.run({
      sequence: attachment.sequence,
      position: attachment.position,
      sealed: attachment.sealed,
    });
  }

  for (const statement of contents.extraSQL ?? []) {
    nixie.run(statement);
  }

  nixie.run('pragma wal_checkpoint(truncate)');
  nixie.close(true);

  const keys = new Database(join(directory, 'keys.db'), { create: true, strict: true });

  keys.run('pragma synchronous = off');
  keys.run('pragma journal_mode = delete');
  keys.run('create table record_keys (key_id text primary key, wrapped blob not null)');

  const insertKey = keys.prepare('insert into record_keys values ($keyID, $wrapped)');

  for (const key of contents.keys) {
    insertKey.run({ keyID: key.keyID, wrapped: key.wrapped });
  }

  keys.close();
}
