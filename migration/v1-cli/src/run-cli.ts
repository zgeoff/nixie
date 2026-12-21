import { runImport } from '@heynixie/v1-import';
import type { ImportOutcome, ImportPlan } from '@heynixie/v1-import';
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
  plan: ImportPlan,
  output: CLIOutput,
): Promise<number> {
  const parsed = parseCLIArgs(args, env);

  if (parsed.kind === 'invalid') {
    output.stderr(`${parsed.issue}\n${usage}\n`);

    return 64;
  }

  if (parsed.kind === 'refused') {
    const refusal = { code: parsed.code, detail: parsed.detail };
    const outcome = { kind: 'refused', ...refusal, refusals: [refusal] } satisfies ImportOutcome;

    output.stdout(`${JSON.stringify(outcome, null, 2)}\n`);

    return 2;
  }

  const outcome = await runImport(
    parsed.options,
    plan.buildImporters(parsed.settings),
    plan.target,
  );

  output.stdout(`${JSON.stringify(outcome, null, 2)}\n`);

  return outcome.kind === 'imported' ? 0 : 2;
}
