import { realpath } from 'node:fs/promises';
import { basename } from 'node:path';
import type { Clock } from '@heynixie/clock';
import type { Log } from '@heynixie/log/records';
import { logProjections } from '@heynixie/log/records';
import type { Writer } from '@heynixie/log/storage';
import { WriterLockHeldError, startWriter } from '@heynixie/log/storage';
import { probeDataFiles } from '../check/probe-data-files';
import { readDataRefusal } from '../check/read-data-refusal';
import { readDeploymentKey } from '../check/read-deployment-key';
import { withDataFiles } from '../check/with-data-files';
import { readHandoffTarget } from '../record/read-handoff-target';
import type { Refused, StartRefusalCode } from '../types';
import { claimLockOrNull } from '../utils/claim-lock-or-null';
import { withIOFailure } from '../utils/with-io-failure';

export interface WorkingCopyOptions {
  readonly dataDir: string;
  readonly keyFile: string;
  readonly clock: Clock;
}

export type WorkingCopy =
  | { readonly kind: 'started'; readonly log: Log; readonly writer: Writer }
  | Refused<StartRefusalCode>;

// Opens a working copy that a committed handoff made, and never reads the v1 source. Every check
// runs before v1's writer starts, because the writer raises the epoch as soon as it opens.
export function startWorkingCopy(options: WorkingCopyOptions): Promise<WorkingCopy> {
  return withIOFailure(async (): Promise<WorkingCopy> => {
    const deploymentKey = await readDeploymentKey(options.keyFile);

    if (deploymentKey.kind === 'refused') {
      return deploymentKey;
    }

    const refusal = await readStartRefusal(options.dataDir, deploymentKey.key);

    if (refusal !== null) {
      return refusal;
    }

    const writer = await startWriterOrNull(options);

    if (writer === null) {
      return buildWriterHeld(options.dataDir);
    }

    // The checks ran under a lock that the writer's own claim replaced, so the writer reads the
    // marker again before anything trusts the folder.
    const isHandedOff = await probeWriterTarget(writer, options.dataDir).catch(
      async (error: unknown) => {
        await writer.stop();

        throw error;
      },
    );

    if (!isHandedOff) {
      await writer.stop();

      return buildNotHandedOff(options.dataDir);
    }

    return {
      kind: 'started',
      writer,
      log: { writer, deploymentKey: deploymentKey.key, projections: logProjections },
    };
  });
}

async function readStartRefusal(
  dataDir: string,
  deploymentKey: CryptoKey,
): Promise<Refused<StartRefusalCode> | null> {
  if (!(await probeDataFiles(dataDir))) {
    return {
      kind: 'refused',
      code: 'files-missing',
      reason: `the working copy ${dataDir} lacks nixie.db or keys.db`,
    };
  }

  const lock = claimLockOrNull(dataDir);

  if (lock === null) {
    return buildWriterHeld(dataDir);
  }

  try {
    const refusal = await readDataRefusal(dataDir, deploymentKey);

    if (refusal !== null) {
      return refusal;
    }

    const target = await withDataFiles(dataDir, (reader) => readHandoffTarget(reader.db));

    if (target === null) {
      return buildNotHandedOff(dataDir);
    }

    const name = await readFolderName(dataDir);

    return target === name
      ? null
      : {
          kind: 'refused',
          code: 'target-mismatch',
          reason: `${dataDir} is a copy that a takeover made for ${target}; start ${target}, or run the takeover again`,
        };
  } finally {
    lock.release();
  }
}

function buildWriterHeld(dataDir: string): Refused<'writer-held'> {
  return {
    kind: 'refused',
    code: 'writer-held',
    reason: `another process holds the writer lock on ${dataDir}`,
  };
}

function buildNotHandedOff(dataDir: string): Refused<'not-handed-off'> {
  return {
    kind: 'refused',
    code: 'not-handed-off',
    reason: `${dataDir} holds no committed handoff; run the takeover first`,
  };
}

// The name of the folder itself, through any link, so a link named like the target never opens a
// staging copy.
async function readFolderName(dataDir: string): Promise<string> {
  const path = await realpath(dataDir);

  return basename(path);
}

async function startWriterOrNull(options: WorkingCopyOptions): Promise<Writer | null> {
  try {
    return await startWriter({ dataDir: options.dataDir, clock: options.clock });
  } catch (error) {
    if (error instanceof WriterLockHeldError) {
      return null;
    }

    throw error;
  }
}

async function probeWriterTarget(writer: Writer, dataDir: string): Promise<boolean> {
  const target = await readHandoffTarget(writer.db);
  const name = await readFolderName(dataDir);

  return target === name;
}
