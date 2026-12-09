import type { Metadata } from 'next';
import Link from 'next/link';
import { Logo, SimulatedTag } from '@/components/ui';
import { PortalNav } from './portal-nav';

export const metadata: Metadata = { title: 'Merchant portal' };

export default function MerchantLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-svh bg-background lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="bg-secondary text-secondary-foreground lg:sticky lg:top-0 lg:h-svh">
        <div className="flex items-center justify-between px-5 py-5">
          <Link href="/" aria-label="SideQuest home">
            <Logo />
          </Link>
          <SimulatedTag className="lg:hidden">Preview</SimulatedTag>
        </div>
        <PortalNav />
        <div className="hidden px-5 pb-6 text-xs text-slate-foreground lg:absolute lg:bottom-0 lg:block">
          Arc Testnet · test USDC only
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
