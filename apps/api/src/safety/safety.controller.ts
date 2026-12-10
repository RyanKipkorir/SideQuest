import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put, UnprocessableEntityException, UseGuards } from '@nestjs/common';
import { RateLimit } from '../common/rate-limit';
import { ApiBearerAuth, ApiBody, ApiNoContentResponse, ApiOkResponse, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import {
  SOS_CHANNEL_ID,
  emergencyContactsSchema,
  pushTokenSchema,
  sosAlertSchema,
  type EmergencyContactsInput,
  type PushTokenInput,
  type SosAlertInput,
} from '@sidequest/shared';
import { Auth, DynamicAuthGuard } from '../auth/auth.guard';
import type { DynamicClaims } from '../auth/dynamic-jwt';
import { ZodPipe } from '../common/zod.pipe';
import { DbService, type Queryable } from '../db/db.service';
import { notify } from '../orders/notify';
import { UsersService } from '../users/users.service';
import { pushToUsers } from './push';

class EmergencyPerson {
  @ApiProperty() name!: string;
  @ApiProperty() phone!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) relation!: string | null;
}
class EmergencyFriend {
  @ApiProperty() id!: string;
  @ApiProperty() username!: string;
  @ApiPropertyOptional({ nullable: true, type: String }) displayName!: string | null;
}
class EmergencyContacts {
  @ApiPropertyOptional({ nullable: true, type: EmergencyPerson }) contact!: EmergencyPerson | null;
  @ApiPropertyOptional({ nullable: true, type: EmergencyFriend }) friend!: EmergencyFriend | null;
}
class EmergencyPersonInput {
  @ApiProperty() name!: string;
  @ApiProperty() phone!: string;
  @ApiPropertyOptional() relation?: string;
}
class EmergencyContactsBody {
  @ApiProperty({ nullable: true, type: EmergencyPersonInput, description: 'null to remove' }) contact!: EmergencyPersonInput | null;
  @ApiProperty({ nullable: true, type: String, description: 'An accepted friend, or null to remove' }) friendUserId!: string | null;
}
class PushTokenBody {
  @ApiProperty() token!: string;
  @ApiProperty({ enum: ['android', 'ios'] }) platform!: 'android' | 'ios';
}
class SosBody {
  @ApiPropertyOptional() lat?: number;
  @ApiPropertyOptional() lng?: number;
  @ApiPropertyOptional() accuracyM?: number;
}
class SosAlertView {
  @ApiProperty() id!: string;
  @ApiProperty({ description: 'Friends alerted in the app (in-app notification)' }) friendsAlerted!: number;
  @ApiProperty({ description: 'Devices Expo accepted a push for' }) pushesSent!: number;
  @ApiPropertyOptional({ nullable: true, type: EmergencyPerson, description: 'Reach this person by call/SMS from the phone' }) contact!: EmergencyPerson | null;
  @ApiProperty() createdAt!: string;
}

const ARE_FRIENDS = `SELECT 1 FROM friendships WHERE status = 'accepted' AND deleted_at IS NULL
  AND ((requester_id = $1 AND addressee_id = $2) OR (requester_id = $2 AND addressee_id = $1))`;

/** Emergency contacts, push tokens and SOS. Independent of wallets and payments. */
@ApiTags('safety')
@ApiBearerAuth()
@UseGuards(DynamicAuthGuard)
@Controller('v1')
export class SafetyController {
  constructor(
    private readonly db: DbService,
    private readonly users: UsersService,
  ) {}

  private async load(q: Queryable, userId: string): Promise<EmergencyContacts> {
    const { rows } = await q.query<{ kind: string; name: string; phone: string; relation: string | null; friend_user_id: string | null; username: string | null; display_name: string | null }>(
      `SELECT e.kind, e.name, e.phone, e.relation, e.friend_user_id, u.username, u.display_name
         FROM emergency_contacts e LEFT JOIN users u ON u.id = e.friend_user_id WHERE e.user_id = $1`,
      [userId],
    );
    const c = rows.find((r) => r.kind === 'contact');
    const f = rows.find((r) => r.kind === 'friend');
    return {
      contact: c ? { name: c.name, phone: c.phone, relation: c.relation } : null,
      friend: f && f.username ? { id: f.friend_user_id!, username: f.username, displayName: f.display_name } : null,
    };
  }

  @Get('me/emergency-contacts')
  @ApiOkResponse({ type: EmergencyContacts })
  async get(@Auth() auth: DynamicClaims): Promise<EmergencyContacts> {
    const me = await this.users.ensure(auth);
    return this.load(this.db, me.id);
  }

