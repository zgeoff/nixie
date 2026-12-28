import { useEffect, useState } from 'react';

// A URL for the blob, which the browser frees when the blob changes or the component leaves.
export function useBlobURL(blob: Blob | undefined): string | null {
  const [held, setHeld] = useState<{ blob: Blob; url: string } | null>(null);

  useEffect(() => {
    const next = blob === undefined ? null : { blob, url: URL.createObjectURL(blob) };

    setHeld(next);

    return () => {
      if (next !== null) {
        URL.revokeObjectURL(next.url);
      }
    };
  }, [blob]);

  return held !== null && held.blob === blob ? held.url : null;
}
