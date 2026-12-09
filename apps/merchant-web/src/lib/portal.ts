import {
  Analytics01Icon,
  Location01Icon,
  DashboardSquare01Icon,
  InboxIcon,
  Invoice01Icon,
  QrCodeIcon,
  Settings01Icon,
  Store01Icon,
  Target01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';

/** Merchant portal sections and the build phase (from the build brief) that makes each one real. `live` ones work today. */
export const PORTAL_SECTIONS = [
  { slug: '', label: 'Overview', icon: DashboardSquare01Icon, phase: 2, live: true, summary: 'Your approval status and setup checklist.' },
  { slug: 'locations', label: 'Locations', icon: Location01Icon, phase: 2, live: true, summary: 'Where you are on the map, with opening hours and timezone.' },
  { slug: 'listings', label: 'Listings', icon: Store01Icon, phase: 2, live: true, summary: 'What you sell at each location, with prices, deposits and cancellation terms.' },
  { slug: 'billing', label: 'Fees & plan', icon: Invoice01Icon, phase: 2, live: true, summary: 'The one-time 1 USDC registration fee, your monthly plan and invoices.' },
  { slug: 'inbox', label: 'Inbox', icon: InboxIcon, phase: 3, live: true, summary: 'Orders, reservations and rentals in near real time: accept, decline, mark ready, checked in or returned.' },
  { slug: 'vouchers', label: 'Vouchers', icon: QrCodeIcon, phase: 5, live: false, summary: "Scan a player's voucher QR from this phone browser. Each code redeems exactly once." },
  { slug: 'payments', label: 'Payments', icon: Wallet01Icon, phase: 3, live: false, summary: 'Payments received: held by the SideQuest treasury contract, then released to your business wallet. Read from Arc chain data.' },
  { slug: 'sponsor', label: 'Sponsor quests', icon: Target01Icon, phase: 5, live: false, summary: 'Fund a prize, offer a reward or make your shop a checkpoint. Sponsored quests are labelled.' },
  { slug: 'analytics', label: 'Analytics', icon: Analytics01Icon, phase: 3, live: false, summary: 'Simple sales analytics and CSV export.' },
  { slug: 'settings', label: 'Business & wallet', icon: Settings01Icon, phase: 2, live: true, summary: 'Business profile, your Dynamic business account and its payout wallet.' },
] as const;

export type PortalSection = (typeof PORTAL_SECTIONS)[number];
