import * as React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import QRCode from 'react-native-qrcode-svg';
import { Ticket01Icon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { useMyVouchers } from '@/hooks/use-chain-quests';
import { apiErrorMessage } from '@/hooks/use-social';
import { colors } from '@/theme/tokens';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/**
 * LIVE (Phase 5): rewards from businesses for finishing their sponsored quests. Show the QR (or read the
 * code out) at the counter; the business redeems it once. Goods or discounts, not money.
 */
export function VouchersScreen() {
  const vouchers = useMyVouchers();
  const [open, setOpen] = React.useState<string | null>(null);
  const list = vouchers.data ?? [];

  return (
    <Page title="Vouchers">
      <Text tone="muted">Finish a Sponsored quest to earn a reward from the business. Each code works once.</Text>
      {vouchers.isError ? <Text tone="muted">{apiErrorMessage(vouchers.error)}</Text> : null}
      {vouchers.isSuccess && list.length === 0 ? (
        <Card className="items-center gap-3 p-6">
          <Icon icon={Ticket01Icon} size={40} color="mutedForeground" />
          <Text variant="bodyStrong">No vouchers yet</Text>
          <Text tone="muted" className="text-center">Look for quests marked Sponsored on Home.</Text>
          <Button label="Find prize quests" variant="outline" className="rounded-full" onPress={() => router.push('/')} />
        </Card>
      ) : null}
      {list.map((v) => {
        const ready = v.state === 'ready';
        const shown = open === v.id && ready;
        return (
          <Card key={v.id} className="gap-3 p-4" style={{ opacity: ready ? 1 : 0.6 }}>
            <View className="flex-row items-start gap-3">
              <View className="flex-1">
                <Text variant="h3">{v.title}</Text>
                <Text tone="muted">{v.merchantName} · from “{v.questTitle}”</Text>
              </View>
              <Badge label={ready ? 'Ready' : v.state === 'redeemed' ? 'Used' : 'Expired'} variant={ready ? 'primary' : 'outline'} />
            </View>
            {shown ? (
              <View className="items-center gap-3 rounded-card bg-white p-5">
                <QRCode value={v.code} size={200} color={colors.secondary} backgroundColor="#FFFFFF" ecl="M" />
                <Text variant="h3" style={{ letterSpacing: 4, color: colors.secondary }} accessibilityLabel={`Code ${v.code.split('').join(' ')}`}>
                  {v.code}
                </Text>
              </View>
            ) : null}
            <Text variant="caption" tone="muted">
              {v.state === 'redeemed' ? `Used ${day(v.redeemedAt!)}` : `Good until ${day(v.expiresAt)}`}
            </Text>
            {ready ? (
              <Button label={shown ? 'Hide code' : 'Show at the counter'} variant={shown ? 'outline' : 'primary'} className="rounded-full" onPress={() => setOpen(shown ? null : v.id)} />
            ) : null}
          </Card>
        );
      })}
    </Page>
  );
}
