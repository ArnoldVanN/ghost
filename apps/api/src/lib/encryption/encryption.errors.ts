import { HttpStatus } from '@nestjs/common';

import { DomainError } from '../../domain/errors.js';

export class MasterKeyNotConfiguredError extends DomainError {
  status: number = HttpStatus.SERVICE_UNAVAILABLE;

  constructor() {
    super(
      'Secrets are not set up on this instance. An administrator needs to set SECRETS_MASTER_KEY to 32 random bytes, encoded as base64.',
    );
  }
}

export class UnknownMasterKeyError extends DomainError {
  status: number = HttpStatus.SERVICE_UNAVAILABLE;

  constructor() {
    super(
      'These secrets are encrypted with a master key that is not configured. An administrator needs to set SECRETS_MASTER_KEY_PREVIOUS to that key.',
    );
  }
}

export class NoMasterKeyToReplaceError extends DomainError {
  status: number = HttpStatus.SERVICE_UNAVAILABLE;

  constructor() {
    super(
      'SECRETS_MASTER_KEY_PREVIOUS has to be the master key that SECRETS_MASTER_KEY replaces, but it is missing, not 32 bytes of base64, or the same key. Do not delete either key. After changing them, restart the API and run this again.',
    );
  }
}

export class DataKeyNotFoundError extends DomainError {
  status: number = HttpStatus.INTERNAL_SERVER_ERROR;

  constructor() {
    super('This repository or organization has no data key to decrypt with');
  }
}
