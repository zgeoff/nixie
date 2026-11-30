import type { DefinitionSection } from '@heynixie/definitions';
import { z } from 'zod';
import { mcpOverridesFormSchema } from './mcp-overrides-file-schema';
import { parseMcpOverrides } from './parse-mcp-overrides';
import { toMcpOverridesForm } from './to-mcp-overrides-form';

const mcpKey = 'mcp';
const storedSchema = z.looseObject({ [mcpKey]: mcpOverridesFormSchema.nullable().default(null) });
const filePattern = /^mcp\/.+\.ya?ml$/u;

// The `mcp/` folder of the definitions, which the server adds when the mcp section is set: one
// override file per server, which declares the tools it names. A file that fails refuses the seed,
// because a dropped override would leave its tool under the declaration its annotations make.
export const mcpDefinitionSection: DefinitionSection = {
  key: mcpKey,
  folder: 'mcp',
  minFormat: 6,
  problemEvent: 'definitions.mcp_file_skipped',
  refusesUnreadable: true,
  parse: (texts) => {
    const files = new Map([...texts].filter(([path]) => filePattern.test(path)));

    const parsed = parseMcpOverrides(files);

    return parsed.status === 'refused'
      ? { value: null, problems: [], refusals: parsed.problems, paths: new Set<string>() }
      : {
          value: Object.keys(parsed.overrides).length === 0 ? null : parsed.overrides,
          problems: [],
          paths: new Set(files.keys()),
        };
  },
  toForm: (value) => toMcpOverridesForm(mcpOverridesFormSchema.parse(value)),
  parseForm: (form) => {
    const stored = storedSchema.safeParse(form);
    const overrides = stored.success ? stored.data[mcpKey] : null;

    return overrides === null || Object.keys(overrides).length === 0 ? null : overrides;
  },
};
