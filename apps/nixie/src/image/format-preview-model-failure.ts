export function formatPreviewModelFailure(output: string): string {
  const diagnostic =
    /^(?:timeout|code error|unexpected response|parse error) \(HTTP [1-5]\d{2}\)\n$/u;

  const recognized = output === 'timeout\n' || output === 'code error\n' || diagnostic.test(output);
  const detail = recognized ? output.trimEnd() : 'command failed';

  return `the preview model gateway did not confirm the provider override refusal (${detail})`;
}
