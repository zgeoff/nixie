import type { JobConfig, ResticRepository } from '../parse-job-config';

export interface ResticRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface ResticRunOptions {
  readonly args: readonly string[];
  readonly stdin?: string;
}

// What a started restic process gives back: its 2 streams, and its exit code once it ends.
export interface ResticProcess {
  readonly stdout: ReadableStream<Uint8Array>;
  readonly stderr: ReadableStream<Uint8Array>;
  readonly exited: Promise<number>;
}

export interface ResticStart {
  readonly command: readonly string[];
  readonly env: Readonly<Record<string, string>>;

  // the file that restic reads as its input, or undefined for no input
  readonly stdinPath: string | undefined;
}

// starts a restic process, which main passes in
export type StartRestic = (start: ResticStart) => ResticProcess;

export interface ResticSetup extends Pick<JobConfig, 'restic' | 'backendEnv'> {
  readonly startRestic: StartRestic;
}

// The password reaches restic through the child's environment alone, never its arguments, so no
// process listing shows it. The cache stays off, so no copy of a repository's index outlives a run.
export async function runRestic(
  setup: ResticSetup,
  repository: ResticRepository,
  options: ResticRunOptions,
): Promise<ResticRun> {
  const child = setup.startRestic({
    command: [setup.restic, '--no-cache', ...options.args],
    env: {
      ...setup.backendEnv,
      RESTIC_REPOSITORY: repository.repository,
      RESTIC_PASSWORD: repository.password,
    },
    stdinPath: options.stdin,
  });

  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { exitCode, stdout, stderr };
}
