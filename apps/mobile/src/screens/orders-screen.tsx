import { ArrowLeft01Icon, DeliveryBox01Icon } from '@hugeicons/core-free-icons';
import { fromMinorUnits } from '@sidequest/shared';
import { router } from 'expo-router';
import * as React from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { EmptyState, Section, SimulatedTag } from '@/components/shared/section';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { PaymentsPausedBanner, WithdrawCard } from '@/components/orders/chain-money';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { ORDER_STATUS_LABEL, useCancelBookingOnChain, useCancelOrder, useClaimRefund, useOrders, type Order } from '@/hooks/use-orders';
import { apiErrorMessage } from '@/hooks/use-social';
import { colors } from '@/theme/tokens';

/** LIVE: your orders and bookings, newest first. Status updates every 10 s while any is moving. */
export function OrdersScreen() {
  const orders = useOrders();
  const cancel = useCancelOrder();
  const cancelOnChain = useCancelBookingOnChain();
  const refund = useClaimRefund();
  const wallet = useArcWallet();
  const [error, setError] = React.useState<string>();
  const fail = (e: unknown) => setError(apiErrorMessage(e));
  // "Now" for policy checks: when the list was last fetched (it refreshes every 10 s while orders move).
  const now = orders.dataUpdatedAt;

  /** Every money step asks first. On-chain bookings are cancelled from the wallet; the policy decides the refund. */
  const onCancel = (o: Order) => {
    setError(undefined);
    if (o.payment.mode === 'chain' && o.status !== 'awaiting_payment') {
      const free = o.freeCancelUntil && now < Date.parse(o.freeCancelUntil);
      Alert.alert(
        'Cancel this booking?',
        free
          ? 'You are inside the free-cancellation window: the escrow refunds everything to your SideQuest balance.'
          : `Past the free window: you get ${o.lateRefundPct ?? 0}% of the price back plus your whole deposit.`,
        [
          { text: 'Keep booking', style: 'cancel' },
          {
            text: 'Cancel booking',
            style: 'destructive',
            onPress: () => (wallet.account ? cancelOnChain.mutateAsync({ walletAccount: wallet.account, order: o }).catch(fail) : fail(new Error('Your wallet is still being set up.'))),
          },
        ],
      );
      return;
    }
    cancel.mutateAsync(o.id).catch(fail);
  };
  const onRefund = (o: Order) =>
    Alert.alert('Claim your refund?', `${o.amountUsdc} USDC goes back to your SideQuest balance in the vault. Then withdraw it to your wallet.`, [
      { text: 'Not now', style: 'cancel' },
      {
        text: 'Claim refund',
        onPress: () => (wallet.account ? refund.mutateAsync({ walletAccount: wallet.account, orderId: o.id }).catch(fail) : fail(new Error('Your wallet is still being set up.'))),
      },
    ]);

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
      <View className="flex-row items-center justify-between px-5" style={{ paddingTop: 8 }}>
        <IconButton icon={ArrowLeft01Icon} label="Back" onPress={() => router.back()} />
        <Text variant="h2" accessibilityRole="header">
          Orders
        </Text>
        <View className="h-10 w-10" />
      </View>
      <ScrollView
        contentContainerStyle={{ padding: 20, paddingBottom: 32, gap: 12 }}
        refreshControl={<RefreshControl refreshing={orders.isRefetching} onRefresh={() => void orders.refetch()} tintColor={colors.primary} />}
      >
        <PaymentsPausedBanner />
        <WithdrawCard />
        {error ? (
          <Text variant="caption" tone="destructive">
            {error}
          </Text>
        ) : null}
        {orders.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : orders.isError ? (
          <EmptyState icon={DeliveryBox01Icon} title="Couldn't load your orders" body={apiErrorMessage(orders.error)} />
        ) : !orders.data?.length ? (
          <EmptyState icon={DeliveryBox01Icon} title="No orders yet" body="Order food and water or book a stay from a business on the Explore map." />
        ) : (
          orders.data.map((o) => (
            <OrderCard
              key={o.id}
              order={o}
              cancelling={(cancel.isPending && cancel.variables === o.id) || (cancelOnChain.isPending && cancelOnChain.variables?.order.id === o.id)}
              refunding={refund.isPending && refund.variables?.orderId === o.id}
              onCancel={() => onCancel(o)}
              onRefund={() => onRefund(o)}
              now={now}
            />
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function OrderCard({ order: o, onCancel, cancelling, onRefund, refunding, now }: { order: Order; onCancel: () => void; cancelling: boolean; onRefund: () => void; refunding: boolean; now: number }) {
  const beforeStart = !o.startsAt || now < Date.parse(o.startsAt);
  const canCancel = o.status === 'awaiting_payment' || (o.kind === 'booking' && (o.status === 'paid' || o.status === 'accepted') && beforeStart);
  // A declined on-chain purchase still held in the vault: the customer submits the refund attestation.
  const canRefund = o.payment.mode === 'chain' && o.kind === 'purchase' && o.status === 'declined' && o.chainState === 'held';
  const tone = o.status === 'completed' ? 'easy' : o.status === 'declined' || o.status === 'needs_review' ? 'hard' : 'outline';
  return (
    <Section className="rounded-card border border-border bg-card p-4">
      <View className="flex-row items-start justify-between gap-2">
        <View className="flex-1">
          <Text variant="bodyStrong" numberOfLines={1}>
            {o.title}
          </Text>
          <Text variant="caption" tone="muted" numberOfLines={1}>
            {o.merchantName} · {o.locationName}
          </Text>
        </View>
        {o.payment.mode === 'simulated' ? <SimulatedTag /> : null}
      </View>
      <View className="mt-2 flex-row flex-wrap items-center gap-2">
        <Badge label={ORDER_STATUS_LABEL[o.status]} variant={tone} />
        <Text variant="label">{o.amountUsdc} USDC</Text>
        {o.startsAt ? (
          <Text variant="caption" tone="muted">
            {new Date(o.startsAt).toLocaleDateString()} → {o.endsAt ? new Date(o.endsAt).toLocaleDateString() : ''}
          </Text>
        ) : null}
      </View>
      {o.refundMinor !== '0' ? (
        <Text variant="caption" className="mt-1">
          Refund due: {fromMinorUnits(o.refundMinor, 'USDC')} USDC
        </Text>
      ) : null}
      {o.declineReason ? (
        <Text variant="caption" tone="muted" className="mt-1">
          “{o.declineReason}”
        </Text>
      ) : null}
      {o.chainState === 'refunded' || o.chainState === 'declined' || o.chainState === 'cancelled' || o.chainState === 'reclaimed' ? (
        <Text variant="caption" tone="muted" className="mt-1">
          Refund is in your SideQuest balance: withdraw it above.
        </Text>
      ) : null}
      {canRefund ? <Button className="mt-3" size="sm" label="Claim refund" loading={refunding} onPress={onRefund} /> : null}
      {canCancel ? <Button className="mt-3" size="sm" variant="outline" label={o.status === 'awaiting_payment' ? 'Cancel' : 'Cancel booking'} loading={cancelling} onPress={onCancel} /> : null}
    </Section>
  );
}
