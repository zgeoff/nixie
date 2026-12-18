import { useKey } from '@heynixie/kernel';
import type { OwnerSearch, SearchDeclaration } from '../types.ts';
import { SEARCH_SERVICE, searchableKey } from './searchable-key.ts';
import type { SearchBinding, Searched } from './searchable-key.ts';

export interface SearchableOptions {
  // Set when a feature searches the same events in two ways, such as memory by its text and by its
  // phrases. Each name has an index of its own.
  readonly name?: string;

  // Every kind must be the using feature's own.
  readonly declarations: readonly SearchDeclaration[];
}

// What a feature asks of its own index. Neither waits for the encoder to load.
export type Searchable = Pick<OwnerSearch, 'encodeQuery' | 'readHits'>;

interface SearchableUse extends Searched {
  readonly service: typeof SEARCH_SERVICE;
  readonly [useKey]: { readonly bind: (binding: SearchBinding) => () => void };
}

// Makes a feature's own events searchable. Search feeds the index, and keeps its vectors beside the
// events they came from, so a forget takes both.
export function searchable(options: SearchableOptions): Searchable & SearchableUse {
  const state: { search: OwnerSearch | null; binding: SearchBinding | null } = {
    search: null,
    binding: null,
  };

  return {
    service: SEARCH_SERVICE,
    encodeQuery: (text) => readInstalled(state.search).encodeQuery(text),
    readHits: (request) => readInstalled(state.search).readHits(request),
    [searchableKey]: {
      ...(options.name === undefined ? {} : { name: options.name }),
      declarations: options.declarations,
      attach: (search) => {
        state.search = search;
      },
      readBinding: () => readInstalled(state.binding),
    },
    [useKey]: {
      bind: (binding) => {
        state.binding = binding;

        return () => {
          state.binding = null;
          state.search = null;
        };
      },
    },
  };
}

function readInstalled<Part>(part: Part | null): Part {
  if (part === null) {
    throw new Error('this use of search is not installed: turn on search() in the plan');
  }

  return part;
}
