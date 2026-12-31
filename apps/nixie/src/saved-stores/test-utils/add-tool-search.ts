import { OWN_TOOL_NAMES } from '@heynixie/agent';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { STARTS_LOADED } from '../../loop/constants.ts';

const LOADED_NAMES: ReadonlySet<string> = new Set(
  STARTS_LOADED.map((operation) => operation.replaceAll(/[.-]/gu, '_')),
);

// The answer, after one that loads the tools it uses which do not start loaded, as a model does that
// finds its tools by search.
export function addToolSearch(answer: ScriptedReply): readonly ScriptedReply[] {
  const waiting = new Set(
    (answer.toolUses ?? [])
      .map((use) => use.name)
      .filter((name) => !LOADED_NAMES.has(name) && !OWN_TOOL_NAMES.has(name)),
  );

  if (waiting.size === 0) {
    return [answer];
  }

  const searches = [...waiting].map((name) => ({ name: 'tool_search', input: { query: name } }));

  return [{ toolUses: searches }, answer];
}
