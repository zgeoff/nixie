import { pickRuleAliasTool } from '../memory/pick-rule-alias-tool';
import { isPatternMatch } from './is-pattern-match';

// Whether a rule's tool pattern covers the tool, by its full name, the name before its first `/`,
// or the alias a rule names it by.
export function isToolMatch(pattern: string, tool: string): boolean {
  const [name = tool] = tool.split('/', 1);
  const alias = pickRuleAliasTool(tool);

  return (
    isPatternMatch(pattern, tool) ||
    isPatternMatch(pattern, name) ||
    (alias !== null && isPatternMatch(pattern, alias))
  );
}
