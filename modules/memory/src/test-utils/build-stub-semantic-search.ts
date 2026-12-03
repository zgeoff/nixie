import type { Mock } from 'bun:test';
import { mock } from 'bun:test';
import type { SemanticSearch } from '../types';
import { buildStubEncoder } from './build-stub-encoder';

export interface StubSemanticSearch extends SemanticSearch {
  readonly onError: Mock<(error: unknown) => void>;
}

export function buildStubSemanticSearch(
  topics: readonly (readonly string[])[],
  queryFailure?: Error,
  documentFailure?: Error,
): StubSemanticSearch {
  const stub = buildStubEncoder(topics);

  return {
    encoder: {
      encode: (texts, kind) => {
        if (queryFailure !== undefined && kind === 'query') {
          return Promise.reject(queryFailure);
        }

        return documentFailure !== undefined && kind === 'document'
          ? Promise.reject(documentFailure)
          : stub.encode(texts, kind);
      },
    },
    onError: mock<(error: unknown) => void>(),
  };
}
