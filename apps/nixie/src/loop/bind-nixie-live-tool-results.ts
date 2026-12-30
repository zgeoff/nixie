import type { LiveToolResults } from '@heynixie/agent';

export function bindNixieLiveToolResults(
  inspection: LiveToolResults,
  render: LiveToolResults,
): LiveToolResults {
  return {
    operations: new Map([...inspection.operations, ...render.operations]),
    ...(render.inputs === undefined ? {} : { inputs: render.inputs }),
    read: (operation, reference, asker, transactions) =>
      operation === 'instructions.render-reference'
        ? render.read(operation, reference, asker, transactions)
        : inspection.read(operation, reference, asker, transactions),
  };
}
