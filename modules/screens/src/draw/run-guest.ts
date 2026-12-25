import { DRAW_GUEST } from '@heynixie/screen-page';
import type { z } from 'zod';
import type { DrawingParts } from './types.ts';

interface InputFile {
  readonly path: string;
  readonly content: Uint8Array<ArrayBuffer>;
}

export interface GuestJob<Reply> {
  readonly command: 'draw' | 'unpack';
  readonly files: readonly InputFile[];
  readonly reply: z.ZodType<Reply>;

  // the file that goes with a reply, or null for one with none
  readonly pickOutput: (reply: Reply) => string | null;
}

export type GuestRun<Reply> =
  | {
      readonly kind: 'answered';
      readonly reply: Reply;
      readonly output: Uint8Array<ArrayBuffer> | null;
    }
  | { readonly kind: 'failed' };

// Runs one command of the drawing program in a sandbox of its own, which goes on every way out.
export async function runGuest<Reply>(
  drawing: Pick<DrawingParts, 'sandboxes' | 'clock'>,
  job: GuestJob<Reply>,
  signal: AbortSignal,
): Promise<GuestRun<Reply>> {
  const limit = new AbortController();
  const done = new AbortController();

  void abortAtLimit(drawing, limit, done.signal);

  try {
    return await runInSandbox(drawing, job, AbortSignal.any([limit.signal, signal]));
  } catch {
    // The sandboxes service told the operator why. A stop of nixie ends here too.
    return { kind: 'failed' };
  } finally {
    done.abort();
  }
}

const LIMIT_MS = 60_000;

async function abortAtLimit(
  drawing: Pick<DrawingParts, 'clock'>,
  limit: AbortController,
  done: AbortSignal,
): Promise<void> {
  await drawing.clock.sleep(LIMIT_MS, done);

  if (!done.aborted) {
    limit.abort();
  }
}

// What the browser needs. A sandbox carries none of the variables of its image.
const PROGRAM_ENV = {
  PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
  HOME: DRAW_GUEST.folder,
  LANG: 'C.UTF-8',
  PLAYWRIGHT_BROWSERS_PATH: DRAW_GUEST.browsers,
};

const OWNER = `${String(DRAW_GUEST.accountID)}:${String(DRAW_GUEST.accountID)}`;

async function runInSandbox<Reply>(
  drawing: Pick<DrawingParts, 'sandboxes'>,
  job: GuestJob<Reply>,
  signal: AbortSignal,
): Promise<GuestRun<Reply>> {
  await using sandbox = await drawing.sandboxes.open({ signal });

  await sandbox.copyIn(job.files, signal);

  const setUp = await sandbox.exec(
    {
      argv: ['sh', '-c', `mkdir -p ${DRAW_GUEST.folder} && chown -R ${OWNER} ${DRAW_GUEST.folder}`],
    },
    signal,
  );

  if (setUp.code !== 0) {
    return { kind: 'failed' };
  }

  // As the image's plain account, and never as root.
  const exit = await sandbox.exec(
    {
      argv: [
        'setpriv',
        `--reuid=${String(DRAW_GUEST.accountID)}`,
        `--regid=${String(DRAW_GUEST.accountID)}`,
        '--clear-groups',
        '--',
        ...DRAW_GUEST.program,
        job.command,
      ],
      cwd: DRAW_GUEST.folder,
      env: PROGRAM_ENV,
    },
    signal,
  );

  if (exit.code !== 0) {
    return { kind: 'failed' };
  }

  const [answered] = await sandbox.copyOut([DRAW_GUEST.reply], signal);

  const reply = job.reply.parse(JSON.parse(new TextDecoder().decode(answered?.content)));
  const path = job.pickOutput(reply);
  const [made] = path === null ? [] : await sandbox.copyOut([path], signal);

  return { kind: 'answered', reply, output: made?.content ?? null };
}
