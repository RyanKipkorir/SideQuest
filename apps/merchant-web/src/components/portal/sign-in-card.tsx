'use client';
import { Mail01Icon } from '@hugeicons/core-free-icons';
import { useSendEmailOTP, useVerifyOTP } from '@dynamic-labs-sdk/react-hooks';
import * as React from 'react';
import { Button, Card, Field, Input } from './kit';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SignInCard({ title }: { title: string }) {
  const sendOtp = useSendEmailOTP();
  const verifyOtp = useVerifyOTP();
  const [email, setEmail] = React.useState('');
  const [code, setCode] = React.useState('');
  const [error, setError] = React.useState<string>();

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(undefined);
    if (!EMAIL_RE.test(email.trim())) return setError('Enter a valid email address.');
    try {
      await sendOtp.mutateAsync({ email: email.trim() });
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sendOtp.data) return;
    setError(undefined);
    try {
      await verifyOtp.mutateAsync({ otpVerification: sendOtp.data, verificationToken: code.trim() });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <Card className="bg-secondary text-secondary-foreground">
      <h2 className="font-heading text-2xl font-black">{title}</h2>
      <p className="mt-1 max-w-lg text-sm text-slate-foreground">
        We email you a code. Signing in also sets up a SideQuest wallet: no seed phrase, and nothing is paid.
      </p>
      {!sendOtp.data ? (
        <form onSubmit={send} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label="Email">
              <Input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@business.co.ke" className="text-foreground" />
            </Field>
          </div>
          <Button type="submit" icon={Mail01Icon} loading={sendOtp.isPending}>
            Email me a code
          </Button>
        </form>
      ) : (
        <form onSubmit={verify} className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={`Code sent to ${email.trim()}`}>
              <Input inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" className="text-foreground" />
            </Field>
          </div>
          <Button type="submit" loading={verifyOtp.isPending}>
            Sign in
          </Button>
        </form>
      )}
      {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
    </Card>
  );
}

