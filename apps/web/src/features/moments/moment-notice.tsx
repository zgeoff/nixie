import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MomentNoteForm } from './moment-note-form.tsx';
import type { MomentSummary } from './types.ts';
import { useNoteOffer } from './use-note-offer.ts';

export interface MomentNoticeProps {
  readonly moment: MomentSummary;
}

const quiet = css({ color: 'textMuted', fontSize: 'sm' });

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
      <button
        className={pageStyles.button}
        onClick={() => {
          setStage('writing');
        }}
        type="button"
      >
        Add a note
      </button>
      <button className={pageStyles.button} onClick={offer.close} type="button">
        Skip
      </button>
    </div>
  );
}

interface NoteWriterProps {
  readonly momentID: string;
  readonly onSaved: () => void;
  readonly onCancel: () => void;
}

function NoteWriter(props: NoteWriterProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'moments.read', { momentID: props.momentID }));

  if (read.isError) {
    return <p role="alert">The moment did not load. {describeRequestError(read.error)}</p>;
  }

  // a form that opened before the moment loads would start from no note, and replace one it has
  if (read.data === undefined) {
    return <p>Loading the moment…</p>;
  }

  return (
    <MomentNoteForm
      cancelLabel="Skip"
      moment={read.data}
      onCancel={props.onCancel}
      onSaved={props.onSaved}
    />
  );
}
