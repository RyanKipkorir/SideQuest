'use client';
import {
  Building03Icon,
  CheckmarkCircle02Icon,
  Invoice01Icon,
  Delete02Icon,
  Location01Icon,
  Logout01Icon,
  Shield01Icon,
  Store01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { logout } from '@dynamic-labs-sdk/client';
import { useGetWalletAccounts, useUser } from '@dynamic-labs-sdk/react-hooks';
import { LISTING_TYPES, WEEKDAYS, fromMinorUnits, toMinorUnits, type Currency, type OpeningHours, type Weekday } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import * as React from 'react';
import { Eyebrow, Icon, cn } from '@/components/ui';
import { dynamicClient, ensureBusinessAccount, findEvmAccount, signWithAddress, signWithWallet } from '@/lib/dynamic-client';
import { BillingSection } from './billing';
import { InboxSection } from './inbox';
import { SponsorSection } from './sponsor';
import { VouchersSection } from './vouchers';
import {
  ApiError,
  Button,
  Card,
  ErrorNote,
  Field,
  Input,
  PortalProviders,
  Select,
  StatusBadge,
  api,
  shortAddress,
  unwrap,
  useAuthToken,
  type ListingView,
  type LocationView,
  type MyMerchant,
} from './kit';
import { SignInCard } from './sign-in-card';

export type LiveSection = '' | 'locations' | 'listings' | 'billing' | 'inbox' | 'settings' | 'sponsor' | 'vouchers';

export default function PortalApp({ section }: { section: LiveSection }) {
  return (
    <PortalProviders>
      <Gate section={section} />
    </PortalProviders>
  );
}

function useMyMerchant() {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['merchant', token],
    enabled: !!token,
    queryFn: async () => {
      try {
        return await unwrap(api.GET('/v1/merchant'));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null; // signed in, no business yet
        throw err;
      }
    },
  });
}

function Gate({ section }: { section: LiveSection }) {
  const { data: user, isLoading } = useUser();
  const merchant = useMyMerchant();

  if (isLoading) return <Shell><p className="text-muted-foreground">Loading…</p></Shell>;
  if (!user) return <Shell><SignInCard title="Sign in to your business" /></Shell>;
  if (merchant.isLoading) return <Shell><p className="text-muted-foreground">Loading your business…</p></Shell>;
  if (merchant.error) return <Shell><ErrorNote error={merchant.error} /></Shell>;
  if (!merchant.data) return <Shell><Register /></Shell>;

  const m = merchant.data;
  return (
    <Shell merchant={m}>
      {section === '' && <Overview m={m} />}
      {section === 'locations' && <Locations m={m} />}
      {section === 'listings' && <Listings m={m} />}
      {section === 'billing' && <BillingSection m={m} />}
      {section === 'inbox' && <InboxSection m={m} />}
      {section === 'settings' && <Settings m={m} />}
      {section === 'sponsor' && <SponsorSection m={m} />}
      {section === 'vouchers' && <VouchersSection m={m} />}
    </Shell>
  );
}

function Shell({ merchant, children }: { merchant?: MyMerchant; children: React.ReactNode }) {
  const { data: user } = useUser();
  const qc = useQueryClient();
  return (
    <main className="mx-auto max-w-4xl px-5 py-10 sm:px-10">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <Eyebrow>Merchant portal · Arc Testnet</Eyebrow>
          <h1 className="mt-2 font-heading text-3xl font-black tracking-tight sm:text-4xl">{merchant?.merchant.name ?? 'Get your shop on the map'}</h1>
          {merchant ? (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <StatusBadge status={merchant.merchant.status} />
              <span>Your role: {merchant.role}</span>
            </div>
          ) : null}
        </div>
        {user ? (
          <Button
            variant="outline"
            icon={Logout01Icon}
            onClick={async () => {
              await logout({}, dynamicClient);
              qc.clear();
            }}
          >
            Sign out
          </Button>
        ) : null}
      </div>
      {children}
    </main>
  );
}

// ---------- Register ----------

