import type { PartReport } from '@heynixie/kernel';

export interface HostFacts {
  readonly isReady: boolean;

  // Each kind that the runtime can't hold, in words of the service's own.
  readonly kindIssues: readonly string[];
  readonly refusedImages: readonly string[];
  readonly failedKinds: readonly string[];
}

// What health says of the sandboxes. It names an image or a kind, and quotes no error.
export function pickHostReport(facts: HostFacts): PartReport {
  if (!facts.isReady) {
    return { isReady: false, reason: 'The sandbox host does not answer.' };
  }

  const reasons = [
    ...facts.kindIssues,
    ...facts.refusedImages.map((image) => `The sandbox host refused the image ${image}.`),
    ...facts.failedKinds.map((kind) => `The last open of the sandbox ${kind} failed.`),
  ];

  return reasons.length === 0 ? { isReady: true } : { isReady: false, reason: reasons.join(' ') };
}
