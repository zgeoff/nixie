type Step = () => Promise<{ readonly kind: string }>;

// Takes each step once the last one's result is in, as a thread does, and ends at the first result
// that says its cause stopped. Returns the kind of each result it heard.
export async function runTestThread(steps: readonly Step[]): Promise<string[]> {
  const heard: string[] = [];

  for (const step of steps) {
    const result = await step();

    heard.push(result.kind);

    if (result.kind === 'revoked') {
      break;
    }
  }

  return heard;
}
