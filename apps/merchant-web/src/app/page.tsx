import {
  ArrowRight01Icon,
  Award01Icon,
  BedIcon,
  Bicycle01Icon,
  CheckmarkBadge01Icon,
  Coins01Icon,
  DropletIcon,
  Location01Icon,
  MapsIcon,
  QrCodeIcon,
  Restaurant01Icon,
  Route01Icon,
  Shield01Icon,
  Target01Icon,
  Ticket01Icon,
  UserGroupIcon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { DEFAULT_TIER_RULES, TIERS } from '@sidequest/shared';
import Image from 'next/image';
import Link from 'next/link';
import { ButtonLink, Eyebrow, Icon, Logo, SimulatedTag, cn } from '@/components/ui';
import { photos } from '@/lib/photos';

const TIER_COPY: Record<string, { blurb: string; tone: string }> = {
  spark: { blurb: 'A quick loop around the block. Anyone can start one.', tone: 'bg-success' },
  trailblaze: { blurb: 'Half-day routes with a few real stops.', tone: 'bg-ring' },
  pursuit: { blurb: 'Longer trails with a prize pool on the line.', tone: 'bg-warning' },
  odyssey: { blurb: 'Multi-stop journeys for seasoned questers.', tone: 'bg-destructive' },
  epic: { blurb: 'Shared goals, milestones and a staff review before launch.', tone: 'bg-epic' },
};

export default function LandingPage() {
  return (
    <main className="overflow-x-clip">
      {/* ------------------------------------------------------------------ Hero */}
      <section className="relative isolate min-h-[100svh] bg-ink text-white">
        <Image src={photos.hikers} alt="" fill priority sizes="100vw" className="-z-20 object-cover opacity-80" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/70 via-ink/30 to-ink" />

        <header className="mx-auto flex max-w-6xl items-center justify-between px-5 py-5 sm:px-8">
          <Logo />
          <nav className="hidden items-center gap-8 text-sm font-medium text-white/80 md:flex">
            <a href="#how" className="hover:text-white">How it works</a>
            <a href="#tiers" className="hover:text-white">Quests</a>
            <a href="#merchants" className="hover:text-white">For merchants</a>
          </nav>
          <ButtonLink href="/merchant" variant="ghost">
            Merchant portal
          </ButtonLink>
        </header>

        <div className="mx-auto flex max-w-6xl flex-col justify-end px-5 pb-20 pt-[22svh] sm:px-8 md:pb-28">
          <Eyebrow className="text-primary">Real places · real rewards · on Arc</Eyebrow>
          <h1 className="mt-4 max-w-3xl font-display text-6xl uppercase leading-[0.95] tracking-tight sm:text-7xl md:text-8xl">
            Turn your city
            <br />
            into a quest
          </h1>
          <p className="mt-6 max-w-xl text-lg text-white/80">
            Explore the map, join quests that send you to real trails, shops and viewpoints, check in on the spot, and earn XP
            and USDC straight to your wallet.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <ButtonLink href="#get-the-app" variant="slant">
              START YOUR QUEST
            </ButtonLink>
            <Link href="/merchant" className="group inline-flex items-center gap-2 text-sm font-semibold text-white/85 hover:text-white">
              List your business
              <Icon icon={ArrowRight01Icon} size={18} className="transition group-hover:translate-x-1" />
            </Link>
          </div>
          <div className="mt-14 flex gap-2" aria-hidden>
            <span className="h-1 w-6 rounded-full bg-white/40" />
            <span className="h-1 w-12 rounded-full bg-primary" />
            <span className="h-1 w-6 rounded-full bg-white/40" />
            <span className="h-1 w-6 rounded-full bg-white/40" />
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ How it works */}
      <section id="how" className="mx-auto max-w-6xl scroll-mt-10 px-5 py-24 sm:px-8">
        <Eyebrow>How it works</Eyebrow>
        <h2 className="mt-3 max-w-2xl font-heading text-4xl font-black tracking-tight sm:text-5xl">
          Get outside. Check in. Get paid.
        </h2>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {[
            {
              icon: MapsIcon,
              title: 'Explore the map',
              body: 'Find quests, trails and the shops that fuel them: food, water, a bed for the night, a bike for the day.',
            },
            {
              icon: Location01Icon,
              title: 'Check in for real',
              body: 'Each stop is a geofence. The server checks distance, accuracy, order and travel speed, so only real visits count.',
            },
            {
              icon: Coins01Icon,
              title: 'Earn XP and USDC',
              body: 'Finish to level up and claim your share of the prize pool. Winnings sit in the quest vault until you claim them.',
            },
          ].map((step, i) => (
            <article key={step.title} className="rounded-card border border-border bg-card p-7">
              <div className="flex items-center justify-between">
                <span className="grid size-12 place-items-center rounded-full bg-primary text-primary-foreground">
                  <Icon icon={step.icon} size={22} />
                </span>
                <span className="font-display text-5xl text-muted">0{i + 1}</span>
              </div>
              <h3 className="mt-6 font-heading text-xl font-black">{step.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ Tiers */}
      <section id="tiers" className="scroll-mt-10 bg-secondary py-24 text-secondary-foreground">
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-6">
            <div>
              <Eyebrow className="text-primary">Quest tiers</Eyebrow>
              <h2 className="mt-3 max-w-xl font-heading text-4xl font-black tracking-tight sm:text-5xl">Level up to bigger quests</h2>
            </div>
            <p className="max-w-sm text-sm text-slate-foreground">
              Every tier has a level to join and a higher level to create. Levels drop by one each season; your peak level badge
              never does.
            </p>
          </div>
          <ol className="mt-14 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {TIERS.map((tier) => {
              const rule = DEFAULT_TIER_RULES[tier];
              const copy = TIER_COPY[tier];
              return (
                <li key={tier} className="flex flex-col rounded-card border border-white/10 bg-slate/60 p-5">
                  <span className={cn('h-1.5 w-10 rounded-full', copy.tone)} />
                  <h3 className="mt-5 font-display text-2xl uppercase tracking-wide">{rule.label}</h3>
                  <p className="mt-2 flex-1 text-sm text-slate-foreground">{copy.blurb}</p>
                  <dl className="mt-6 grid grid-cols-2 gap-2 text-center">
                    <div className="rounded-control bg-white/5 py-2">
                      <dt className="text-[10px] uppercase tracking-widest text-slate-foreground">Join</dt>
                      <dd className="font-display text-xl">Lv {rule.joinLevel}</dd>
                    </div>
                    <div className="rounded-control bg-white/5 py-2">
                      <dt className="text-[10px] uppercase tracking-widest text-slate-foreground">Create</dt>
                      <dd className="font-display text-xl text-primary">Lv {rule.createLevel}</dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------------------------ Merchants */}
      <section id="merchants" className="mx-auto grid max-w-6xl scroll-mt-10 items-center gap-14 px-5 py-24 sm:px-8 lg:grid-cols-2">
        <div className="relative aspect-[4/5] overflow-hidden rounded-promo">
          <Image src={photos.nairobi} alt="" fill sizes="(min-width: 1024px) 560px, 100vw" className="object-cover" />
          <div className="absolute inset-x-4 bottom-4 rounded-card bg-card/95 p-4 shadow-xl backdrop-blur">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground">New order</p>
                <p className="mt-1 font-heading text-lg font-black">2 × Water 1.5L, 1 × Chapati</p>
              </div>
              <span className="rounded-full bg-success/10 px-3 py-1 text-xs font-bold text-success">PAID</span>
            </div>
            <p className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
              <SimulatedTag>EXAMPLE</SimulatedTag> Paid wallet to wallet · test USDC on Arc Testnet
            </p>
          </div>
        </div>

        <div>
          <Eyebrow>For merchants</Eyebrow>
          <h2 className="mt-3 font-heading text-4xl font-black tracking-tight sm:text-5xl">Questers are hungry, thirsty and tired.</h2>
          <p className="mt-5 text-lg text-muted-foreground">
            Put your shop on the SideQuest map. Players find you mid-route, order ahead and pay straight into your wallet.
          </p>
          <ul className="mt-8 grid gap-3 sm:grid-cols-2">
            {[
              { icon: Restaurant01Icon, label: 'Food', text: 'Menus and variants' },
              { icon: DropletIcon, label: 'Water', text: 'Stock that sells itself' },
              { icon: BedIcon, label: 'Stays', text: 'Rooms with deposits' },
              { icon: Bicycle01Icon, label: 'Rentals', text: 'Bikes, tents and gear' },
            ].map((item) => (
              <li key={item.label} className="flex items-center gap-3 rounded-card border border-border bg-card p-4">
                <span className="grid size-10 place-items-center rounded-full bg-muted">
                  <Icon icon={item.icon} />
                </span>
                <span>
                  <span className="block font-semibold">{item.label}</span>
                  <span className="text-sm text-muted-foreground">{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
          <ul className="mt-8 space-y-3 text-sm">
            {[
              { icon: Wallet01Icon, text: 'Customers pay your verified wallet directly. SideQuest never holds your money.' },
              { icon: QrCodeIcon, text: 'Redeem quest vouchers by scanning a QR code from any phone browser.' },
              { icon: Target01Icon, text: 'Sponsor a quest or make your shop a checkpoint and bring the crowd to you.' },
            ].map((row) => (
              <li key={row.text} className="flex gap-3">
                <Icon icon={row.icon} size={20} className="mt-0.5 shrink-0 text-ring" />
                <span>{row.text}</span>
              </li>
            ))}
          </ul>
          <div className="mt-10 flex flex-wrap gap-3">
            <ButtonLink href="/merchant" variant="dark">
              Open the merchant portal <Icon icon={ArrowRight01Icon} size={18} />
            </ButtonLink>
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------------ Trust */}
      <section className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { icon: Shield01Icon, title: 'Your keys, your wallet', body: 'Players use an embedded wallet; merchants connect their own. No private keys on our servers.' },
            { icon: CheckmarkBadge01Icon, title: 'Checked on the server', body: 'Levels, tiers, check-ins and payments are re-validated server-side. Clients are never trusted.' },
            { icon: Award01Icon, title: 'Deadlines, not permission', body: 'Prize escrow and deposits unlock on deadlines. Nobody has to approve your refund.' },
          ].map((card) => (
            <article key={card.title} className="rounded-card bg-muted p-6">
              <Icon icon={card.icon} size={22} />
              <h3 className="mt-4 font-heading text-lg font-black">{card.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{card.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* ------------------------------------------------------------------ Get the app */}
      <section id="get-the-app" className="relative isolate overflow-hidden bg-ink py-24 text-white">
        <Image src={photos.cyclingSunset} alt="" fill sizes="100vw" className="-z-20 object-cover opacity-50" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/80 to-ink/30" />
        <div className="mx-auto max-w-6xl px-5 sm:px-8">
          <SimulatedTag>Testnet preview</SimulatedTag>
          <h2 className="mt-5 max-w-2xl font-display text-5xl uppercase leading-none sm:text-6xl">Pick your home turf</h2>
          <p className="mt-5 max-w-lg text-white/80">
            SideQuest is in testnet preview on Arc. Test USDC has no real value. Store downloads open after the beta. Want in
            early, or want your shop on the map first?
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-6">
            <ButtonLink href="/merchant" variant="slant">
              JOIN AS MERCHANT
            </ButtonLink>
            <span className="inline-flex items-center gap-2 text-sm text-white/70">
              <Icon icon={UserGroupIcon} size={18} /> Player app: Android beta builds via EAS
            </span>
          </div>
        </div>
      </section>

      <footer className="bg-ink text-white/60">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-white/10 px-5 py-8 text-sm sm:px-8">
          <Logo />
          <p className="flex items-center gap-2">
            <Icon icon={Route01Icon} size={16} /> Built on Arc Testnet · chain 5042002
          </p>
          <p className="flex items-center gap-2">
            <Icon icon={Ticket01Icon} size={16} /> Photos: Unsplash
          </p>
        </div>
      </footer>
    </main>
  );
}
