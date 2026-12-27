import type { Request } from 'express';
import { describe, expect, it } from 'vitest';

import { isGitPush } from './git-push.js';

const request = (method: string, path: string, fields: Partial<Request> = {}) =>
  ({ method, path, query: {}, body: undefined, ...fields }) as Request;

describe('isGitPush', () => {
  it('reads fetches, downloads and lock listings as reads', () => {
    for (const read of [
      request('GET', '/o/r.git/info/refs', {
        query: { service: 'git-upload-pack' },
      }),
      request('POST', '/o/r.git/git-upload-pack'),
      request('POST', '/o/r.git/info/lfs/objects/batch', {
        body: { operation: 'download' },
      }),
      request('GET', '/o/r.git/info/lfs/objects/abc'),
      request('HEAD', '/o/r.git/info/lfs/objects/abc'),
      request('GET', '/o/r.git/info/lfs/locks'),
    ])
      expect([read.method, read.path, isGitPush(read)]).toEqual([
        read.method,
        read.path,
        false,
      ]);
  });

  it('reads pushes, uploads and lock changes as writes', () => {
    for (const write of [
      request('GET', '/o/r.git/info/refs', {
        query: { service: 'git-receive-pack' },
      }),
      request('POST', '/o/r.git/git-receive-pack'),
      request('POST', '/o/r.git/info/lfs/objects/batch', {
        body: { operation: 'upload' },
      }),
      request('PUT', '/o/r.git/info/lfs/objects/abc'),
      request('POST', '/o/r.git/info/lfs/locks'),
      request('POST', '/o/r.git/info/lfs/locks/verify'),
      request('POST', '/o/r.git/info/lfs/locks/1/unlock'),
    ])
      expect([write.method, write.path, isGitPush(write)]).toEqual([
        write.method,
        write.path,
        true,
      ]);
  });

  it('reads a spelling the router accepts but this does not know as a write', () => {
    for (const write of [
      request('POST', '/o/r.git/GIT-RECEIVE-PACK'),
      request('POST', '/o/r.git/git-receive-pack/'),
      request('POST', '/o/r.git/INFO/LFS/locks'),
      // A batch body nothing parsed: it may ask for an upload.
      request('POST', '/o/r.git/info/lfs/objects/batch'),
      // Only the batch route names its operation in the body.
      request('POST', '/o/r.git/git-receive-pack', {
        body: { operation: 'download' },
      }),
    ])
      expect([write.path, isGitPush(write)]).toEqual([write.path, true]);
  });
});
