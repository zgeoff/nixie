import type { EditWriteParts } from '../project/write-edit.ts';
import type { ScreensParts } from '../types.ts';

export function toEditParts(parts: ScreensParts): EditWriteParts {
  return {
    files: parts.files,
    versions: parts.versions,
    library: parts.options.library,
    limits: parts.options.limits,
  };
}
