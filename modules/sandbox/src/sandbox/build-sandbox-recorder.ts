import type { Definitions, JSONObject, Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import type { SandboxEvent, SandboxRecorder, SandboxRow, SandboxTables } from '../types';
import { sandboxCreatedCodec } from './sandbox-created-codec';
import { sandboxDestroyedCodec } from './sandbox-destroyed-codec';
import { sandboxGrantStartedCodec } from './sandbox-grant-started-codec';
import { sandboxGrantedCodec } from './sandbox-granted-codec';
import type { SandboxRecordKind } from './sandbox-record-kind';
import { sandboxSleptCodec } from './sandbox-slept-codec';
import { sandboxSpecSchema } from './sandbox-spec-schema';
import { sandboxWokenCodec } from './sandbox-woken-codec';
import { sandboxesProjection } from './sandboxes-projection';

export interface SandboxRecorderOptions {
  readonly log: Log;

  readonly definitions: () => Definitions;
}

export function buildSandboxRecorder(options: SandboxRecorderOptions): SandboxRecorder {
  if (!options.log.projections.includes(sandboxesProjection)) {
    throw new Error('the log passed to the sandbox recorder lacks the sandboxes projection');
  }

  const query = options.log.writer.db
    .$extendTables<SandboxTables>()
    .selectFrom('sandboxes')
    .select(['sandbox_id', 'adapter', 'owner', 'state', 'spec']);

  return {
    write: async (event) => {
      await writeRecords(options.log, [
        { ...toRecordInput(event), definitions: options.definitions() },
      ]);
    },
    readRow: async (adapter, sandboxID) => {
      const row = await query
        .where('adapter', '=', adapter)
        .where('sandbox_id', '=', sandboxID)
        .executeTakeFirst();

      return row ? toSandboxRow(row) : null;
    },
    list: async (adapter, owner) => {
      const rows = await query
        .where('adapter', '=', adapter)
        .where('owner', '=', owner)
        .orderBy('created_sequence')
        .execute();

      return rows.map((row) => toSandboxRow(row));
    },
  };
}

interface EventRecord {
  readonly kind: SandboxRecordKind;
  readonly payload: JSONObject;
}

function toRecordInput(event: SandboxEvent): EventRecord {
  if (event.event === 'created') {
    return {
      kind: sandboxCreatedCodec.kind,
      payload: sandboxCreatedCodec.encode({
        sandboxID: event.sandboxID,
        adapter: event.adapter,
        spec: event.spec,
      }),
    };
  }

  if (event.event === 'grant_started') {
    return {
      kind: sandboxGrantStartedCodec.kind,
      payload: sandboxGrantStartedCodec.encode({
        secret: event.secret,
        host: event.host,
        ...(event.reference === undefined ? {} : { reference: event.reference }),
        ...(event.fingerprint === undefined ? {} : { fingerprint: event.fingerprint }),
      }),
    };
  }

  if (event.event === 'granted') {
    return {
      kind: sandboxGrantedCodec.kind,
      payload: sandboxGrantedCodec.encode({
        sandboxID: event.sandboxID,
        secret: event.secret,
        host: event.host,
        ...(event.reference === undefined ? {} : { reference: event.reference }),
        ...(event.fingerprint === undefined ? {} : { fingerprint: event.fingerprint }),
      }),
    };
  }

  if (event.event === 'destroyed') {
    return {
      kind: sandboxDestroyedCodec.kind,
      payload: sandboxDestroyedCodec.encode({ sandboxID: event.sandboxID, reason: event.reason }),
    };
  }

  const codec = event.event === 'slept' ? sandboxSleptCodec : sandboxWokenCodec;

  return { kind: codec.kind, payload: codec.encode({ sandboxID: event.sandboxID }) };
}

interface Row {
  readonly sandbox_id: string;
  readonly adapter: string;
  readonly owner: string;
  readonly state: 'awake' | 'sleeping';
  readonly spec: string;
}

function toSandboxRow(row: Row): SandboxRow {
  return {
    sandboxID: row.sandbox_id,
    adapter: row.adapter,
    owner: row.owner,
    state: row.state,
    spec: sandboxSpecSchema.parse(JSON.parse(row.spec)),
  };
}
