import * as React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Cancel01Icon, Mail01Icon, ShieldKeyIcon, Wallet01Icon } from '@hugeicons/core-free-icons';
import { useSendEmailOTP, useUser, useVerifyOTP } from '@dynamic-labs-sdk/react-hooks';
import { logout } from '@dynamic-labs-sdk/client';

import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Input } from '@/components/ui/input';
import { Text } from '@/components/ui/text';
import { dynamicClient } from '@/services/dynamic-client';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function errorMessage(err: unknown) {
  if (err instanceof Error && err.message) return err.message;
  return 'Something went wrong. Please try again.';
}

/**
 * LIVE: email one-time-code sign-in through Dynamic. On success the WaasBootstrap
 * creates the user's embedded EVM wallet (no seed phrase, no extension).
 */
export function SignInScreen() {
  const { data: user } = useUser();
  const sendOtp = useSendEmailOTP();
  const verifyOtp = useVerifyOTP();

  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string>();

  const otpVerification = sendOtp.data;
  const step = otpVerification ? 'code' : 'email';

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const onSend = async () => {
    setError(undefined);
    const trimmed = email.trim();
    if (!EMAIL_RE.test(trimmed)) return setError('Enter a valid email address.');
    try {
      // A stale session would make verifyOTP link a second email instead of signing in.
      if (user) await logout({}, dynamicClient);
      await sendOtp.mutateAsync({ email: trimmed });
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const onVerify = async () => {
    if (!otpVerification) return;
    setError(undefined);
    if (code.trim().length < 4) return setError('Enter the code from your email.');
    try {
      await verifyOtp.mutateAsync({ otpVerification, verificationToken: code.trim() });
      close();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  const restart = () => {
    sendOtp.reset();
    verifyOtp.reset();
    setCode('');
    setError(undefined);
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-background">
    <KeyboardAvoidingView className="flex-1 bg-background" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={{ paddingTop: 16, paddingBottom: 24, paddingHorizontal: 20, flexGrow: 1 }}
        keyboardShouldPersistTaps="handled"
      >
        <View className="flex-row justify-end">
          <IconButton icon={Cancel01Icon} label="Close" onPress={close} />
        </View>

        <View className="mt-6 items-start gap-4">
          <View className="h-14 w-14 items-center justify-center rounded-card bg-secondary">
            <Icon icon={step === 'email' ? Wallet01Icon : ShieldKeyIcon} size="action" color="primary" />
          </View>
          <Text variant="h1">{step === 'email' ? 'Create your wallet' : 'Check your inbox'}</Text>
          <Text tone="muted">
            {step === 'email'
              ? 'Sign in with your email. We set up a secure Arc wallet for you — no seed phrase, no extension.'
              : `We sent a code to ${email.trim()}. It expires in a few minutes.`}
          </Text>
        </View>

        <View className="mt-8 gap-4">
          {step === 'email' ? (
            <Input
              label="Email"
              leftIcon={Mail01Icon}
              placeholder="you@example.com"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoComplete="email"
              keyboardType="email-address"
              returnKeyType="send"
              onSubmitEditing={onSend}
              error={error}
            />
          ) : (
            <Input
              label="Verification code"
              leftIcon={ShieldKeyIcon}
              placeholder="123456"
              value={code}
              onChangeText={(t) => setCode(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              autoComplete="one-time-code"
              textContentType="oneTimeCode"
              maxLength={8}
              returnKeyType="done"
              onSubmitEditing={onVerify}
              error={error}
            />
          )}
        </View>

        <View className="flex-1" />

        <View className="mt-8 gap-3">
          {step === 'email' ? (
            <Button label="Send code" fullWidth loading={sendOtp.isPending} onPress={onSend} />
          ) : (
            <>
              <Button label="Verify and continue" fullWidth loading={verifyOtp.isPending} onPress={onVerify} />
              <Button label="Use a different email" variant="ghost" fullWidth onPress={restart} />
            </>
          )}
          <Text variant="caption" tone="muted" className="text-center">
            Secured by Dynamic. Your keys are split between your device and Dynamic — SideQuest never sees them.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
