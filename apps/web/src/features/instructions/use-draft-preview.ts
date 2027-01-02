import type { InputOf, OutputOf } from '@heynixie/contract';
import type { UseQueryResult } from '@tanstack/react-query';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import type { PreviewEdit } from './types.ts';

type RenderedPrompt = OutputOf<'instructions.render'>;

export interface DraftPreviewOptions {
  readonly agentID: string;
  readonly threadID: string | undefined;

  // null while no editor holds new words
  readonly edit: PreviewEdit | null;
}

interface DraftPreview {
  readonly read: UseQueryResult<RenderedPrompt>;

  // the prompt to show and the edit that it holds, or null while there is none
  readonly shown: { readonly edit: PreviewEdit | null; readonly prompt: RenderedPrompt } | null;

  // whether you wrote more since the shown prompt
  readonly isBehind: boolean;

  // whether you look at the saved prompt beside your edit
  readonly isComparing: boolean;
  readonly toggleCompare: () => void;
}

// Renders the prompt again shortly after you stop typing. Until the answer comes, and when it fails,
// the last prompt stays.
export function useDraftPreview(options: DraftPreviewOptions, delayMs = 500): DraftPreview {
  const nixie = useNixieClient();
  const edit = options.edit;
  const [settled, setSettled] = useState(edit);
  const [held, setHeld] = useState(edit);
  const [compared, setCompared] = useState<PreviewEdit | null>(null);
  const isComparing = edit !== null && compared === edit;
  const target = isComparing ? null : settled;

  if (edit === null && settled !== null) {
    setSettled(null);
  }

  useEffect(
    () =>
      edit === settled
        ? undefined
        : nixie.startTimer(() => {
            setSettled(edit);
          }, delayMs),
    [delayMs, edit, nixie, settled],
  );

  const read = useQuery({
    ...buildOperationQuery(nixie, 'instructions.render', buildInput(options, target)),
    gcTime: 0,
    retry: false,
  });

  // A read of its own keeps the last answer, so a forget reads that one again too.
  const last = useQuery({
    ...buildOperationQuery(nixie, 'instructions.render', buildInput(options, held)),
    gcTime: 0,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
  });

  if (!isComparing && read.data !== undefined && held !== settled) {
    setHeld(settled);
  }

  const earlier = isComparing || last.data === undefined ? null : { edit: held, prompt: last.data };
  const shown = read.data === undefined ? earlier : { edit: target, prompt: read.data };

  return {
    read,
    shown,
    isBehind: !isComparing && shown !== null && shown.edit !== edit,
    isComparing,
    toggleCompare: () => {
      const next = isComparing ? null : edit;

      setCompared(next);
    },
  };
}

function buildInput(
  options: DraftPreviewOptions,
  edit: PreviewEdit | null,
): InputOf<'instructions.render'> {
  return {
    agentID: options.agentID,
    ...(options.threadID === undefined ? {} : { threadID: options.threadID }),
    ...(edit === null ? {} : { draft: edit.draft }),
  };
}
