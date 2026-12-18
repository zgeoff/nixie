export const RECORDED_PASSKEY = {
  passkeyID: 'passkey-1',
  credentialID: 'wayXIgl4cB7zUwBXEevUEA',
  publicKey: Uint8Array.fromBase64(
    'pQECAyYgASFYIJ0TJKBH0NlgwVmZPD2HUbQSAhuepC9zGYhcgHWG_4DnIlggIb1aiNJ41d-Q63JxBdT4ZcgXDZ7q7aHWzdw5YPgzv7A',
    { alphabet: 'base64url' },
  ),
  origin: 'https://nixie.example.org',
  rpID: 'nixie.example.org',
};

// What one throwaway passkey signed once for nixie.example.org. The signatures are recorded because only
// the event log may hold a signing key, and a changed field no longer fits its signature.
export const RECORDED_TAPS = {
  plain: buildTap(
    { challengeByte: 1 },
    'MEUCIQDGqzZXfK85fCouwYAUOStiafDhVsHDdG-d7B7BfyUEZgIgA6fM3Gz1l0DhotxIhZuLWuaKbtjPiQs23iyyyoNehh0',
  ),
  fromAnotherSite: buildTap(
    { challengeByte: 1, origin: 'https://shed.example.net' },
    'MEUCIQDf_4Bg__54OtDXmO5PVAXp7rMRIA_EVX4EqXX2D2B4-wIgPkLebWLkVG01oA-ReE1Zs--4db4NRxRyKxu2fEC8DKM',
  ),
  withNoCheckOfTheUser: buildTap(
    { challengeByte: 1, isUserVerified: false },
    'MEQCIFDwzx7Kqv8j34IxHo-Sbe_eKtgHgjK1uVfmsSuZrvYdAiAu-79ws4e34e9h_s32DjFHOnCwr6LmLQtjg2o_XXQ3Fg',
  ),
  atCountSeven: buildTap(
    { challengeByte: 1, counter: 7 },
    'MEUCIQDGVoD8iIR9i0hIgknIhhCQSx-5S-HK7IqTFXI8bukd9AIgaLatEFLPXn5jMt2_vlZ3-SYgM4ChFrK3jum3ctBPVG8',
  ),
  secondAtCountThree: buildTap(
    { challengeByte: 2, counter: 3 },
    'MEUCIQCUDPLshOBj1J0mbbcL-Rl_FRCZkVIU4h8VYujYG9GXoQIgMXTBluL_UgzhGgPSSiCb60o7ZRWJeSjK9AA5s-_ppzE',
  ),
};

interface TapFields {
  // the challenge is 32 of this byte
  readonly challengeByte: number;
  readonly origin?: string;
  readonly isUserVerified?: boolean;
  readonly counter?: number;
}

function buildTap(fields: TapFields, signature: string) {
  const clientData = JSON.stringify({
    type: 'webauthn.get',
    challenge: Buffer.alloc(32, fields.challengeByte).toString('base64url'),
    origin: fields.origin ?? RECORDED_PASSKEY.origin,
    crossOrigin: false,
  });

  const counter = Buffer.alloc(4);

  counter.writeUInt32BE(fields.counter ?? 0);

  // Bit 0 says someone tapped, and bit 2 that the device checked who.
  const flags = fields.isUserVerified === false ? 0b001 : 0b101;

  const site = new Bun.CryptoHasher('sha256').update(RECORDED_PASSKEY.rpID).digest();

  return {
    id: RECORDED_PASSKEY.credentialID,
    rawId: RECORDED_PASSKEY.credentialID,
    type: 'public-key',
    response: {
      clientDataJSON: Buffer.from(clientData).toString('base64url'),
      authenticatorData: Buffer.concat([site, Buffer.from([flags]), counter]).toString('base64url'),
      signature,
    },
  };
}
