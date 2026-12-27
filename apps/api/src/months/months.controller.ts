import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Param,
  Post,
  Query,
  StreamableFile,
} from '@nestjs/common';
import { Readable } from 'node:stream';
import { closeMonthSchema } from '@tally/shared';
import { Access, CurrentUser } from '../auth/access.ts';
import type { SessionUser } from '../auth/http.ts';
import { idOr404 } from '../validate.ts';
import { ExcelExporter } from './excel.ts';
import { WorkplacePdfExporter } from './pdfs.ts';
import { MonthsService } from './months.service.ts';
import { Purger } from './purge.ts';

const monthId = (id: string) => idOr404(id, 'There is no such month.');

@Controller('months')
@Access('reviewer')
export class MonthsController {
  constructor(
    private readonly months: MonthsService,
    private readonly excel: ExcelExporter,
    private readonly pdfs: WorkplacePdfExporter,
    private readonly purger: Purger,
  ) {}

  @Get()
  list() {
    return this.months.list();
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.months.get(monthId(id));
  }

  /** The month's Excel file (6.2), made from the ready tickets as they are now. */
  @Get(':id/excel')
  @Header('Cache-Control', 'private, no-store')
  async download(@CurrentUser() user: SessionUser, @Param('id') id: string) {
    // Counted from before the file is read: a save meanwhile is not in it (D66).
    const madeAt = await this.months.downloadStarts(monthId(id));
    const { file, filename } = await this.excel.export(monthId(id));
    await this.months.recordDownload(user.id, id, 'excel', madeAt);
    return new StreamableFile(file, {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      disposition: `attachment; filename="${filename}"`,
    });
  }

  /** The workplace PDFs (6.3): all of them in one ZIP, or one workplace's with ?workplace=. */
  @Get(':id/pdfs')
  @Header('Cache-Control', 'private, no-store')
  async workplacePdfs(
    @CurrentUser() user: SessionUser,
    @Param('id') id: string,
    @Query('workplace') workplace?: string,
  ) {
    if (workplace !== undefined) {
      idOr404(workplace, 'This workplace has no ready tickets in this month.');
      const file = await this.pdfs.one(monthId(id), workplace);
      // A Hebrew name needs filename* (RFC 5987); the plain one is for browsers without it.
      const encoded = encodeURIComponent(file.filename).replace(
        /['()*]/g,
        (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
      );
      return new StreamableFile(file.pdf, {
        type: 'application/pdf',
        disposition: `attachment; filename="workplace.pdf"; filename*=UTF-8''${encoded}`,
      });
    }
    const madeAt = await this.months.downloadStarts(monthId(id));
    const file = await this.pdfs.all(monthId(id));
    // Only all the PDFs count towards closing (6.1), not one workplace's.
    await this.months.recordDownload(user.id, id, 'pdfs', madeAt);
    return new StreamableFile(Readable.from(file.zip), {
      type: 'application/zip',
      disposition: `attachment; filename="${file.filename}"`,
    });
  }

  /** Close month (6.1): the month's name typed, both files downloaded, every ticket settled. */
  @Post(':id/close')
  @HttpCode(202)
  async close(@CurrentUser() user: SessionUser, @Param('id') id: string, @Body() body: unknown) {
    // The month is looked up first, so an unknown one is a 404 whatever was sent; a missing or
    // wrong name is then refused as not the month's name.
    const name = closeMonthSchema.safeParse(body).data?.name ?? '';
    await this.purger.close(user.id, monthId(id), name);
  }
}
