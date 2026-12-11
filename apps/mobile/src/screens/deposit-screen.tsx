import * as React from 'react';
import { ActivityIndicator, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { attachFlowSource, type Chain } from '@dynamic-labs-sdk/client';
import { CheckmarkCircle02Icon, Copy01Icon, InformationCircleIcon } from '@hugeicons/core-free-icons';
import type { components } from '@sidequest/shared/api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { ChipGroup } from '@/components/ui/controls';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList } from '@/components/ui/tabs';
import { Text } from '@/components/ui/text';
import { Page } from '@/components/shared/page';
import { AddressQr } from '@/components/wallet/wallet';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useAuthToken } from '@/hooks/use-server-profile';
import { api } from '@/services/api';
import { apiErrorMessage, unwrap } from '@/hooks/use-social';
import { dynamicClient } from '@/services/dynamic-client';
import { ReceiveCard } from './receive-screen';

type Payin = components['schemas']['PayinView'];
type FlowConfig = components['schemas']['FlowConfigView'];

/**
 * Deposit: two ways in.
 * - Arc address (LIVE): your QR and username, for USDC on Arc Testnet.
 * - Any token (LIVE once Dynamic enables Flow): pay with any supported token on any supported chain;
 *   Dynamic swaps and settles USDC to your own wallet, and its webhooks report the status.
 */
export function DepositScreen() {
  const [tab, setTab] = React.useState('arc');
  return (
    <Page title="Deposit">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList
          value={tab}
          tabs={[
            { value: 'arc', label: 'Arc address' },
            { value: 'flow', label: 'Any token' },
          ]}
        />
        <TabsContent value="arc" className="mt-3 gap-3">
          <ReceiveCard />
        </TabsContent>
        <TabsContent value="flow" className="mt-3 gap-3">
          <PayIn />
        </TabsContent>
      </Tabs>
    </Page>
  );
}

const PRESETS = ['10', '25', '50', '100'] as const;
type Step = 'amount' | 'source' | 'pay';

const STATUS_COPY: Record<Payin['status'], { title: string; body: string }> = {
  pending: { title: 'Waiting for your payment', body: 'Send the token to the address below. We update this as soon as Dynamic sees it.' },
  settling: { title: 'Payment received · settling', body: 'Dynamic is converting it and sending USDC to your wallet.' },
  completed: { title: 'USDC delivered', body: 'It is in your wallet.' },
  failed: { title: 'The payment did not go through', body: 'Nothing was settled. If you sent funds, Dynamic refunds them to your wallet address.' },
};

