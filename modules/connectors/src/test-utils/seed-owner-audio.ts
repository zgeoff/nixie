import type { AudioMediaType } from '@heynixie/contract';
import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import invariant from 'tiny-invariant';

export interface OwnerAudioSeed {
  readonly thread: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly durationSeconds: number;
  readonly mediaType?: AudioMediaType;
}

// Writes an owner message with one audio file, and returns the sequence of its record.
export async function seedOwnerAudio(log: Log, audio: OwnerAudioSeed): Promise<number> {
  const [record] = await writeRecords(log, [
    {
      kind: 'owner_message',
      definitions: { snapshotHash: 'sha256:test' },
      thread: audio.thread,
      contentSource: 'owner',
      payload: ownerMessageCodec.encode({
        identityID: 'identity-test',
        spans: 'as_sent',
        audio: [
          {
            mediaType: audio.mediaType ?? 'audio/mpeg',
            bytes: audio.bytes.byteLength,
            durationSeconds: audio.durationSeconds,
          },
        ],
      }),
      erasable: { text: 'a song', spans: [], audioNames: ['song.mp3'] },
      attachments: [audio.bytes],
    },
  ]);

  invariant(record, 'the log wrote no owner_message record');

  return record.sequence;
}
