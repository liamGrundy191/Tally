import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { resolveFlagSchema } from '@tally/shared';
import { Access, CurrentUser } from '../auth/access.ts';
import type { SessionUser } from '../auth/http.ts';
import { idOr404, validate } from '../validate.ts';
import { Organiser } from './organiser.ts';

@Controller('flags')
@Access('reviewer')
export class FlagsController {
  constructor(private readonly organiser: Organiser) {}

  /** Same place / different place, or replace / keep both / ignore (5.2, 5.3). */
  @Post(':id/resolve')
  @HttpCode(204)
  async resolve(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() body: unknown) {
    idOr404(id, 'There is no such question.');
    const { decision, keepGroupId } = validate(resolveFlagSchema, body);
    await this.organiser.resolve(user.id, id, decision, keepGroupId);
  }
}
