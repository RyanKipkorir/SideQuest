'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, cn } from '@/components/ui';
import { PORTAL_SECTIONS } from '@/lib/portal';

export function PortalNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Merchant portal" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:flex-col lg:overflow-visible lg:pb-0">
      {PORTAL_SECTIONS.map((s) => {
        const href = s.slug ? `/merchant/${s.slug}` : '/merchant';
        const active = pathname === href;
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? 'page' : undefined}
            className={cn(
              'flex shrink-0 items-center gap-3 rounded-full px-4 py-2.5 text-sm font-medium transition',
              active ? 'bg-primary text-primary-foreground' : 'text-slate-foreground hover:bg-white/10 hover:text-white',
            )}
          >
            <Icon icon={s.icon} size={18} strokeWidth={active ? 2 : 1.6} />
            <span>{s.label}</span>
            {!s.live && !active && <span className="ml-auto hidden text-[10px] uppercase tracking-widest opacity-60 lg:inline">P{s.phase}</span>}
          </Link>
        );
      })}
    </nav>
  );
}
