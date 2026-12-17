import type { JsonObject, Parsed } from '@heynixie/core';
import { match } from 'ts-pattern';
import type { DeviceEvent } from '../types.ts';

// Checks one event's kind and payload against the event shapes. The projection applies only what
// passes.
export function parseDeviceEvent(kind: string, payload: JsonObject): Parsed<DeviceEvent> {
  return match(kind)
    .returnType<Parsed<DeviceEvent>>()
    .with('devices.code-issued', (named) => {
      const codeDigest = payload['codeDigest'];
      const expiresAtMs = payload['expiresAtMs'];
      const issuedBy = payload['issuedBy'];
      const actionDigest = payload['actionDigest'];

      if (!isText(codeDigest)) {
        return invalid(kind, 'codeDigest');
      }

      if (typeof expiresAtMs !== 'number' || !Number.isSafeInteger(expiresAtMs)) {
        return invalid(kind, 'expiresAtMs');
      }

      if (issuedBy !== null && !isText(issuedBy)) {
        return invalid(kind, 'issuedBy');
      }

      if (actionDigest !== null && !isText(actionDigest)) {
        return invalid(kind, 'actionDigest');
      }

      return {
        kind: 'valid',
        input: { kind: named, payload: { codeDigest, expiresAtMs, issuedBy, actionDigest } },
      };
    })
    .with('devices.code-replaced', (named) => {
      const codeDigest = payload['codeDigest'];

      return isText(codeDigest)
        ? { kind: 'valid', input: { kind: named, payload: { codeDigest } } }
        : invalid(kind, 'codeDigest');
    })
    .with('devices.enrolled', (named) => {
      const codeID = payload['codeID'];
      const deviceName = payload['deviceName'];
      const tokenDigest = payload['tokenDigest'];
      const actionDigest = payload['actionDigest'];
      const inputDigest = payload['inputDigest'];

      if (!isText(codeID)) {
        return invalid(kind, 'codeID');
      }

      if (!isText(deviceName)) {
        return invalid(kind, 'deviceName');
      }

      if (!isText(tokenDigest)) {
        return invalid(kind, 'tokenDigest');
      }

      if (!isText(actionDigest)) {
        return invalid(kind, 'actionDigest');
      }

      if (!isText(inputDigest)) {
        return invalid(kind, 'inputDigest');
      }

      return {
        kind: 'valid',
        input: {
          kind: named,
          payload: { codeID, deviceName, tokenDigest, actionDigest, inputDigest },
        },
      };
    })
    .with('devices.token-replaced', (named) => {
      const tokenDigest = payload['tokenDigest'];

      return isText(tokenDigest)
        ? { kind: 'valid', input: { kind: named, payload: { tokenDigest } } }
        : invalid(kind, 'tokenDigest');
    })
    .with('devices.used', (named) => ({ kind: 'valid', input: { kind: named, payload: {} } }))
    .with('devices.revoked', (named) => {
      const revokedBy = payload['revokedBy'];
      const actionDigest = payload['actionDigest'];

      if (!isText(revokedBy)) {
        return invalid(kind, 'revokedBy');
      }

      if (actionDigest !== null && !isText(actionDigest)) {
        return invalid(kind, 'actionDigest');
      }

      return { kind: 'valid', input: { kind: named, payload: { revokedBy, actionDigest } } };
    })
    .otherwise(() => ({ kind: 'invalid', issue: `${kind} is not a devices event kind` }));
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function invalid(kind: string, field: string): Parsed<DeviceEvent> {
  return { kind: 'invalid', issue: `${kind} needs a valid ${field}` };
}
