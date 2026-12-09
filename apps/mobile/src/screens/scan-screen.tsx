import * as React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Camera01Icon, Cancel01Icon, FlashIcon, FlashOffIcon } from '@hugeicons/core-free-icons';
import { Button, IconButton } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { deliverScan } from '@/services/scan';
import { colors } from '@/theme/tokens';

const FRAME = 248;

/** Full-screen QR scanner. Hands the first code it reads back to whoever called requestScan(). */
export function ScanScreen() {
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [torch, setTorch] = React.useState(false);
  const handled = React.useRef(false);

  // Backing out (gesture, hardware back, close button) resolves the caller with null.
  React.useEffect(() => () => deliverScan(null), []);

  const onScanned = ({ data }: BarcodeScanningResult) => {
    if (handled.current || !data) return;
    handled.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    deliverScan(data);
    router.back();
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!permission?.granted) {
    const blocked = permission && !permission.canAskAgain;
    return (
      <View className="flex-1 bg-secondary px-6" style={{ paddingTop: insets.top + 12, paddingBottom: insets.bottom + 24 }}>
        <View className="flex-row justify-end">
          <IconButton icon={Cancel01Icon} label="Close scanner" variant="glass" onPress={close} />
        </View>
        <View className="flex-1 items-center justify-center">
          <View className="h-16 w-16 items-center justify-center rounded-full bg-primary">
            <Icon icon={Camera01Icon} size="action" color="primaryForeground" />
          </View>
          <Text variant="h2" tone="inverse" className="mt-5 text-center">
            Scan QR codes
          </Text>
          <Text className="mt-2 text-center text-slate-foreground">
            SideQuest uses the camera only while this screen is open, to read wallet addresses and payment codes.
          </Text>
        </View>
        {blocked ? (
          <Button label="Open settings" fullWidth onPress={() => Linking.openSettings()} />
        ) : (
          <Button label="Allow camera" fullWidth loading={!permission} onPress={requestPermission} />
        )}
      </View>
    );
  }

  return (
    <SafeAreaView edges={['left', 'right']} className="flex-1 bg-black">
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        enableTorch={torch}
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={onScanned}
      />
      {/* Dimmed surround with a clear window */}
      <View pointerEvents="none" style={StyleSheet.absoluteFill} className="items-center justify-center">
        <View style={{ width: FRAME, height: FRAME, borderRadius: 28, borderWidth: 3, borderColor: colors.primary, boxShadow: '0 0 0 2000px rgba(0,0,0,0.55)' }} />
        <Text variant="bodyStrong" tone="inverse" className="mt-6 text-center">
          Point at a wallet or payment QR code
        </Text>
      </View>
      <View className="absolute inset-x-0 flex-row justify-between px-5" style={{ top: insets.top + 12 }}>
        <IconButton icon={Cancel01Icon} label="Close scanner" variant="glass" onPress={close} />
        <IconButton icon={torch ? FlashOffIcon : FlashIcon} label={torch ? 'Turn torch off' : 'Turn torch on'} variant="glass" onPress={() => setTorch((t) => !t)} />
      </View>
    </SafeAreaView>
  );
}
