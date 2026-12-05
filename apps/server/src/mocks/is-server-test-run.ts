// The filters that rig passes for a lane whose suites start nixie from the test bundle. rig picks
// such a lane's files by suffix alone, so its filters name no server path.
const serverLaneFilters = new Set(['.agent-sdk.test.ts', '.bundle.test.ts']);

// A run that names test files and none of them is the server's has no use for the test bundle.
// A run that names no file takes every test, so it needs the bundle.
export function isServerTestRun(args: readonly string[]): boolean {
  const files = args.filter((arg) => /\.test\.tsx?$/u.test(arg));

  return (
    files.length === 0 ||
    files.some((file) => file.includes('apps/server/') || serverLaneFilters.has(file))
  );
}
