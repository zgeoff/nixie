// The caller can save the recent playback events. Only timing, volume and fixed event names leave this buffer.
export function createCallLog(nowMs: () => number) {
  const started = performance.now();
  const entries: object[] = [];

  const record = (event: string, measurement?: unknown) => {
    const levels: Record<string, number | boolean> = {};

    if (typeof measurement === 'object' && measurement !== null) {
      for (const [name, value] of Object.entries(measurement)) {
        if (
          ['mic', 'threshold', 'output', 'gain', 'target', 'queued', 'detected'].includes(name) &&
          (typeof value === 'number' || typeof value === 'boolean')
        ) {
          levels[name] = value;
        }
      }
    }

    if (entries.length >= 30_000) {
      entries.splice(0, 1000);
    }

    entries.push({ elapsedMs: Math.round(performance.now() - started), event, ...levels });
  };

  return {
    record,
    mark: () => {
      record('marker');
    },
    write: () => {
      const link = document.createElement('a');

      link.href = URL.createObjectURL(
        new Blob([JSON.stringify(entries)], { type: 'application/json' }),
      );

      link.download = `nixie-call-${nowMs()}.json`;

      link.click();

      setTimeout(() => {
        URL.revokeObjectURL(link.href);
      }, 1000);
    },
  };
}
