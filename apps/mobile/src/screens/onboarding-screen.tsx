import * as React from 'react';
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Linking, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowLeft01Icon,
  AtIcon,
  BirthdayCakeIcon,
  CheckmarkCircle02Icon,
  Location01Icon,
  Mail01Icon,
  Search01Icon,
  ShieldKeyIcon,
  Tick02Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { useSendEmailOTP, useUser, useVerifyOTP } from '@dynamic-labs-sdk/react-hooks';
import { logout } from '@dynamic-labs-sdk/client';

import { Flag } from '@/components/ui/flag';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { countries } from '@/constants/countries';
import { usePlayerAge, useSetBirthDate } from '@/hooks/use-age';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { useSaveProfile } from '@/hooks/use-app-store';
import { MIN_PLAYER_AGE, birthDateSchema } from '@sidequest/shared';
import { useServerProfile } from '@/hooks/use-server-profile';
import { apiErrorMessage, useClaimUsername, useUpdateProfile, useUsernameAvailability } from '@/hooks/use-social';
import { useLocationAccess } from '@/hooks/use-location';
import { cn, shortAddress } from '@/lib/utils';
import { connectExternalWallet, dynamicClient } from '@/services/dynamic-client';
import { photos } from '@/services/mock-data';
import { API_URL } from '@/services/api';
import { colors, fonts } from '@/theme/tokens';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[a-z0-9_]{3,20}$/;
const INK = '#161411'; // the logo's background, so photo, gradient and splash read as one surface

const SLIDES = [
  {
    key: 'account',
    label: 'Account',
    title: 'Start\nYour Quest',
    body: 'Sign in with email and we set up an Arc wallet for you — or connect the wallet you already use.',
    image: photos.hikers,
  },
  {
    key: 'username',
    label: 'Username',
    title: 'Claim\nYour Name',
    body: 'Friends find you, invite you and send you USDC with it. It is permanent once claimed.',
    image: photos.hellsGateRoad,
  },
  {
    key: 'age',
    label: 'Age',
    title: 'Quests\nThat Fit',
    body: 'Your birth date picks quests that suit your age. Only you see it, and it is set once.',
    image: photos.hikers,
  },
  {
    key: 'country',
    label: 'Country',
    title: 'Pick Your\nHome Turf',
    body: 'We use it for nearby quests, local events and your Explorer Passport.',
    image: photos.savanna,
  },
  {
    key: 'location',
    label: 'Location',
    title: 'Unlock\nThe Map',
    body: 'See quests around you and check in at checkpoints. Location is only used while the app is open.',
    image: photos.cyclingSunset,
  },
] as const;

/** Step indices, so adding a step never means hunting for numbers. */
const STEP = { account: 0, username: 1, age: 2, country: 3, location: 4 } as const;

function errorMessage(err: unknown) {
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Please try again.';
}

/**
 * First-run flow, one full-bleed photo per step: sign in (email or WalletConnect) → username → country →
 * location access. A single rounded NEXT button drives each step; it becomes SEND CODE / VERIFY / ALLOW
 * when that is the step's next action.
 */
