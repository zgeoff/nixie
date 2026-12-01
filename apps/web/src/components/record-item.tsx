import { forgettableKinds, formatClockDuration } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { useState } from 'react';
import type { LiveRecord } from '../conversation/use-live-records';
import { css } from '../styled-system/css';
import type { ForgetBackup } from '../types';
import { ForgetBackupLine } from './forget-backup-line';
import { ForgetControl } from './forget-control';
import { MessageImages } from './message-images';
import { ReplyText } from './reply-text';

export interface RecordItemProps {
  // the plain-words cause of the failed step that a voided reply sits in
  readonly cause?: string | undefined;
  readonly record: LiveRecord;
}

const forgettable: readonly string[] = forgettableKinds;
const speaker = css({ display: 'block', fontWeight: 'semibold' });
const muted = css({ color: 'textMuted' });
const message = css({ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' });

export function RecordItem(props: RecordItemProps): ReactNode {
  const [isForgotten, setForgotten] = useState(false);
  const [isForgetOpen, setForgetOpen] = useState(false);
  const [backup, setBackup] = useState<ForgetBackup | null>(null);
  const isRemoved = isForgotten || props.record.isRemoved === true;
  const text = isRemoved ? undefined : props.record.message?.text;
  const isYours = props.record.kind === 'owner_message';
  const images = props.record.message?.images?.length ?? 0;
  const audio = props.record.message?.audio ?? [];

  if (text === undefined && !isRemoved && !isForgetOpen) {
    return null;
  }

  // A forget that has not finished keeps its control on a removed message, so the owner can try again.
  const hasControl = forgettable.includes(props.record.kind) && (!isRemoved || isForgetOpen);
  const isVoided = !isYours && props.record.message?.isVoided === true;

  return (
    <li className={isVoided ? muted : undefined}>
      <strong className={speaker}>{isYours ? 'You' : 'nixie'}</strong>{' '}
      {isVoided ? (
        <VoidedLabel cause={props.cause} reason={props.record.message?.voidReason} />
      ) : null}
      {isRemoved ? '— removed' : null}
      {text !== undefined && isYours ? <span className={message}>{text}</span> : null}
      {text !== undefined && isYours && images > 0 ? (
        <MessageImages
          count={images}
          sequence={props.record.sequence}
          thread={props.record.thread}
        />
      ) : null}
      {text !== undefined && isYours && audio.length > 0 ? (
        <ul aria-label="Audio" className={css({ display: 'flex', flexWrap: 'wrap', gap: '2' })}>
          {audio.map((file, index) => (
            <li className={muted} key={index}>
              {`${file.name ?? 'Audio file'} · ${formatClockDuration(file.durationSeconds)}`}
            </li>
          ))}
        </ul>
      ) : null}
      {text !== undefined && !isYours ? <ReplyText text={text} /> : null}
      {hasControl ? (
        <ForgetControl
          hasText={text !== undefined}
          kind={props.record.kind}
          label="Forget"
          onForgotten={(forgottenBackup) => {
            setForgotten(true);
            setBackup(forgottenBackup);
          }}
          onOpenChange={setForgetOpen}
          sequence={props.record.sequence}
          thread={props.record.thread}
        />
      ) : null}
      {backup === null ? null : <ForgetBackupLine backup={backup} />}
    </li>
  );
}

interface VoidedLabelProps {
  readonly cause: string | undefined;
  readonly reason: NonNullable<LiveRecord['message']>['voidReason'];
}

function VoidedLabel(props: VoidedLabelProps): ReactNode {
  const isFailure = props.reason === 'attempt_failed' || props.reason === 'attempt_lost';
  const label = isFailure ? 'Not sent: this attempt failed, and Nix tried again' : 'Not sent';

  return (
    <small className={css({ display: 'block', fontStyle: 'italic' })}>
      {props.cause === undefined ? label : `${label} (${props.cause})`}
    </small>
  );
}
