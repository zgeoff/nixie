import { formatClockDuration } from '@heynixie/contract';
import type { LogRecord } from '@heynixie/log/records';
import { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { mintBlockID } from '@heynixie/wire/text';
import { z } from 'zod';

const storedNames = z.array(z.string());

// One marker line for each audio file an owner message holds, so the model can name the file in
// the audio.listen tool. The marker carries no bytes. A forgotten message shows none.
export function renderAudioMarkers(
  record: LogRecord,
  mint: () => string = mintBlockID,
): readonly string[] {
  const audio = ownerMessageCodec.tryDecodePartial(record.payload)?.audio;

  if (record.erasable.status !== 'readable' || audio === undefined) {
    return [];
  }

  const names = storedNames.safeParse(record.erasable.fields['audioNames']);

  return audio.map((file, index) => {
    const name = names.success ? names.data[index] : undefined;

    const attributes = [
      `id="${mint()}"`,
      `n="${index + 1}"`,
      ...(name === undefined || name === '' ? [] : [`name="${escapeAttribute(name)}"`]),
      `duration="${formatClockDuration(file.durationSeconds)}"`,
    ];

    return `<dropped-audio ${attributes.join(' ')}/>`;
  });
}

function escapeAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}
