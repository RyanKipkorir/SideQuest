import {
  Award01Icon,
  BasketballIcon,
  Bicycle01Icon,
  Building03Icon,
  Camera01Icon,
  CampfireIcon,
  ChessIcon,
  Compass01Icon,
  DiamondIcon,
  FootballIcon,
  Globe02Icon,
  HikingIcon,
  MountainIcon,
  MusicNote01Icon,
  Restaurant01Icon,
  Store01Icon,
  TentIcon,
  Ticket01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import type { IconSvgElement } from '@/components/ui/icon';
import type { Difficulty, EventCategory, MerchantCategory, QuestCategory } from '@/services/types';

export const questCategories: Record<QuestCategory, { label: string; icon: IconSvgElement }> = {
  exploration: { label: 'Exploration', icon: Compass01Icon },
  adventure: { label: 'Adventure', icon: MountainIcon },
  urban: { label: 'Urban', icon: Building03Icon },
  sports: { label: 'Sports', icon: FootballIcon },
  treasure: { label: 'Treasure', icon: DiamondIcon },
  social: { label: 'Social', icon: UserGroupIcon },
  tourism: { label: 'Tourism', icon: Globe02Icon },
  camping: { label: 'Camping', icon: TentIcon },
  photography: { label: 'Photography', icon: Camera01Icon },
  community: { label: 'Community', icon: Award01Icon },
};

export const eventCategories: Record<EventCategory, { label: string; icon: IconSvgElement }> = {
  concert: { label: 'Concerts', icon: MusicNote01Icon },
  festival: { label: 'Festivals', icon: Ticket01Icon },
  football: { label: 'Football', icon: FootballIcon },
  basketball: { label: 'Basketball', icon: BasketballIcon },
  chess: { label: 'Chess', icon: ChessIcon },
  hiking: { label: 'Hiking', icon: HikingIcon },
  cycling: { label: 'Cycling', icon: Bicycle01Icon },
  camping: { label: 'Camping', icon: CampfireIcon },
  meetup: { label: 'Meetups', icon: UserGroupIcon },
};

export const merchantCategories: Record<MerchantCategory, { label: string; icon: IconSvgElement }> = {
  rentals: { label: 'Rentals', icon: Bicycle01Icon },
  stays: { label: 'Stays', icon: TentIcon },
  food: { label: 'Food & water', icon: Restaurant01Icon },
  gear: { label: 'Gear', icon: Store01Icon },
  tickets: { label: 'Tickets', icon: Ticket01Icon },
  sports: { label: 'Sports', icon: FootballIcon },
  guides: { label: 'Guides', icon: Compass01Icon },
  attractions: { label: 'Attractions', icon: Globe02Icon },
};

export const difficultyMeta: Record<Difficulty, { label: string; badge: 'easy' | 'moderate' | 'hard' | 'epic' }> = {
  easy: { label: 'Easy', badge: 'easy' },
  moderate: { label: 'Moderate', badge: 'moderate' },
  hard: { label: 'Hard', badge: 'hard' },
  epic: { label: 'Epic', badge: 'epic' },
};
