# Sklad mobile (iOS + Android)

Expo SDK 58 / React Native 0.88 / Expo Router. One TypeScript codebase for both platforms, talking to the same NestJS API as the web app.

## Design

iOS 26 style throughout:

- **Liquid Glass tab bar**: `expo-router/native-tabs` (the system `UITabBar`; it shrinks while scrolling). Android gets the Material bottom navigation.
- **Large titles** and transparent glass headers (`headerLargeTitle`, the SDK 58 default on iOS 26), native header search bars.
- **Inset-grouped lists** with 26 pt continuous corners, Settings-style icon tiles, and iOS system dynamic colours (`PlatformColor`), so light/dark mode and increased contrast follow the OS.
- **Glass buttons** (`expo-glass-effect` `GlassView isInteractive`) and a floating glass bar on forms. They fall back to filled capsules on Android and older iOS.
- SF Symbols (`expo-symbols`) paired with Material Symbols on Android, plus haptics on actions.
- **Android looks like iOS too**: `src/ui/AndroidHeader.tsx` replaces the Material toolbar (chevron back, centred title, large title that collapses on scroll, iOS search field), `src/ui/AndroidTabBar.tsx` replaces the Material bottom navigation with a floating capsule, pushes use the `ios_from_right` transition and sheets slide up. Switches use `IosSwitch`; rows highlight instead of rippling. Alerts go through `showAlert` (`src/ui/Dialog.tsx`): the system alert on iOS, an iOS 26 style alert on Android (capsule buttons, Cancel left / bottom, back button presses Cancel). Loading uses `Spinner` (the iOS spoke wheel on Android); pull-to-refresh keeps the Material disc but in iOS greys. Do not call `Alert.alert` or `ActivityIndicator` directly. Android text is **Inter** (SF Pro is licensed for Apple platforms only), linked by the `expo-font` plugin in `app.json` as one XML family so `fontWeight` picks the right face; import `Text` / `TextInput` from `src/ui/Text.tsx`, not from `react-native`. Changing the fonts needs a new development build.
- **Keyboard**: `react-native-keyboard-controller` (`KeyboardProvider` in the root layout). `GroupedScreen` is a `KeyboardAwareScrollView`, so the focused field is scrolled above the keyboard (edge-to-edge Android no longer resizes the window). Forms add `FormKeyboardToolbar` (prev / next / Done; numeric keyboards have no return key) and pass `bottomOffset={KEYBOARD_GAP_WITH_TOOLBAR}`.

## Features (MVP)

