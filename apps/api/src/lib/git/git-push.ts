import type { Request } from 'express';

/** Whether a git or LFS request writes. Only a known read is one: the router also matches other casings and a trailing slash, so whatever this does not recognise needs write access. Git asks for the receive-pack advertisement before it pushes, so a read-only actor is turned away at `info/refs` rather than a round trip later. LFS names its operation in the batch body, which is parsed before this runs. */
export function isGitPush(req: Request) {
  if (req.method === 'GET' || req.method === 'HEAD')
    return req.query.service === 'git-receive-pack';
  if (req.path.endsWith('/info/lfs/objects/batch'))
    return (
      (req.body as { operation?: unknown } | undefined)?.operation !==
      'download'
    );
  return !req.path.endsWith('/git-upload-pack');
}

/** The `contents` level a git route needs: what `isGitPush` says, not what the HTTP method says. */
export const gitContentsLevel = (req: Request) =>
  isGitPush(req) ? 'write' : 'read';
