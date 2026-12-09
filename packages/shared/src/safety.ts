import { z } from 'zod';

/** Emergency contacts: one person reached by phone, and one SideQuest friend reached in the app. */
export const emergencyContactsSchema = z
  .object({
    contact: z
      .object({
        name: z.string().trim().min(1).max(80),
        phone: z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a phone number, e.g. +254 712 345 678'),
        relation: z.string().trim().max(40).optional(),
      })
      .nullable(),
    friendUserId: z.uuid().nullable(),
  })
  .strict();
export type EmergencyContactsInput = z.infer<typeof emergencyContactsSchema>;

export const pushTokenSchema = z
  .object({ token: z.string().regex(/^Expo(nent)?PushToken\[.+\]$/), platform: z.enum(['android', 'ios']) })
  .strict();
export type PushTokenInput = z.infer<typeof pushTokenSchema>;

export const sosAlertSchema = z
  .object({
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    accuracyM: z.number().min(0).max(100_000).optional(),
  })
  .strict();
export type SosAlertInput = z.infer<typeof sosAlertSchema>;

/** Android notification channel used for SOS pushes (the app creates it with MAX importance). */
export const SOS_CHANNEL_ID = 'sos';
