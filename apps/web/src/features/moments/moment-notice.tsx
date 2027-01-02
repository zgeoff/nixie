import { ORPCError } from '@orpc/client';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { NoAnswerError } from '../../system/act/no-answer-error.ts';
import { useVisitRead } from '../../system/act/use-visit-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MomentNoteForm } from './moment-note-form.tsx';
import type { MomentSummary } from './types.ts';
import { useNoteOffer } from './use-note-offer.ts';

export interface MomentNoticeProps {
  readonly moment: MomentSummary;
}

const quiet = css({
  color: 'text.muted',
  textStyle: 'note',
  overflowWrap: 'anywhere',
  '& > div': { marginTop: '2' },
});

// The line under a turn that kept a moment, with an offer to say why it matters.
export function MomentNotice(props: MomentNoticeProps): ReactNode {
  const moment = props.moment;
  const line = `Kept a moment: ${moment.title ?? 'its title is lost'}`;

  return (
    <li aria-label={line} className={quiet}>
      <span>{line}</span>
      {' · '}
      <Link
        className={pageStyles.link}
        params={{ momentID: moment.momentID }}
        to="/moments/$momentID"
      >
        Open
      </Link>
      {moment.title === null ? null : <OfferedNote momentID={moment.momentID} />}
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
        {stage === 'saved' ? <p role="status">Note added.</p> : null}
        {offer.isUnstored ? (
          <p role="alert">This browser could not keep your answer, so it may offer a note again.</p>
        ) : null}
      </>
    );
  }

  if (stage === 'writing') {
    return (
      <NoteWriter
        momentID={props.momentID}
        onCancel={offer.close}
        onSaved={() => {
          setStage('saved');

          offer.close();
        }}
      />
    );
  }

  return (
    <div aria-label="Add a note" className={pageStyles.actions} role="group">
      <Pressable
        kind="sky"
        size="small"
        label="Add a note"

        onClick={() => {
          setStage('writing');
        }}
        type="button"
      />
      <Pressable kind="plain" size="small" label="Skip" onClick={offer.close} type="button" />
    </div>
  );
}

interface NoteWriterProps {
  readonly momentID: string;
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}

function NoteWriter(props: NoteWriterProps): ReactNode {
  const read = useVisitRead({
    operation: 'moments.read',
    input: { momentID: props.momentID },
    isEnabled: true,
  });

  if (read.data === null) {
    return <p role="alert">This moment is no longer available.</p>;
  }

  return (
    <>
      {read.isError ? (
        <p role="alert">
          The moment did not load. {describeRequestError(read.error)}{' '}
          <Pressable
            label="Try again"
            kind="plain"
            size="small"
            onClick={() => {
              void read.refetch();
            }}
          />
        </p>
      ) : null}
      {read.isPending ? <p>Loading the moment…</p> : null}
      {read.data === undefined || (read.isError && !isTemporaryFailure(read.error)) ? null : (
        <div hidden={read.isError}>
          <MomentNoteForm
            cancelLabel="Skip"
            moment={read.data}
            onCancel={props.onCancel}
            onSaved={props.onSaved}
          />
        </div>
      )}
    </>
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
