import { applyChanges } from '@heynixie/tools/definition';
import type { BodyChange } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import type { PromptOverride, PromptProposalDraft, PromptTarget } from '../types';
import { promptRegistry } from './prompt-registry';

interface PromptEdit {
  readonly id: PromptTarget;
  readonly part?: string;
  readonly body?: string;
  readonly changes?: readonly BodyChange[];
  readonly append?: string;
  readonly reset?: boolean;
}

interface Refusal {
  readonly status: 'error';
  readonly message: string;
}

export function buildPromptEdit(
  edit: PromptEdit,
  override: PromptOverride | undefined,
  persona = '',
): PromptProposalDraft | Refusal {
  const id = edit.id;
  const part = edit.part;

  if (id === 'persona') {
    if (part !== undefined || edit.reset === true) {
      return {
        status: 'error',
        message: 'The persona has no parts or built-in text. Leave out part and reset.',
      };
    }

    const text = buildText(edit, persona);

    return typeof text === 'string'
      ? { id, entry: {}, files: [{ path: 'persona.md', text }] }
      : text;
  }

  const prompt = promptRegistry[id];
  const builtIns: Readonly<Record<string, { readonly text: string }>> = prompt.parts;

  const original =
    part === '_template'
      ? prompt.template
      : Object.entries(builtIns).find(([name]) => name === part)?.[1].text;

  if (part === undefined || original === undefined) {
    return {
      status: 'error',
      message: 'Give a part name from prompt.read or _template for the layout.',
    };
  }

  const parts = { ...override?.parts };
  let template = override?.template ?? null;
  const current = part === '_template' ? template : parts[part];
  const text = edit.reset === true ? null : buildText(edit, current ?? original);

  if (text !== null && typeof text !== 'string') {
    return text;
  }

  if (
    text === null &&
    (current === null ||
      current === undefined ||
      edit.body !== undefined ||
      edit.append !== undefined ||
      edit.changes !== undefined)
  ) {
    return {
      status: 'error',
      message: 'Give reset alone for a part or template that has an override.',
    };
  }

  if (part === '_template') {
    template = text;
  } else if (text === null) {
    delete parts[part];
  } else {
    parts[part] = text;
  }

  const entry: Record<string, string> = {};

  const files = Object.entries(parts).map(([name, body]) => {
    const path = `prompts/${id}/${name}.md`;

    entry[name] = path;

    return { path, text: body };
  });

  if (template !== null) {
    entry['_template'] = template;
  }

  return { id, entry, files };
}

function buildText(edit: PromptEdit, original: string): string | Refusal {
  const patches = edit.changes !== undefined || edit.append !== undefined;

  if ((edit.body !== undefined) === patches) {
    return { status: 'error', message: 'Give body alone, or changes, append or both.' };
  }

  return match(applyChanges(edit.body ?? original, edit.changes ?? [], 1024 * 1024))
    .returnType<string | Refusal>()
    .with({ kind: 'applied' }, (result) => result.body + (edit.append ?? ''))
    .with({ kind: 'too_long' }, () => ({
      status: 'error',
      message: 'Make a smaller change to fit the 1 MiB limit.',
    }))
    .with({ kind: 'no_match' }, (failure) => ({
      status: 'error',
      message: `Change ${String(failure.index)} matched nothing. Read the text again with prompt.read.`,
    }))
    .with({ kind: 'many_matches' }, (failure) => ({
      status: 'error',
      message: `Change ${String(failure.index)} matched ${String(failure.count)} times. Add context to find or set all.`,
    }))
    .exhaustive();
}
