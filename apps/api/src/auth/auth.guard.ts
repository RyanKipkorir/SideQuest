import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, createParamDecorator } from '@nestjs/common';
import type { Request } from 'express';
import { verifyDynamicToken, type DynamicClaims } from './dynamic-jwt';

export type AuthedRequest = Request & { auth: DynamicClaims };

@Injectable()
export class DynamicAuthGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const header = req.headers.authorization ?? '';
    if (!header.startsWith('Bearer ')) throw new UnauthorizedException('Missing bearer token');
    try {
      req.auth = await verifyDynamicToken(header.slice(7));
      return true;
    } catch (err) {
      // Never log the token itself.
      throw new UnauthorizedException(`Invalid token: ${(err as Error).message}`);
    }
  }
}

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().auth);
