import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { aesKey, seal, unseal } from '../../lib/encryption/aes-gcm.js';
import {
  type DataKeyOwner,
  ownerContext,
} from '../../lib/encryption/data-key-owner.js';
import {
  MasterKeyNotConfiguredError,
  UnknownMasterKeyError,
} from '../../lib/encryption/encryption.errors.js';

type MasterKey = { id: string; key: Buffer };

/** Wraps data keys with the instance's master key, and unwraps those that the previous master key wrapped until a rotation has rewrapped them (docs/0049). */
@Injectable()
export class MasterKeysService {
  private readonly configured: MasterKey | undefined;
  private readonly previous: MasterKey | undefined;

  constructor(config: ConfigService) {
    this.configured = masterKey(config.get<string>('SECRETS_MASTER_KEY'));
    this.previous = masterKey(
      config.get<string>('SECRETS_MASTER_KEY_PREVIOUS'),
    );
  }

  get current() {
    if (!this.configured) throw new MasterKeyNotConfiguredError();
    return this.configured;
  }

  get isReplacing() {
    return !!this.previous && this.previous.id !== this.current.id;
  }

  wrap(owner: DataKeyOwner, dataKey: Buffer) {
    const { id, key } = this.current;
    return {
      wrappedKey: seal(key, dataKey, ownerContext(owner)),
      masterKeyId: id,
    };
  }

  unwrap(
    owner: DataKeyOwner,
    { wrappedKey, masterKeyId }: { wrappedKey: string; masterKeyId: string },
  ) {
    const wrappedWith = [this.configured, this.previous].find(
      (candidate) => candidate?.id === masterKeyId,
    );
    if (!wrappedWith) throw new UnknownMasterKeyError();
    return unseal(wrappedWith.key, wrappedKey, ownerContext(owner));
  }
}

/** The id is derived from the key, so a key keeps its id when it becomes SECRETS_MASTER_KEY_PREVIOUS. */
function masterKey(value: string | undefined): MasterKey | undefined {
  const key = aesKey(value);
  return (
    key && {
      id: createHash('sha256').update(key).digest('hex').slice(0, 16),
      key,
    }
  );
}
