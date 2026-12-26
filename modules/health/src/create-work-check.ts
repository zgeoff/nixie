import type { HealthCheck, KernelPorts } from '@heynixie/kernel';

// Tells you of background work that keeps failing, and of what the kernel left out. It names each
// worker, and leaves out why it failed, because that can quote an error. A place that your rules keep
// work from is your choice, so it is a note.
export function createWorkCheck(readStatus: KernelPorts['readStatus']): HealthCheck {
  return {
    part: 'work',
    weight: 'advice',
    check: async () => {
      const status = await readStatus();

      const workers = [...new Set(status.failing.map((failing) => failing.worker))];

      const reasons = [
        ...(workers.length === 0 ? [] : [`this work keeps failing: ${workers.join(', ')}`]),
        ...(status.leftOut.length === 0
          ? []
          : [`features or operations left out: ${String(status.leftOut.length)}`]),
      ];

      if (reasons.length > 0) {
        return { isReady: false, reason: reasons.join('; ') };
      }

      const kept = [...new Set(status.refusedPlaces.map((refused) => refused.work))];

      return kept.length === 0
        ? { isReady: true }
        : { isReady: true, note: `your rules keep this work from a place: ${kept.join(', ')}` };
    },
  };
}
