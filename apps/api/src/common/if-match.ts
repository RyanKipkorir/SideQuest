import { PreconditionFailedException } from '@nestjs/common';

/** Reads the version from an If-Match header ("3" or "\"3\""). Writes without one are refused. */
export function parseIfMatch(header: string | undefined): number {
  const v = Number(header?.replace(/"/g, ''));
  if (!Number.isInteger(v) || v < 1) throw new PreconditionFailedException('If-Match header with the current version is required');
  return v;
}

export function isUniqueViolation(err: unknown): boolean {
  return (err as { code?: string }).code === '23505';
}
