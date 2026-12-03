import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { P, match } from 'ts-pattern';
import { codeRunGrants } from './code-run-grants';
import { parseCodeRunShape } from './code-run-input';
import { codeRunToolName } from './code-run-tool-name';

// The inputs that the card's own block replaces: the program may hold a secret, and the files are
// shown by path and source in the block.
const hiddenFields = ['program', 'files', 'skills'];

// The card fields of a code run: where it runs, its network, and its grants, which are the skills it
// reads and the input files it gets. They come from the call's own input and the tool's grants, and
// hold no program text and no file content. A call whose shape is wrong still hides its inputs.
export function buildCodeRunBodyFields(request: BodyFieldsRequest): BodyFields {
  if (request.tool !== codeRunToolName) {
    return { status: 'none' };
  }

  const shape = parseCodeRunShape(request.input);

  if (shape === null) {
    return { status: 'fields', fields: {}, hiddenFields };
  }

  return {
    status: 'fields',
    fields: {},
    hiddenFields,
    code: {
      runsIn: codeRunGrants.runsIn,
      network: codeRunGrants.network,
      credentials: codeRunGrants.credentials,
      skillsAccess: codeRunGrants.skills,
      skills: [...(shape.skills ?? [])],
      files: (shape.files ?? []).map((file) => ({
        path: file.path,
        source: match(file)
          .with({ file: P.string }, () => 'file' as const)
          .with({ note: P.string }, () => 'note' as const)
          .with({ image: P.string }, () => 'image' as const)
          .with({ page: P.string }, () => 'page' as const)
          .exhaustive(),
      })),
    },
  };
}
