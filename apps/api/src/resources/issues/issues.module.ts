import { Module } from '@nestjs/common';

import { PullRefsModule } from '../../pull-refs/pull-refs.module.js';
import { RepositoryAccessService } from '../../services/git/repository-access/repository-access.service.js';
import { UsersService } from '../../services/users/users.service.js';
import { ThreadTemplatesModule } from '../thread-templates/thread-templates.module.js';
import { IssuePinsService } from './issue-pins.service.js';
import { IssuesController } from './issues.controller.js';
import { IssuesService } from './issues.service.js';
import { LabelsController } from './labels.controller.js';
import { SuggestionsController } from './suggestions.controller.js';
import { SuggestionsService } from './suggestions.service.js';

@Module({
  imports: [PullRefsModule, ThreadTemplatesModule],
  controllers: [IssuesController, LabelsController, SuggestionsController],
  providers: [
    IssuesService,
    IssuePinsService,
    SuggestionsService,
    UsersService,
    RepositoryAccessService,
  ],
  exports: [IssuesService, IssuePinsService, PullRefsModule],
})
export class IssuesModule {}
