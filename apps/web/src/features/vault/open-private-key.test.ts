import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { openSealedKey } from './cipher/open-sealed-key.ts';
import { openPrivateKey } from './open-private-key.ts';
import { parseRecoveryCode } from './parse-recovery-code.ts';

// The lock that version 1's own code made, with the key of one entry under it, so its texts stay as
// they are.
function setupTest() {
  const salt = '7018FFqeOJIVshbar_cL1er_ZTsxhCwCaFpL5v-fAho';

  return {
    sealedKey: [
      'RwJ2Wr_w5z6aoRTym6mQfy25uCG7SQZ9q94HX2dz7b09iaAwrg3y1xw8tHtB6WdzFv3nz03a2louSQH0',
      'Nn_0rAu9TmftxmBNQgKyBaDX7b0s2BnOOgthQi0eWPbJVdOcs7hlwPzaD7tV058pTLlqBzQBePpJcekz',
      'kMn_yD09_xJG-OGBM73DBNdlQOVMsmMcCrPK9kNp-ZMgXYAG4_APH-gKuopnfxfMc3VqJfrMn6AdXI1W',
      'O18tRDyijLj0oJIf1WUASsQZAAAG0lhibRhbzEuG7YRXRDyjX-daJi_19UoyCJoJDAno4kogH0kEeoTy',
      '4oSUSKbV1ekOXsbm4ABJZ6Mpwaib9m22bIs8mqw4h63ns146ukpXgy6LcslHTgTBf9Jvt2LcoP5DS8vD',
      'F0a98kYwxfBgYn28A4igB48QTkG0vi-p-oySARz1o45tcyFGUuFhCd74uxX4XHu-GerjiY9qpUp3DpH2',
      'WwBkIVqWPOcuaIyJ4TqAmnPRwCEMreKX',
    ].join(''),
    opening: {
      nixie: buildStubNixie({}).nixie,
      view: {
        salt,
        publicKey: '',
        publicKeyDigest: 'digest-1',
        copies: [],
        recoveryVersion: 1,
        locked: 1,
        recoveryCopy: [
          '9TMpN42kAyjyWdxIh51wOtnAy4TgSqTQ1J30DRjqItUqvBytK4OxXU_Q0C1ZA1p07Ipbw_cQSoTUxX2C',
          'RJybIl_WFLt4TS_OYMGzx758ydVHJpZrDDJzHpvpbxsell-wna5m1DmySqN4NgPpPS57pq_30UZWtoIB',
          'HwPCr9SrhUlyayj3NG2MzVgS5_g7C_T6jE34MY4rLyV3A11Q4NKs4VHjfKSvtPtDJxA36zqCOKzz_ZKM',
          'lwzu-xsuon2M6tjBQsusvJpqyUG5zs1CwX3vDfA9g3721yTpVM789juQUy1WIDObW3pkLgMN_1wi0S9_',
          'yWGuXWk8oIuBQ7Bm9i1yNBiLM6NO7Dws7TuozS09Qgmnajygga9J_YMysTs4q6iQPe-ceHMc_--32xOw',
          'Yg1iElpFzFi8sTxp4Wqe4D7lLTH3_yxsQ2ko85m_Ky9xf8lyaDuc1MnQLFmcdJgMHZC7sZjLCRt1vasU',
          'yPYgqnKnjOitAFJwGM_17SHozh8pZjvZ_5bA4dSlzPei_5Tg8GBq2dMWV-UaiHacX960Cvs2q4efPvp9',
          'JVSGqorWaLJ5OK1OQt8c6oe2fRWjsiJAuRgpyruqqfjQdTR15I6bGJrwpHa4OZWRRseWBBbl7tkTmfE-',
          '6f3EUyLCM2T0BNQa2DiLWbRBuqBIislf65AAHNvvdsYIw5oBnl_D9K8OwKJOtsqUapLOTOtOvD3inZbe',
          'BXjtYOQXjMV4zt3Kh9xUqCpLZ0rmGCyaBlUJapTrLbDuZ53ebIk0Jz-3lUVQE0popTsMOoC8fR1iVva7',
          'Q5wtn7uVnn970ASWBP4HgZr77bdqqCxWplYJOBveniDs4XzHzGiMHIha6pHjaeStDR9jwltgnnNEs4nD',
          'L7ua_sDtD5bxk93QHZWGnS3P4-n1wYuR0ncSmF3Kgs-3LT2G3OgVUqn4zUpL0dt9Q8A64l9TRotPW0uz',
          '__Zne5fdfa6oKp66jqt9o2Dd3VCwnS6M4z3yXDWFZmwm-Luz3eNAZEN4b48PqOJeMtqpDuhT3GX9Tqt1',
          'zr507B5aRsbnDQHw6mqgTjfZmS0Hxl3E-I_6WzJoGAkvoXGrMvv6Jd8x0zia0EwVzagssVerLtF2E68f',
          'fJIZP9xfD39FkTUeu4-gl_GhHTpxaK1VGNbX6691AFnX9qVtWTFHmBx1qNk5Ppy_HRvzoC1iam4CCsM7',
          'wiTpPj0LiGK-h1-798FpEk0JydbMktcs5LkG_uwRqhodVvdjMlva_0yD1zHQgHjyKuPKk9G-5itUH-M7',
          'ttNhyfeHy5r_V8ai4JG1SKhH-pHlLtdC5Jn-rQuIeLVe79o1o0d03T_GpjV-W1Igcv0O6s-LgXG9Dl7P',
          'uyIrDdfVUaXel0aTAjJrc5BknNtpTmYbIhcuAWg-lRzcLiEkakt2vO3qdPYYwlrKsPRaALWSQg3ugskR',
          'MvXvEjAMeIgOKNh7MfpsRKLh7Ko5KtFbofBQFHM8ZBtjxKJMKn_X5igQ7UMyBVhD3zGVFDmNZjgcC6XQ',
          '26QsDchQBw-wNql69QAywiN-HTeNJVlFBgI1Yxx0iY3c__YhQK4HnHzFNacdSd-UkDSTl_eVYlGCjAU9',
          '4aze4uimd8c9bfVld0V2euhVbAq4_ioLVOGhA943wmaY6VEETnkbxM2B0juFNPyqfPBYKVyewXJzpF7O',
          '-PS99_LIwNduRpmGlijSiezIVuTtn1G1Xf0B-LKS7ssWMGXJ4LqrQfHJlfDo9Rgphs1ukUVcF6UFKwN5',
          'olQgzmDilyHkJy1Y2c-7UUc3j477c_z8CARc5-kgMz5RYECppPQUJr_9UlcMMXeE9VaN04_G3IiqVlzr',
          'V4SzuGfajvSB46dUymAPb0cuxiw2Qp2_5iAdQ9ohFshdd1VlGZxIG2wYFaJxI7eGH_00YsLuOIre6BsD',
          'jC5pjHqXVothUvQjkYQ_qAaFEftnp_XO2GDhgjwvEA6IndhUjA3Uw1fcv6_2ZUTp4ou3mc_p_RdJYqii',
          'sEucyl8cjq8Ma_taENRSfij2Ygf9zUR4aJVHI2Gw6oi20bgdtqtQ8FBgxV0iqjrm59PB5e42jPtrZr5R',
          '58vo1JDLcRQmxaSIKxrwGFsoWAnStc9Sxp2-6Yoot72q0tCX7sZ7-e0veYm5PDC1e81n0ouzwarq8zU4',
          'QJG2gNj9NyskceSprkFK1-R1ktxvaX-BzcaFOKPW7GhRth9W23CkkR1rrs5V91gMJKets2cpCBYh0JLR',
          'SmaqfZidhAEELC9kVY2D5ojD1riQAwZFDrNxCWttTGvl0gtsxboDCr2LAQtAiH9LLHgzlUiiuNjdM2ZO',
          'xYVqQHHm9sT00eDoyRX2GAOjIdPcVUBM19-GKqeYy4cmTELrkYX9H1m74mVT5kVnF4eu2Cw4K9ma8tiz',
          'XxAAa-d4vTShcfpsjA75N2xdmSIg',
        ].join(''),
      },
      asked: {
        options: {
          challenge: 'challenge-1',
          rpId: 'nixie.example',
          timeout: 300_000,
          allowCredentials: [],
          userVerification: 'required' as const,
        },
        passkeys: [],
        lock: { salt, copies: [], opens: null },
      },
      waitForPress: () => Promise.resolve(),
    },
  };
}

test('it opens a lock that an earlier nixie made with the recovery code it showed', async () => {
  const ctx = setupTest();

  const code = parseRecoveryCode(
    'SCY4 D7TB 6T6F NMQC C6LN V63C FTWP SB3J KKOE CGFS F3PJ 4M6A INVA',
  );

  invariant(code !== null, 'the code is one that nixie made');

  const privateKey = await openPrivateKey(ctx.opening, { kind: 'recovery-code', code });
  const key = await openSealedKey(ctx.sealedKey, privateKey);

  expect(key).toBe('OY14c9wo3kKKcXw2Rzwkv23PqXfax_4vRdnQyXjGztY');
});

test('it opens nothing with another recovery code', async () => {
  const ctx = setupTest();

  const opened = openPrivateKey(ctx.opening, {
    kind: 'recovery-code',
    code: new Uint8Array(32).fill(7),
  });

  await expect(opened).rejects.toThrow('That recovery code opens nothing here');
});
