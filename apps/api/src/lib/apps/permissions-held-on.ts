import { schema } from '@ghost/db';
import type { AppPermissions } from '@ghost/permissions';
import { and, eq, isNull } from 'drizzle-orm';

import type { Executor } from '../db/executor.js';
import { installationCovers } from '../repositories/access/repository-access.js';
import { commonPermissions } from './permissions.js';
import type { UserToServerCaller } from './user-token-context.js';

/** What a `ghu_` token may do on the repository: the permissions accepted by the live installation of its app that covers it, narrowed as the token was. Null when none covers it, or the token was narrowed away from it. The user's own role limits it further. */
export async function permissionsHeldOn(
  db: Executor,
  caller: UserToServerCaller,
  repositoryId: string,
): Promise<AppPermissions | null> {
  if (caller.repositoryIds && !caller.repositoryIds.includes(repositoryId))
    return null;
  const [accepted] = await db
    .select({ permissions: schema.appInstallation.permissions })
    .from(schema.repository)
    .innerJoin(schema.appInstallation, installationCovers(schema.repository))
    .where(
      and(
        eq(schema.repository.id, repositoryId),
        eq(schema.appInstallation.appId, caller.appId),
        isNull(schema.appInstallation.suspendedAt),
        caller.installationId === null
          ? undefined
          : eq(schema.appInstallation.id, caller.installationId),
      ),
    );
  if (!accepted) return null;
  return caller.permissions
    ? commonPermissions(accepted.permissions, caller.permissions)
    : accepted.permissions;
}
