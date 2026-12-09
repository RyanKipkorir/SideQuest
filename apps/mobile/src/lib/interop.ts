import Animated from 'react-native-reanimated';
import { Image } from 'expo-image';
import { cssInterop } from 'nativewind';
import { SafeAreaView } from 'react-native-safe-area-context';

// Third-party components NativeWind doesn't know about: map className → style once, app-wide.
cssInterop(Animated.View, { className: 'style' });
cssInterop(Animated.Text, { className: 'style' });
cssInterop(Image, { className: 'style' });
cssInterop(SafeAreaView, { className: 'style' });
