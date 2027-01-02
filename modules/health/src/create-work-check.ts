import type { KernelPorts, PartIssue } from '@heynixie/kernel';
import type { PartCheck } from './types.ts';

// Tells you of background work that keeps failing, and of what the kernel left out. It names each
// worker, and leaves out why it failed, because that can quote an error. A place that your rules keep
// work from is your choice, so it is a note.
export function createWorkCheck(readStatus: KernelPorts['readStatus']): PartCheck {
  return {
    part: 'work',
    weight: 'advice',
    reportsWorkers: true,
    check: async () => {
      const status = await readStatus();

      const [first, ...rest] = [
        ...collectWorkerIssues(status.failing),
        ...collectLeftOutIssues(status.leftOut),
      ];

      if (first !== undefined) {
        return { isReady: false, issues: [first, ...rest] };
      }

      const kept = [...new Set(status.refusedPlaces.map((refused) => refused.work))];

      return kept.length === 0
        ? { isReady: true }
        : { isReady: true, note: `your rules keep this work from a place: ${kept.join(', ')}` };
    },
  };
}

type Status = Awaited<ReturnType<KernelPorts['readStatus']>>;

// One issue for each worker. Nothing tries again what waits for a restart or a start's rebuild, or
// what nixie calls once, so only the user can fix that.
function collectWorkerIssues(failing: Status['failing']): PartIssue[] {
  const workers = [...new Set(failing.map((one) => one.worker))];

  return workers.map((worker) => ({
    key: worker,
    text: `Background work keeps failing: ${worker}.`,
    needsUser: failing.some(
      (one) =>
        one.worker === worker &&
        (one.untilRestart === true || one.needsRebuild === true || one.notRetried === true),
    ),
  }));
}

// One issue for each feature left out, and one for each feature with operations left out. An outside
// server can choose an operation's name, so the text gives a count and no name.
function collectLeftOutIssues(leftOut: Status['leftOut']): PartIssue[] {
  const features = leftOut.filter((one) => !one.name.includes('.')).map((one) => one.name);

  const operations = new Map<string, number>();

  for (const one of leftOut) {
    const [feature = one.name, ...rest] = one.name.split('.');

    if (rest.length > 0) {
      operations.set(feature, (operations.get(feature) ?? 0) + 1);
    }
  }

  return [
    ...features.map((feature) => ({
      key: `left-out:${feature}`,
      text: `nixie left out the feature ${feature}.`,
      needsUser: true,
    })),
    ...[...operations].map(([feature, count]) => ({
      key: `left-out-operations:${feature}`,
      text: `nixie left out ${String(count)} ${count === 1 ? 'operation' : 'operations'} of ${feature}.`,
      needsUser: true,
    })),
  ];
}
