# @sidequest/merchant-web

Next.js 16 (App Router) app with two jobs:

- `/` is the public landing page.
- `/merchant` is the merchant portal. Today it is a shell: an overview with live API status and a setup checklist, plus one page per section, each marked with the phase that builds it. Merchant sign-in arrives in Phase 2 and is labelled SIMULATED until then.

It talks only to the SideQuest API (server-side, through the typed client in `@sidequest/shared`), never to the database.

```bash
cp apps/merchant-web/.env.example apps/merchant-web/.env.local   # API_URL
npm run web            # from the repo root: http://localhost:3001
npm run build -w @sidequest/merchant-web
```

Colours, fonts (Oswald, Lato, Open Sans) and icons (HugeIcons) mirror the mobile app's design system; the palette lives in `src/app/globals.css` and must stay in step with `apps/mobile/src/theme/palette.js`.
