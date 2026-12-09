import * as React from 'react';
import { Linking, Pressable, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import type { TriggerRef as PopoverTriggerRef } from '@rn-primitives/popover';
import { router } from 'expo-router';
import { parseFriendLink } from '@sidequest/shared';
import * as Clipboard from 'expo-clipboard';
import { isAddress, type Address } from 'viem';
import {
  ArrowDownLeft01Icon,
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  Coins01Icon,
  Copy01Icon,
  QrCodeIcon,
  ScanIcon,
  SentIcon,
  Store01Icon,
  Ticket01Icon,
  Wallet01Icon,
  ZapIcon,
  ViewIcon,
  ViewOffSlashIcon,
} from '@hugeicons/core-free-icons';
import { useBalanceHidden } from '@/hooks/use-balance-hidden';
import { Badge } from '@/components/ui/badge';
import { Button, IconButton } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { parsePaymentQr, requestScan } from '@/services/scan';
import { Dialog } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { PressableScale } from '@/components/ui/pressable-scale';
import { Separator } from '@/components/ui/misc';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { SimulatedTag } from '@/components/shared/section';
import { useAppStore } from '@/hooks/use-app-store';
import { cn, formatUsdc, shortAddress } from '@/lib/utils';
import type { Transaction } from '@/services/types';
import { arcClient, simulateTransfer, validateTransfer } from '@/services/wallet';
import { sendArcUsdc } from '@/services/dynamic-client';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { explorerTx } from '@/constants/arc';
import { colors, shadow } from '@/theme/tokens';

/** Compact balance for the Home header. */
export function WalletPill({ balance, onPress }: { balance?: number; onPress?: () => void }) {
  const signedOut = balance === undefined;
  const [hidden] = useBalanceHidden();
  return (
    <PressableScale onPress={onPress} accessibilityLabel={signedOut ? 'Sign in to create your wallet' : hidden ? 'Wallet, balance hidden' : `Wallet balance ${formatUsdc(balance)} USDC`} className="h-10 flex-row items-center gap-1.5 rounded-full bg-secondary pl-2 pr-3">
      <View className="h-6 w-6 items-center justify-center rounded-full bg-primary">
        <Icon icon={Wallet01Icon} size={13} color="primaryForeground" strokeWidth={2} />
      </View>
      <Text variant="label" className="font-lato-black text-white">
        {signedOut ? 'Sign in' : hidden ? '••••' : formatUsdc(balance)}
      </Text>
      <Text variant="meta" className="text-slate-foreground">
        {signedOut ? '' : 'USDC'}
      </Text>
    </PressableScale>
  );
}

/** Wallet card on the Me tab. Prominent, but one card — not a banking dashboard. */
export function BalanceCard({
  balance,
  address,
  loading,
  error,
  onRetry,
  onSend,
  onReceive,
}: {
  /** undefined until the first successful read. */
  balance?: number;
  address: string;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  onSend: () => void;
  onReceive: () => void;
}) {
  const [hidden, toggleHidden] = useBalanceHidden();
  const [whole, cents] = hidden ? ['••••', '••'] : balance === undefined ? ['—', '——'] : formatUsdc(balance).split('.');
  const [copied, setCopied] = React.useState(false);
  return (
    <View className="mx-5 overflow-hidden rounded-promo bg-secondary p-5" style={shadow.md}>
      <View pointerEvents="none" className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary opacity-[0.12]" />
      <View className="flex-row items-center justify-between">
        <View className="flex-row items-center gap-2">
          <Text variant="label" className="text-slate-foreground">
            Wallet · Arc Testnet
          </Text>
          <Pressable
            onPress={toggleHidden}
            accessibilityRole="button"
            accessibilityLabel={hidden ? 'Show balance' : 'Hide balance'}
            hitSlop={10}
            className="h-7 w-7 items-center justify-center rounded-full bg-slate active:opacity-70"
          >
            <Icon icon={hidden ? ViewOffSlashIcon : ViewIcon} size={14} color="slateForeground" />
          </Pressable>
        </View>
        <Pressable
          onPress={async () => {
            await Clipboard.setStringAsync(address);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          accessibilityRole="button"
          accessibilityLabel="Copy wallet address"
          hitSlop={8}
          className="flex-row items-center gap-1 rounded-full bg-slate px-2 py-1 active:opacity-70"
        >
          <Icon icon={copied ? CheckmarkCircle02Icon : Copy01Icon} size={12} color="slateForeground" />
          <Text variant="meta" className="text-slate-foreground">
            {copied ? 'Copied' : shortAddress(address)}
          </Text>
        </Pressable>
      </View>
      <View className={cn('mt-3 flex-row items-end', loading && 'opacity-40')}>
        <Text variant="hero" tone="inverse">
          {whole}
        </Text>
        <Text variant="h2" className="mb-1 text-slate-foreground">
          .{cents}
        </Text>
        <Text variant="bodyStrong" className="mb-1.5 ml-2 text-primary">
          USDC
        </Text>
      </View>
      {error && !loading ? (
        <Pressable onPress={onRetry} accessibilityRole="button" className="mt-1 self-start active:opacity-70">
          <Text variant="caption" className="text-slate-foreground">
            {balance === undefined ? 'Couldn’t read your balance from Arc.' : 'Balance may be out of date.'} <Text variant="caption" className="text-primary underline">Retry</Text>
          </Text>
        </Pressable>
      ) : null}
      <View className="mt-5 flex-row gap-3">
        <Button label="Send" leftIcon={ArrowUpRight01Icon} className="flex-1" onPress={onSend} />
        <Button label="Receive" leftIcon={ArrowDownLeft01Icon} variant="glass" className="flex-1" onPress={onReceive} />
      </View>
    </View>
  );
}

const txMeta: Record<Transaction['kind'], { icon: typeof SentIcon; label: string }> = {
  sent: { icon: ArrowUpRight01Icon, label: 'Sent' },
  received: { icon: ArrowDownLeft01Icon, label: 'Received' },
  reward: { icon: ZapIcon, label: 'Quest reward' },
  merchant: { icon: Store01Icon, label: 'Merchant' },
  ticket: { icon: Ticket01Icon, label: 'Ticket' },
};

export function TransactionRow({ tx }: { tx: Transaction }) {
  const m = txMeta[tx.kind];
  const positive = tx.amountUsdc > 0;
  return (
    <View className="min-h-14 flex-row items-center gap-3 py-2">
      <View className={cn('h-10 w-10 items-center justify-center rounded-full', positive ? 'bg-primary' : 'bg-muted')}>
        <Icon icon={m.icon} size="standard" color="foreground" />
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong" numberOfLines={1}>
          {tx.counterparty}
        </Text>
        <Text variant="caption" tone="muted">
          {m.label} · {new Date(tx.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
          {tx.status === 'pending' ? ' · pending' : ''}
        </Text>
      </View>
      <Text variant="bodyStrong" className={cn('font-lato-black', positive ? 'text-success' : 'text-foreground')}>
        {positive ? '+' : '−'}
        {formatUsdc(Math.abs(tx.amountUsdc))}
      </Text>
    </View>
  );
}

/**
 * Generic "you are about to pay" confirmation. Used for transfers, paid quests and tickets.
 * Nothing moves until the user taps Confirm.
 */
export function PaymentConfirmDialog({
  open,
  onOpenChange,
  title,
  recipient,
  amount,
  balance,
  onConfirm,
  live = false,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title: string;
  recipient: string;
  amount: number;
  balance: number;
  onConfirm: () => Promise<void> | void;
  /** True when confirming sends a real on-chain transaction. */
  live?: boolean;
}) {
  const [busy, setBusy] = React.useState(false);
  const rows = [
    { k: 'To', v: recipient },
    { k: 'Amount', v: `${formatUsdc(amount)} USDC` },
    { k: 'Network fee', v: 'Paid in USDC · est. < 0.01' },
    { k: 'Balance after', v: `${formatUsdc(balance - amount)} USDC` },
  ];
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !busy && onOpenChange(o)}
      title={title}
      description="Check the details. Payments on Arc can’t be reversed."
      icon={
        <View className="h-14 w-14 items-center justify-center rounded-full bg-primary">
          <Icon icon={Coins01Icon} size="action" color="primaryForeground" />
        </View>
      }
      footer={
        <>
          <Button
            label={`Confirm ${formatUsdc(amount)} USDC`}
            size="lg"
            fullWidth
            loading={busy}
            onPress={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          />
          <Button label="Cancel" variant="ghost" fullWidth disabled={busy} onPress={() => onOpenChange(false)} />
        </>
      }
    >
      <View className="rounded-input bg-muted px-4 py-1">
        {rows.map((r, i) => (
          <React.Fragment key={r.k}>
            {i ? <Separator /> : null}
            <View className="flex-row justify-between py-2.5">
              <Text variant="caption" tone="muted">
                {r.k}
              </Text>
              <Text variant="label" numberOfLines={1} className="ml-4 flex-1 text-right">
                {r.v}
              </Text>
            </View>
          </React.Fragment>
        ))}
      </View>
      {live ? (
        <Text variant="caption" tone="muted" className="mt-3 text-center">
          Live · Arc Testnet
        </Text>
      ) : (
        <SimulatedTag className="mt-3 self-center" />
      )}
    </Dialog>
  );
}

/**
 * Send USDC: form sheet → confirmation dialog → submit → success.
 * LIVE when the user is signed in with a Dynamic wallet (0x recipients only);
 * otherwise the demo balance and a SIMULATED transfer are used.
 */
export function SendSheet({
  open,
  onOpenChange,
  initialTo,
  initialAmount,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  /** Pre-fill from a scanned QR. The user still reviews and confirms before anything is sent. */
  initialTo?: string;
  initialAmount?: string;
}) {
  const { state, dispatch } = useAppStore();
  const wallet = useArcWallet();
  const live = wallet.status === 'ready';
  const available = live ? (wallet.balance ?? 0) : state.me.balanceUsdc;

  const [to, setTo] = React.useState('');
  const [amount, setAmount] = React.useState('');
  const [error, setError] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);
  const [doneHash, setDoneHash] = React.useState<string | null>(null);
  const [doneLive, setDoneLive] = React.useState(false);
  const value = Number(amount.replace(',', '.'));

  // Reset when the sheet closes and apply any QR pre-fill when it opens (state adjusted during
  // render rather than in an effect, so there is no extra render with stale values).
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    setTo(open ? (initialTo ?? '') : '');
    setAmount(open ? (initialAmount ?? '') : '');
    setError(null);
    setDoneHash(null);
  }

  const scan = async () => {
    const raw = await requestScan();
    if (!raw) return;
    const parsed = parsePaymentQr(raw);
    if (!parsed) return setError('That QR code is not a wallet address or payment link.');
    setError(null);
    setTo(parsed.address);
    if (parsed.amount) setAmount(parsed.amount);
  };

  const review = () => {
    const recipient = to.trim();
    let err = validateTransfer({ to: recipient, amountUsdc: value }, available);
    if (!err && live && !isAddress(recipient)) err = 'Live sends need a 0x address — @username lookup is coming soon';
    if (!err && live && wallet.address && recipient.toLowerCase() === wallet.address.toLowerCase()) err = 'That is your own address';
    setError(err);
    if (!err) setConfirming(true);
  };

  const submit = async () => {
    const recipient = to.trim();
    try {
      if (live && wallet.account) {
        const hash = await sendArcUsdc(wallet.account, recipient as Address, value);
        await arcClient.waitForTransactionReceipt({ hash }).catch(() => {});
        wallet.refreshBalance();
        setDoneLive(true);
        setDoneHash(hash);
      } else {
        const res = await simulateTransfer({ to: recipient, amountUsdc: value });
        dispatch({ type: 'wallet/debit', amount: value, tx: { id: res.hash, kind: 'sent', counterparty: recipient, amountUsdc: -value, at: new Date().toISOString(), status: 'confirmed', hash: res.hash } });
        setDoneLive(false);
        setDoneHash(res.hash);
      }
      setConfirming(false);
    } catch (e) {
      setConfirming(false);
      setError(e instanceof Error ? e.message.split('\n')[0] : 'Transfer failed');
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange} snapPoints={[520]} title="Send USDC" scrollable>
        <View className="gap-4 px-5">
          {doneHash ? (
            <View className="items-center py-6">
              <View className="h-16 w-16 items-center justify-center rounded-full bg-primary">
                <Icon icon={CheckmarkCircle02Icon} size={32} color="primaryForeground" />
              </View>
              <Text variant="h2" className="mt-4">
                Sent {formatUsdc(value)} USDC
              </Text>
              <Text variant="caption" tone="muted" className="mt-1">
                to {shortAddress(to.trim())} · {shortAddress(doneHash)}
              </Text>
              {doneLive ? (
                <Button label="View on ArcScan" variant="ghost" size="sm" className="mt-2" onPress={() => Linking.openURL(explorerTx(doneHash))} />
              ) : (
                <SimulatedTag className="mt-3 self-center" />
              )}
              <Button label="Done" className="mt-6 w-full" onPress={() => onOpenChange(false)} />
            </View>
          ) : (
            <>
              <Input
                label="Recipient"
                placeholder={live ? '0x address' : '@username or 0x address'}
                autoCapitalize="none"
                autoCorrect={false}
                value={to}
                onChangeText={setTo}
                leftIcon={Wallet01Icon}
                right={
                  <Pressable onPress={scan} accessibilityRole="button" accessibilityLabel="Scan a QR code" hitSlop={10} className="h-9 w-9 items-center justify-center rounded-control bg-muted active:opacity-70">
                    <Icon icon={ScanIcon} size="standard" color="foreground" />
                  </Pressable>
                }
              />
              <Input
                label="Amount"
                placeholder="0.00"
                keyboardType="decimal-pad"
                value={amount}
                onChangeText={setAmount}
                right={<Text variant="label" tone="muted">USDC</Text>}
                hint={`Available: ${formatUsdc(available)} USDC${live ? ' · Arc Testnet' : ' · demo balance'}`}
                error={error ?? undefined}
              />
              <Button label="Review" size="lg" fullWidth onPress={review} />
            </>
          )}
        </View>
      </Sheet>
      <PaymentConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title="Send USDC"
        recipient={live ? shortAddress(to.trim()) : to.trim()}
        amount={value || 0}
        balance={available}
        live={live}
        onConfirm={submit}
      />
    </>
  );
}

/** Scannable QR for a wallet address (raw 0x address — the format every wallet's scanner reads). */
export function AddressQr({ address, size = 176 }: { address: string; size?: number }) {
  return (
    <View className="rounded-promo border border-border bg-white p-3" accessibilityRole="image" accessibilityLabel={`QR code for ${shortAddress(address)}`}>
      <QRCode value={address} size={size} color={colors.secondary} backgroundColor="#FFFFFF" ecl="M" />
    </View>
  );
}

/**
 * Me header: shadcn Popover with the user's address QR, copy, and a scanner that
 * pre-fills Send from a friend's QR (never sends on its own).
 */
export function AddressQrPopover() {
  const { state } = useAppStore();
  const wallet = useArcWallet();
  const live = wallet.status === 'ready' && !!wallet.address;
  const address = wallet.address ?? state.me.walletAddress;
  const [copied, setCopied] = React.useState(false);
  const [send, setSend] = React.useState<{ to: string; amount?: string } | null>(null);
  const [scanError, setScanError] = React.useState<string | null>(null);
  const popover = React.useRef<PopoverTriggerRef>(null);

  const scan = async () => {
    popover.current?.close();
    setScanError(null);
    const raw = await requestScan();
    if (!raw) return;
    const friend = parseFriendLink(raw);
    if (friend) return router.push({ pathname: '/u/[username]', params: { username: friend } });
    const parsed = parsePaymentQr(raw);
    if (!parsed) return setScanError(raw);
    setSend({ to: parsed.address, amount: parsed.amount });
  };

  return (
    <>
      <Popover>
        <PopoverTrigger ref={popover} asChild>
          <IconButton icon={QrCodeIcon} label="My QR code" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 items-center">
          <View className="w-full flex-row items-center justify-between">
            <Text variant="h3">My wallet</Text>
            {live ? <Badge label="Arc Testnet" variant="outline" /> : <SimulatedTag />}
          </View>
          <View className="mt-3">
            <AddressQr address={address} size={168} />
          </View>
          <Text variant="bodyStrong" className="mt-3">
            @{state.me.username}
          </Text>
          <Text variant="caption" tone="muted" className="mt-0.5 text-center" selectable>
            {address}
          </Text>
          <View className="mt-4 w-full flex-row gap-2">
            <Button
              label={copied ? 'Copied' : 'Copy'}
              leftIcon={copied ? CheckmarkCircle02Icon : Copy01Icon}
              variant="outline"
              size="sm"
              className="flex-1"
              onPress={async () => {
                await Clipboard.setStringAsync(address);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            />
            <Button label="Scan" leftIcon={ScanIcon} variant="secondary" size="sm" className="flex-1" onPress={scan} />
          </View>
          <Text variant="meta" tone="muted" className="mt-3 text-center">
            Only send USDC on Arc Testnet to this address.
          </Text>
        </PopoverContent>
      </Popover>

      <SendSheet open={!!send} onOpenChange={(o) => !o && setSend(null)} initialTo={send?.to} initialAmount={send?.amount} />
      <Dialog
        open={!!scanError}
        onOpenChange={(o) => !o && setScanError(null)}
        title="Not a wallet code"
        description="This QR code doesn't contain a wallet address or payment link."
        footer={<Button label="OK" fullWidth onPress={() => setScanError(null)} />}
      >
        <Text variant="caption" tone="muted" className="text-center" numberOfLines={4} selectable>
          {scanError}
        </Text>
      </Dialog>
    </>
  );
}

export function ReceiveSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { state } = useAppStore();
  const wallet = useArcWallet();
  const address = wallet.address ?? state.me.walletAddress;
  const [copied, setCopied] = React.useState(false);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} snapPoints={[480]} title="Receive USDC" scrollable>
      <View className="items-center px-5">
        <AddressQr address={address} size={176} />
        <Text variant="h3" className="mt-4">
          @{state.me.username}
        </Text>
        <Text variant="caption" tone="muted" className="mt-1 text-center" selectable>
          {address}
        </Text>
        <Button
          label={copied ? 'Copied' : 'Copy address'}
          leftIcon={copied ? CheckmarkCircle02Icon : Copy01Icon}
          variant="outline"
          size="sm"
          className="mt-3"
          onPress={async () => {
            await Clipboard.setStringAsync(address);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        />
        <Text variant="caption" tone="muted" className="mt-3 text-center">
          Only send USDC on Arc Testnet to this address.
        </Text>
        {wallet.status !== 'ready' ? <SimulatedTag className="mt-3 self-center" /> : null}
      </View>
    </Sheet>
  );
}

/**
 * Wallet block for the Me tab. Shows the LIVE Dynamic wallet when signed in,
 * otherwise an invitation to create one.
 */
export function WalletSection() {
  const wallet = useArcWallet();
  const [sendOpen, setSendOpen] = React.useState(false);
  const [receiveOpen, setReceiveOpen] = React.useState(false);

  if (wallet.status === 'ready' && wallet.address) {
    return (
      <>
        <BalanceCard
          balance={wallet.balance}
          address={wallet.address}
          loading={wallet.balanceLoading}
          error={!!wallet.balanceError}
          onRetry={() => wallet.refreshBalance()}
          onSend={() => setSendOpen(true)}
          onReceive={() => setReceiveOpen(true)}
        />
        <View className="mx-5 mt-2 flex-row items-center justify-between">
          <Text variant="caption" tone="muted" numberOfLines={1} className="flex-1">
            {wallet.email ? `Signed in as ${wallet.email}` : 'Signed in'} · Live on Arc Testnet
          </Text>
          <Button label="Sign out" variant="ghost" size="sm" loading={wallet.signingOut} onPress={() => wallet.signOut()} />
        </View>
        <SendSheet open={sendOpen} onOpenChange={setSendOpen} />
        <ReceiveSheet open={receiveOpen} onOpenChange={setReceiveOpen} />
      </>
    );
  }

  const busy = wallet.status === 'loading' || wallet.status === 'creating';
  return (
    <View className="mx-5 overflow-hidden rounded-promo bg-secondary p-5" style={shadow.md}>
      <View pointerEvents="none" className="absolute -right-16 -top-20 h-56 w-56 rounded-full bg-primary opacity-[0.12]" />
      <View className="h-11 w-11 items-center justify-center rounded-full bg-primary">
        <Icon icon={Wallet01Icon} size="standard" color="primaryForeground" />
      </View>
      <Text variant="h2" tone="inverse" className="mt-4">
        {wallet.status === 'verify-device' ? 'Verify this device' : wallet.status === 'creating' ? 'Setting up your wallet…' : 'Create your wallet'}
      </Text>
      <Text variant="caption" className="mt-1 text-slate-foreground">
        {wallet.status === 'verify-device'
          ? `We emailed ${wallet.email ?? 'you'} a link to approve this phone. Open it here to unlock your wallet.`
          : wallet.status === 'error'
          ? 'Could not reach the wallet service. Check your connection and try again.'
          : 'Earn quest rewards and pay in USDC on Arc. Sign in with email — no seed phrase.'}
      </Text>
      {wallet.status === 'verify-device' ? (
        <Button label="Sign out" variant="glass" className="mt-5" loading={wallet.signingOut} onPress={() => wallet.signOut()} />
      ) : (
      <Button
        label={wallet.status === 'creating' ? 'Creating wallet' : 'Sign in with email'}
        className="mt-5"
        loading={busy}
        disabled={busy}
        onPress={() => router.push('/sign-in')}
      />
      )}
    </View>
  );
}
