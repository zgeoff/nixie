import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// An empty repository, as restic stores one, and its key sealed under each password. restic makes a
// key that takes half a second to open, and every command opens it again. This one takes no time.
const CONFIG =
  '59NqlusGdNZkBsDLqlRJpYq+WHYkG1vbHz9eV5Y2W5135ePg4R+B6Y5DBcIVdOTekTcu0MPFseHy/8Lr' +
  'W/ibyyfVPxS7eZt1lt0joKUHM0hgjp/SSkCWju/tbKzfQuQSMKw5/epSRa9wJKsCacbK/yHFfdlZqfiM' +
  'mmtxCTOWTYEeHpcTC38PrCg/hCg9BnZt+aojuo2B2qsnlv0=';

const SEALED_KEYS = {
  'data-word': {
    salt:
      'njbsnlKDKrVoFyoXg07sBgvOxqICr0eKOB6bU6/XTctrjDctpqCt2uQEC1HoZoUp82LAC21LHh1+tG+l' +
      '+qe9OA==',
    data:
      '1QU18T3IV+YA6uQkNuquyTh35IdzUOc7QSw7yL6KAI6Yn72Ov1SOat3GbtDLqC03x+2BxaRAxw84epJC' +
      'tOR6/v1YzLcbFF2cT2qYFbYd2CVCM4X6ba4i4v7i05PIE2CsLw9JkmkTUsG7XIW06lIF7cCP5OQxzSEU' +
      '3a2IJAw+uGlzDFzUTMGiapc5d2d1B03z1FvO50rIsatytshDHUYdPQ==',
  },
  'key-word': {
    salt:
      'Yj27biMKw8YfM5U/SgNjIcHATpwBHM58K6PNOhwAH93dfccAH0p2Jeed1weNkgn12TezQwH0NdUGqQCR' +
      'RrKbAg==',
    data:
      'HeU5gfwfxKZoYY06kIyl5AIb85h7+h6GmvGLFtRfEvmiu6aG2BZDHBE8hru9zJ11Y4Qfud1PoTVJp+kg' +
      '70HE6jJg8Ib9gmZ41PiCqI4z95BkYCaMVYrgxFdElJqVBQ7Yz/KAYg4dO+Ux5bhdJMtI8TE3bYy8bAIJ' +
      'W7C0NkkNZWuvnLoZ4b1b8X2KZScGVJ1m/QQQ3N4NjRLMPtCQRp7vZQ==',
  },
};

// Writes an empty restic repository into a new folder, for a test that runs many restic commands. It
// protects nothing, so never keep a real backup in it.
export function writeQuickRepository(folder: string, password: keyof typeof SEALED_KEYS): void {
  const sealed = SEALED_KEYS[password];
  const cost = '"kdf":"scrypt","N":2,"r":1,"p":1';
  const key = `{"created":"2026-01-01T00:00:00Z",${cost},"salt":"${sealed.salt}","data":"${sealed.data}"}`;

  const keyID = new Bun.CryptoHasher('sha256').update(key).digest('hex');

  mkdirSync(join(folder, 'keys'), { recursive: true });
  writeFileSync(join(folder, 'config'), Buffer.from(CONFIG, 'base64'));
  writeFileSync(join(folder, 'keys', keyID), key);
}
