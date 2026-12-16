import { expect, expectTypeOf, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Clock } from '@heynixie/clock';
import { readQueryRows } from '@heynixie/db/database';
import { nixieSchema } from '@heynixie/db/migration';
import {
  logProjections,
  runProjectionRebuild,
  withWriteTransaction,
  writeRecords,
} from '@heynixie/log/records';
import type { JSONValue, Log } from '@heynixie/log/records';
import { startWriter } from '@heynixie/log/storage';
import { seedPurgedRecordKey } from '@heynixie/log/test-utils';
import { mapPromptProposalRecord } from '@heynixie/prompts';
import { proposeInTransaction } from '@heynixie/proposals';
import { startTestProposals } from '@heynixie/proposals/test-utils';
import { mapSkillProposalRecord } from '@heynixie/skills';
import { createFakeClock } from '@zgeoff/testing/clock';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startInProcessNixie } from '../test-utils';
import { seedLegacySkillProjection } from '../test-utils/seed-legacy-skill-projection';
import { buildServerLog } from './build-server-log';
import type { CrashHarness } from './join-crash-harness';
import type { ServerOptions } from './start-server';

// A database at the schema just before the proposals migration, with the legacy records written
// through the log, then upgraded by the normal start.
type LegacyKind =
  | 'skills.write_proposed'
  | 'skills.write_approved'
  | 'skills.write_rejected'
  | 'prompts.override_proposed'
  | 'prompts.override_approved'
  | 'prompts.override_rejected';

interface ProposeRequest {
  readonly family: 'skill' | 'prompt';
  readonly sameThing: string;
}

function setupTest() {
  return {
    startNixie: async () => {
      const nixie = await startInProcessNixie({ hasStarterRules: false });

      await nixie.waitForLogEvent('ready');

      return {
        nixie,
        stop: async () => {
          nixie.signalStop();

          const exit = await nixie.waitForExit();

          return exit.records;
        },
      };
    },

    // the records a purge writes, which a start over data that owes none must leave out
    readPurgeKinds: (records: readonly { readonly kind: string }[]) =>
      records
        .map((record) => record.kind)
        .filter((kind) =>
          [
            'memory.evidence_purge_started',
            'memory.evidence_purge_closed',
            'memory.evidence_purged',
            'record.forgotten',
          ].includes(kind),
        ),
    startProposalsUpgrade: async () => {
      const migrationName = 'add the prompt family and the same-thing key to the proposals';
      const lapseMs = 14 * 24 * 60 * 60 * 1000;

      const stack = new AsyncDisposableStack();

      onTestFinished(() => stack.disposeAsync());

      const dataDir = await mkdtemp(join(tmpdir(), 'nixie-proposals-upgrade-'));

      stack.defer(() => rm(dataDir, { recursive: true, force: true }));

      const proposalsMigration = nixieSchema.migrations.find(
        (candidate) => candidate.name === migrationName,
      );

      invariant(proposalsMigration);

      const clock = createFakeClock({ startMs: Date.parse('2026-11-02T09:00:00Z') });

      const before = await startWriter({
        dataDir,
        clock,
        schema: {
          ...nixieSchema,
          migrations: nixieSchema.migrations.slice(
            0,
            nixieSchema.migrations.indexOf(proposalsMigration),
          ),
        },
      });

      const deploymentKey = await crypto.subtle.generateKey(
        { name: 'AES-KW', length: 256 },
        false,
        ['wrapKey', 'unwrapKey'],
      );

      const oldLog: Log = {
        writer: before,
        deploymentKey,
        projections: [...logProjections, seedLegacySkillProjection(lapseMs)],
      };

      const definitions = { snapshotHash: 'snapshot-a' };

      const write = (
        kind: LegacyKind,
        thread: string,
        payload: Readonly<Record<string, JSONValue>>,
      ) => writeRecords(oldLog, [{ kind, definitions, thread, payload }]);

      const mappers = [mapSkillProposalRecord, mapPromptProposalRecord];

      const upgrade = async () => {
        await before.stop();

        const writer = await startWriter({ dataDir, clock });

        stack.defer(() => writer.stop());

        return {
          writer,
          log: buildServerLog(writer, deploymentKey),
          readRows: () =>
            readQueryRows(
              sql`select * from proposals order by created_sequence`,
              writer.db,
              z.record(z.string(), z.json()),
            ),
        };
      };

      const proposals = await startTestProposals({
        mappers,
        families: ['skill', 'prompt'],
      });

      return {
        clock,
        write,
        upgrade,
        readPreviousMigration: () =>
          nixieSchema.migrations[nixieSchema.migrations.indexOf(proposalsMigration) - 1]?.name,
        proposals,
        writeSkillProposal: (proposalID: string, name: string) =>
          write('skills.write_proposed', 'conversation', {
            proposalID,
            name,
            skillHash: `hash-${proposalID}`,
            baseHash: null,
            files: [{ path: 'SKILL.md', text: '# Notes\n' }],
            untypedToken: null,
            provenance: { runID: 'run-1', callID: 'call-1', profile: 'standard' },
          }),
        writePromptProposal: (proposalID: string, promptID: string, thread: string) =>
          write('prompts.override_proposed', thread, {
            proposalID,
            promptID,
            proposalHash: `hash-${proposalID}`,
            baseHash: null,
            entry: {},
            files: [],
            reason: 'Tighten it.',
            provenance: { runID: 'run-1', callID: 'call-2', profile: 'standard' },
          }),
        rebuild: (target: Log) => runProjectionRebuild(target),
        propose: (target: Log, input: ProposeRequest) =>
          withWriteTransaction(target.writer, (tx) =>
            proposeInTransaction({ ...proposals.deps, log: target, clock }, tx, {
              family: input.family,
              kind: 'internal_change',
              cause: input.family === 'skill' ? 'skill_write' : 'prompt_override',
              riskClass: input.family === 'skill' ? 'routine' : 'always_ask',
              actionHash: 'hash-new',
              ruleHash: null,
              thread: 'conversation',
              taskID: null,
              deadlineAt: null,
              sameThing: input.sameThing,
            }),
          ),
        readOpen: async (target: Log) => {
          const open = await sql`select family, same_thing from proposals
            where state = 'pending' order by created_sequence`.execute(target.writer.db);

          return open.rows;
        },
      };
    },
  };
}

