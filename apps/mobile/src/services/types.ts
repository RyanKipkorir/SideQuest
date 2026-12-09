export type LatLng = { latitude: number; longitude: number };

export type QuestCategory =
  | 'exploration'
  | 'adventure'
  | 'urban'
  | 'sports'
  | 'treasure'
  | 'social'
  | 'tourism'
  | 'camping'
  | 'photography'
  | 'community';

export type Difficulty = 'easy' | 'moderate' | 'hard' | 'epic';

/** Quest lifecycle. Transitions are enforced in services/quest-engine.ts and must be re-validated server-side. */
export type QuestStatus = 'draft' | 'published' | 'joined' | 'active' | 'completed' | 'failed' | 'cancelled';

export type VerificationMethod = 'gps' | 'qr' | 'photo' | 'ar' | 'organizer';

export type ObjectiveType = 'reach' | 'landmark' | 'photo' | 'collect' | 'merchant' | 'purchase' | 'sport' | 'meet' | 'finish';

export type Objective = { id: string; type: ObjectiveType; title: string; done: boolean };

export type Checkpoint = {
  id: string;
  name: string;
  location: LatLng;
  radiusM: number;
  verification: VerificationMethod;
  reached: boolean;
};

export type Person = { id: string; name: string; username: string; avatar?: string };

export type Quest = {
  id: string;
  title: string;
  summary: string;
  description: string;
  cover: string;
  category: QuestCategory;
  difficulty: Difficulty;
  status: QuestStatus;
  visibility: 'personal' | 'private' | 'public';
  location: LatLng;
  area: string;
  distanceKm: number;
  durationMin: number;
  entryFeeUsdc: number;
  rewardPoolUsdc: number;
  xp: number;
  nftReward?: string;
  creator: Person;
  participants: Person[];
  participantCount: number;
  participantLimit?: number;
  checkpoints: Checkpoint[];
  objectives: Objective[];
  requirements: string[];
  startsAt?: string;
  endsAt?: string;
  isEpic?: boolean;
  /** Lowest age allowed to join (the age rules in packages/shared also apply). */
  minAge?: number;
  /** Set by useQuestsForAge: what to keep in mind for this player's age. */
  ageNote?: string;
  epic?: { teams: number; globalProgress: number; prizePoolUsdc: number };
};

export type EventCategory = 'concert' | 'festival' | 'football' | 'basketball' | 'chess' | 'hiking' | 'cycling' | 'camping' | 'meetup';

export type SideEvent = {
  id: string;
  title: string;
  cover: string;
  category: EventCategory;
  startsAt: string;
  venue: string;
  area: string;
  location: LatLng;
  priceUsdc: number;
  attendees: Person[];
  attendeeCount: number;
  capacity?: number;
  organizer: string;
  communityOrganized?: boolean;
  nftSouvenir?: boolean;
};

export type MerchantCategory = 'rentals' | 'stays' | 'food' | 'gear' | 'tickets' | 'sports' | 'guides' | 'attractions';

export type Merchant = { id: string; name: string; category: MerchantCategory; location: LatLng; cover: string; rating: number; priceHint: string };

export type Collectible = { id: string; name: string; kind: 'quest' | 'event' | 'rare' | 'badge' | 'stamp' | 'ar'; image: string; earnedAt: string; rarity: 'common' | 'rare' | 'legendary' };

export type Transaction = {
  id: string;
  kind: 'sent' | 'received' | 'reward' | 'merchant' | 'ticket';
  counterparty: string;
  amountUsdc: number;
  at: string;
  status: 'pending' | 'confirmed' | 'failed';
  hash?: string;
};

export type DailyActivity = { steps: number; stepGoal: number; distanceKm: number; xpToday: number; streakDays: number; week: number[] };

export type UserProfile = Person & {
  level: number;
  xp: number;
  xpForNext: number;
  walletAddress: string;
  balanceUsdc: number;
  questsCompleted: number;
  placesDiscovered: number;
  passportStamps: number;
  interests: QuestCategory[];
  /** ISO 3166-1 alpha-2, chosen during onboarding. */
  country?: string;
};
