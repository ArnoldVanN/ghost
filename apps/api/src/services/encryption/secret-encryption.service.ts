import { randomBytes } from 'node:crypto';

import { type Database, schema } from '@ghost/db';
import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';

import { DATABASE } from '../../database/database.module.js';
import { seal, unseal } from '../../lib/encryption/aes-gcm.js';
import {
  type DataKeyOwner,
  ownerContext,
} from '../../lib/encryption/data-key-owner.js';
import { DataKeyNotFoundError } from '../../lib/encryption/encryption.errors.js';
import { MasterKeysService } from './master-keys.service.js';

const wrappedKeyColumns = {
  wrappedKey: schema.dataKey.wrappedKey,
  masterKeyId: schema.dataKey.masterKeyId,
};

/** Encrypts the secrets of a repository or an organization with its data key (docs/0049). A value decrypts only for the owner and name it was encrypted for. */
@Injectable()
export class SecretEncryptionService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly masterKeys: MasterKeysService,
  ) {}

  /** The owner's first secret also creates its data key. */
  async encrypt(owner: DataKeyOwner, name: string, value: string) {
    const [wrapped] = await this.db
      .insert(schema.dataKey)
      .values({ ...owner, ...this.masterKeys.wrap(owner, randomBytes(32)) })
      // Changes nothing: DO NOTHING would not return the row of an owner that already has a key.
      .onConflictDoUpdate({
        target:
          'repositoryId' in owner
            ? schema.dataKey.repositoryId
            : schema.dataKey.organizationId,
        set: { id: sql`${schema.dataKey.id}` },
      })
      .returning(wrappedKeyColumns);
    return seal(
      this.masterKeys.unwrap(owner, wrapped),
      value,
      `${ownerContext(owner)}:${name}`,
    );
  }

  async decrypt(owner: DataKeyOwner, name: string, sealed: string) {
    const [wrapped] = await this.db
      .select(wrappedKeyColumns)
      .from(schema.dataKey)
      .where(
        'repositoryId' in owner
          ? eq(schema.dataKey.repositoryId, owner.repositoryId)
          : eq(schema.dataKey.organizationId, owner.organizationId),
      );
    if (!wrapped) throw new DataKeyNotFoundError();
    return unseal(
      this.masterKeys.unwrap(owner, wrapped),
      sealed,
      `${ownerContext(owner)}:${name}`,
    ).toString('utf8');
  }
}
