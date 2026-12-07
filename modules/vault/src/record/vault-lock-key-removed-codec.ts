import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';

// The vault lost its lock key pair with its last lock copy: the public key and the recovery copy
// are gone, and the salt stays
export const vaultLockKeyRemovedCodec = defineRecordCodec('vault.lock_key_removed', z.object({}));
