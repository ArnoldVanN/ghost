import { schema } from '@ghost/db';
import { and, eq, inArray } from 'drizzle-orm';

import type { Executor } from '../db/executor.js';

/** Deletes the SSH authentication and signing keys these OAuth apps added, for `userId` alone when given, and says how many. The keys name their app without a foreign key, so nothing cascades to them. */
export async function deleteAppSshKeys(
  db: Executor,
  clientIds: string[],
  userId?: string,
) {
  let deleted = 0;
  for (const table of [schema.userSshKey, schema.userSshSigningKey]) {
    const rows = await db
      .delete(table)
      .where(
        and(
          inArray(table.oauthClientId, clientIds),
          userId === undefined ? undefined : eq(table.userId, userId),
        ),
      )
      .returning({ id: table.id });
    deleted += rows.length;
  }
  return deleted;
}
