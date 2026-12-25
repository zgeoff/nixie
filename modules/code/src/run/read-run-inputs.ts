import type { FileAskerTx, Files } from '@heynixie/files';
import type { ActionOrigin, SubjectRef } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { CODE_RUN_LIMITS, SKILLS_DIRECTORY, WORK_DIRECTORY } from '../constants.ts';
import type { CodeRunInput } from '../inputs/code-run-input.ts';
import type { CodeFile, CodeInputPorts } from '../types.ts';
import { describeUnreadable } from './describe-unreadable.ts';
import { formatCodeRunSize } from './format-code-run-size.ts';
import { readOwnedText } from './read-owned-text.ts';

interface RunInputsPlan {
  readonly files: Pick<Files, 'readInfo'>;
  readonly ports: CodeInputPorts;
}

interface RunInputsTx extends FileAskerTx {
  readonly action: ActionOrigin;
}

// What a program reads that other features own: its notes, its pages and its skills.
type RunInputs =
  | {
      readonly kind: 'read';

      // each at its path in the guest
      readonly files: readonly CodeFile[];
      readonly subjects: readonly SubjectRef[];
    }
  | { readonly kind: 'refused'; readonly message: string };

// Reads what other features own and each file's size, and refuses the first input that fails, in the
// order given, or a total past the limit. It reads no file's bytes.
export async function readRunInputs(
  plan: RunInputsPlan,
  tx: RunInputsTx,
  input: CodeRunInput,
): Promise<RunInputs> {
  const encoder = new TextEncoder();

  const files: CodeFile[] = [];
  const subjects: SubjectRef[] = [];
  let fileBytes = 0;

  for (const entry of input.files ?? []) {
    if (entry.fileID !== undefined) {
      const info = await plan.files.readInfo(tx, entry.fileID);

      if (info === null || 'kind' in info) {
        return {
          kind: 'refused',
          message: describeUnreadable(entry.fileID, info?.kind ?? 'missing'),
        };
      }

      fileBytes += info.bytes;
      continue;
    }

    const read = await readOwnedText(plan.ports, tx, entry);

    if (read.kind === 'refused') {
      return read;
    }

    files.push({ path: `${WORK_DIRECTORY}/${entry.path}`, content: encoder.encode(read.text) });
    subjects.push(read.subject);
  }

  for (const name of input.skills ?? []) {
    invariant(
      plan.ports.readSkill !== undefined,
      'the input names a skill only with a port for it',
    );

    const skill = await plan.ports.readSkill(tx.wired, tx.action, name);

    if (skill === null) {
      return { kind: 'refused', message: `No skill ${name} is on your skill list.` };
    }

    for (const [path, text] of skill.files) {
      invariant(isInFolder(path), `a file of the skill ${name} has a path outside its folder`);

      files.push({
        path: `${SKILLS_DIRECTORY}/${name}/${path}`,
        content: encoder.encode(text),
      });
    }

    if (skill.subject !== null) {
      subjects.push(skill.subject);
    }
  }

  const bytes =
    Buffer.byteLength(input.program) +
    fileBytes +
    files.reduce((sum, file) => sum + file.content.byteLength, 0);

  if (bytes > CODE_RUN_LIMITS.inputBytes) {
    const size = formatCodeRunSize(bytes);
    const limit = formatCodeRunSize(CODE_RUN_LIMITS.inputBytes);

    return {
      kind: 'refused',
      message: `The inputs come to ${size}, past the limit of ${limit}. Pass fewer or smaller files.`,
    };
  }

  return { kind: 'read', files, subjects };
}

function isInFolder(path: string): boolean {
  return path.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}
