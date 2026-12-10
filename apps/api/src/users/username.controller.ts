import { RateLimit } from '../common/rate-limit';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  GoneException,
  HttpCode,
  NotFoundException,
  Param,
  Post,
  UnprocessableEntityException,
  UseGuards,
} from '@nestjs/common';
import { ApiBody, ApiBearerAuth, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  ARC_TESTNET_CHAIN_ID,
  usernameChallengeSchema,
  usernameClaimSchema,
  usernameSchema,
  type UsernameChallengeInput,
  type UsernameClaimInput,
} from '@sidequest/shared';
import { randomBytes } from 'node:crypto';
import { HttpException, HttpStatus } from '@nestjs/common';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { arcClient } from '../chain/arc';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, writeOutbox, type Queryable } from '../db/db.service';
import { MeResponse, UsersService } from './users.service';

const CHALLENGE_TTL_MS = 10 * 60_000;
const MAX_CHALLENGES_PER_HOUR = 10;

class UsernameAvailability {
  @ApiProperty() username!: string;
  @ApiProperty() available!: boolean;
  @ApiPropertyOptional({ enum: ['taken', 'reserved', 'invalid'] }) reason?: 'taken' | 'reserved' | 'invalid';
}

class UsernameChallengeBody {
  @ApiProperty({ example: 'kipryan100' }) username!: string;
  @ApiPropertyOptional({ description: 'Your wallet, when the sign-in token does not list it. Proven by the signature.' }) address?: string;
}

class UsernameChallenge {
  @ApiProperty() challengeId!: string;
  @ApiProperty({ description: 'Sign exactly this text with the wallet on your account' }) message!: string;
  @ApiProperty() address!: string;
  @ApiProperty() expiresAt!: string;
}

class UsernameClaimBody {
  @ApiProperty() challengeId!: string;
  @ApiProperty({ example: '0x…' }) signature!: string;
}

/**
 * Usernames are claimed once and never change. The claim is proven by the player's wallet signing a
 * message the server issues: the message names the username, the wallet, a nonce and an expiry.
 */
