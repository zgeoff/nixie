import { serviceUseMark } from '@heynixie/kernel';
import type { OwnerSearch, SearchDeclaration } from '../types.ts';
import { SEARCH_SERVICE, attachKey } from './attach-key.ts';
import type { Attachable, SearchBinding } from './attach-key.ts';

export interface SearchUseOptions {
  // Set when a feature searches the same events in two ways, such as memory by its text and by its
  // phrases. Each name has an index of its own, and stores its vectors under its own name.
  readonly name?: string;

  // Every kind must be the using feature's own.
  readonly declarations: readonly SearchDeclaration[];

  // Set when every word counts, such as in a search of what was said, where "book before dawn" must
  // never find "book after dawn". Left out, function words drop from texts and queries.
  readonly keepsFunctionWords?: true;
}

// What a feature asks of its own index. Neither waits for the encoder to load.
export type SearchQueries = Pick<OwnerSearch, 'encodeQuery' | 'readHits'>;

export interface SearchUse extends SearchQueries, Attachable {
  readonly service: typeof SEARCH_SERVICE;
  readonly [serviceUseMark]: { readonly bind: (binding: SearchBinding) => () => void };
}

// Makes a feature's own events searchable. Search feeds the index from them, and keeps its vectors
// beside the events they came from, so a forget takes both.
export function createSearchUse(options: SearchUseOptions): SearchUse {
  const installed: { search: OwnerSearch | null; binding: SearchBinding | null } = {
    search: null,
    binding: null,
  };

  return {
    service: SEARCH_SERVICE,
    encodeQuery: (text) => readInstalled(installed.search).encodeQuery(text),
    readHits: (request) => readInstalled(installed.search).readHits(request),
    [attachKey]: {
      ...(options.name === undefined ? {} : { name: options.name }),
      ...(options.keepsFunctionWords === true ? { keepsFunctionWords: true } : {}),
      declarations: options.declarations,
      attach: (search) => {
        installed.search = search;

        return () => {
          if (installed.search === search) {
            installed.search = null;
          }
        };
      },
      readBinding: () => readInstalled(installed.binding),
    },
    [serviceUseMark]: {
      bind: (binding) => {
        installed.binding = binding;

        return () => {
          installed.binding = null;
        };
      },
    },
  };
}

function readInstalled<Part>(part: Part | null): Part {
  if (part === null) {
    throw new Error('this search is not installed: turn on search.create() in the plan');
  }

  return part;
}
