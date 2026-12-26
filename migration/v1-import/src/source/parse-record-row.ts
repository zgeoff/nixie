import type { V1Attachment, V1Record } from '../types.ts';

// Thrown when a v1 row does not have the shape of schema version 133. The source check refuses
// any other version first, so this means a damaged copy.
export class V1RowError extends Error {
  constructor(message: string) {
    super(message);

    this.name = 'V1RowError';
  }
}

export function parseRecordRow(row: unknown): V1Record {
  const value = toRow(row, 'records');

  return {
    sequence: parseInteger(value, 'sequence'),
    recordedAtMs: parseInteger(value, 'recorded_at'),
    kind: parseText(value, 'kind'),
    thread: parseOptionalText(value, 'thread'),
    stepKey: parseOptionalText(value, 'step_key'),
    parent: parseOptionalInteger(value, 'parent'),
    contentSource: parseOptionalText(value, 'content_source'),
    decision: parseOptionalText(value, 'decision'),
    promptCause: parseOptionalText(value, 'prompt_cause'),
    snapshotHash: parseText(value, 'snapshot_hash'),
    personaVersion: parseOptionalText(value, 'persona_version'),
    jobVersion: parseOptionalText(value, 'job_version'),
    proposalID: parseOptionalText(value, 'proposal_id'),
    approvalID: parseOptionalText(value, 'approval_id'),
    actionHash: parseOptionalText(value, 'action_hash'),
    payload: parseText(value, 'payload'),
    keyID: parseOptionalText(value, 'key_id'),
    sealed: parseOptionalBytes(value, 'sealed'),
  };
}

function parseOptionalText(row: Readonly<Record<string, unknown>>, column: string): string | null {
  return row[column] === null ? null : parseText(row, column);
}

function parseOptionalBytes(
  row: Readonly<Record<string, unknown>>,
  column: string,
): Uint8Array | null {
  return row[column] === null ? null : parseBytes(row, column);
}

export function parseAttachmentRow(row: unknown): V1Attachment {
  const value = toRow(row, 'record_attachments');

  return {
    sequence: parseInteger(value, 'sequence'),
    position: parseInteger(value, 'position'),
    sealed: parseBytes(value, 'sealed'),
  };
}

export function parseKeyRow(row: unknown): {
  readonly keyID: string;
  readonly wrapped: Uint8Array;
} {
  const value = toRow(row, 'record_keys');

  return { keyID: parseText(value, 'key_id'), wrapped: parseBytes(value, 'wrapped') };
}

export function toRow(row: unknown, table: string): Readonly<Record<string, unknown>> {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    throw new V1RowError(`a ${table} row is not an object`);
  }

  return Object.fromEntries(Object.entries(row));
}

export function parseText(row: Readonly<Record<string, unknown>>, column: string): string {
  const value = row[column];

  if (typeof value !== 'string') {
    throw new V1RowError(`${column} is not text`);
  }

  return value;
}

export function parseInteger(row: Readonly<Record<string, unknown>>, column: string): number {
  const value = row[column];

  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new V1RowError(`${column} is not an integer`);
  }

  return value;
}

export function parseOptionalInteger(
  row: Readonly<Record<string, unknown>>,
  column: string,
): number | null {
  return row[column] === null ? null : parseInteger(row, column);
}

function parseBytes(row: Readonly<Record<string, unknown>>, column: string): Uint8Array {
  const value = row[column];

  if (!(value instanceof Uint8Array)) {
    throw new V1RowError(`${column} is not a blob`);
  }

  return value;
}
