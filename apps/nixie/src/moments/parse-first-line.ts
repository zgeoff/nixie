// The JSON on the first line of a tool's result, or null when the line is no JSON. The lines below it
// hold the texts from outside.
export function parseFirstLine(result: string): unknown {
  const [line = ''] = result.split('\n', 1);

  try {
    const value: unknown = JSON.parse(line);

    return value;
  } catch {
    return null;
  }
}
