// The source files that must never reach the image: tests, test helpers and testing packages, which can
// hold fault points and stand-ins that a running installation must not carry, the preview, which
// signs in whoever opens it, and the verify CLI, which holds the program that controls a nixie.
const forbiddenPatterns = [
  /(?:^|\/)test-utils\//u,
  /\.test\.tsx?$/u,
  /(?:^|\/)testing\//u,
  /@zgeoff[+/]testing@/u,
  /^(?:\.\.\/)*(?:preview|verify)\//u,
] as const;

export function collectForbiddenInputs(inputs: readonly string[]): string[] {
  return inputs.filter((input) => forbiddenPatterns.some((pattern) => pattern.test(input)));
}
