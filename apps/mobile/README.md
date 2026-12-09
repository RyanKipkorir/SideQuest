# SideQuest

Real-world adventure, exploration and social gaming on Arc. Go somewhere. Do something. Discover something. Earn something.

Expo SDK 58 · React Native 0.88 · TypeScript · Expo Router (React Navigation under the hood) · NativeWind v4 · React Native Reusables-style components on `@rn-primitives` · HugeIcons · Reanimated 4 · Mapbox (`@rnmapbox/maps`) · viem / Arc Testnet.

## Run it

This app lives in the monorepo at `apps/mobile`. Run `npm install` once at the **repo root** (npm workspaces); run the commands below from `apps/mobile`.

```bash
cp .env.example .env        # Dynamic environment ID is prefilled; add EXPO_PUBLIC_MAPBOX_TOKEN for native maps
npx expo start --dev-client # with the development build installed on a phone
npx expo start --web        # quickest preview (map uses a stylised fallback on web)
npm run typecheck
```

Development builds come from EAS (cloud), not a local Gradle build:

```bash
EAS_NO_VCS=1 npx eas-cli build -p android --profile development
```

The app calls the SideQuest API at `EXPO_PUBLIC_API_URL` (default `http://localhost:3000`; start it with `npm run api` at the repo root). On a USB phone run `adb reverse tcp:3000 tcp:3000`. Me shows whether the profile is **Synced with SideQuest** or still **Demo data · SIMULATED** (signed out).

Mapbox native builds also need a secret download token in EAS (`RNMAPBOX_MAPS_DOWNLOAD_TOKEN`). Never commit it.

## Design system

The palette was sampled from the cover of the Nickelfox **Fitness App** Figma community file (the four most frequent colours in the artwork), then adapted to adventure:

| Token | Hex | Role |
|---|---|---|
| `primary` | `#BBF246` | Lime. Fills only: CTAs, selected tab, progress, XP. Always charcoal text on it. |
| `secondary` | `#192126` | Charcoal. Nav bar, wallet card, active and epic quests, photo scrims. |
| `background` | `#F7F6FB` | Mist. App background (light theme, as in the reference). |
| `card` | `#FFFFFF` | Surfaces. |
| `accent` | `#CFFF52` | Highlight lime for texture, such as the Random Quest rings. |
| `slate` | `#383F45` | Raised surfaces on charcoal. |
| `success` / `warning` / `destructive` | `#1F9D57` / `#E89B0C` / `#E5484D` | Status, difficulty and SOS. |
| `epic` | `#7C5CFA` | Legendary rarity and Epic Quest accents only. |

- **Single source of truth:** `src/theme/palette.js` feeds both `tailwind.config.js` (class names) and `src/theme/tokens.ts` (icon colours, SVG, shadows). Re-skin the app by editing that one file.
- **Typography:** Lato (Regular, Bold, Black) for headings, stats and numbers. Open Sans (Regular, Medium, SemiBold, Bold) for body, labels and buttons. Scale: hero 32, h1 26, h2 20, h3 17, body 14, caption 12, meta 10. Use `<Text variant="…">` and never set sizes by hand. *Google Fonts ships no Lato Medium (500), so "medium" maps to Lato Regular.*
- **Radii:** control 8 · input 12 · card 16 · promo 20 · sheet 24.
- **Spacing:** 4 px grid (`space(n)`), 20 px screen gutter.
- **Elevation:** `shadow.sm | md | lg` are soft, cool-toned shadows. Never heavy black.
- **Icons:** HugeIcons only, through `<Icon>` (`src/components/ui/icon.tsx`). Sizes: inline 14, small 16, standard 20, nav 22, action 26. The free set has no filled variants, so the selected tab is shown with a lime pill and a heavier stroke instead.
- **Motion:** press scale 0.97, 150/240/420 ms, one spring config. Animations are purposeful: a quick press, a tab pill, progress fill, one celebration burst. Nothing loops except the Random Quest die and the SOS pulse.

