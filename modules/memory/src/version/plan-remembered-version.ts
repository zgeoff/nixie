import type { ContentSource } from '@heynixie/log/records';
import { mergeSources } from '../source/merge-sources';
import { pickSourcesContent } from '../source/pick-sources-content';
import type { MemorySource, RememberRequest } from '../types';
import { parseSources } from '../utils/parse-sources';
import type { VersionPlan } from './write-version-in-transaction';

export function planRememberedVersion(request: RememberRequest): VersionPlan {
  const text = {
    text: request.text,
    evidenceQuote: request.evidenceQuote ?? null,
    intentQuote: null,
  };

  const evidence = request.evidence ?? null;

  const marks = {
    ...(request.labels === undefined
      ? {}
      : { labels: { labels: request.labels, change: 'written' as const } }),
    ...(request.isPinned === undefined ? {} : { isPinned: request.isPinned }),
  };

  if (request.target === undefined) {
    return {
      requirement: null,
      provenance: request.provenance,
      readNextVersion: () =>
        Promise.resolve({
          change: 'created',
          state: 'active',
          text,
          evidence,
          intentEvidence: null,
          until: request.until ?? null,
          sources: request.sources ?? [],
          ...pickSourceContent(request, request.sources ?? []),
        }),
      ...marks,
      ...(request.subject === undefined ? {} : { subject: request.subject }),
    };
  }

  return {
    requirement: { target: request.target, operation: 'edit', states: ['active', 'retired'] },
    provenance: request.provenance,
    readNextVersion: async (readEarlier, current) => {
      const before = await readEarlier(current);

      return {
        change: 'edited',
        state: before.row.state,
        text,
        evidence,
        intentEvidence: null,
        until: request.until === undefined ? before.row.until : request.until,
        ...pickSourceContent(
          request,
          mergeSources(parseSources(before.row.sources), request.sources ?? []),
        ),
        sources: mergeSources(parseSources(before.row.sources), request.sources ?? []),
      };
    },
    ...marks,
    ...(request.subject === undefined ? {} : { subject: request.subject }),
  };
}

// A write that cites events labels its text from them. A write with no citation, such as the user's
// own edit, keeps the source its provenance names.
function pickSourceContent(
  request: Pick<RememberRequest, 'sources' | 'stepSources'>,
  sources: readonly MemorySource[],
): { readonly source?: ContentSource } {
  return request.sources === undefined
    ? {}
    : { source: pickSourcesContent(sources, request.stepSources ?? []) };
}
