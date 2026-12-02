# 28. Device Sessions and Rotating Refresh Tokens

## Context
Refresh tokens were 7-day JWTs that the server never stored. Nothing could revoke one: signing out only cleared the client, and a lost phone stayed signed in for up to 7 days. There was no logout endpoint and no way to see where an account was signed in. A refresh also dropped the impersonation flag. The mobile app (iOS / Android) keeps users signed in far longer than the web, so this had to change before release.

## Decision
1. **One `auth_sessions` row per signed-in device.** The row records the user, platform (`web` / `ios` / `android` / `unknown`), device name, user agent, IP address, the impersonating super-admin (if any), last use, expiry and revocation (time and reason). It is user data, not tenant data: queries go by the caller's user id or by the hash of the token the caller holds (allowlisted in `tenant-scope.spec.ts`).
2. **Opaque refresh tokens, stored as SHA-256 hashes only.** A token is 32 random bytes (base64url). A database leak gives no usable token.
3. **Rotation on every refresh.** `POST /auth/refresh` returns a new access token **and a new refresh token**. The old one is still accepted for `ROTATION_GRACE_MS` (60 s), so a phone that lost the response on a bad network is not signed out. Presented later, it means the token was copied: that session is revoked (`REFRESH_TOKEN_REUSE`). The swap is a conditional update on the stored hash, so two concurrent refreshes cannot both rotate.
4. **Lifetime.** Each refresh extends the session by 30 days (sliding), with a cap of 90 days from sign-in. Revoked and expired rows are pruned 30 days later, on the user's next sign-in.
5. **Access tokens carry `sid`.** `JwtStrategy` rejects a token whose session is revoked or expired, so logout and revocation take effect at once, not when the access token expires. This adds one indexed lookup to the user query the strategy already made.
6. **Endpoints.**
   - `POST /auth/logout` (by refresh token; always 200).
   - `GET /auth/sessions` (the caller's devices; `current` marks this one).
   - `DELETE /auth/sessions/:id` (one device).
   - `DELETE /auth/sessions` (every device except this one).
   - Tenant admins: `GET /api/users/:id/sessions` (`users:view`) and `DELETE /api/users/:id/sessions` (`users:edit`).
   - Deactivating a user revokes all their sessions.
7. **Impersonation** opens its own session marked with the super-admin. It stays an impersonation after a refresh, and exiting it revokes it.
8. **Upgrade without forced sign-out.** A pre-session refresh token (a JWT) is accepted on `/auth/refresh` once it verifies, and is turned into a session. Access tokens without `sid` keep working until they expire (1 day).

## Consequences
- Clients must store the refresh token returned by every refresh. The mobile app does. The web app does not refresh: it signs in again after the access token expires, and calls `/auth/logout` on sign-out.
- A legacy JWT refresh token can be converted until it expires (at most 7 days after the deploy).
- Out of scope: password change (no endpoint exists yet; when added, it should revoke the other sessions) and a web screen listing devices (the API is ready).