@ApiTags('usernames')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1')
export class UsernameController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  @RateLimit({ limit: 90, windowSec: 60 })
  @Get('usernames/:username')
  @ApiOkResponse({ type: UsernameAvailability })
  async availability(@Param('username') raw: string): Promise<UsernameAvailability> {
    const parsed = usernameSchema.safeParse(raw);
    if (!parsed.success) return { username: raw, available: false, reason: 'invalid' };
    const reason = await this.unavailableReason(parsed.data);
    return { username: parsed.data, available: !reason, ...(reason ? { reason } : {}) };
  }

  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('me/username/challenge')
  @ApiBody({ type: UsernameChallengeBody })
  @ApiOkResponse({ type: UsernameChallenge })
  @HttpCode(200)
  async challenge(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(usernameChallengeSchema)) body: UsernameChallengeBody & UsernameChallengeInput,
  ): Promise<UsernameChallenge> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      if (me.username) throw new ConflictException(`You already claimed @${me.username}. Usernames never change.`);
      // The token's wallet wins. Tokens that do not list wallets (minified) send the address instead;
      // the signature in step 2 proves the player controls it before it is linked to the account.
      const wallet = me.walletAddress ?? body.address?.toLowerCase();
      if (!wallet) throw new UnprocessableEntityException('Your account has no wallet yet. Finish wallet setup first.');
      if (!me.walletAddress) {
        const { rowCount } = await c.query('SELECT 1 FROM users WHERE wallet_address = $1 AND id <> $2', [wallet, me.id]);
        if (rowCount) throw new ConflictException('That wallet belongs to another SideQuest account.');
      }
      const reason = await this.unavailableReason(body.username);
      if (reason) throw new ConflictException(reason === 'reserved' ? 'That username is reserved.' : 'That username is taken.');

      const { rows: recent } = await c.query<{ n: string }>(
        `SELECT count(*) AS n FROM wallet_challenges
          WHERE user_id = $1 AND purpose = 'username_claim' AND created_at > now() - interval '1 hour'`,
        [me.id],
      );
      if (Number(recent[0].n) >= MAX_CHALLENGES_PER_HOUR) {
        throw new HttpException('Too many attempts. Try again in an hour.', HttpStatus.TOO_MANY_REQUESTS);
      }

      const nonce = randomBytes(16).toString('hex');
      const issuedAt = new Date();
      const expiresAt = new Date(issuedAt.getTime() + CHALLENGE_TTL_MS);
      const message = [
        `SideQuest: claim the username @${body.username}`,
        '',
        'Usernames are permanent. Signing this does not move any funds.',
        '',
        `Wallet: ${wallet}`,
        `Chain ID: ${ARC_TESTNET_CHAIN_ID}`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt.toISOString()}`,
        `Expires At: ${expiresAt.toISOString()}`,
      ].join('\n');
      const { rows } = await c.query<{ id: string }>(
        `INSERT INTO wallet_challenges (user_id, purpose, address, message, nonce, subject, expires_at)
         VALUES ($1, 'username_claim', $2, $3, $4, $5, $6) RETURNING id`,
        [me.id, wallet, message, nonce, body.username, expiresAt],
      );
      return { challengeId: rows[0].id, message, address: wallet, expiresAt: expiresAt.toISOString() };
    });
  }

  @RateLimit({ limit: 10, windowSec: 60 })
  @Post('me/username')
  @ApiBody({ type: UsernameClaimBody })
  @ApiOkResponse({ type: MeResponse })
  @HttpCode(200)
  async claim(
    @Auth() auth: DynamicClaims,
    @Body(new ZodPipe(usernameClaimSchema)) body: UsernameClaimBody & UsernameClaimInput,
  ): Promise<MeResponse> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query<{ address: string; message: string; subject: string; expires_at: Date; used_at: Date | null }>(
      `SELECT address, message, subject, expires_at, used_at FROM wallet_challenges
        WHERE id = $1 AND user_id = $2 AND purpose = 'username_claim'`,
      [body.challengeId, me.id],
    );
    const ch = rows[0];
    if (!ch) throw new NotFoundException('Unknown claim. Start again.');
    if (ch.used_at) throw new GoneException('This claim was already used. Start again.');
    if (ch.expires_at.getTime() < Date.now()) throw new GoneException('This claim expired. Start again.');
    if (me.walletAddress && me.walletAddress !== ch.address) throw new ConflictException('Your wallet changed since this claim started. Start again.');

    // EOAs verify offline; smart-contract wallets (ERC-1271 / ERC-6492) are checked on Arc.
    let valid = false;
    try {
      valid = await arcClient.verifyMessage({
        address: ch.address as `0x${string}`,
        message: ch.message,
        signature: body.signature as `0x${string}`,
      });
    } catch {
      valid = false;
    }
    if (!valid) throw new BadRequestException('The signature does not match your wallet.');

    return this.db.tx(async (c) => {
      // Spend the challenge first: a replayed request finds it used and stops here.
      const spent = await c.query(
        `UPDATE wallet_challenges SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING id`,
        [body.challengeId],
      );
      if (!spent.rowCount) throw new GoneException('This claim was already used. Start again.');
      if (await this.isReserved(ch.subject, c)) throw new ConflictException('That username is reserved.');
      try {
        // The signature proved control of ch.address, so an account without a wallet links it now.
        const updated = await c.query(
          `UPDATE users SET username = $2, username_claimed_at = now(), wallet_address = COALESCE(wallet_address, $3)
            WHERE id = $1 AND username IS NULL AND (wallet_address IS NULL OR wallet_address = $3) RETURNING id`,
          [me.id, ch.subject, ch.address],
        );
        if (!updated.rowCount) throw new ConflictException('You already have a username. Usernames never change.');
      } catch (err) {
        if ((err as { code?: string; constraint?: string }).code === '23505') {
          throw new ConflictException(
            (err as { constraint?: string }).constraint === 'users_wallet_address_key' ? 'That wallet belongs to another SideQuest account.' : 'Someone claimed that username first.',
          );
        }
        throw err;
      }
      await writeOutbox(c, { aggregateType: 'user', aggregateId: me.id, type: 'user.username_claimed', payload: { username: ch.subject } });
      return this.users.me(me.id, c);
    });
  }

  private async isReserved(username: string, q: Queryable = this.db) {
    const { rowCount } = await q.query('SELECT 1 FROM reserved_usernames WHERE username = $1', [username]);
    return !!rowCount;
  }

  private async unavailableReason(username: string): Promise<'taken' | 'reserved' | undefined> {
    if (await this.isReserved(username)) return 'reserved';
    const { rowCount } = await this.db.query('SELECT 1 FROM users WHERE username = $1', [username]);
    return rowCount ? 'taken' : undefined;
  }
}
