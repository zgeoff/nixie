import type { BodyFields, BodyFieldsRequest } from '@heynixie/policy/action';
import { P, match } from 'ts-pattern';
import { parseCodeRunInput } from './code-run-input';
import { codeRunToolName } from './code-run-tool-name';

// What a code run gets, as the code tool declares it: a fresh sandbox from the code image that nixie
// destroys after the call, no network, and no credential.
const codeRunSetting = {
  runsIn: 'A new code sandbox from the code image, destroyed after the run',
  network: 'None',
  credentials: 'None',
} as const;

// The card fields of a code run: where it runs, its network, and its grants, which are the skills it
// reads and the input files it gets. They come from the call's own input, and hold no program text
// and no file content.
export function buildCodeRunBodyFields(request: BodyFieldsRequest): BodyFields {
  if (request.tool !== codeRunToolName) {
    return { status: 'none' };
  }

  const parsed = parseCodeRunInput(request.input);

  if (parsed.kind === 'refused') {
    return { status: 'none' };
  }

  return {
    status: 'fields',
    fields: {},
    code: {
      ...codeRunSetting,
      skills: [...parsed.input.skills],
      files: parsed.input.files.map((file) => ({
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
