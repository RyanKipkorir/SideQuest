import * as React from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { CheckmarkCircle02Icon, Copy01Icon, Share08Icon } from '@hugeicons/core-free-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { SimulatedTag } from '@/components/shared/section';
import { AddressQr } from '@/components/wallet/wallet';
import { useAppStore } from '@/hooks/use-app-store';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useServerProfile } from '@/hooks/use-server-profile';

/**
 * Receive USDC: your QR (your Arc wallet address, readable by any wallet's scanner) and your username, which
 * other SideQuest players can type on their Send page instead. LIVE when signed in; demo data otherwise.
 */
export function ReceiveScreen() {
  return (
    <Page title="Receive">
      <ReceiveCard />
    </Page>
  );
}

/** The QR, username and copy/share buttons; also the "Arc address" half of Deposit. */
export function ReceiveCard() {
  const { state } = useAppStore();
  const wallet = useArcWallet();
  const server = useServerProfile();
  const live = wallet.status === 'ready' && !!wallet.address;
  const address = wallet.address ?? state.me.walletAddress;
  const username = server.data?.username ?? state.me.username;
  const [copied, setCopied] = React.useState<'address' | 'username' | null>(null);

  const copy = async (what: 'address' | 'username', value: string) => {
    await Clipboard.setStringAsync(value);
    setCopied(what);
    setTimeout(() => setCopied(null), 1500);
  };

  return (
    <>
      <Card className="items-center gap-4 p-6">
        {live ? <Badge label="Arc Testnet" variant="outline" /> : <SimulatedTag />}
        <AddressQr address={address} size={232} />
        <View className="items-center">
          <Text variant="hero">@{username}</Text>
          <Text variant="caption" tone="muted" className="mt-1 text-center" selectable>
            {address}
          </Text>
        </View>
        <View className="w-full flex-row gap-2">
          <Button
            label={copied === 'username' ? 'Copied' : 'Copy username'}
            leftIcon={copied === 'username' ? CheckmarkCircle02Icon : Copy01Icon}
            variant="outline"
            className="flex-1 rounded-full"
            onPress={() => copy('username', `@${username}`)}
          />
          <Button
            label={copied === 'address' ? 'Copied' : 'Copy address'}
            leftIcon={copied === 'address' ? CheckmarkCircle02Icon : Copy01Icon}
            variant="outline"
            className="flex-1 rounded-full"
            onPress={() => copy('address', address)}
          />
        </View>
        <Button
          label="Share"
          leftIcon={Share08Icon}
          className="w-full rounded-full"
          onPress={() => Share.share({ message: `Send me USDC on SideQuest: @${username}\nArc Testnet address: ${address}` }).catch(() => {})}
        />
      </Card>
      <Text variant="caption" tone="muted" className="text-center">
        SideQuest friends can send to @{username}. From another wallet, scan the QR or use the address. Only send USDC on Arc Testnet.
      </Text>
    </>
  );
}
