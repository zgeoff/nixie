import { ONNX_ENCODER_ID, startONNXEncoder } from '@heynixie/encoder-onnx';
import type { Encoder } from '@heynixie/search';

// The pinned model in encoderDir, which search opens in the background. Without a folder, search
// runs on keywords alone and says so.
export function pickNixieEncoder(encoderDir: string | null): Encoder | null {
  if (encoderDir === null) {
    return null;
  }

  return { id: ONNX_ENCODER_ID, open: () => startONNXEncoder(encoderDir) };
}