  /** Replaces both slots. The friend must be an accepted friend. */
  @Put('me/emergency-contacts')
  @ApiBody({ type: EmergencyContactsBody })
  @ApiOkResponse({ type: EmergencyContacts })
  async put(@Auth() auth: DynamicClaims, @Body(new ZodPipe(emergencyContactsSchema)) body: EmergencyContactsInput): Promise<EmergencyContacts> {
    return this.db.tx(async (c) => {
      const me = await this.users.ensure(auth, c);
      if (body.friendUserId && !(await c.query(ARE_FRIENDS, [me.id, body.friendUserId])).rows[0]) {
        throw new UnprocessableEntityException('Pick someone who is already your friend on SideQuest.');
      }
      await c.query(`DELETE FROM emergency_contacts WHERE user_id = $1`, [me.id]);
      if (body.contact) {
        await c.query(`INSERT INTO emergency_contacts (user_id, kind, name, phone, relation) VALUES ($1, 'contact', $2, $3, $4)`,
          [me.id, body.contact.name, body.contact.phone, body.contact.relation ?? null]);
      }
      if (body.friendUserId) {
        await c.query(`INSERT INTO emergency_contacts (user_id, kind, friend_user_id) VALUES ($1, 'friend', $2)`, [me.id, body.friendUserId]);
      }
      return this.load(c, me.id);
    });
  }

  @Post('me/push-token')
  @HttpCode(204)
  @ApiBody({ type: PushTokenBody })
  @ApiNoContentResponse()
  async pushToken(@Auth() auth: DynamicClaims, @Body(new ZodPipe(pushTokenSchema)) body: PushTokenInput): Promise<void> {
    const me = await this.users.ensure(auth);
    await this.db.query(
      `INSERT INTO push_tokens (token, user_id, platform) VALUES ($1, $2, $3)
       ON CONFLICT (token) DO UPDATE SET user_id = EXCLUDED.user_id, platform = EXCLUDED.platform, disabled_at = NULL`,
      [body.token, me.id, body.platform],
    );
  }

  /**
   * SOS: alerts the emergency friend (in-app notification + push to their phones) with the location, and
   * returns the phone contact so the app can offer call / SMS. Never touches wallets or payments.
   */
  @RateLimit(false)
  @Post('sos')
  @HttpCode(200)
  @ApiBody({ type: SosBody })
  @ApiOkResponse({ type: SosAlertView })
  async sos(@Auth() auth: DynamicClaims, @Body(new ZodPipe(sosAlertSchema)) body: SosAlertInput): Promise<SosAlertView> {
    const me = await this.users.ensure(auth);
    const contacts = await this.load(this.db, me.id);
    const who = me.username ? `@${me.username}` : 'Your friend';
    const where = body.lat != null && body.lng != null ? `https://maps.google.com/?q=${body.lat.toFixed(5)},${body.lng.toFixed(5)}` : null;
    const { alert, friends } = await this.db.tx(async (c) => {
      const { rows } = await c.query<{ id: string; created_at: Date }>(
        `INSERT INTO sos_alerts (user_id, lat, lng, accuracy_m) VALUES ($1, $2, $3, $4) RETURNING id, created_at`,
        [me.id, body.lat ?? null, body.lng ?? null, body.accuracyM ?? null],
      );
      const friendIds = contacts.friend ? [contacts.friend.id] : [];
      for (const id of friendIds) {
        await notify(c, { userId: id }, {
          kind: 'sos',
          title: `SOS from ${who}`,
          body: where ? `They need help. Last location: ${where}` : 'They need help. Call them now.',
          data: { sosId: rows[0].id, fromUserId: me.id, lat: body.lat ?? null, lng: body.lng ?? null },
        });
      }
      await c.query(`UPDATE sos_alerts SET notified = $2 WHERE id = $1`, [rows[0].id, friendIds.length]);
      return { alert: rows[0], friends: friendIds };
    });
    const pushesSent = await pushToUsers(this.db, friends, {
      title: `🚨 SOS from ${who}`,
      body: where ? 'They need help. Tap to see their location.' : 'They need help. Call them now.',
      data: { kind: 'sos', sosId: alert.id, lat: body.lat ?? null, lng: body.lng ?? null, url: where },
      channelId: SOS_CHANNEL_ID,
      priority: 'high',
    });
    return { id: alert.id, friendsAlerted: friends.length, pushesSent, contact: contacts.contact, createdAt: alert.created_at.toISOString() };
  }

  /** "I'm safe": closes the alert and tells the same friend. */
  @RateLimit(false)
  @Post('sos/:id/resolve')
  @HttpCode(204)
  @ApiNoContentResponse()
  async resolve(@Auth() auth: DynamicClaims, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const me = await this.users.ensure(auth);
    const { rows } = await this.db.query(`UPDATE sos_alerts SET resolved_at = now() WHERE id = $1 AND user_id = $2 AND resolved_at IS NULL RETURNING id`, [id, me.id]);
    if (!rows[0]) throw new NotFoundException();
    const contacts = await this.load(this.db, me.id);
    if (!contacts.friend) return;
    const who = me.username ? `@${me.username}` : 'Your friend';
    await notify(this.db, { userId: contacts.friend.id }, { kind: 'sos.resolved', title: `${who} is safe`, body: 'They marked themselves safe.', data: { sosId: id } });
    await pushToUsers(this.db, [contacts.friend.id], { title: `${who} is safe`, body: 'They marked themselves safe.', data: { kind: 'sos.resolved', sosId: id }, channelId: SOS_CHANNEL_ID });
  }
}
