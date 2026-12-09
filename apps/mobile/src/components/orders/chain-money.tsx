import { Alert02Icon, Wallet01Icon } from '@hugeicons/core-free-icons';
import { formatUsdc } from '@sidequest/shared';
import * as React from 'react';
import { Alert, View } from 'react-native';
import { Section } from '@/components/shared/section';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useChainConfig, useClaimable, useWithdraw } from '@/hooks/use-orders';
import { apiErrorMessage } from '@/hooks/use-social';

/** LIVE: shown while Authority.paused() is true. New payments are blocked; withdrawals and refunds stay open. */
export function PaymentsPausedBanner({ className }: { className?: string }) {
  const cfg = useChainConfig();
  if (!cfg.data?.paused) return null;
  return (
    <View className={`flex-row items-start gap-2 rounded-card border border-moderate bg-card p-3 ${className ?? ''}`} accessibilityRole="alert">
      <Icon icon={Alert02Icon} size="small" color="warning" />
      <Text variant="caption" className="flex-1">
        SideQuest payments are paused for now. Nothing new can be paid; your refunds and withdrawals still work.
      </Text>
    </View>
  );
}

/**
 * LIVE, Arc Testnet: refunds and returned deposits wait in the PaymentVault / DepositEscrow until you
 * withdraw them (the contracts never push money). One button per contract, each with a confirm step.
 */
export function WithdrawCard() {
  const wallet = useArcWallet();
  const cfg = useChainConfig();
  const balances = useClaimable(wallet.address);
  const withdraw = useWithdraw();
  const [error, setError] = React.useState<string>();
  const rows = (
    [
      { which: 'vault', label: 'Order refunds', contract: cfg.data?.contracts.paymentVault, amount: balances.data?.vault ?? 0n },
      { which: 'escrow', label: 'Booking refunds and deposits', contract: cfg.data?.contracts.depositEscrow, amount: balances.data?.escrow ?? 0n },
    ] as const
  ).filter((r) => r.contract && r.amount > 0n);
  if (!rows.length) return null;

  const confirm = (r: (typeof rows)[number]) =>
    Alert.alert(
      `Withdraw ${formatUsdc(r.amount)} USDC?`,
      `${r.label} go from the SideQuest contract on Arc Testnet to your wallet. A small network fee is paid in USDC.`,
      [
        { text: 'Not now', style: 'cancel' },
        {
          text: 'Withdraw',
          onPress: () => {
            if (!wallet.account) return setError('Your wallet is still being set up.');
            setError(undefined);
            withdraw.mutateAsync({ walletAccount: wallet.account, contract: r.contract!, which: r.which }).catch((e) => setError(apiErrorMessage(e)));
          },
        },
      ],
    );

  return (
    <Section className="gap-2 rounded-card border border-border bg-card p-4">
      <View className="flex-row items-center gap-2">
        <Icon icon={Wallet01Icon} size="small" />
        <Text variant="bodyStrong">Ready to withdraw</Text>
      </View>
      {rows.map((r) => (
        <View key={r.which} className="flex-row items-center justify-between gap-2">
          <View className="flex-1">
            <Text variant="label">{formatUsdc(r.amount)} USDC</Text>
            <Text variant="caption" tone="muted">
              {r.label}
            </Text>
          </View>
          <Button size="sm" label="Withdraw" loading={withdraw.isPending && withdraw.variables?.which === r.which} onPress={() => confirm(r)} />
        </View>
      ))}
      {error ? (
        <Text variant="caption" tone="destructive">
          {error}
        </Text>
      ) : null}
    </Section>
  );
}
