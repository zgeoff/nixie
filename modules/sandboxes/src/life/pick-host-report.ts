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
    return {
      isReady: false,
      issues: [{ key: 'host', text: 'The sandbox host does not answer.', needsUser: false }],
    };
  }

  // Only a change of the host or of nixie's setup mends a kind or an image that the host refuses.
  const [first, ...rest] = [
    ...facts.kindIssues.map((text) => ({ key: `kind:${text}`, text, needsUser: true })),
    ...facts.refusedImages.map((image) => ({
      key: `image:${image}`,
      text: `The sandbox host refused the image ${image}.`,
      needsUser: true,
    })),
    ...facts.failedKinds.map((kind) => ({
      key: `open:${kind}`,
      text: `The last open of the sandbox ${kind} failed.`,
      needsUser: false,
    })),
  ];

  return first === undefined ? { isReady: true } : { isReady: false, issues: [first, ...rest] };
}
