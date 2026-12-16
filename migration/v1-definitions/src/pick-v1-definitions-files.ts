interface PickOptions {
  readonly isVoiceOn: boolean;
}

// v1's rule for which files of a definitions folder its seed read and hashed: a root file of its
// layout, anything under skills, and a file of a known extension in a layout folder, with no part
// that starts with a dot. v1 kept the mcp folder always, and the voice folder only with voice on.
export function pickV1DefinitionsFiles(
  paths: readonly string[],
  options: PickOptions,
): readonly string[] {
  return paths.filter((path) => isV1DefinitionsPath(path, options.isVoiceOn));
}

const ROOT_FILES = new Set(['nixie.yaml', 'persona.md', 'places.yaml']);
const FOLDERS = new Set(['budgets', 'effects', 'prompts', 'rules', 'skills', 'tasks', 'mcp']);
const DEFINITIONS_EXTENSIONS = new Set(['.json', '.md', '.yaml', '.yml']);
const TASK_EXTENSIONS = new Set(['.md', '.ts', '.yaml']);

function isV1DefinitionsPath(path: string, isVoiceOn: boolean): boolean {
  const parts = path.split('/');
  const [folder = ''] = parts;

  if (parts.some((part) => part.startsWith('.'))) {
    return false;
  }

  if (parts.length === 1) {
    return ROOT_FILES.has(path);
  }

  if (folder === 'skills') {
    return true;
  }

  if (!FOLDERS.has(folder) && !(isVoiceOn && folder === 'voice')) {
    return false;
  }

  const dot = path.lastIndexOf('.');
  const extension = dot > path.lastIndexOf('/') ? path.slice(dot) : '';

  return (folder === 'tasks' ? TASK_EXTENSIONS : DEFINITIONS_EXTENSIONS).has(extension);
}
