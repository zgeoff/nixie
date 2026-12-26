import { runImport } from '@heynixie/v1-import';
import type { ImportPlan, ImportSettings } from '@heynixie/v1-import';
import { parseCLIArgs, usage } from './parse-cli-args.ts';

export interface CLIOutput {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

// Exit 0: imported, the manifest on stdout as JSON. Exit 2: refused, every reason on stdout as JSON,
// nothing written. Exit 64: bad arguments, on stderr with the usage. A crash exits 1 with its stack.
export async function runCLI(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  buildPlan: (settings: ImportSettings) => Promise<ImportPlan>,
  output: CLIOutput,
): Promise<number> {
  const parsed = parseCLIArgs(args, env);

  if (parsed.kind === 'invalid') {
    output.stderr(`${parsed.issue}\n${usage}\n`);

    return 64;
  }

  const plan = await buildPlan(parsed.settings);
  const outcome = await runImport(parsed.options, plan.importers, plan.target);

  output.stdout(`${JSON.stringify(outcome, null, 2)}\n`);

  return outcome.kind === 'imported' ? 0 : 2;
}
