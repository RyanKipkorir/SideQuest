import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '@/components/navigation/tab-bar';
import { useAppStore } from '@/hooks/use-app-store';
import { colors } from '@/theme/tokens';

export default function TabsLayout() {
  const { state } = useAppStore();
  // Wait for the saved profile; first launch goes through onboarding.
  if (state.onboarded === null) return null;
  if (!state.onboarded) return <Redirect href="/onboarding" />;

  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.background } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="explore" />
      <Tabs.Screen name="events" />
      <Tabs.Screen name="me" />
    </Tabs>
  );
}
