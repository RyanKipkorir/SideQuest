import { Redirect } from 'expo-router';

/** Old sign-in link: there is one sign-in flow, the onboarding one. */
export default function SignInRedirect() {
  return <Redirect href="/onboarding" />;
}
