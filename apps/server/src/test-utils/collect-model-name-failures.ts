import { toSDKToolName } from '@heynixie/tools/names';

// The Messages API and the Responses API each refuse a tool name longer than this.
const modelNameLimit = 64;

// Finds each tool whose model-facing name another tool also gets, and each whose model-facing name
// runs past the length the model APIs take. Each failure says what to fix.
export function collectModelNameFailures(names: readonly string[]): readonly string[] {
  const owners = Map.groupBy(names, (name) => toSDKToolName(name));

  const clashes = [...owners]
    .filter(([, tools]) => tools.length > 1)
    .map(([modelName, tools]) => `${tools.join(', ')} each reach the model as ${modelName}`);

  const long = names
    .filter((name) => toSDKToolName(name).length > modelNameLimit)
    .map(
      (name) =>
        `${name} reaches the model as ${toSDKToolName(name)}, which is longer than ${String(modelNameLimit)} characters`,
    );

  return [...clashes, ...long];
}