test('it writes no purge record at a start over data that owes no purge', async () => {
  const ctx = setupTest();

  const started = await ctx.startNixie();
  const records = await started.stop();

  expect(ctx.readPurgeKinds(records)).toStrictEqual([]);
});

test('it writes nothing at a second start over the same data', async () => {
  const ctx = setupTest();

  const started = await ctx.startNixie();

  await started.stop();

  const again = started.nixie.startAgain();

  await again.waitForLogEvent('ready');

  again.signalStop();

  const exit = await again.waitForExit();

  expect(ctx.readPurgeKinds(exit.records)).toStrictEqual([]);
});

test('it gives an upgraded database the same rows as a rebuild, in every column', async () => {
  const base = setupTest();

  const ctx = await base.startProposalsUpgrade();

  await ctx.writeSkillProposal('skill-1', 'notes');
  await ctx.writeSkillProposal('skill-2', 'rotas');
  await ctx.writePromptProposal('prompt-1', 'compaction', 'conversation');

  await ctx.write('skills.write_approved', 'conversation', {
    proposalID: 'skill-1',
    approvalID: 'skill-approval-1',
    skillHash: 'hash-skill-1',
    isEdited: false,
    approver: 'owner',
    identityID: 'owner',
    channel: 'host',
  });

  await ctx.write('skills.write_rejected', 'conversation', {
    proposalID: 'skill-2',
    identityID: 'owner',
  });

  await ctx.write('prompts.override_approved', 'conversation', {
    proposalID: 'prompt-1',
    approvalID: 'approval-1',
    proposalHash: 'hash-prompt-1',
    isEdited: false,
    approver: 'owner',
    channel: 'browser',
    identityID: 'identity-1',
  });

  await ctx.writePromptProposal('prompt-2', 'session', 'conversation');
  await ctx.writePromptProposal('prompt-3', 'compaction', 'task-1');
  await ctx.write('prompts.override_rejected', 'task-1', { proposalID: 'prompt-3' });

  const upgraded = await ctx.upgrade();
  const migrated = await upgraded.readRows();

  await ctx.rebuild(upgraded.log);

  const rebuilt = await upgraded.readRows();

  expect(migrated).toStrictEqual(rebuilt);

  expect(
    migrated.map((row) => [row['proposal_id'], row['state'], row['used_by'], row['answered_by']]),
  ).toStrictEqual([
    ['skill-1', 'approved', 'skill-approval-1', 'owner'],
    ['skill-2', 'declined', null, 'owner'],
    ['prompt-1', 'approved', 'approval-1', 'identity-1'],
    ['prompt-2', 'pending', null, null],
    ['prompt-3', 'declined', null, null],
  ]);
});