| Tab | What it does | Permission |
|---|---|---|
| Asosiy | KPIs per currency (sales, gross profit, receivables, payables), cash balances, low stock, top debtors, recent transactions, quick actions | `analytics:view` |
| Tovarlar | Search, stock per warehouse, low stock filter, barcode scanner; **new product** (name, type product / raw material / service, unit, barcode typed or scanned, SKU, sale and cost price with their currencies, VAT, low-stock alert, category; finished products and bundles stay on the web). Scanning an unknown code offers to create the product with it | `inventory:view` / `inventory:create` |
| Savdo | Sales invoices and orders, invoice detail with post/unpost, **order workflow** (submit, approve / reject, to production, warehouse accept → picking → ready, **ship all or part of the remainder** from the order warehouse, complete, cancel; same buttons as the web form, role checks stay on the server; **edit an order** before approval — lines, customer, warehouse, currency, payment condition, delivery date — in the same sheet as a new order), **new sale** and **new order** from the same form (customer, warehouse, UZS/USD + rate, items by search or scan, backend price resolver; orders add the payment condition and an optional delivery date), **returns** (list, detail, confirm / cancel / delete; a new return starts from a posted invoice: quantity per line up to what is returnable, defective lines go to the defect warehouse) | `sales:view` / `sales:create` / `sales:edit` / `sales:delete` / `inventory:create` (ship) |
| Moliya | Cash accounts, transactions, **new income/expense** (counterparty, advance) | `finance:view` / `finance:create` |
| Ko'proq | **Purchases** (receipts list by status, detail, post / unpost, delete a draft, **pay the supplier** from a cash account in the receipt currency, **new purchase**: supplier, warehouse, UZS/USD + rate, items by search or scan, price from the card cost converted to the document currency, discount as an amount; editing drafts, returns and additional expenses stay on the web); **warehouse**: transfers (by step: created → on the way → received; new transfer from / to warehouse with stock per line, ship, receive, delete a draft) and inventory documents (surplus in, write-off, stocktake with book vs counted and the difference; posted at once, cost in UZS from the card, asked only where it is used); counterparties with per-currency balances, call, receive a payment; **price lists** (create, rename, currency, default, delete; per product: price in the list next to the base price with the discount / markup, filter priced / unpriced, set a price or copy the base one); **signed-in devices** (this one, the others; sign one or all others out — ADR 0028); language; sign out (revokes this device's session) | `inventory:view` / `inventory:create` / `inventory:edit` (post, pay) / `inventory:delete`; `sales:view` / `sales:create` (edit order, prices) / `sales:delete` (price list) |
| Ko'proq → Xarid xarajatlari | Additional purchase expenses (transport, customs, broker, insurance, other) for a posted receipt: amount in UZS/USD + rate, VAT included, allocation by amount / quantity / weight with a live preview of the landed cost per line, paid now from a cash account in the same currency or on credit; draft edit, post, cancel, delete | `inventory:view` / `inventory:create` / `inventory:edit` / `inventory:delete` |
| Ko'proq → Xizmat aktlari | Service acts provided / received: list, card with lines and payments, new act and draft editing (catalogue services or typed lines, VAT per line, UZS/USD + rate), post / unpost / cancel / delete, pay at the act rate | `sales:*`, `finance:create` (pay) |
| Ko'proq → Ishlab chiqarish | Production documents by step; new document from an active recipe with a material preview (free stock, shortages, planned cost); start, actual use, finish with produced quantity, cancel with a reason | `production:view` / `create` / `edit` / `complete` / `cancel` / `delete` |
| Ko'proq → CRM | Deal pipeline (count and amounts per currency per stage), deal list and card, move forward / lose / set any stage, new and edit (amount needs a currency), delete | `sales:view` / `sales:create` / `sales:edit` / `sales:delete` |
| Ko'proq → Analitika | Read-only, month / quarter / year: revenue and debts per currency, gross profit and margin, stock value; monthly revenue and profit bars; best products, clients and categories (UZS at each document's rate); year-to-date ratios ("—" when they cannot be computed honestly) | `analytics:view` |
| Ko'proq → Buxgalteriya | Read-only, all in UZS (ADR 0006), this / last month, quarter, year: health checks (a sale or purchase without an entry opens the document), six cards with the change against the start of the period and what each is made of; movements (journal) by document group, search, account and period, page by page; entry card with Dt / Kt lines, the amount in the document currency, the source document and storno links; profit and loss, balance, cash flow; trial balance. Manual entries, accounts and period closing stay on the web | `accounting:view` |

Tabs and actions are hidden when the user lacks the permission (same rule as the web `hasPermission`). Super-admins without a tenant are refused at sign-in.

The project rules apply here too: amounts are never summed across currencies (ADR 0023), there are no silent fallbacks such as `exchangeRate || 1` (ADR 0022), `formatMoney` from `shared/` already appends the currency code (ADR 0010), and every string exists in uz and ru (`src/i18n/messages.ts`, typed so a missing `ru` key fails `tsc`).

## Layout

```
src/app/            routes (Expo Router)
  (tabs)/           native tabs; each tab has its own Stack
  sale-new/         new sale or order sheet (form, pick-customer, pick-product; ?kind=order, ?orderId= edits an order)
  payment-new/      new payment sheet
  purchase-new/     new purchase receipt sheet (form, pick-supplier, pick-product)
  purchase-pay/     pay a posted receipt
  return-new/       sales return from a posted invoice
  order-dispatch/   ship all or part of an order
  price-list-form/  new / edit price list
  price-edit/       set one product's price in a list
  stock-new/        new transfer or inventory document (?kind=TRANSFER|INBOUND|OUTBOUND|STOCKTAKING)
  product-new/      new product card (?barcode= prefills the code)
  scan.tsx          barcode scanner (full screen modal)
  sign-in.tsx
src/features/       React Query hooks, list rows, draft stores
src/lib/            API client (token refresh), session, pure helpers + *.spec.ts
src/ui/             iOS-style components (List, Bits, Segmented, theme)
src/i18n/           uz/ru strings
../shared/          types and money formatter shared with backend and web (Metro watches it)
```

