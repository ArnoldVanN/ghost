import { schema } from '@ghost/db';
import { and, eq } from 'drizzle-orm';

import type { Transaction } from '../db/executor.js';
import { keyOauthClientId } from '../github/oauth-apps.js';
import { AuthorizedOauthAppNotFoundError } from './oauth-apps.errors.js';

/** Keeps the app's access to the account until the transaction ends, refusing when it is gone. Revoking deletes the token first and what the app added after, so it waits for this and then finds what was added. */
export async function holdAppGrant(
  tx: Transaction,
  clientId: string,
  userId: string,
) {
  const held = await tx
    .select({ id: schema.apikey.id })
    .from(schema.apikey)
    .where(
      and(
        eq(schema.apikey.referenceId, userId),
        eq(keyOauthClientId, clientId),
      ),
    )
    .for('key share');
  if (held.length === 0) throw new AuthorizedOauthAppNotFoundError();
}