test('it replaces the skill and the prompt proposals that were open at the upgrade when the same changes come again', async () => {
  const base = setupTest();

  const ctx = await base.startProposalsUpgrade();

  await ctx.writeSkillProposal('skill-1', 'notes');
  await ctx.writePromptProposal('prompt-1', 'compaction', 'conversation');

  const upgraded = await ctx.upgrade();

  await ctx.propose(upgraded.log, { family: 'skill', sameThing: 'notes' });
  await ctx.propose(upgraded.log, { family: 'prompt', sameThing: 'compaction' });

  const open = await ctx.readOpen(upgraded.log);

  expect(open).toStrictEqual([
    { family: 'skill', same_thing: 'notes' },
    { family: 'prompt', same_thing: 'compaction' },
  ]);
});

test('it closes every open prompt override of one thing at the upgrade when the next one comes', async () => {
  const base = setupTest();

  const ctx = await base.startProposalsUpgrade();

  await ctx.writePromptProposal('prompt-1', 'compaction', 'conversation');
  await ctx.writePromptProposal('prompt-2', 'compaction', 'conversation');

  const upgraded = await ctx.upgrade();

  await ctx.propose(upgraded.log, { family: 'prompt', sameThing: 'compaction' });

  const open = await ctx.readOpen(upgraded.log);

  expect(open).toStrictEqual([{ family: 'prompt', same_thing: 'compaction' }]);
});

test('it starts the upgraded database at the client devices migration, the one before the proposals migration', async () => {
  const base = setupTest();

  const ctx = await base.startProposalsUpgrade();

  expect(ctx.readPreviousMigration()).toBe('give each full session a client device row');
});

test('it removes each listed key from the key store at start and empties the list', async () => {
  const nixie = await startInProcessNixie({
    hasStarterRules: false,
    beforeStart: async (files) => {
      const writer = await startWriter({ dataDir: files.dataDir });

      await seedPurgedRecordKey(writer, 'key-of-a-removed-record');

      await writer.stop();
    },
  });

  const removed = await nixie.waitForLogEvent('writer.purged_keys_removed');

  await nixie.waitForLogEvent('ready');

  nixie.signalStop();

  await nixie.waitForExit();

  const writer = await startWriter({ dataDir: nixie.dataDir });

  onTestFinished(() => writer.stop());

  const keys =
    await sql`select key_id from record_keys where key_id = 'key-of-a-removed-record'`.execute(
      writer.keys,
    );

  const listed = await sql`select key_id from purged_record_keys`.execute(writer.db);

  expect({ removed, keys: keys.rows, listed: listed.rows }).toMatchObject({
    removed: { event: 'writer.purged_keys_removed', count: 1 },
    keys: [],
    listed: [],
  });
});

test('#ServerOptions refuses a crash harness and a clock of its own together, refuses neither, and takes either alone', () => {
  type Base = Omit<ServerOptions, 'harness' | 'clock'>;

  expectTypeOf<Base & { harness: CrashHarness; clock: Clock }>().not.toExtend<ServerOptions>();
  expectTypeOf<Base>().not.toExtend<ServerOptions>();
  expectTypeOf<Base & { harness: CrashHarness }>().toExtend<ServerOptions>();
  expectTypeOf<Base & { clock: Clock }>().toExtend<ServerOptions>();
});