## Run

```bash
cd mobile
npm install
npx expo start            # press i / a; or scan the QR code
```

The app has native modules (camera, glass, symbols, secure store), so use a **development build**, not Expo Go:

```bash
npx expo run:ios          # macOS + Xcode 26 for Liquid Glass
npx expo run:android
# or in the cloud: npx eas-cli@latest build --profile development
```

API address: `EXPO_PUBLIC_API_URL` (must end in `/api`). Without it a development bundle uses `http://localhost:3001/api` on iOS and `http://10.0.2.2:3001/api` on the Android emulator. A physical phone needs the computer's LAN IP or a deployed API, for example `EXPO_PUBLIC_API_URL=http://192.168.1.20:3001/api npx expo start`. A **release** build never falls back: without an `https://…/api` address it opens on a "not configured" screen (`resolveApiBase` in `src/lib/api-url.ts`).

## Release (EAS)

Profiles in `eas.json`, each reading its own EAS environment:

| Profile | What | Environment |
|---|---|---|
| `development` | dev client (`expo-dev-client`), internal install | `development` |
| `preview` | release build for testers: Android APK, iOS ad hoc | `preview` |
| `production` | store builds; build numbers kept by EAS and raised on every build (`appVersionSource: remote`) | `production` |

One-time setup (needs the company's Expo, Apple Developer and Google Play accounts):

```bash
npx eas-cli@latest login
npx eas-cli@latest init                      # links the project, writes extra.eas.projectId to app.json — commit it
npx eas-cli@latest env:set --name EXPO_PUBLIC_API_URL --value https://<api-host>/api --environment production --visibility plaintext
npx eas-cli@latest env:set --name EXPO_PUBLIC_API_URL --value https://<staging-host>/api --environment preview --visibility plaintext
npx eas-cli@latest build:version:set         # only if a version was already published by hand
```

`EXPO_PUBLIC_*` values are inlined into the bundle at build time and are public — never put secrets there. Changing the URL needs a new build.

Build and submit:

```bash
npx eas-cli@latest build --profile preview --platform android    # APK link for testers
npx eas-cli@latest build --profile production --platform all
npx eas-cli@latest submit --profile production --platform ios      # App Store Connect → TestFlight
npx eas-cli@latest submit --profile production --platform android  # Play Console (first upload by hand, then a service account key)
```

Before the first store release:

- **Backend first:** apply `prisma/migrations/20261202000000_auth_sessions` (ADR 0028) to the production database and deploy the API before any build reaches users — sign-in and refresh rely on it. The API must be served over https. Native apps send no `Origin`, so `FRONTEND_URL` (CORS) needs no change.
- **Store listings:** privacy policy URL, support URL, screenshots (6.9" iPhone, 13" iPad because `supportsTablet` is on, Android phone), description in uz/ru, App Store age rating, Play Data safety form (the app sends account and business data to your own server; the camera only reads barcodes on the device).
- **Review account:** a demo tenant login for App Review / Play review, with sample data.
- **Account deletion:** accounts are created on the web, not in the app. If sign-up is ever added to the app, Apple requires in-app account deletion.
- **Push notifications** (ADR 0029): after `eas init`, upload an FCM v1 service-account key for Android (`eas credentials` → Android → FCM V1) and let the first iOS build create the APNs key. They do not work in Expo Go; test on a development or preview build. Users turn them on in Ko'proq → Bildirishnomalar (order waiting for approval, decision on my order, money received). Set `EXPO_ACCESS_TOKEN` on the API only if enhanced push security is enabled in the Expo project.
- **Export compliance:** `ios.config.usesNonExemptEncryption: false` (only standard HTTPS) is set, so no questionnaire per build.
- **Icons:** generated from the web brand mark (Lucide "Package" on the primary indigo). Replace `assets/icon.png`, `assets/android-icon-*.png` and `assets/splash-icon.png` if a designed logo appears. The splash only shows in a release build, not in Expo Go or the dev client.

## Checks

```bash
npm run typecheck   # tsc, including specs and typed routes
npm run lint        # expo lint
npm test            # node --test over the pure helpers (add new spec files to the script)
npx expo-doctor
```
