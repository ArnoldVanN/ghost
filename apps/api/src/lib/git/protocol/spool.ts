import { createWriteStream, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { type Duplex, type Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { fileBody, type GitRequestBody } from './git-request-body.js';
import { GitRequestTooLargeError } from './protocol.errors.js';

export interface SpooledBody {
  body: GitRequestBody;
  /** Removes the temp directory. Safe to call twice. */
  discard(): Promise<void>;
}

/** Writes a request to a temp file so it can be read twice - once to parse the ref commands, once to feed git - without ever holding a packfile in memory. `decode` runs inside the same pipeline, so a client that goes away ends it with the rest and leaves no file behind. Past `maxBytes` of decoded body it gives up. */
export async function spoolToFile(
  input: Readable,
  { decode, maxBytes }: { decode?: Duplex; maxBytes?: number } = {},
): Promise<SpooledBody> {
  // Synchronous on purpose: the caller has already started the stream, and an await here loses whatever arrives - or errors - before the pipeline is attached.
  const directory = mkdtempSync(path.join(tmpdir(), 'ghost-git-'));

  try {
    const file = path.join(directory, 'body');
    const written = createWriteStream(file);
    await pipeline([
      input,
      ...(decode ? [decode] : []),
      ...(maxBytes === undefined ? [] : [atMost(maxBytes)]),
      written,
    ]);

    return {
      body: fileBody(file, written.bytesWritten),
      discard: () => rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await rm(directory, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
}

function atMost(maxBytes: number) {
  let bytes = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length;
      if (bytes > maxBytes) done(new GitRequestTooLargeError(maxBytes));
      else done(null, chunk);
    },
  });
}
