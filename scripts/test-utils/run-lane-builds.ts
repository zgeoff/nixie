import { liveLoopVariables } from '../../apps/server/src/test-utils/parse-live-loop-mode.ts';

type Env = Readonly<Record<string, string | undefined>>;

// the sandbox host's tokens, for the imp suites and the impz CLI, which no build needs
const hostCredentials = new Set(['NIXIE_IMP_TEST_TOKEN', 'IMP_TOKEN']);

// A build outlasts a test's limit on a small host, so a lane's start hook runs each package script
// that writes a build before the lane's tests read it. The imp suite's live rows read credentials
// that no build needs, so each build runs without them.
export function runLaneBuilds(env: Env, scripts: readonly string[]): void {
  const buildEnv = Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !liveLoopVariables.includes(name) && !hostCredentials.has(name),
    ),
  );

  for (const script of scripts) {
    const result = Bun.spawnSync(['bun', 'run', script], {
      env: buildEnv,
      stdin: 'ignore',
      stdout: 'inherit',
      stderr: 'inherit',
    });

    if (result.exitCode !== 0) {
      throw new Error(`bun run ${script} exited with ${result.exitCode}`);
    }
  }
}
