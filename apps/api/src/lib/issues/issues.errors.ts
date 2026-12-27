import { HttpStatus } from '@nestjs/common';
import { DomainError } from '../../domain/errors.js';

export class IssueNotFoundError extends DomainError {
  status: number = HttpStatus.NOT_FOUND;

  constructor() {
    super('Issue not found');
  }
}

export class AssigneeNotEligibleError extends DomainError {
  status: number = HttpStatus.UNPROCESSABLE_ENTITY;

  constructor(username: string) {
    super(
      `${username} cannot be assigned: they have no role on this repository`,
    );
  }
}

export class PinLimitReachedError extends DomainError {
  status: number = HttpStatus.UNPROCESSABLE_ENTITY;

  constructor(limit: number, isPullRequest: boolean) {
    const what = isPullRequest ? 'pull requests' : 'issues';
    super(`A repository can pin up to ${limit} ${what}; unpin one first`);
  }
}

export class IssueEventNotFoundError extends DomainError {
  status: number = HttpStatus.NOT_FOUND;

  constructor() {
    super('Not Found');
  }
}

export class IssueNotOpenError extends DomainError {
  status: number = HttpStatus.CONFLICT;

  constructor(state: string) {
    super(`This issue is ${state}`);
  }
}

export class IssueCommentNotFoundError extends DomainError {
  status: number = HttpStatus.NOT_FOUND;

  constructor() {
    super('Comment not found');
  }
}

export class NotCommentAuthorError extends DomainError {
  status: number = HttpStatus.FORBIDDEN;

  constructor() {
    super(
      'Only its author can edit a comment; others with write access can only tick its tasks',
    );
  }
}

export class LabelNotFoundError extends DomainError {
  status: number = HttpStatus.NOT_FOUND;

  constructor(name: string) {
    super(`Label not found: ${name}`);
  }
}

export class LabelAlreadyExistsError extends DomainError {
  status: number = HttpStatus.CONFLICT;

  constructor(name: string) {
    super(`A label already exists with the name: ${name}`);
  }
}

export class InvalidLabelNameError extends DomainError {
  status: number = HttpStatus.BAD_REQUEST;

  constructor(name: string) {
    super(
      `Label names cannot start or end with whitespace, or be "." or "..": ${JSON.stringify(name)}`,
    );
  }
}

export class PullRequestReopenError extends DomainError {
  status: number = HttpStatus.CONFLICT;

  constructor() {
    super('A closed pull request cannot be reopened');
  }
}

export class CannotDeletePullRequestError extends DomainError {
  status = HttpStatus.NOT_FOUND;
  constructor() {
    super('A pull request cannot be deleted');
  }
}
