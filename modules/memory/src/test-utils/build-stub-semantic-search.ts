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
): StubSemanticSearch {
  const stub = buildStubEncoder(topics);

  return {
    encoder: {
      encode: (texts, kind) =>
        queryFailure !== undefined && kind === 'query'
          ? Promise.reject(queryFailure)
          : stub.encode(texts, kind),
    },
    onError: mock<(error: unknown) => void>(),
  };
}
