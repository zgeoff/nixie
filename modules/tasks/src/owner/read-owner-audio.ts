import type { AudioMediaType } from '@heynixie/contract';
import type { Log } from '@heynixie/log/records';
import { readRecordAttachments, readRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from './owner-message-codec';

export interface OwnerAudioQuery {
  readonly thread: string;
  readonly sequence: number;

  // the index of the file among the message's audio files, from 0
  readonly position: number;
}

export interface OwnerAudio {
  readonly mediaType: AudioMediaType;
  readonly durationSeconds: number;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

// Reads one audio file of an owner message on the thread, or null when the thread holds no such
// file, or a forget made its bytes unreadable.
export async function readOwnerAudio(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: OwnerAudioQuery,
): Promise<OwnerAudio | null> {
  const [entry] = await readRecords(log, {
    afterSequence: query.sequence - 1,
    limit: 1,
    thread: query.thread,
    kinds: ['owner_message'],
  });

  const record = entry?.record;

  if (record?.sequence !== query.sequence) {
    return null;
  }

  const payload = ownerMessageCodec.tryDecodePartial(record.payload);
  const audio = payload?.audio?.[query.position];

  if (audio === undefined) {
    return null;
  }

  const attachments = await readRecordAttachments(log, [query.sequence]);

  const read = attachments.get(query.sequence);

  const bytes =
    read?.status === 'readable'
      ? read.attachments[(payload?.images?.length ?? 0) + query.position]
      : undefined;

  return bytes === undefined
    ? null
    : { mediaType: audio.mediaType, durationSeconds: audio.durationSeconds, bytes };
}

export interface OwnerAudioLengthQuery {
  readonly sequence: number;
  readonly position: number;
}

// The length in seconds of one audio file of an owner message, from the record's payload alone,
// for a caller that prices the file and reads no bytes. It looks on no thread, so a caller that
// hands the file to anyone reads it with readOwnerAudio, which does.
export async function readOwnerAudioLength(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  query: OwnerAudioLengthQuery,
): Promise<number | null> {
  const [entry] = await readRecords(log, {
    afterSequence: query.sequence - 1,
    limit: 1,
    kinds: ['owner_message'],
  });

  const record = entry?.record;

  if (record?.sequence !== query.sequence) {
    return null;
  }

  const audio = ownerMessageCodec.tryDecodePartial(record.payload)?.audio;

  return audio?.[query.position]?.durationSeconds ?? null;
}
