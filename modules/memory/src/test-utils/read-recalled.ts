import invariant from 'tiny-invariant';

interface AnyRecall {
  readonly kind: 'recalled' | 'topic' | 'topics';
}

interface DoneRecall<Output> {
  readonly kind: 'done';
  readonly value: Output;
}

// The items that a recall gave, for a test that opened no topic. It takes the kernel's answer and a
// client's.
export function readRecalled<Output extends AnyRecall>(
  result: DoneRecall<Output> | { readonly kind: string },
): Extract<Output, { readonly kind: 'recalled' }> {
  invariant('value' in result, `the recall ended ${result.kind}`);

  const output = result.value;

  invariant(isRecalled(output), `the recall gave a ${output.kind}`);

  return output;
}

function isRecalled<Output extends AnyRecall>(
  output: Output,
): output is Extract<Output, { readonly kind: 'recalled' }> {
  return output.kind === 'recalled';
}
