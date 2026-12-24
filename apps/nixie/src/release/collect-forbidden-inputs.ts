// The source files that must never reach the image: tests, test helpers and testbeds, which can
// hold fault points and stand-ins that a running installation must not carry, and the preview, which
// signs in whoever opens it.
const forbiddenPatterns = [
  /(?:^|\/)test-utils\//u,
  /\.test\.tsx?$/u,
  /(?:^|\/)testbeds\//u,
  /@zgeoff[+/]testing@/u,
  /^(?:\.\.\/)*preview\//u,
] as const;

export function collectForbiddenInputs(inputs: readonly string[]): string[] {
  return inputs.filter((input) => forbiddenPatterns.some((pattern) => pattern.test(input)));
}
