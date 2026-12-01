import { audioLimits } from '@heynixie/contract';
import { useCallback, useState } from 'react';
import { isAudioFile } from './is-audio-file';

export interface AttachedAudio {
  readonly id: string;
  readonly file: File;
}

// The audio file of the message being written: a message takes audioLimits.perMessage of them, and
// the browser sends the file as it is, because the server reads its type and length from the bytes.
export function useAttachedAudio() {
  const [audio, setAudio] = useState<readonly AttachedAudio[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  const attach = useCallback(
    (files: readonly File[]) => {
      const picked = files.filter((file) => isAudioFile(file));

      if (picked.length === 0) {
        return;
      }

      const room = audioLimits.perMessage - audio.length;
      const fits = picked.filter((file) => file.size <= audioLimits.maxBytes);

      setAudio((current) => [
        ...current,
        ...fits.slice(0, room).map((file) => ({ id: crypto.randomUUID(), file })),
      ]);

      setNotice(pickNotice({ picked: picked.length, fits: fits.length, room }));
    },
    [audio.length],
  );

  const remove = useCallback((id: string) => {
    setAudio((current) => current.filter((item) => item.id !== id));
    setNotice(null);
  }, []);

  const clear = useCallback(() => {
    setAudio([]);
    setNotice(null);
  }, []);

  return { attach, audio, clear, notice, remove };
}

interface PickTally {
  readonly picked: number;
  readonly fits: number;
  readonly room: number;
}

function pickNotice(tally: PickTally): string | null {
  if (tally.fits < tally.picked) {
    return `An audio file can be up to ${audioLimits.maxBytes / 1024 / 1024} MB.`;
  }

  if (tally.fits > tally.room) {
    return `A message takes ${audioLimits.perMessage} audio file.`;
  }

  return null;
}