function Register() {
  const qc = useQueryClient();
  const [form, setForm] = React.useState({ name: '', phone: '', description: '' });
  const create = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/merchant', { body: { name: form.name, phone: form.phone, description: form.description || undefined, country: 'KE' } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['merchant'] }),
  });
  return (
    <Card>
      <h2 className="font-heading text-2xl font-black">Register your business</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        New businesses stay off the map until SideQuest staff approve them. Next you set up a business account with its own wallet and pay a one-time 1 USDC registration fee (Arc Testnet).
      </p>
      <form
        className="mt-5 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <Field label="Business name">
          <Input required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Mama Njeri's Kitchen" />
        </Field>
        <Field label="Phone" hint="Staff call this number to check your business. Include the country code.">
          <Input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+254 712 345 678" />
        </Field>
        <Field label="What you sell (optional)">
          <Input maxLength={600} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Chai, mandazi and cold water for hikers" />
        </Field>
        <ErrorNote error={create.error} />
        <div>
          <Button type="submit" icon={Store01Icon} loading={create.isPending}>
            Register business
          </Button>
        </div>
      </form>
    </Card>
  );
}

// ---------- Overview ----------

function Overview({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const locations = useQuery({ queryKey: ['locations', token], queryFn: () => unwrap(api.GET('/v1/merchant/locations')) });
  const listings = useQuery({ queryKey: ['listings', token], queryFn: () => unwrap(api.GET('/v1/merchant/listings')) });
  const steps = [
    { done: true, icon: Store01Icon, title: 'Business registered', href: '/merchant/settings' },
    { done: (locations.data?.length ?? 0) > 0, icon: Location01Icon, title: 'Add a location with hours', href: '/merchant/locations' },
    { done: (listings.data ?? []).some((l) => l.active), icon: Store01Icon, title: 'Add an active listing', href: '/merchant/listings' },
    { done: !!m.merchant.businessAccountId && !!m.merchant.payoutWallet, icon: Building03Icon, title: 'Set up your business account and wallet', href: '/merchant/settings' },
    { done: !!m.merchant.registrationPaidAt, icon: Invoice01Icon, title: 'Pay the 1 USDC registration fee', href: '/merchant/billing' },
    { done: m.merchant.status === 'approved', icon: Shield01Icon, title: 'Staff approval', href: undefined },
  ];
  return (
    <div className="grid gap-6">
      {m.merchant.status === 'suspended' ? (
        <Card className="border-destructive/40 bg-destructive/5">
          <p className="font-semibold text-destructive">Your business is suspended and hidden from the map.</p>
          {m.merchant.statusReason ? <p className="mt-1 text-sm">Reason: {m.merchant.statusReason}</p> : null}
        </Card>
      ) : m.merchant.status === 'pending' ? (
        <Card className="border-warning/40 bg-warning/5">
          <p className="font-semibold">Waiting for staff approval</p>
          <p className="mt-1 text-sm text-muted-foreground">Finish the checklist. Once approved, your locations with active listings appear on the SideQuest map within about a minute.</p>
        </Card>
      ) : (
        <Card className="border-success/40 bg-success/5">
          <p className="font-semibold text-success">You are live on the map.</p>
          <p className="mt-1 text-sm text-muted-foreground">Edits show up in the app at the next map refresh, about a minute.</p>
        </Card>
      )}
      <Card>
        <h2 className="font-heading text-xl font-black">Setup checklist</h2>
        <ol className="mt-4 grid gap-2">
          {steps.map((s) => (
            <li key={s.title} className="flex items-center gap-3 rounded-input border border-border px-4 py-3">
              <Icon icon={s.done ? CheckmarkCircle02Icon : s.icon} size={20} className={s.done ? 'text-success' : 'text-muted-foreground'} />
              <span className={cn('flex-1 text-sm font-semibold', s.done && 'text-muted-foreground line-through')}>{s.title}</span>
              {!s.done && s.href ? (
                <Link href={s.href} className="text-sm font-semibold text-ring hover:underline">
                  Do it
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}

// ---------- Locations ----------

type HoursDraft = { open: string; close: string; days: Weekday[] };

function hoursToDraft(h: OpeningHours): HoursDraft {
  const days = WEEKDAYS.filter((d) => h[d]?.length);
  const first = days[0] ? h[days[0]]![0] : undefined;
  return { open: first?.[0] ?? '08:00', close: first?.[1] ?? '18:00', days: days.length ? days : [...WEEKDAYS] };
}
const draftToHours = (d: HoursDraft): OpeningHours => Object.fromEntries(d.days.map((day) => [day, [[d.open, d.close]]]));

function Locations({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const locations = useQuery({ queryKey: ['locations', token], queryFn: () => unwrap(api.GET('/v1/merchant/locations')) });
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/v1/merchant/locations/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['locations'] }),
  });
  const canEdit = m.role !== 'staff';
  return (
    <div className="grid gap-6">
      {(locations.data ?? []).map((l) => (
        <LocationCard key={l.id} l={l} canEdit={canEdit} onDelete={() => confirm(`Remove ${l.name} and its listings?`) && remove.mutate(l.id)} />
      ))}
      {locations.data?.length === 0 ? <p className="text-sm text-muted-foreground">No locations yet.</p> : null}
      {canEdit ? <LocationForm /> : null}
    </div>
  );
}

function LocationCard({ l, canEdit, onDelete }: { l: LocationView; canEdit: boolean; onDelete: () => void }) {
  const [editing, setEditing] = React.useState(false);
  if (editing) return <LocationForm existing={l} onDone={() => setEditing(false)} />;
  const h = hoursToDraft(l.openingHours as OpeningHours);
  const hasHours = Object.keys(l.openingHours).length > 0;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-heading text-lg font-black">{l.name}</p>
          <p className="text-sm text-muted-foreground">{l.address}</p>
          <p className="mt-1 text-xs text-muted-foreground">
            {l.latitude.toFixed(5)}, {l.longitude.toFixed(5)} · {hasHours ? `${h.open}–${h.close} · ${h.days.length === 7 ? 'every day' : h.days.join(', ')}` : 'No hours set (shows as closed)'} · {l.timezone}
          </p>
        </div>
        {canEdit ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(true)}>Edit</Button>
            <Button variant="danger" icon={Delete02Icon} onClick={onDelete} aria-label={`Remove ${l.name}`} />
          </div>
        ) : null}
      </div>
      <MapPreview lat={l.latitude} lng={l.longitude} />
    </Card>
  );
}

/** OpenStreetMap embed: shows the pin without needing a map token. */
function MapPreview({ lat, lng }: { lat: number; lng: number }) {
  const d = 0.004;
  const src = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - d},${lat - d},${lng + d},${lat + d}&layer=mapnik&marker=${lat},${lng}`;
  return <iframe title="Location on the map" src={src} className="mt-4 h-48 w-full rounded-input border border-border" loading="lazy" />;
}

function LocationForm({ existing, onDone }: { existing?: LocationView; onDone?: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = React.useState({
    name: existing?.name ?? '',
    address: existing?.address ?? '',
    latitude: existing ? String(existing.latitude) : '',
    longitude: existing ? String(existing.longitude) : '',
    timezone: existing?.timezone ?? 'Africa/Nairobi',
  });
  const [hours, setHours] = React.useState<HoursDraft>(existing ? hoursToDraft(existing.openingHours as OpeningHours) : { open: '08:00', close: '18:00', days: [...WEEKDAYS] });
  const [geoError, setGeoError] = React.useState<string>();

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name,
        address: form.address,
        latitude: Number(form.latitude),
        longitude: Number(form.longitude),
        timezone: form.timezone,
        openingHours: draftToHours(hours),
      };
      return existing
        ? unwrap(api.PATCH('/v1/merchant/locations/{id}', { params: { path: { id: existing.id }, header: { 'If-Match': String(existing.version) } }, body }))
        : unwrap(api.POST('/v1/merchant/locations', { body }));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['locations'] });
      if (!existing) setForm({ ...form, name: '', address: '' });
      onDone?.();
    },
  });

  const useMyLocation = () => {
    setGeoError(undefined);
    navigator.geolocation.getCurrentPosition(
      (p) => setForm((f) => ({ ...f, latitude: p.coords.latitude.toFixed(6), longitude: p.coords.longitude.toFixed(6) })),
      (e) => setGeoError(e.message || 'Could not read your location.'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const lat = Number(form.latitude);
  const lng = Number(form.longitude);
  const hasPoint = form.latitude !== '' && form.longitude !== '' && Number.isFinite(lat) && Number.isFinite(lng);

  return (
    <Card>
      <h2 className="font-heading text-xl font-black">{existing ? `Edit ${existing.name}` : 'Add a location'}</h2>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Westlands shop" /></Field>
          <Field label="Address"><Input required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Woodvale Grove, Nairobi" /></Field>
          <Field label="Latitude"><Input required inputMode="decimal" value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} placeholder="-1.2655" /></Field>
          <Field label="Longitude"><Input required inputMode="decimal" value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} placeholder="36.8027" /></Field>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="outline" icon={Location01Icon} onClick={useMyLocation}>Use my current location</Button>
          <span className="text-xs text-muted-foreground">Stand at the shop, or copy the coordinates from a map app.</span>
          {geoError ? <span className="text-xs text-destructive">{geoError}</span> : null}
        </div>
        {hasPoint ? <MapPreview lat={lat} lng={lng} /> : null}
        <div className="grid gap-3 rounded-input border border-border p-4">
          <p className="text-sm font-semibold">Opening hours</p>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((d) => {
              const on = hours.days.includes(d);
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setHours({ ...hours, days: on ? hours.days.filter((x) => x !== d) : WEEKDAYS.filter((x) => x === d || hours.days.includes(x)) })}
                  className={cn('h-9 rounded-full border px-3 text-xs font-bold uppercase', on ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground')}
                >
                  {d}
                </button>
              );
            })}
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Opens"><Input type="time" value={hours.open} onChange={(e) => setHours({ ...hours, open: e.target.value })} /></Field>
            <Field label="Closes" hint="Before the opening time = past midnight"><Input type="time" value={hours.close} onChange={(e) => setHours({ ...hours, close: e.target.value })} /></Field>
            <Field label="Timezone"><Input value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} /></Field>
          </div>
        </div>
        <ErrorNote error={save.error} />
        <div className="flex gap-2">
          <Button type="submit" loading={save.isPending}>{existing ? 'Save changes' : 'Add location'}</Button>
          {onDone ? <Button variant="outline" onClick={onDone}>Cancel</Button> : null}
        </div>
      </form>
    </Card>
  );
}

// ---------- Listings ----------

const TYPE_LABEL: Record<(typeof LISTING_TYPES)[number], string> = { food: 'Food', water: 'Water', stay: 'Stay', rental: 'Rental' };

function Listings({ m }: { m: MyMerchant }) {
  const token = useAuthToken();
  const qc = useQueryClient();
  const locations = useQuery({ queryKey: ['locations', token], queryFn: () => unwrap(api.GET('/v1/merchant/locations')) });
  const listings = useQuery({ queryKey: ['listings', token], queryFn: () => unwrap(api.GET('/v1/merchant/listings')) });
  const update = useMutation({
    mutationFn: (l: ListingView & { patch: { active?: boolean } }) =>
      unwrap(api.PATCH('/v1/merchant/listings/{id}', { params: { path: { id: l.id }, header: { 'If-Match': String(l.version) } }, body: l.patch })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['listings'] }),
  });
  const remove = useMutation({
    mutationFn: (id: string) => unwrap(api.DELETE('/v1/merchant/listings/{id}', { params: { path: { id } } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['listings'] }),
  });
  const canEdit = m.role !== 'staff';
  const locName = (id: string) => locations.data?.find((l) => l.id === id)?.name ?? 'Unknown location';

  if (locations.data && locations.data.length === 0) {
    return (
      <Card>
        <p className="font-semibold">Add a location first</p>
        <p className="mt-1 text-sm text-muted-foreground">Every listing belongs to a place on the map.</p>
        <Link href="/merchant/locations" className="mt-3 inline-block text-sm font-semibold text-ring hover:underline">Add a location</Link>
      </Card>
    );
  }

  return (
    <div className="grid gap-6">
      <ErrorNote error={update.error ?? remove.error} />
      <div className="grid gap-3">
        {(listings.data ?? []).map((l) => (
          <Card key={l.id} className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-semibold">
                {l.name} <span className="ml-1 rounded-full bg-muted px-2 py-0.5 text-xs">{TYPE_LABEL[l.type]}</span>
              </p>
              <p className="text-sm text-muted-foreground">
                {fromMinorUnits(l.priceMinor, l.currency as Currency)} {l.currency} · {locName(l.locationId)}
                {l.depositMinor && l.depositMinor !== '0' ? ` · deposit ${fromMinorUnits(l.depositMinor, l.currency as Currency)}` : ''}
              </p>
            </div>
            {canEdit ? (
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={l.active} onChange={(e) => update.mutate({ ...l, patch: { active: e.target.checked } })} className="size-4 accent-[var(--color-ring)]" />
                  {l.active ? 'Active' : 'Hidden'}
                </label>
                <Button variant="danger" icon={Delete02Icon} aria-label={`Delete ${l.name}`} onClick={() => confirm(`Delete ${l.name}?`) && remove.mutate(l.id)} />
              </div>
            ) : null}
          </Card>
        ))}
        {listings.data?.length === 0 ? <p className="text-sm text-muted-foreground">No listings yet.</p> : null}
      </div>
      {canEdit && locations.data ? <ListingForm locations={locations.data} /> : null}
    </div>
  );
}

function ListingForm({ locations }: { locations: LocationView[] }) {
  const qc = useQueryClient();
  const [form, setForm] = React.useState({
    locationId: locations[0]?.id ?? '',
    type: 'food' as (typeof LISTING_TYPES)[number],
    name: '',
    description: '',
    price: '',
    currency: 'KES' as Currency,
    photo: '',
    deposit: '',
    freeCancelHours: '24',
    lateRefundPct: '50',
    damageCapPct: '50',
  });
  const booking = form.type === 'stay' || form.type === 'rental';
  const [priceError, setPriceError] = React.useState<string>();
  const create = useMutation({
    mutationFn: ({ priceMinor, depositMinor }: { priceMinor: string; depositMinor?: string }) =>
      unwrap(
        api.POST('/v1/merchant/listings', {
          body: {
            locationId: form.locationId,
            type: form.type,
            name: form.name,
            description: form.description || undefined,
            photos: form.photo ? [form.photo] : [],
            priceMinor,
            currency: form.currency,
            ...(booking
              ? {
                  depositMinor: depositMinor ?? '0',
                  freeCancelHours: Number(form.freeCancelHours),
                  lateRefundPct: Number(form.lateRefundPct),
                  damageCapPct: Number(form.damageCapPct),
                }
              : {}),
          },
        }),
      ),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['listings'] });
      setForm({ ...form, name: '', description: '', price: '', photo: '' });
    },
  });
  return (
    <Card>
      <h2 className="font-heading text-xl font-black">Add a listing</h2>
      <form
        className="mt-4 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setPriceError(undefined);
          let minor: string;
          let deposit: string | undefined;
          try {
            minor = toMinorUnits(form.price, form.currency);
            deposit = booking && form.deposit ? toMinorUnits(form.deposit, form.currency) : undefined;
          } catch (err) {
            return setPriceError((err as Error).message);
          }
          create.mutate({ priceMinor: minor, depositMinor: deposit });
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Location">
            <Select value={form.locationId} onChange={(e) => setForm({ ...form, locationId: e.target.value })}>
              {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </Select>
          </Field>
          <Field label="Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as typeof form.type })}>
              {LISTING_TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </Select>
          </Field>
          <Field label="Name"><Input required minLength={2} maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Chai and mandazi" /></Field>
          <div className="grid grid-cols-[1fr_110px] gap-2">
            <Field label="Price" error={priceError}><Input required inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} placeholder="150" /></Field>
            <Field label="Currency">
              <Select value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value as Currency })}>
                <option value="KES">KES</option>
                <option value="USDC">USDC</option>
              </Select>
            </Field>
          </div>
        </div>
        <Field label="Description (optional)"><Input maxLength={600} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Field>
        <Field label="Photo URL (optional)" hint="https only. Photo uploads come later."><Input type="url" value={form.photo} onChange={(e) => setForm({ ...form, photo: e.target.value })} placeholder="https://…" /></Field>
        {booking ? (
          <div className="grid gap-4 rounded-input border border-border p-4 sm:grid-cols-4">
            <Field label={`Deposit (${form.currency})`} hint="Refundable"><Input inputMode="decimal" value={form.deposit} onChange={(e) => setForm({ ...form, deposit: e.target.value })} placeholder="0" /></Field>
            <Field label="Free cancel until" hint="hours before start"><Input inputMode="numeric" value={form.freeCancelHours} onChange={(e) => setForm({ ...form, freeCancelHours: e.target.value.replace(/D/g, '') })} /></Field>
            <Field label="Late refund" hint="% of price"><Input inputMode="numeric" value={form.lateRefundPct} onChange={(e) => setForm({ ...form, lateRefundPct: e.target.value.replace(/D/g, '') })} /></Field>
            <Field label="Damage cap" hint="% of deposit"><Input inputMode="numeric" value={form.damageCapPct} onChange={(e) => setForm({ ...form, damageCapPct: e.target.value.replace(/D/g, '') })} /></Field>
          </div>
        ) : null}
        <p className="text-xs text-muted-foreground">
          {booking ? 'Price is per night (stays) or per day (rentals). One booking at a time per listing; add options for more units.' : 'Customers pay in USDC; KES prices convert at checkout at a live rate locked for 10 minutes.'}
        </p>
        <ErrorNote error={create.error} />
        <div><Button type="submit" loading={create.isPending}>Add listing</Button></div>
      </form>
    </Card>
  );
}

// ---------- Settings: profile and payout wallet ----------

function Settings({ m }: { m: MyMerchant }) {
  const qc = useQueryClient();
  const accounts = useGetWalletAccounts();
  const wallet = findEvmAccount(accounts.data);
  const [form, setForm] = React.useState({ name: m.merchant.name, phone: m.merchant.phone, description: m.merchant.description ?? '' });
  const save = useMutation({
    mutationFn: () =>
      unwrap(api.PATCH('/v1/merchant', { params: { header: { 'If-Match': String(m.merchant.version) } }, body: { name: form.name, phone: form.phone, description: form.description } })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['merchant'] }),
  });
  const isOwner = m.role === 'owner';

  return (
    <div className="grid gap-6">
      <BusinessAccountCard m={m} isOwner={isOwner} />
      <PersonalWalletCard m={m} wallet={wallet?.address} isOwner={isOwner} />

      <Card>
        <h2 className="font-heading text-xl font-black">Business profile</h2>
        <form
          className="mt-4 grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Field label="Business name"><Input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} disabled={m.role === 'staff'} /></Field>
          <Field label="Phone"><Input required value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} disabled={m.role === 'staff'} /></Field>
          <Field label="Description"><Input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} disabled={m.role === 'staff'} /></Field>
          <ErrorNote error={save.error} />
          {m.role !== 'staff' ? <div><Button type="submit" loading={save.isPending}>Save profile</Button></div> : null}
        </form>
      </Card>
    </div>
  );
}

/** Challenge from the API → the wallet signs the exact message → the API verifies it. No funds move. */
async function verifyPayout(address: string, sign: (message: string) => Promise<string>) {
  const ch = await unwrap(api.POST('/v1/merchant/payout-wallet/challenge', { body: { address } }));
  const signature = await sign(ch.message);
  return unwrap(api.POST('/v1/merchant/payout-wallet', { body: { challengeId: ch.challengeId, signature } }));
}

/**
 * LIVE: the merchant's Dynamic business account. It owns a wallet of its own (separate from the
 * member's personal one), which becomes the payout wallet once it signs the API's challenge.
 */
function BusinessAccountCard({ m, isOwner }: { m: MyMerchant; isOwner: boolean }) {
  const qc = useQueryClient();
  const [walletAddress, setWalletAddress] = React.useState<string>();
  const setup = useMutation({
    mutationFn: async () => {
      const ba = await ensureBusinessAccount(m.merchant.id, m.merchant.name);
      setWalletAddress(ba.walletAddress);
      if (m.merchant.businessAccountId !== ba.businessAccountId) {
        await unwrap(api.POST('/v1/merchant/business-account', { body: { businessAccountId: ba.businessAccountId } }));
      }
      if (m.merchant.payoutWallet !== ba.walletAddress.toLowerCase() && m.merchant.pendingPayoutWallet !== ba.walletAddress.toLowerCase()) {
        await verifyPayout(ba.walletAddress, (message) => signWithAddress(ba.walletAddress, message));
      }
      return ba;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['merchant'] }),
  });
  const linked = !!m.merchant.businessAccountId;
  return (
    <Card>
      <h2 className="flex items-center gap-2 font-heading text-xl font-black"><Icon icon={Building03Icon} size={20} /> Business account</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        A Dynamic business account holds your shop&apos;s own wallet, separate from anyone&apos;s personal wallet. Customer payments are held by the SideQuest treasury and then released to this wallet.
      </p>
      <dl className="mt-4 grid gap-2 text-sm">
        <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Business account</dt><dd className="font-mono">{m.merchant.businessAccountId ? shortAddress(m.merchant.businessAccountId) : 'Not set up'}</dd></div>
        <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Payout wallet</dt><dd className="font-mono">{m.merchant.payoutWallet ? shortAddress(m.merchant.payoutWallet) : 'None yet'}</dd></div>
        {m.merchant.pendingPayoutWallet ? (
          <div className="flex justify-between gap-4">
            <dt className="text-muted-foreground">Change pending</dt>
            <dd className="font-mono">{shortAddress(m.merchant.pendingPayoutWallet)} from {new Date(m.merchant.pendingPayoutEffectiveAt!).toLocaleString()}</dd>
          </div>
        ) : null}
        {walletAddress ? <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Business wallet</dt><dd className="font-mono">{shortAddress(walletAddress)}</dd></div> : null}
      </dl>
      {isOwner ? (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button icon={Building03Icon} loading={setup.isPending} onClick={() => setup.mutate()}>
            {linked ? 'Check business wallet' : 'Create business account'}
          </Button>
          <span className="text-xs text-muted-foreground">Creates the account and its wallet, then signs a message to prove it. No funds move.</span>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Only the owner manages the business account.</p>
      )}
      <div className="mt-3"><ErrorNote error={setup.error} /></div>
      <p className="mt-4 text-xs text-muted-foreground">Inviting managers and staff to the business account arrives with the team tools.</p>
    </Card>
  );
}

/** Fallback: use the member's own embedded wallet as the payout wallet. */
function PersonalWalletCard({ m, wallet, isOwner }: { m: MyMerchant; wallet?: string; isOwner: boolean }) {
  const qc = useQueryClient();
  const verify = useMutation({
    mutationFn: async () => {
      if (!wallet) throw new Error('Your wallet is still being set up. Try again in a moment.');
      return verifyPayout(wallet, async (message) => (await signWithWallet(message)).signature);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['merchant'] }),
  });
  const same = !!wallet && m.merchant.payoutWallet === wallet.toLowerCase();
  return (
    <Card>
      <h2 className="flex items-center gap-2 font-heading text-lg font-black"><Icon icon={Wallet01Icon} size={18} /> Your personal wallet</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {wallet ? <span className="font-mono">{shortAddress(wallet)}</span> : 'Setting up…'} · If the business account is not available on your Dynamic plan, you can receive payouts here instead.
      </p>
      {isOwner && !same ? (
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="outline" loading={verify.isPending} disabled={!wallet} onClick={() => verify.mutate()}>Use my personal wallet for payouts</Button>
          {m.merchant.payoutWallet ? <span className="text-xs text-muted-foreground">A change takes effect after 24 hours.</span> : null}
        </div>
      ) : same ? <p className="mt-3 text-sm text-success">Payouts go to this wallet.</p> : null}
      <div className="mt-3"><ErrorNote error={verify.error} /></div>
    </Card>
  );
}
