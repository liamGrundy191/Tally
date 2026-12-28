import { BadRequestException, NotFoundException } from '@nestjs/common';
import { z } from 'zod';

/** Checks a request body against its shared schema; the first problem is shown to the user. */
export function validate<T extends z.ZodType>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body);
  if (!result.success) throw new BadRequestException(result.error.issues[0]!.message);
  return result.data;
}

/** An id from the address; one that cannot be an id is simply not there. */
export function idOr404(id: string, message: string): string {
  if (!z.uuid().safeParse(id).success) throw new NotFoundException(message);
  return id;
}
