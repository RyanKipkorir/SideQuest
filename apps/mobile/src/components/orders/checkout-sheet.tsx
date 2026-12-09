import { fromMinorUnits, shareTimeLeft, type Currency } from '@sidequest/shared';
import { router } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';
import { SimulatedTag } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { ChipGroup } from '@/components/ui/controls';
import { Input } from '@/components/ui/input';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { PaymentsPausedBanner } from '@/components/orders/chain-money';
import { newOrderKey, useChainConfig, useCreateOrder, useSimulatePayment, type Order } from '@/hooks/use-orders';
import { useServerProfile } from '@/hooks/use-server-profile';
import { apiErrorMessage } from '@/hooks/use-social';
import { payOrderOnChain } from '@/services/order-payments';

export type CheckoutListing = {
  id: string;
  name: string;
  type: 'food' | 'water' | 'stay' | 'rental';
  priceMinor: string;
  currency: string;
  depositMinor?: string;
  freeCancelHours?: number | null;
  lateRefundPct?: number | null;
};

const usdc = (minor: string) => fromMinorUnits(minor, 'USDC');
const dayStart = (offset: number) => {
  const d = new Date();
  d.setHours(14, 0, 0, 0); // check-in / pick-up at 14:00
  d.setDate(d.getDate() + offset);
  return d;
};

/**
 * Checkout in two steps. 1: pick quantity or dates, get a quote (locked 10 min, nothing paid).
 * 2: confirm the exact USDC amount, then pay. Payments are SIMULATED until the SideQuest contracts are
 * deployed (the API says which); on chain the wallet approves and pays the vault/escrow (LIVE, moves funds).
 */
