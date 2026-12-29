import { invalid } from '@heynixie/kernel';
import type { InvalidInput } from '@heynixie/kernel';
import { isAgentPrompt } from '../prompt/is-agent-prompt.ts';
import type { EditInput } from '../schema/constants.ts';

// What is wrong with the fields of an edit, whatever the prompt holds.
export function collectShapeIssues(
  input: EditInput,
  isOwner: boolean,
  allowsPersonaReset = false,
): readonly InvalidInput[] {
  const isPersona = isAgentPrompt(input.prompt);
  const patches = input.changes !== undefined || input.append !== undefined;
  const given = [input.body !== undefined, patches, input.reset === true].filter(Boolean).length;

  const noParts =
    input.prompt === 'persona'
      ? 'the persona has no parts, so leave it out'
      : 'agent instructions have no parts, so leave part out';

  return [
    ...(given === 1 ? [] : [invalid([], 'give body alone, or changes, append or both, or reset')]),
    ...(isPersona && input.part !== undefined ? [invalid('part', noParts)] : []),
    ...(!allowsPersonaReset && input.reset === true && input.prompt === 'persona'
      ? [invalid('reset', 'the persona has no built-in text; give an empty body to remove it')]
      : []),
    ...(isPersona || input.part !== undefined || input.reset === true
      ? []
      : [invalid('part', 'give the part from instructions_read, or _template for the layout')]),
    ...(isOwner || (input.reason ?? '').trim() !== ''
      ? []
      : [invalid('reason', 'say why the text should change, in a sentence')]),
  ];
}
