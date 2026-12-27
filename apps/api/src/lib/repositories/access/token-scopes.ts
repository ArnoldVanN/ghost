import { hasScope } from '../../github/scopes.js';
import { RepositoryNotFoundError } from '../repositories.errors.js';
import type { Repository } from './repository-access.js';
import { RepositoryForbiddenError } from './repository-access.errors.js';

/** Holds a git session to the scopes behind it: private repositories need `repo`, and a push needs `repo` or, to a public repository, `public_repo`. Unreadable reads as missing, as on GitHub. */
export function assertScopesReach(
  scopes: readonly string[],
  { visibility }: Pick<Repository, 'visibility'>,
  operation: 'read' | 'write',
) {
  const isPrivate = visibility === 'private';
  if (isPrivate && !hasScope(scopes, 'repo'))
    throw new RepositoryNotFoundError();
  if (
    operation === 'write' &&
    !hasScope(scopes, isPrivate ? 'repo' : 'public_repo')
  )
    throw new RepositoryForbiddenError();
}