### Folder structure

```
src/
  app/                 Expo Router routes. Thin files that render screens/
  screens/             Home, Explore, Events, Me, Quest details, Create quest, SOS
  components/
    ui/                Primitives: Text, Icon, Button, Card, Badge, Avatar(+Group), Progress(+Ring),
                       Tabs, Separator, Skeleton, Input/Textarea, Select, Switch, Checkbox,
                       RadioGroup, Dialog, AlertDialog, Sheet, PressableScale
    navigation/        Floating tab bar (SOS lives at the bottom of the Me tab)
    quests/            Six quest card variants, Random Quest, checkpoint timeline
    events/            Featured / rail / row event cards
    wallet/            Wallet pill, balance card, send/receive sheets, payment confirmation
    maps/              Mapbox map (native), stylised map (web), markers, route preview
    profile/           Daily activity, week chart
    shared/            Section headers, rails, empty states, celebration, SIMULATED tag
  constants/           Arc chain config, category → icon/label maps
  theme/               palette.js, tokens.ts
  hooks/               App store (state + actions)
  services/            Types, quest state machine, random quest picker, wallet, mock data
  lib/                 cn(), formatters, NativeWind interop
```

### Quest card variants

`FeaturedQuestCard` (Home hero) · `CompactQuestCard` (rails) · `HorizontalQuestCard` (lists and map) · `ActiveQuestCard` (charcoal, live progress) · `CompletedQuestCard` (claim) · `EpicQuestCard` (charcoal and lime, global progress, prize pool).

## What is live and what is simulated

| Area | Status |
|---|---|
| Quests, events, merchants, friends, transactions | **Mock data** (`src/services/mock-data.ts`). Nothing comes from a backend yet. |
| Quest state machine (`draft → published → joined → active → completed/failed/cancelled`) | Implemented client-side. **The server must re-validate every transition.** |
| GPS check-in | **Simulated.** Real verification belongs server-side (distance, speed, attestation). |
| Dynamic sign-in + embedded wallet | **Live.** Email one-time code; an embedded EVM wallet is created on sign-in. See below. |
| Arc balance (Me, Home) | **Live** when signed in: native USDC from Arc Testnet over RPC. Signed out, the demo balance is shown. |
| Send USDC (Me → Send) | **Live** when signed in: signed by the Dynamic wallet on Arc Testnet, 0x recipients only, always behind a confirmation dialog. Signed out it is **simulated**. |
| Tickets, paid quests | **Simulated.** Always behind a confirmation dialog. |
| Step counter (Home) | **Live** on device via `expo-sensors` Pedometer (`src/hooks/use-step-counter.ts`). iOS reads today’s total from Core Motion; Android counts only while the app is open and keeps a per-day total locally. Web, no sensor, or permission denied shows **simulated** demo steps. Needs a dev build. |
| SOS alerts | **Simulated** delivery. The flow is independent of the wallet and chain. |
| Mapbox | Native code path written but **not yet run on a device**. Web uses a stylised fallback. |

Simulated UI carries a dashed **SIMULATED** tag.

### Arc network

Chain ID `5042002`; USDC is the native gas token (18 decimals natively). The brief's `rpc.testnet.arc.network` does not resolve, so the app reads Arc through viem's bundled endpoints (`rpc.testnet.arc.io` and partners) with automatic fallback; set `EXPO_PUBLIC_ARC_RPC_URL` to try another RPC first (`src/constants/arc.ts`). Explorer: `testnet.arcscan.app`.

### Wallet: Dynamic (JS SDK)

Sign-in and signing use Dynamic's JS SDK (`@dynamic-labs-sdk/client`, `/evm`, `/react-hooks`) with TanStack Query. Users sign in with an email one-time code. An embedded (WaaS) EVM wallet is created on first sign-in. SideQuest never holds keys.

