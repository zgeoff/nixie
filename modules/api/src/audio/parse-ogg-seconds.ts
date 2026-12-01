const oggTag = 'OggS';

// The length of an Ogg file with a Vorbis or an Opus stream: the granule position of its last
// page over the stream's sample rate, less the pre-skip of an Opus stream.
export function parseOggSeconds(bytes: Uint8Array): number | null {
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (buffer.length < 64 || buffer.toString('latin1', 0, 4) !== oggTag) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const head = parseStreamHead(buffer, view);
  const granule = findLastGranule(buffer, view);

  if (head === null || granule === null) {
    return null;
  }

  return Math.max(granule - head.preSkip, 0) / head.sampleRate;
}

interface StreamHead {
  readonly sampleRate: number;
  readonly preSkip: number;
}

const opusRate = 48_000;

function parseStreamHead(buffer: Buffer, view: DataView): StreamHead | null {
  const packet = 27 + view.getUint8(26);

  if (buffer.toString('latin1', packet, packet + 8) === 'OpusHead') {
    return { sampleRate: opusRate, preSkip: view.getUint16(packet + 10, true) };
  }

  if (buffer.toString('latin1', packet, packet + 7) === '\u0001vorbis') {
    const sampleRate = view.getUint32(packet + 12, true);

    return sampleRate === 0 ? null : { sampleRate, preSkip: 0 };
  }

  return null;
}

// A page whose granule position is -1 finished no packet, so the search goes on to the page
// before it.
function findLastGranule(buffer: Buffer, view: DataView): number | null {
  let at = buffer.length;

  for (;;) {
    at = buffer.lastIndexOf(oggTag, at - 1, 'latin1');

    if (at === -1 || at + 14 > buffer.length) {
      return null;
    }

    const granule = view.getBigInt64(at + 6, true);

    if (granule >= 0n) {
      return Number(granule);
    }

    if (at === 0) {
      return null;
    }
  }
}
