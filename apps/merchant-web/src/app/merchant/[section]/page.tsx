import { Clock01Icon } from '@hugeicons/core-free-icons';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Eyebrow, Icon, SimulatedTag } from '@/components/ui';
import { PortalClient } from '@/components/portal/client-entry';
import { PORTAL_SECTIONS } from '@/lib/portal';

type Params = { section: string };

const find = (slug: string) => PORTAL_SECTIONS.find((s) => s.slug === slug && s.slug !== '');

export function generateStaticParams(): Params[] {
  return PORTAL_SECTIONS.filter((s) => s.slug).map((s) => ({ section: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const section = find((await params).section);
  return { title: section?.label ?? 'Not found' };
}

export default async function PortalSectionPage({ params }: { params: Promise<Params> }) {
  const section = find((await params).section);
  if (!section) notFound();
  if (section.live) return <PortalClient section={section.slug as 'locations' | 'listings' | 'billing' | 'inbox' | 'settings' | 'sponsor' | 'vouchers'} />;
  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-10">
      <Eyebrow>Merchant portal</Eyebrow>
      <h1 className="mt-2 flex items-center gap-3 font-heading text-4xl font-black tracking-tight">
        <Icon icon={section.icon} size={30} /> {section.label}
      </h1>
      <p className="mt-3 max-w-xl text-muted-foreground">{section.summary}</p>
      <div className="mt-10 grid place-items-center rounded-promo border border-dashed border-border bg-card px-6 py-16 text-center">
        <span className="grid size-14 place-items-center rounded-full bg-muted">
          <Icon icon={Clock01Icon} size={24} />
        </span>
        <p className="mt-4 font-heading text-lg font-black">Coming in Phase {section.phase}</p>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">Nothing here is live yet, and nothing on this page touches real data.</p>
        <SimulatedTag className="mt-4">Not built yet</SimulatedTag>
      </div>
    </main>
  );
}
