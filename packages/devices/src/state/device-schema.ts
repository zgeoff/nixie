import type { Schema } from '@heynixie/core';

export const DEVICE_SCHEMA: Schema = {
  owner: 'devices',
  revisions: [
    {
      name: 'create-sessions',
      statements: [
        `CREATE TABLE devices_sessions (
          session_id TEXT PRIMARY KEY,
          code_id TEXT NOT NULL,

          -- The device name stays sealed in this event, so the table holds no words.
          enrolled_event_id TEXT NOT NULL,
          token_digest TEXT NOT NULL UNIQUE,
          created_at_ms INTEGER NOT NULL,
          last_used_at_ms INTEGER NOT NULL,
          revoked_at_ms INTEGER
        ) STRICT`,
        `CREATE TABLE devices_codes (
          code_id TEXT PRIMARY KEY,
          code_digest TEXT NOT NULL UNIQUE,
          issued_by TEXT,
          expires_at_ms INTEGER NOT NULL,
          used_by TEXT
        ) STRICT`,

        // A client action's ID, as a keyed fingerprint, and what its first call did, so a retry
        // answers the same session or code.
        `CREATE TABLE devices_actions (
          action_digest TEXT PRIMARY KEY,
          procedure TEXT NOT NULL CHECK (procedure IN ('issue-code', 'enrol', 'revoke')),
          input_key TEXT NOT NULL,
          subject_id TEXT NOT NULL
        ) STRICT`,
      ],
    },
  ],
};
