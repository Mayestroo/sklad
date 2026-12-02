# 0029. Push notifications through Expo, bound to device sessions

Date: 2026-12-03

## Context

The mobile app (Expo) should tell people about the few things that need them
now, without opening the app: an order waiting for approval, a decision on
their own order, money coming into the cash desk. Notifications must never
reach someone who signed out, someone who lost access, or another company, and
they must never break or slow down the document that caused them.

## Decision

- Phones register an **Expo push token** with `PUT /api/auth/push-devices`
  (`DELETE` to stop). Like `/api/auth/sessions` it acts only on the caller, so
  it has no tenant permission. A row (`push_devices`) is bound to the
  **sign-in session** of the access token (ADR 0028): a revoked, expired or
  impersonation session receives nothing, and deleting the session deletes the
  row. A token is unique: signing in on the same phone as someone else moves it.
- Each device stores the **event kinds it switched on** (`events`) and its
  language. Three kinds exist: `order.approval` (managers who can see sales),
  `order.decision` (the order's author and assigned seller), `payment.received`
  (users with `finance:view`; finance incomes and customer payments). Who may
  receive a kind is checked again at send time from the user's current roles
  and permissions (`mayReceive`), so a revoked permission stops notifications
  without touching the device. The person who did the action is not notified.
- Notifications are sent **after the document is committed**, from the
  controller, fire-and-forget. `PushService.notify*` never throws: a failure is
  logged and the document result is returned as usual. Notifications are not
  business data, so this is not a silent fallback in the sense of ADR 0022.
- Delivery: `POST https://exp.host/--/api/v2/push/send` in batches of 100, with
  `EXPO_ACCESS_TOKEN` when enhanced push security is on. A ticket with
  `DeviceNotRegistered` deletes that token. Receipts are not polled yet.
- Texts carry the document number, counterparty and amount with its currency
  (ADR 0010); tapping opens the document in the app (`data.url`).

## Consequences

- Message content (customer names, amounts) passes through Expo and Apple /
  Google push services.
- Android needs FCM v1 credentials uploaded to Expo, iOS an APNs key (EAS
  sets it up on the first build); push does not work in Expo Go.
- Adding a kind: extend `PUSH_EVENTS`, `mayReceive`, a text builder, a hook
  after the commit, and the mobile switches.
- Delivery problems that only receipts reveal (invalid credentials, rate
  limits) are not surfaced yet.