| File | What it does |
|---|---|
| `index.ts`, `polyfills.ts` | Custom entry. Loads `crypto` (expo-crypto) and `Buffer` before Expo Router. |
| `src/services/dynamic-client.ts` | `createDynamicClient`, EVM extension, Arc Testnet added through `transformers.networksData` when the dashboard doesn't list it, and `sendArcUsdc` (viem wallet client from `createWalletClientForWalletAccount`). |
| `src/components/auth/dynamic-providers.tsx` | `QueryClientProvider` → `DynamicProvider`, plus `WaasBootstrap`, which calls `createWaasWalletAccounts` on every `userChanged`. |
| `src/screens/sign-in-screen.tsx` (`/sign-in`) | Email → code → signed in. |
| `src/hooks/use-arc-wallet.ts` | Status (`loading` / `signed-out` / `verify-device` / `creating` / `ready` / `error`), address, live USDC balance, sign out. |
| `src/screens/onboarding-screen.tsx` (`/onboarding`) | First run: email code or WalletConnect → username → country → location access. |
| `src/components/auth/dynamic-providers.tsx` | WaaS wallet creation, device-registration links, WalletConnect approval prompts. |

**Dynamic dashboard checklist** (environment `bd8afad1-…ed13`):

1. Email sign-in on, embedded wallets on, EVM on.
2. Add Arc Testnet (chain `5042002`) under EVM networks if you can. The app also injects it client-side.
3. Security → Allowed Origins: add `http://localhost:8081` and every URL the app is served from. The embedded wallet signs inside a frame loaded from `metadata.universalLink` (on native, `EXPO_PUBLIC_APP_URL`, default `http://localhost:8081`).
4. Mobile deep link: `sidequest://`.
5. **Connect a wallet** (onboarding) uses WalletConnect: turn it on in the dashboard, and add `app.sidequest.mobile` to the WalletConnect project's allowlist, or the relay refuses the connection.
6. If **Device registration** is on, a new phone gets an email link and the embedded wallet stays locked until it is opened on that phone (the Me tab shows "Verify this device"). The link must redirect to the app (`sidequest://`) for the app to complete it.

**Native:** the SDK needs a development build. It does not run in Expo Go.

```bash
npx expo prebuild --clean
npx expo run:android
```

**Metro on Windows:** the SDK pushes the graph to about 11k modules. `metro.config.js` caps concurrent cache reads and writes so bundling doesn't fail with `EMFILE`.

## Next steps (Phase 1 remainder)

1. Wire @username → address lookup, and record live sends in the activity feed.
2. Run a dev build to verify Mapbox and location on Android and iOS.
3. NestJS + PostGIS API. Replace `use-app-store` actions with API calls.
4. Health Connect / HealthKit for Android background steps and history (the pedometer only counts while the app is open on Android).
5. Native map picker for quest checkpoints. The creation screen currently places points by offset.

## Building Android on Windows

The native C++ builds (Reanimated, worklets, Mapbox codegen) produce paths longer than Windows' 260-character limit. One-time setup:

1. Enable long paths (admin PowerShell):
   `New-ItemProperty -Path HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force`
2. Use Ninja 1.12+ in the Android SDK's CMake: replace `%ANDROID_HOME%\cmake\<version>\bin\ninja.exe` with `ninja.exe` from https://github.com/ninja-build/ninja/releases (the SDK ships 1.10.2, which ignores long paths).
3. `plugins/with-windows-short-cxx.js` (already in `app.json`) moves native libraries' CMake build folders to `C:\sq-cxx`. Override with `SIDEQUEST_CXX_DIR`.

Run only one Gradle build at a time: two builds share the same CMake folders and fail with "Permission denied".

The Dynamic SDK needs these native peers on React Native: `react-native-passkey`, `react-native-inappbrowser-reborn`, `react-native-keychain`, `@react-native-async-storage/async-storage`.
#   S i d e Q u e s t  
 