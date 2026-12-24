import { WringerError } from '@wringer/core';
import type { Endpoints } from '@wringer/core';
import type { Env } from './types.ts';

// The web origin, from the environment, so no deployment's host name lives in the repo. The deploy
// job runs the doctor alone and reaches no web origin, so it leaves NIXIE_PROD_URL unset.
export function buildProdEndpoints(env: Env): Endpoints {
  const given = env['NIXIE_PROD_URL'];

  if (given === undefined || given === '') {
    return {};
  }

  const url = URL.parse(given);

  if (url === null || !/^https?:$/u.test(url.protocol)) {
    throw new WringerError('environment', {
      message: 'NIXIE_PROD_URL is not a web address.',
      hint: 'Set NIXIE_PROD_URL to the whole origin of nixie, such as https://nixie.example.com.',
    });
  }

  return { web: url.origin };
}