/** Pay in with any token: amount → chain → a deposit address to send to → live status from webhooks. */
function PayIn() {
  const token = useAuthToken();
  const wallet = useArcWallet();
  const qc = useQueryClient();
  const config = useQuery({
    queryKey: ['payins-config'],
    queryFn: () => unwrap(api.GET('/v1/payins/config')) as Promise<FlowConfig>,
    staleTime: 60_000,
  });
  const [step, setStep] = React.useState<Step>('amount');
  const [preset, setPreset] = React.useState<string>('25');
  const [custom, setCustom] = React.useState('');
  const [chainId, setChainId] = React.useState<string | null>(null);
  const [active, setActive] = React.useState<{ flowId: string; depositAddress: string; chainLabel: string } | null>(null);
  const [copied, setCopied] = React.useState(false);

  const amount = Number(custom || preset);
  const cfg = config.data;
  const chains = cfg?.sourceChains ?? [];
  const chain = chains.find((c) => c.chainId === chainId) ?? chains[0];
  const amountOk = !!cfg && Number.isFinite(amount) && amount >= cfg.minUsd && amount <= cfg.maxUsd;

  // The API records the states Dynamic's webhooks report; poll it while the pay-in is open.
  const status = useQuery({
    queryKey: ['payin', active?.flowId],
    enabled: !!active && !!token,
    queryFn: () => unwrap(api.GET('/v1/me/payins/{flowId}', { params: { path: { flowId: active!.flowId } } })) as Promise<Payin>,
    refetchInterval: (q) => (q.state.data && ['completed', 'failed'].includes(q.state.data.status) ? false : 5000),
  });
  React.useEffect(() => {
    if (status.data?.status === 'completed') {
      wallet.refreshBalance();
      qc.invalidateQueries({ queryKey: ['payins'] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status.data?.status]);

  const start = useMutation({
    mutationFn: async () => {
      if (!chain) throw new Error('No chain to pay from.');
      if (!wallet.address) throw new Error('Set up your wallet first.');
      const payin = (await unwrap(api.POST('/v1/me/payins', { body: { amountUsd: amount } }))) as Payin;
      // Ask Dynamic for a one-time deposit address on the chain the player pays from. Refunds go to their own wallet.
      const res = await attachFlowSource(
        { flowId: payin.flowId, sourceType: 'deposit_address', fromChainName: chain.chainName as Chain, fromChainId: chain.chainId, refundAddress: wallet.address },
        dynamicClient,
      );
      if (!res.flow.depositAddress) throw new Error('Dynamic did not return a deposit address. Try again.');
      return { flowId: payin.flowId, depositAddress: res.flow.depositAddress, chainLabel: chain.label };
    },
    onSuccess: (r) => {
      setActive(r);
      setStep('pay');
    },
  });

  if (!token) {
    return <Note text="Sign in to pay in with any token." />;
  }
  if (config.isLoading) {
    return (
      <Card className="items-center p-8">
        <ActivityIndicator />
      </Card>
    );
  }
  if (!cfg?.enabled) {
    return (
      <Note
        title="Pay in with any token · coming soon"
        text="This uses Dynamic Flow, which Dynamic turns on for each app. Until then, deposit USDC on Arc with the Arc address tab."
      />
    );
  }

  if (step === 'pay' && active) {
    const s = status.data?.status ?? 'pending';
    const copy = STATUS_COPY[s];
    return (
      <>
        <Card className="items-center gap-4 p-6">
          <Badge label={`$${amount.toFixed(2)} from ${active.chainLabel}`} variant="outline" />
          {s === 'completed' ? (
            <View className="h-20 w-20 items-center justify-center rounded-full bg-primary">
              <Icon icon={CheckmarkCircle02Icon} size={40} color="primaryForeground" />
            </View>
          ) : (
            <AddressQr address={active.depositAddress} size={208} />
          )}
          <View className="items-center">
            <Text variant="h3" className="text-center">{copy.title}</Text>
            <Text variant="caption" tone="muted" className="mt-1 text-center">{copy.body}</Text>
          </View>
          {s !== 'completed' && s !== 'failed' ? (
            <>
              <Text variant="caption" className="text-center" selectable>
                {active.depositAddress}
              </Text>
              <Button
                label={copied ? 'Copied' : 'Copy deposit address'}
                leftIcon={copied ? CheckmarkCircle02Icon : Copy01Icon}
                variant="outline"
                className="w-full rounded-full"
                onPress={async () => {
                  await Clipboard.setStringAsync(active.depositAddress);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                }}
              />
              <View className="flex-row items-center gap-2">
                <ActivityIndicator size="small" />
                <Text variant="meta" tone="muted">Checking every few seconds</Text>
              </View>
            </>
          ) : null}
          {status.data?.settlementTxHash ? (
            <Text variant="meta" tone="muted" selectable>Settlement tx {status.data.settlementTxHash.slice(0, 10)}…</Text>
          ) : null}
          {s === 'completed' || s === 'failed' ? (
            <Button
              label="Done"
              className="w-full rounded-full"
              onPress={() => {
                setActive(null);
                setStep('amount');
              }}
            />
          ) : null}
        </Card>
        <Text variant="caption" tone="muted" className="text-center">
          Send only on {active.chainLabel}. USDC is settled on {cfg.settlementChainLabel} to your wallet {wallet.address?.slice(0, 6)}…{wallet.address?.slice(-4)}.
        </Text>
      </>
    );
  }

  return (
    <>
      <Card className="gap-4 p-5">
        <Text variant="label" tone="muted">
          STEP {step === 'amount' ? 1 : 2} OF 3 · {step === 'amount' ? 'AMOUNT' : 'PAY FROM'}
        </Text>
        {step === 'amount' ? (
          <>
            <Text variant="h3">How much do you want to add?</Text>
            <ChipGroup
              value={custom ? ('' as (typeof PRESETS)[number]) : (preset as (typeof PRESETS)[number])}
              onChange={(v) => {
                setPreset(v);
                setCustom('');
              }}
              options={PRESETS.map((p) => ({ value: p, label: `$${p}` }))}
            />
            <Input
              label="Or type an amount (USD)"
              keyboardType="decimal-pad"
              value={custom}
              onChangeText={(t) => setCustom(t.replace(/[^0-9.]/g, ''))}
              placeholder={`${cfg.minUsd}–${cfg.maxUsd}`}
              error={custom && !amountOk ? `Between $${cfg.minUsd} and $${cfg.maxUsd}` : undefined}
            />
            <Button label="Next" className="rounded-full" disabled={!amountOk} onPress={() => setStep('source')} />
          </>
        ) : (
          <>
            <Text variant="h3">Which chain are you paying from?</Text>
            <Text variant="caption" tone="muted">
              Any supported token on that chain works. Dynamic converts it to USDC for you.
            </Text>
            <ChipGroup
              value={chain?.chainId ?? ''}
              onChange={setChainId}
              options={chains.map((c) => ({ value: c.chainId, label: c.label }))}
            />
            {start.error ? (
              <Text variant="caption" className="text-destructive">{apiErrorMessage(start.error, 'Could not start the payment. Try again.')}</Text>
            ) : null}
            <View className="flex-row gap-2">
              <Button label="Back" variant="outline" className="flex-1 rounded-full" onPress={() => setStep('amount')} />
              <Button label={`Get address · $${amount.toFixed(2)}`} className="flex-[2] rounded-full" loading={start.isPending} onPress={() => start.mutate()} />
            </View>
          </>
        )}
      </Card>
      <Text variant="caption" tone="muted" className="text-center">
        Settles as USDC on {cfg.settlementChainLabel}, not Arc. Powered by Dynamic Flow · no funds move until you send them.
      </Text>
      <RecentPayins />
    </>
  );
}

function RecentPayins() {
  const list = useQuery({
    queryKey: ['payins'],
    queryFn: () => unwrap(api.GET('/v1/me/payins')) as Promise<Payin[]>,
  });
  if (!list.data?.length) return null;
  return (
    <Card className="gap-2 p-4">
      <Text variant="label" tone="muted">RECENT PAY-INS</Text>
      {list.data.slice(0, 5).map((p) => (
        <View key={p.id} className="flex-row items-center justify-between">
          <Text variant="body">${p.amountUsd}</Text>
          <Text variant="caption" tone="muted">
            {STATUS_COPY[p.status].title}
          </Text>
        </View>
      ))}
    </Card>
  );
}

function Note({ title, text }: { title?: string; text: string }) {
  return (
    <Card className="flex-row gap-3 p-5">
      <Icon icon={InformationCircleIcon} color="mutedForeground" />
      <View className="flex-1">
        {title ? <Text variant="bodyStrong">{title}</Text> : null}
        <Text variant="caption" tone="muted" className={title ? 'mt-1' : undefined}>
          {text}
        </Text>
      </View>
    </Card>
  );
}
