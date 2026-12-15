import { phoneTextSource } from '@heynixie/phone';
import { textSource } from '../triggers/text-source';

export function buildPhoneContributions() {
  return [textSource.provide(phoneTextSource)];
}
