import { ErrorNote, Inline, Loading, Note, Pressable, Stack } from '@heynixie/design-system';
import { ORPCError } from '@orpc/client';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import { MomentNoteForm } from './moment-note-form.tsx';
import type { MomentSummary } from './types.ts';
import { useNoteOffer } from './use-note-offer.ts';

export interface MomentNoticeProps {
  readonly moment: MomentSummary;
}

// The line under a turn that kept a moment, with an offer to say why it matters.
export function MomentNotice(props: MomentNoticeProps): ReactNode {
  const moment = props.moment;
  const line = `Kept a moment: ${moment.title ?? 'its title is lost'}`;

  return (
    <li aria-label={line}>
      <Stack gap="tight">
        <Note>
          {line} ·{' '}
          <InlineLink params={{ momentID: moment.momentID }} to="/moments/$momentID">
            Open
          </InlineLink>
        </Note>
        {moment.title === null ? null : <OfferedNote momentID={moment.momentID} />}
      </Stack>
    </li>
  );
}

interface OfferedNoteProps {
  readonly momentID: string;
}

function OfferedNote(props: OfferedNoteProps): ReactNode {
  const offer = useNoteOffer(props.momentID);
  const [stage, setStage] = useState<'offered' | 'writing' | 'saved'>('offered');

  if (!offer.isOpen) {
    return (
      <>
        {stage === 'saved' ? <Note role="status">Note added.</Note> : null}
        {offer.isUnstored ? (
          <ErrorNote>
            This browser could not keep your answer, so it may offer a note again.
          </ErrorNote>
        ) : null}
      </>
    );
  }

  return (
    <>
      <Inline aria-label="Add a note" role="group">
        <Pressable
          kind="sky"
          size="small"
          label="Add a note"
          onClick={() => {
            setStage('writing');
          }}
        />
        <Pressable kind="plain" size="small" label="Skip" onClick={offer.close} />
      </Inline>
      {stage === 'writing' ? (
        <NoteWriter
          momentID={props.momentID}
          onClose={() => {
            setStage('offered');
          }}
          onSaved={() => {
            setStage('saved');

            offer.close();
          }}
        />
      ) : null}
    </>
  );
}

interface NoteWriterProps {
  readonly momentID: string;
  readonly onSaved: () => void;
  readonly onClose: () => void;
}

// A read that nixie did not answer keeps the form, and your words in it, on the page.
function NoteWriter(props: NoteWriterProps): ReactNode {
  const read = useVisitRead({
    operation: 'moments.read',
    input: { momentID: props.momentID },
    isEnabled: true,
  });

  if (read.data === null) {
    return <ErrorNote>This moment is no longer available.</ErrorNote>;
  }

  if (read.isPending) {
    return <Loading>Loading the moment…</Loading>;
  }

  return read.data === undefined || (read.isError && !isTemporaryFailure(read.error)) ? (
    <ReadProblem read={read}>The moment did not load.</ReadProblem>
  ) : (
    <MomentNoteForm moment={read.data} onClose={props.onClose} onSaved={props.onSaved} />
  );
}

function isTemporaryFailure(error: unknown): boolean {
  if (error instanceof ActionFailureError) {
    return (
      error.result.kind === 'unreachable' ||
      error.result.kind === 'stopped' ||
      error.result.kind === 'failed'
    );
  }

  if (error instanceof ORPCError) {
    return (
      error.code === 'STOPPED' ||
      error.code === 'INTERNAL_SERVER_ERROR' ||
      error.code === 'SERVICE_UNAVAILABLE' ||
      error.code === 'GATEWAY_TIMEOUT' ||
      error.code === 'BAD_GATEWAY'
    );
  }

  return error instanceof TypeError || error instanceof NoAnswerError;
}
