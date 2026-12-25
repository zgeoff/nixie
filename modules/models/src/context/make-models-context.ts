import type { ContextSource } from '@heynixie/agent';
import { warningOutput } from '../operations/build-read-warning.ts';

export interface ModelsContextOptions {
  // The user's configured name.
  readonly ownerName: string;
}

// The status line that a transcript opens with while the key that it runs on ends soon.
export function makeModelsContext(options: ModelsContextOptions): ContextSource {
  return async (query) => {
    if (query.opening === null) {
      return [];
    }

    const result = await query.act('models.context', {});

    if (result.kind !== 'done') {
      throw new Error(
        `models context ended ${result.kind}, so nixie can't say whether your model's key ends soon`,
      );
    }

    const warning = warningOutput.parse(result.value).warning;

    return warning === null
      ? []
      : [
          {
            title: 'Status',
            text: `${warning} The Models page, at /models, takes it. Tell ${options.ownerName} once, unprompted.`,
            sources: [],
            isStatus: true,
          },
        ];
  };
}
