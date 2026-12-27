import { Injectable, Logger, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { PassThrough } from 'node:stream';
import { createGunzip, createInflate } from 'node:zlib';

import { isGitPush } from '../../lib/git/git-push.js';
import { spoolToFile } from '../../lib/git/protocol/spool.js';
import { GitAuthenticatedBufferedRequest } from '../types.js';

/** What a fetch asks for, or anything compressed, may come to: some two million wants. Git compresses only fetch requests, and a push's packfile, already compressed, is as large as what was sent. */
const MAX_BODY_BYTES = 100 * 1024 * 1024;

/** Spools the request to a temp file before anything awaits: an unattended stream drops whatever arrives meanwhile, and git sends its command section in its own socket write. Never buffered, since a push can be gigabytes. */
@Injectable()
export class GitRawBodyMiddleware implements NestMiddleware {
  private readonly logger = new Logger(GitRawBodyMiddleware.name);

  async use(
    req: GitAuthenticatedBufferedRequest,
    res: Response,
    next: NextFunction,
  ) {
    try {
      const decode = decoderOf(req);
      const spooled = await spoolToFile(bodyOf(req), {
        decode,
        maxBytes: decode || !isGitPush(req) ? MAX_BODY_BYTES : undefined,
      });
      const discard = () =>
        spooled
          .discard()
          .catch((error: unknown) =>
            this.logger.warn(`Failed to remove the spooled body: ${error}`),
          );
      // The client may have gone while the last of the body was written, and `close` does not come twice.
      if (res.closed) return void discard();
      res.on('close', discard);

      req.gitBody = spooled.body;
      this.logger.debug(
        `${req.method} ${req.originalUrl} spooled=${spooled.body.size}B content-length=${req.headers['content-length'] ?? '-'} content-encoding=${req.headers['content-encoding'] ?? '-'} transfer-encoding=${req.headers['transfer-encoding'] ?? '-'}`,
      );

      next();
    } catch (error) {
      // What is left of a refused body is not worth reading to keep the connection.
      if (!res.headersSent) res.set('Connection', 'close');
      next(error);
    }
  }
}

/** The request's bytes in a stream that can fail on its own: destroying the request itself would take the socket, and the reply saying why, with it. */
function bodyOf(req: Request) {
  const body = new PassThrough();
  req.once('close', () => {
    if (!req.complete) body.destroy(new Error('The client went away'));
  });
  req.once('error', (error) => body.destroy(error));
  return req.pipe(body);
}

function decoderOf(req: Request) {
  switch (req.headers['content-encoding']?.toLowerCase()) {
    case 'gzip':
      return createGunzip();
    case 'deflate':
      return createInflate();
    default:
      return undefined;
  }
}