export function OnboardingScreen() {
  const insets = useSafeAreaInsets();
  const saveProfile = useSaveProfile();
  const location = useLocationAccess();
  const account = useAccountFlow();

  const [step, setStep] = React.useState(0);
  const [typedUsername, setUsername] = React.useState<string>();
  const [usernameError, setUsernameError] = React.useState<string>();
  const [countryState, setCountry] = React.useState<string>();
  const country = countryState;
  const [saving, setSaving] = React.useState(false);
  const [countryError, setCountryError] = React.useState<string>();
  const playerAge = usePlayerAge();
  const setBirthDate = useSetBirthDate();
  const [dob, setDob] = React.useState({ d: '', m: '', y: '' });
  const [ageError, setAgeError] = React.useState<string>();

  React.useEffect(() => {
    Image.prefetch(SLIDES.map((s) => s.image)).catch(() => {});
    // Wake the API early (free hosting sleeps when idle) so the username claim is not the first request.
    fetch(`${API_URL}/health`).catch(() => {});
  }, []);

  // Until the user types one, suggest their Dynamic username (if they set one), else one from their email.
  const dynamicName = (account.user as { username?: string | null } | undefined)?.username?.toLowerCase() ?? '';
  const suggested = USERNAME_RE.test(dynamicName)
    ? dynamicName
    : account.user?.email
    ? account.user.email
        .split('@')[0]
        .toLowerCase()
        .replace(/[^a-z0-9_]/g, '')
        .slice(0, 20)
    : '';
  // LIVE when signed in: the username is claimed on the server (wallet signature) and is permanent.
  // Demo mode keeps it on the device only.
  const live = !!account.user;
  const server = useServerProfile();
  const claimUsername = useClaimUsername();
  const updateProfile = useUpdateProfile();
  const claimed = live ? (server.data?.username ?? null) : null;
  const username = claimed ?? typedUsername ?? suggested;
  // Only check names once the account has loaded: a returning player already owns theirs.
  const availability = useUsernameAvailability(live && server.status === 'synced' && !claimed ? username : '');
  const unavailable = availability.data && !availability.data.available ? availability.data.reason : undefined;

  const finish = async (countryArg?: string) => {
    const country = countryArg ?? countryState;
    if (!country) return setStep(STEP.country);
    setSaving(true);
    try {
      if (live && server.data && server.data.country !== country) {
        // Optimistic concurrency: on a stale version, reload once and retry.
        await updateProfile.mutateAsync({ version: server.data.version, country }).catch(async () => {
          const fresh = await server.refetch();
          if (fresh.data) await updateProfile.mutateAsync({ version: fresh.data.version, country });
        });
      }
      await saveProfile(username, country);
      router.replace('/');
    } catch (err) {
      setUsernameError(undefined);
      setCountryError(apiErrorMessage(err, 'Could not save your country. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  /**
   * After sign-in. A known email already has a SideQuest account: skip the steps it has done (username,
   * birth date, country) and go straight in. New accounts continue to the username step.
   */
  const continueAfterSignIn = React.useCallback(() => {
    const me = server.data;
    if (!live || !me?.username) return setStep(STEP.username);
    if (me.country) setCountry(me.country);
    if (!me.birthDate) return setStep(STEP.age);
    if (!me.country) return setStep(STEP.country);
    if (location.access !== 'granted') return setStep(STEP.location);
    finish(me.country);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [live, server.data, location.access]);

  // A returning player moves on by themselves once their account has loaded.
  const autoContinued = React.useRef(false);
  React.useEffect(() => {
    if (step !== STEP.account || !account.ready || server.status !== 'synced' || !server.data?.username) return;
    if (autoContinued.current) return;
    autoContinued.current = true;
    continueAfterSignIn();
  }, [step, account.ready, server.status, server.data?.username, continueAfterSignIn]);

  const usernameHint = !live
    ? 'Lowercase letters, numbers and _ · demo mode keeps it on this phone'
    : server.status === 'loading'
      ? 'Checking your account…'
      : server.status === 'error'
        ? 'Could not reach SideQuest. Check your connection and try again.'
        : claimed
      ? 'Yours for good. Usernames never change.'
      : unavailable === 'taken'
        ? undefined
        : availability.isFetching
          ? 'Checking…'
          : availability.data?.available
            ? `@${availability.data.username} is free. Claiming is permanent: your wallet signs (no funds move).`
            : 'Lowercase letters, numbers and _ · permanent once claimed';

  // What the big button says and does on this step.
  let primary: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean };
  if (step === STEP.account) {
    if (account.ready && live && server.status === 'loading') primary = { label: 'Loading your account', loading: true, disabled: true, onPress: () => {} };
    else if (account.ready && live && server.status === 'error') primary = { label: 'Try again', onPress: () => server.refetch() };
    else if (account.ready) primary = { label: claimed ? 'Welcome back' : 'Next', onPress: continueAfterSignIn };
    else if (account.wc) primary = { label: 'Open wallet', onPress: account.openWallet };
    else if (account.otp) primary = { label: 'Verify', onPress: account.verify, loading: account.verifying };
    else primary = { label: 'Send code', onPress: account.send, loading: account.sending };
  } else if (step === STEP.username) {
    if (live && server.status === 'error') {
      primary = { label: 'Try again', onPress: () => server.refetch() };
    } else if (claimed) {
      primary = { label: 'Next', onPress: () => setStep(STEP.age) };
    } else if (live) {
      primary = {
        label: 'Claim',
        loading: claimUsername.isPending,
        disabled: username.trim().length < 3 || !!unavailable || server.status === 'loading',
        onPress: async () => {
          const u = username.trim().toLowerCase();
          if (!USERNAME_RE.test(u)) return setUsernameError('3–20 characters: lowercase letters, numbers and _ only.');
          setUsernameError(undefined);
          try {
            await claimUsername.mutateAsync(u);
            setStep(STEP.age);
          } catch (err) {
            setUsernameError(apiErrorMessage(err, 'Could not claim that username. Try again.'));
          }
        },
      };
    } else {
      primary = {
        label: 'Next',
        disabled: username.trim().length < 3,
        onPress: () => {
          const u = username.trim().toLowerCase();
          if (!USERNAME_RE.test(u)) return setUsernameError('3–20 characters: lowercase letters, numbers and _ only.');
          setUsernameError(undefined);
          setUsername(u);
          setStep(STEP.age);
        },
      };
    }
  } else if (step === STEP.age) {
    if (playerAge.locked) {
      primary = { label: 'Next', onPress: () => setStep(STEP.country) };
    } else {
      primary = {
        label: 'Next',
        loading: setBirthDate.isPending,
        disabled: !dob.d || !dob.m || dob.y.length !== 4,
        onPress: async () => {
          const date = `${dob.y}-${dob.m.padStart(2, '0')}-${dob.d.padStart(2, '0')}`;
          const check = birthDateSchema.safeParse(date);
          if (!check.success) return setAgeError(check.error.issues[0]?.message ?? 'Check the date.');
          setAgeError(undefined);
          try {
            await setBirthDate.mutateAsync(date);
            setStep(STEP.country);
          } catch (err) {
            setAgeError(apiErrorMessage(err, 'Could not save your birth date. Try again.'));
          }
        },
      };
    }
  } else if (step === STEP.country) {
    primary = { label: 'Next', disabled: !country, onPress: () => setStep(STEP.location) };
  } else {
    primary =
      location.access === 'granted'
        ? { label: 'Start', onPress: () => finish(), loading: saving }
        : { label: location.access === 'blocked' ? 'Open settings' : 'Allow', onPress: () => location.request() };
  }

  const slide = SLIDES[step];
  const Body = step === STEP.country ? View : ScrollView; // the country list scrolls on its own

  return (
    <SafeAreaView edges={['left', 'right']} className="flex-1" style={{ backgroundColor: INK }}>
      <StatusBar style="light" />
      <Image source={{ uri: slide.image }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" transition={450} />
      <LinearGradient
        colors={['rgba(22,20,17,0.35)', 'rgba(22,20,17,0.15)', 'rgba(22,20,17,0.85)', INK]}
        locations={[0, 0.25, 0.55, 0.8]}
        style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
        pointerEvents="none"
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        {/* Top bar */}
        <View className="flex-row items-center justify-between px-5" style={{ paddingTop: insets.top + 8 }}>
          {step > 0 ? (
            <Pressable
              onPress={() => setStep((s) => s - 1)}
              accessibilityRole="button"
              accessibilityLabel="Back"
              hitSlop={8}
              className="h-10 w-10 items-center justify-center rounded-full bg-white/15 active:opacity-70"
            >
              <Icon icon={ArrowLeft01Icon} size="standard" color="white" />
            </Pressable>
          ) : (
            <View className="h-10 w-10" />
          )}
          <Image source={require('../../assets/logo.jpg')} style={{ width: 36, height: 36, borderRadius: 10 }} contentFit="cover" accessibilityLabel="SideQuest" />
        </View>

        <Body
          className="flex-1"
          {...(step === STEP.country
            ? { style: { justifyContent: 'flex-end', paddingHorizontal: 24, paddingTop: 12 } }
            : {
                contentContainerStyle: { flexGrow: 1, justifyContent: 'flex-end', paddingHorizontal: 24, paddingTop: 12 },
                keyboardShouldPersistTaps: 'handled' as const,
                showsVerticalScrollIndicator: false,
              })}
        >
          <Text variant="label" className="text-primary">
            STEP {step + 1} OF {SLIDES.length} · {slide.label.toUpperCase()}
          </Text>
          <Text accessibilityRole="header" className="mt-2 text-white" style={{ fontFamily: fonts.display, fontSize: 46, lineHeight: 52 }}>
            {slide.title}
          </Text>
          <Text variant="caption" className="mt-3 text-white/70" style={{ maxWidth: 320 }}>
            {slide.body}
          </Text>

          <View className="mt-6">
            {step === STEP.account ? <AccountStep account={account} /> : null}
            {step === STEP.username ? (
              <Input
                appearance="dark"
                leftIcon={AtIcon}
                placeholder="explorer_254"
                value={username}
                editable={!claimed && !claimUsername.isPending}
                onChangeText={(t) => {
                  setUsername(t.toLowerCase().replace(/\s/g, ''));
                  setUsernameError(undefined);
                }}
                autoCapitalize="none"
                autoCorrect={false}
                maxLength={20}
                returnKeyType="next"
                onSubmitEditing={primary.onPress}
                error={
                  usernameError ??
                  (unavailable === 'taken' ? 'That username is taken.' : unavailable === 'reserved' ? 'That username is reserved.' : undefined)
                }
                hint={usernameError ? undefined : usernameHint}
                accessibilityLabel="Username"
              />
            ) : null}
            {step === STEP.age ? (
              playerAge.locked ? (
                <Text variant="body" className="text-white">
                  Age {playerAge.age} · set. Contact support to correct it.
                </Text>
              ) : (
                <AgeStep value={dob} onChange={(v) => (setDob(v), setAgeError(undefined))} error={ageError} />
              )
            ) : null}
            {step === STEP.country ? <CountryStep selected={country} onSelect={setCountry} /> : null}
            {countryError ? (
              <Text variant="caption" className="mt-2 text-destructive">
                {countryError}
              </Text>
            ) : null}
            {step === STEP.location ? <LocationStep location={location} /> : null}
          </View>

          <Dashes count={SLIDES.length} current={step} />
        </Body>

        {/* Footer */}
        <View className="items-center px-6 pt-5" style={{ paddingBottom: insets.bottom + 16 }}>
          <SlantButton {...primary} />
          <FooterLink step={step} account={account} location={location} onSkipLocation={finish} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

/** The big lime pill button that drives each onboarding step. */
function SlantButton({ label, onPress, disabled, loading }: { label: string; onPress: () => void; disabled?: boolean; loading?: boolean }) {
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy: !!loading }}
      className="active:opacity-80"
    >
      <View
        style={{
          width: 232,
          height: 54,
          backgroundColor: colors.primary,
          borderRadius: 27,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.45 : 1,
          boxShadow: '0 10px 28px rgba(200, 255, 0, 0.28)',
        }}
      >
        <View>
          {loading ? (
            <ActivityIndicator color={colors.primaryForeground} />
          ) : (
            <Text className="text-primary-foreground" style={{ fontFamily: fonts.displaySemiBold, fontSize: 15, letterSpacing: 5 }}>
              {label.toUpperCase()}
            </Text>
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** Page indicator: a long lime dash for the current step, short dashes for the rest. */
function Dashes({ count, current }: { count: number; current: number }) {
  return (
    <View className="mt-6 flex-row gap-1.5" accessibilityLabel={`Step ${current + 1} of ${count}`}>
      {Array.from({ length: count }, (_, i) => (
        <View
          key={i}
          style={{
            height: 4,
            borderRadius: 2,
            width: i === current ? 26 : 12,
            backgroundColor: i === current ? colors.primary : i < current ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.3)',
          }}
        />
      ))}
    </View>
  );
}

function FooterLink({
  step,
  account,
  location,
  onSkipLocation,
}: {
  step: number;
  account: AccountFlow;
  location: ReturnType<typeof useLocationAccess>;
  onSkipLocation: () => void;
}) {
  let link: { label: string; onPress: () => void } | null = null;
  if (step === 0 && !account.ready) {
    if (account.wc) link = { label: 'Cancel', onPress: account.cancelWallet };
    else if (account.otp) link = { label: 'Use a different email', onPress: account.restart };
    else link = { label: 'Explore first (demo mode)', onPress: account.continueAsGuest };
  } else if (step === STEP.location && location.access !== 'granted') {
    link = { label: 'Skip for now', onPress: onSkipLocation };
  }
  return (
    <View className="mt-3 h-11 justify-center">
      {link ? (
        <Pressable onPress={link.onPress} accessibilityRole="button" hitSlop={8} className="active:opacity-70">
          <Text variant="label" className="text-white/70 underline">
            {link.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Day, month, year as three number fields: quick to type, no date picker dependency. */
function AgeStep({
  value,
  onChange,
  error,
}: {
  value: { d: string; m: string; y: string };
  onChange: (v: { d: string; m: string; y: string }) => void;
  error?: string;
}) {
  const digits = (t: string, n: number) => t.replace(/\D/g, '').slice(0, n);
  return (
    <View>
      <View className="flex-row gap-2">
        <View style={{ flex: 1 }}>
          <Input appearance="dark" leftIcon={BirthdayCakeIcon} placeholder="DD" keyboardType="number-pad" maxLength={2} value={value.d} onChangeText={(t) => onChange({ ...value, d: digits(t, 2) })} accessibilityLabel="Day of birth" />
        </View>
        <View style={{ flex: 1 }}>
          <Input appearance="dark" placeholder="MM" keyboardType="number-pad" maxLength={2} value={value.m} onChangeText={(t) => onChange({ ...value, m: digits(t, 2) })} accessibilityLabel="Month of birth" />
        </View>
        <View style={{ flex: 1.4 }}>
          <Input appearance="dark" placeholder="YYYY" keyboardType="number-pad" maxLength={4} value={value.y} onChangeText={(t) => onChange({ ...value, y: digits(t, 4) })} accessibilityLabel="Year of birth" />
        </View>
      </View>
      <Text variant="caption" className={error ? 'mt-2 text-destructive' : 'mt-2 text-white/60'}>
        {error ?? `You must be ${MIN_PLAYER_AGE} or older. Under 18s only see quests without money, at safe hours.`}
      </Text>
    </View>
  );
}

type AccountFlow = ReturnType<typeof useAccountFlow>;

/** LIVE: Dynamic email OTP and WalletConnect, or a clearly-labelled demo mode. */
function useAccountFlow() {
  const { data: user } = useUser();
  const sendOtp = useSendEmailOTP();
  const verifyOtp = useVerifyOTP();

  const [guest, setGuest] = React.useState(false);
  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string>();
  const [wc, setWc] = React.useState<{ uri: string } | null>(null);
  const [wcBusy, setWcBusy] = React.useState(false);
  const attempt = React.useRef(0);
  const otp = sendOtp.data;

  const send = async () => {
    setError(undefined);
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) return setError('Enter a valid email address.');
    try {
      if (user) await logout({}, dynamicClient);
      await sendOtp.mutateAsync({ email: trimmed });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const verify = async () => {
    if (!otp) return;
    setError(undefined);
    if (code.trim().length < 4) return setError('Enter the code from your email.');
    try {
      await verifyOtp.mutateAsync({ otpVerification: otp, verificationToken: code.trim() });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const openWallet = () => {
    if (wc) Linking.openURL(wc.uri).catch(() => setError('No wallet app on this phone could open the request. Install a wallet such as MetaMask, or sign in with email.'));
  };

  const connectWallet = async () => {
    const id = ++attempt.current;
    setError(undefined);
    setWcBusy(true);
    try {
      const { uri, approval } = await connectExternalWallet();
      if (id !== attempt.current) return;
      setWc({ uri });
      // React Native deep links straight to the wallet app (Dynamic docs); no QR on mobile.
      Linking.openURL(uri).catch(() => {});
      await approval();
      if (id === attempt.current) setWc(null);
    } catch (err) {
      if (id === attempt.current) {
        setWc(null);
        setError(errorMessage(err));
      }
    } finally {
      if (id === attempt.current) setWcBusy(false);
    }
  };

  return {
    user,
    guest,
    ready: !!user || guest,
    email,
    setEmail: (t: string) => {
      setEmail(t);
      setError(undefined);
    },
    code,
    setCode: (t: string) => {
      setCode(t.replace(/\D/g, ''));
      setError(undefined);
    },
    error,
    otp,
    wc,
    wcBusy,
    sending: sendOtp.isPending,
    verifying: verifyOtp.isPending,
    send,
    verify,
    openWallet,
    connectWallet,
    cancelWallet: () => {
      attempt.current++;
      setWc(null);
      setWcBusy(false);
    },
    restart: () => {
      sendOtp.reset();
      setCode('');
      setError(undefined);
    },
    continueAsGuest: () => setGuest(true),
  };
}

function AccountStep({ account }: { account: AccountFlow }) {
  const wallet = useArcWallet();

  if (account.ready) {
    const guest = !account.user;
    return (
      <View className="flex-row items-center gap-3 rounded-card border border-white/15 bg-white/10 p-4">
        <View className={cn('h-11 w-11 items-center justify-center rounded-full', guest ? 'bg-white/15' : 'bg-primary')}>
          <Icon icon={guest ? Wallet01Icon : CheckmarkCircle02Icon} size="standard" color={guest ? 'white' : 'primaryForeground'} />
        </View>
        <View className="flex-1">
          <Text variant="bodyStrong" className="text-white" numberOfLines={1}>
            {guest ? 'Demo mode' : (account.user?.email ?? (wallet.address ? shortAddress(wallet.address) : 'Signed in'))}
          </Text>
          <Text variant="caption" className="text-white/60">
            {guest
              ? 'Balances and payments are simulated until you sign in.'
              : wallet.address
                ? `Arc Testnet · ${shortAddress(wallet.address)}`
                : wallet.status === 'verify-device'
                  ? 'Check your email to verify this phone.'
                  : 'Setting up your wallet…'}
          </Text>
        </View>
      </View>
    );
  }

  if (account.wc) {
    return (
      <View className="flex-row items-center gap-3 rounded-card border border-white/15 bg-white/10 p-4">
        <ActivityIndicator color={colors.primary} />
        <View className="flex-1">
          <Text variant="bodyStrong" className="text-white">
            Approve in your wallet
          </Text>
          <Text variant="caption" className="text-white/60">
            Connect, then sign the message. Signing is free and moves no funds.
          </Text>
          {account.error ? (
            <Text variant="caption" tone="destructive" className="mt-1">
              {account.error}
            </Text>
          ) : null}
        </View>
      </View>
    );
  }

  if (account.otp) {
    return (
      <Input
        appearance="dark"
        leftIcon={ShieldKeyIcon}
        placeholder="6-digit code"
        value={account.code}
        onChangeText={account.setCode}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={8}
        onSubmitEditing={account.verify}
        error={account.error}
        hint={`Sent to ${account.email.trim()}`}
        accessibilityLabel="Verification code"
        autoFocus
      />
    );
  }

  return (
    <View className="gap-3">
      <Input
        appearance="dark"
        leftIcon={Mail01Icon}
        placeholder="you@example.com"
        value={account.email}
        onChangeText={account.setEmail}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="send"
        onSubmitEditing={account.send}
        error={account.error}
        accessibilityLabel="Email"
      />
      <Pressable
        onPress={account.connectWallet}
        disabled={account.wcBusy}
        accessibilityRole="button"
        className="h-12 flex-row items-center justify-center gap-2 rounded-input border border-white/25 active:bg-white/10"
      >
        {account.wcBusy ? <ActivityIndicator color={colors.white} /> : <Icon icon={Wallet01Icon} size="standard" color="white" />}
        <Text variant="bodyStrong" className="text-white">
          Connect a wallet
        </Text>
      </Pressable>
    </View>
  );
}

/** Searchable country list with flags from react-world-flags. */
function CountryStep({ selected, onSelect }: { selected?: string; onSelect: (code: string) => void }) {
  const [query, setQuery] = React.useState('');
  const list = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? countries.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase() === q) : countries;
  }, [query]);

  return (
    <View className="gap-3">
      <Input appearance="dark" leftIcon={Search01Icon} placeholder="Search countries" value={query} onChangeText={setQuery} autoCorrect={false} accessibilityLabel="Search countries" />
      <FlatList
        data={list}
        keyExtractor={(c) => c.code}
        keyboardShouldPersistTaps="handled"
        style={{ maxHeight: 236 }}
        initialNumToRender={8}
        windowSize={5}
        ItemSeparatorComponent={() => <View className="h-2" />}
        renderItem={({ item }) => {
          const active = item.code === selected;
          return (
            <Pressable
              onPress={() => onSelect(item.code)}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              className={cn('h-14 flex-row items-center gap-3 rounded-input border px-4 active:opacity-80', active ? 'border-primary bg-white/15' : 'border-white/10 bg-white/5')}
            >
              <Flag code={item.code} size={28} className="border-white/20" />
              <Text variant="bodyStrong" className="flex-1 text-white" numberOfLines={1}>
                {item.name}
              </Text>
              {active ? (
                <View className="h-6 w-6 items-center justify-center rounded-full bg-primary">
                  <Icon icon={Tick02Icon} size="inline" color="primaryForeground" strokeWidth={2.5} />
                </View>
              ) : null}
            </Pressable>
          );
        }}
        ListEmptyComponent={
          <Text variant="caption" className="py-4 text-center text-white/60">
            No country matches “{query}”.
          </Text>
        }
      />
    </View>
  );
}

/** Foreground location only; optional — quests still work around the Nairobi demo area without it. */
function LocationStep({ location }: { location: ReturnType<typeof useLocationAccess> }) {
  const { access, position } = location;
  const granted = access === 'granted';
  return (
    <View className="flex-row items-center gap-3 rounded-card border border-white/15 bg-white/10 p-4">
      <View className={cn('h-11 w-11 items-center justify-center rounded-full', granted ? 'bg-primary' : 'bg-white/15')}>
        <Icon icon={Location01Icon} size="standard" color={granted ? 'primaryForeground' : 'white'} />
      </View>
      <View className="flex-1">
        <Text variant="bodyStrong" className="text-white">
          {granted ? 'Location is on' : access === 'blocked' ? 'Location is blocked' : 'Location is off'}
        </Text>
        <Text variant="caption" className="text-white/60">
          {granted
            ? position
              ? `Found you at ${position.latitude.toFixed(3)}, ${position.longitude.toFixed(3)}`
              : 'Finding your position…'
            : access === 'blocked'
              ? 'Allow it for SideQuest in your phone’s settings.'
              : 'You can also turn it on later from the Explore map.'}
        </Text>
      </View>
    </View>
  );
}
