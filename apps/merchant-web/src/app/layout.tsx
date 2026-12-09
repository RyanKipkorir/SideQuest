import type { Metadata } from 'next';
import { Lato, Open_Sans, Oswald } from 'next/font/google';
import './globals.css';

const oswald = Oswald({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-oswald' });
const lato = Lato({ subsets: ['latin'], weight: ['700', '900'], variable: '--font-lato' });
const openSans = Open_Sans({ subsets: ['latin'], weight: ['400', '500', '600', '700'], variable: '--font-open-sans' });

export const metadata: Metadata = {
  title: { default: 'SideQuest: real-world quests on Arc', template: '%s · SideQuest' },
  description:
    'Turn your city into a quest. Explore, check in at real places, and earn XP and USDC on Arc. Merchants: list food, water, stays and rentals and get paid wallet to wallet.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${oswald.variable} ${lato.variable} ${openSans.variable}`}>
      <body>{children}</body>
    </html>
  );
}
