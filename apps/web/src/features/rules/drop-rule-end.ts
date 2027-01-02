// A value inside its fence, which may read like an end, or the end that the rule itself has.
const VALUE_OR_END =
  /(?<fence>`+)(?!`).*?(?<!`)\k<fence>(?!`)|, until \d{4}-\d\d-\d\dT[\d:]+[+-]\d\d:\d\d/gsu;

// A rule's sentence without its end, for a page that shows the end as a local date beside it.
export function dropRuleEnd(sentence: string): string {
  return sentence.replaceAll(VALUE_OR_END, (found) => (found.startsWith('`') ? found : ''));
}
