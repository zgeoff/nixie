import { buildCodeRunTool, buildFileSendTool } from '@heynixie/connectors/code';
import type { DefinitionsInForce } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { buildNoteBodies } from '@heynixie/notebook';
import type { SandboxAdapter } from '@heynixie/sandbox';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { getSandboxImage } from '../sandbox/get-sandbox-image';
import type { ServerPartsOptions } from '../server/start-server';
import { readRunSkills } from '../skill/read-run-skills';

export interface CodeRunPartInputs {
  readonly options: Pick<ServerPartsOptions, 'images' | 'config' | 'harness' | 'log'>;
  readonly adapter: SandboxAdapter;
  readonly log: Log;
  readonly readInForce: () => DefinitionsInForce | null;
}

export interface CodeRunPart {
  readonly tool: ToolDefinition;
  readonly sendTool: ToolDefinition;
}

export function startCodeRunPart(inputs: CodeRunPartInputs): Promise<CodeRunPart> {
  const clock =
    inputs.options.harness === undefined
      ? inputs.log.writer.clock
      : inputs.options.harness.link.clock;

  return Promise.resolve({
    tool: buildCodeRunTool({
      log: inputs.log,
      adapter: inputs.adapter,
      clock,
      logger: inputs.options.log,
      image: getSandboxImage(inputs.options.images, 'code').name,
      imageLongEdge: inputs.options.config.web_fetch.imageLongEdge,
      notes: buildNoteBodies(inputs.log),
      readSkills: (run, names) => readRunSkills(inputs.log, inputs.readInForce(), run, names),
    }),
    sendTool: buildFileSendTool({ log: inputs.log }),
  });
}