export function CheckoutSheet({ listing, merchantName, onClose }: { listing: CheckoutListing; merchantName: string; onClose: () => void }) {
  const me = useServerProfile();
  const wallet = useArcWallet();
  const chain = useChainConfig();
  const create = useCreateOrder();
  const simulate = useSimulatePayment();
  const booking = listing.type === 'stay' || listing.type === 'rental';
  const [qty, setQty] = React.useState(1);
  const [startIn, setStartIn] = React.useState('1');
  const [length, setLength] = React.useState('1');
  const [note, setNote] = React.useState('');
  const [order, setOrder] = React.useState<Order>();
  const [paying, setPaying] = React.useState(false);
  const [error, setError] = React.useState<string>();
  const key = React.useRef(newOrderKey());

  if (me.status === 'signed-out') {
    return (
      <Sheet open onOpenChange={(o) => !o && onClose()} title={listing.name} snapPoints={[0.4]}>
        <View className="gap-3 px-5 pb-6">
          <Text tone="muted">Sign in to order. Payments come from your SideQuest wallet.</Text>
          <Button label="Sign in" onPress={() => (onClose(), router.push('/onboarding'))} />
        </View>
      </Sheet>
    );
  }

  const quote = async () => {
    setError(undefined);
    try {
      const startsAt = booking ? dayStart(Number(startIn)) : undefined;
      const endsAt = startsAt ? new Date(startsAt.getTime() + Number(length) * 86_400_000 - 3 * 3_600_000) : undefined; // out by 11:00
      const o = await create.mutateAsync({
        key: key.current,
        listingId: listing.id,
        quantity: qty,
        startsAt: startsAt?.toISOString(),
        endsAt: endsAt?.toISOString(),
        note: note.trim() || undefined,
      });
      setOrder(o);
    } catch (err) {
      key.current = newOrderKey(); // a changed request needs a new key
      setError(apiErrorMessage(err));
    }
  };

  const pay = async () => {
    if (!order) return;
    if (order.payment.mode === 'chain' && chain.data?.paused) return setError('SideQuest payments are paused right now. Nothing was charged.');
    setError(undefined);
    setPaying(true);
    try {
      if (order.payment.mode === 'simulated') await simulate.mutateAsync(order.id);
      else {
        if (!wallet.account) throw new Error('Your wallet is still being set up.');
        await payOrderOnChain(wallet.account, order);
      }
      onClose();
      router.push('/orders');
    } catch (err) {
      setError(apiErrorMessage(err));
    } finally {
      setPaying(false);
    }
  };

  const price = `${fromMinorUnits(listing.priceMinor, listing.currency as Currency)} ${listing.currency}`;
  return (
    <Sheet open onOpenChange={(o) => !o && !paying && onClose()} title={order ? 'Confirm payment' : listing.name} snapPoints={[0.78]} scrollable>
      <View className="gap-4 px-5 pb-6">
        <PaymentsPausedBanner />
        {!order ? (
          <>
            <Text tone="muted">
              {merchantName} · {price}
              {booking ? (listing.type === 'stay' ? ' a night' : ' a day') : ''}
            </Text>
            {booking ? (
              <>
                <View>
                  <Text variant="label" className="mb-2">
                    {listing.type === 'stay' ? 'Check in' : 'Pick up'}
                  </Text>
                  <ChipGroup value={startIn} onChange={setStartIn} options={[{ value: '0', label: 'Today' }, { value: '1', label: 'Tomorrow' }, { value: '2', label: 'In 2 days' }, { value: '7', label: 'Next week' }]} />
                </View>
                <View>
                  <Text variant="label" className="mb-2">
                    {listing.type === 'stay' ? 'Nights' : 'Days'}
                  </Text>
                  <ChipGroup value={length} onChange={setLength} options={['1', '2', '3', '5', '7'].map((v) => ({ value: v, label: v }))} />
                </View>
                {listing.depositMinor && listing.depositMinor !== '0' ? (
                  <Text variant="caption" tone="muted">
                    Refundable deposit {fromMinorUnits(listing.depositMinor, listing.currency as Currency)} {listing.currency}. Free cancellation until{' '}
                    {listing.freeCancelHours ?? 24} h before; after that {listing.lateRefundPct ?? 50}% back.
                  </Text>
                ) : (
                  <Text variant="caption" tone="muted">
                    Free cancellation until {listing.freeCancelHours ?? 24} h before; after that {listing.lateRefundPct ?? 50}% back.
                  </Text>
                )}
              </>
            ) : (
              <View>
                <Text variant="label" className="mb-2">
                  Quantity
                </Text>
                <ChipGroup value={String(qty)} onChange={(v) => setQty(Number(v))} options={['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v }))} />
              </View>
            )}
            <Input placeholder="Note for the business (optional)" value={note} onChangeText={setNote} maxLength={280} />
            <Button size="lg" label="Get quote" loading={create.isPending} onPress={quote} />
            <Text variant="caption" tone="muted">
              Nothing is paid yet. The price is locked for 10 minutes.
            </Text>
          </>
        ) : (
          <>
            {order.payment.mode === 'simulated' ? <SimulatedTag className="self-start" /> : null}
            <View className="rounded-card bg-muted p-4">
              <Row label={order.title} value={order.kind === 'booking' ? `${order.quantity} × ${order.startsAt ? new Date(order.startsAt).toLocaleDateString() : ''}` : `× ${order.quantity}`} />
              {order.currency === 'KES' ? <Row label="Price" value={`${fromMinorUnits(order.subtotalMinor, 'KES')} KES`} /> : null}
              {order.rate ? <Row label="Rate" value={`${order.rate} KES = 1 USDC`} muted /> : null}
              <Row label={order.kind === 'booking' ? 'Booking' : 'Payment'} value={`${usdc(order.paymentMinor)} USDC`} />
              {order.depositMinor !== '0' ? <Row label="Refundable deposit" value={`${usdc(order.depositMinor)} USDC`} /> : null}
              <View className="my-2 h-px bg-border" />
              <Row label="You pay" value={`${order.amountUsdc} USDC`} strong />
              <Row label="To" value={`SideQuest vault for ${order.merchantName}`} muted />
              <Row label="Network" value="Arc Testnet" muted />
              <Row label="Quote" value={shareTimeLeft(new Date(order.payment.expiresAt)).replace('left', 'to pay')} muted />
            </View>
            <Text variant="caption" tone="muted">
              {order.payment.mode === 'simulated'
                ? 'Simulated: the payment contracts are not deployed yet, so no transaction is sent and no funds move.'
                : 'Your wallet approves this exact amount, then pays the SideQuest vault. The business is paid when it hands over your order.'}
            </Text>
            <Button
              size="lg"
              label={order.payment.mode === 'simulated' ? `Pay ${order.amountUsdc} USDC (simulated)` : `Pay ${order.amountUsdc} USDC`}
              loading={paying}
              onPress={pay}
            />
            <Button variant="ghost" label="Not now" disabled={paying} onPress={onClose} />
          </>
        )}
        {error ? (
          <Text variant="caption" tone="destructive">
            {error}
          </Text>
        ) : null}
      </View>
    </Sheet>
  );
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <View className="flex-row items-center justify-between gap-3 py-1">
      <Text variant={strong ? 'bodyStrong' : 'caption'} tone={muted ? 'muted' : 'default'} className="flex-1" numberOfLines={1}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'label'} tone={muted ? 'muted' : 'default'} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
