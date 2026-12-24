import { WringerError } from '@wringer/core';
import { $ } from 'bun';
import type { Env } from './types.ts';

export interface KubectlRun {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

// Runs kubectl on the cluster that NIXIE_PROD_KUBECONFIG names, whose service account can only read.
// It runs on this machine, because a doctor check's own exec refuses every raw command.
export async function startProdKubectl(env: Env, args: readonly string[]): Promise<KubectlRun> {
  const kubeconfig = env['NIXIE_PROD_KUBECONFIG'];

  if (kubeconfig === undefined || kubeconfig === '') {
    throw new WringerError('environment', {
      message: 'The prod target needs NIXIE_PROD_KUBECONFIG.',
      hint: "Set NIXIE_PROD_KUBECONFIG to the path of the read-only kubeconfig for nixie's cluster; the verify skill says where it lives.",
    });
  }

  const ran = await $`kubectl --kubeconfig ${kubeconfig} --namespace nixie ${args}`
    .quiet()
    .nothrow();

  return { exitCode: ran.exitCode, stdout: ran.stdout.toString(), stderr: ran.stderr.toString() };
}

// What kubectl printed. A kubectl that fails fails the check.
export async function runProdKubectl(env: Env, args: readonly string[]): Promise<string> {
  const ran = await startProdKubectl(env, args);

  if (ran.exitCode !== 0) {
    throw new WringerError('check-failed', {
      message: `kubectl ${args.join(' ')} exited ${String(ran.exitCode)}: ${ran.stderr.trim()}`,
    });
  }

  return ran.stdout;
}
