import { type Database, schema } from '@ghost/db';
import { and, eq, inArray, isNotNull, or } from 'drizzle-orm';

import {
  basePermissionOf,
  holdsOrganizationRole,
  type Repository,
} from './repository-access.js';

/** Whether the `user` row in scope holds a role on the repository, the grants `RepositoryAccessService.explicitRoles` reads told as a condition, for searching among everyone. Apps' bots are left out. */
export function holdsRoleOn(
  db: Pick<Database, 'select'>,
  repository: Pick<Repository, 'id' | 'ownerId' | 'organizationId'>,
) {
  const { id, ownerId, organizationId } = repository;
  return or(
    organizationId ? undefined : eq(schema.user.id, ownerId),
    inArray(
      schema.user.id,
      db
        .select({ id: schema.repositoryCollaborator.userId })
        .from(schema.repositoryCollaborator)
        .where(
          and(
            eq(schema.repositoryCollaborator.repositoryId, id),
            isNotNull(schema.repositoryCollaborator.acceptedAt),
          ),
        ),
    ),
    inArray(
      schema.user.id,
      db
        .select({ id: schema.teamMember.userId })
        .from(schema.teamMember)
        .innerJoin(
          schema.repositoryTeam,
          eq(schema.repositoryTeam.teamId, schema.teamMember.teamId),
        )
        .where(eq(schema.repositoryTeam.repositoryId, id)),
    ),
    organizationId
      ? inArray(
          schema.user.id,
          db
            .select({ id: schema.member.userId })
            .from(schema.member)
            .where(
              and(
                eq(schema.member.organizationId, organizationId),
                or(
                  holdsOrganizationRole(schema.member.role, ['owner', 'admin']),
                  and(
                    holdsOrganizationRole(schema.member.role, ['member']),
                    isNotNull(basePermissionOf(schema.member.organizationId)),
                  ),
                ),
              ),
            ),
        )
      : undefined,
  );
}
