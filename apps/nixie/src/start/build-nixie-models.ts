import type { ProviderProfile } from '@heynixie/model-provider';
import { TEXT_USES, createModels, createRequestCopies } from '@heynixie/models';
import type { ModelsOptions, RequestCopiesOptions } from '@heynixie/models';
import type { MediaProviders } from './build-media-providers.ts';
import { listShippedProviders } from './list-shipped-providers.ts';
import type { NixieParts } from './types.ts';

interface Options {
  readonly media: MediaProviders;
  readonly readSelections: NonNullable<ModelsOptions<ProviderProfile>['readSelections']>;
  readonly parts: Pick<NixieParts, 'model' | 'requestCopies' | 'keyWarnDays'>;
  readonly ownerActorID: string;
  readonly scrubText: RequestCopiesOptions['scrubText'];
  readonly readAgentModelAccess: NonNullable<
    ModelsOptions<ProviderProfile>['readAgentModelAccess']
  >;
}

export function buildNixieModels(options: Options) {
  const parts = options.parts;
  const first = parts.model?.first;

  const requestCopies =
    parts.requestCopies === undefined
      ? undefined
      : createRequestCopies({
          ...parts.requestCopies,
          scrubText: options.scrubText,
          ownerActorID: options.ownerActorID,
        });

  const keyWarnDays = parts.keyWarnDays;

  const callers = {
    conversation: 'conversation',
    activity: 'workingline',
    'call-summary': 'calls',
  };

  return createModels<ProviderProfile>({
    textUses: TEXT_USES.map((use) => ({
      id: use.id,
      disclosure: use.disclosure,
      requires: callers[use.id],
    })),
    media: options.media.products,
    readSelections: options.readSelections,
    providers: [...listShippedProviders(), ...(parts.model?.providers ?? [])],
    ...(first === undefined ? {} : { first }),
    ...(requestCopies === undefined ? {} : { copies: requestCopies }),
    ...(keyWarnDays === undefined ? {} : { warnDays: keyWarnDays }),
    readAgentModelAccess: options.readAgentModelAccess,
  });
}
