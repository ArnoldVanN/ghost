/** A repository or an organization, each of which encrypts its secrets with a data key of its own. */
export type DataKeyOwner =
  | { repositoryId: string }
  | { organizationId: string };

/** Names the owner by its id, which a rename or a transfer leaves unchanged. */
export function ownerContext(owner: DataKeyOwner) {
  return 'repositoryId' in owner
    ? `repository:${owner.repositoryId}`
    : `organization:${owner.organizationId}`;
}
