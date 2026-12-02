# Security Summary

**Reviewed Files**: 51
**Issues Resolved**: 9

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Email Verification Gate on API | `server/middleware/auth.ts` | 34 | Backend REST endpoints accepted valid Firebase ID tokens even when `email_verified` was false. | High | Fixed | Enforced `decoded.email_verified === true` inside `requireAuth`, returning HTTP `403 Forbidden` until verified. |
| Token Exposure & Room Access in WebSockets | `server/services/wsHub.ts` | 92 | Auth token was passed in the `/ws?token=` URL query string (exposable in proxy/server logs), `email_verified` was unchecked, `dm_*` rooms could be subscribed to by non-participants, and burst connections caused $O(N^2)$ broadcast storms. | High | Fixed | Moved auth to first WebSocket frame (`{ type: 'auth', token }`), verified `email_verified`, enforced `dm_<uid>_` / `_<uid>` authorization, gated `call:signal` on LiveKit configuration, added per-socket rate limiting, and coalesced presence broadcasts. |
| Cross-Origin Request Policy | `server/app.ts` | 10 | Empty `CORS_ALLOWED_ORIGINS` fell back to allowing any origin, and wildcard `*.run.app` origins were broadly permitted. | High | Fixed | Restricted CORS to explicit `CORS_ALLOWED_ORIGINS`, configured `APP_URL`, and development localhost origins, returning HTTP `403` for disallowed origins. |
| Client Background Listeners & Unverified Data Sync | `src/context/AuthContext.tsx` | 135 | Unverified sessions could initialize profile/directory listeners and WebSocket connections before completing email verification. | Medium | Fixed | Gated profile/directory subscriptions and `wsClient.connect()` behind `user && user.emailVerified`. |
| Group Leave & Receipt Manipulation Rules | `firestore.rules` | 380 | Voluntary group-leave rules omitted subset checks on `participantIds` and `adminIds`, member unread increments had no `+1` bound, receipt updates lacked monotonic `hasAll` guards, and notification creation lacked chat membership verification. | High | Fixed | Added `hasAll` subset checks on participants/admins/receipts, `+1` bound on peer unread increments, and chat participation checks on notification creation, then deployed rules to Firestore. |
| Unverified Cloud Storage Reads | `storage.rules` | 28 | Avatar and chat media `allow read` rules checked `request.auth != null` without requiring a verified email. | Medium | Fixed | Updated Storage read rules to `isSignedIn()`, requiring `email_verified == true` consistently across reads and writes. |
| Unsafe Media & Avatar URL Schemes | `src/utils/urlSafety.ts` | 1 | Dynamic `src` and `href` links in chat media and avatars rendered URL strings without validating URI schemes. | Medium | Fixed | Added `getSafeHttpUrl()` to permit only `http:`, `https:`, and single-slash relative asset paths, blocking `javascript:`, `data:`, and protocol-relative links. |
| Error Leakage on Malformed JSON | `server/middleware/errorHandler.ts` | 54 | Malformed JSON request bodies fell through Express body-parser as unhandled `SyntaxError` and returned HTTP `500`. | Low | Fixed | Added explicit HTTP `400 Bad Request` handling for JSON parse errors and `413 Payload Too Large` for oversized bodies. |
| Multi-Session Offline Race | `src/context/AuthContext.tsx` | 217 | Closing one browser tab fired `beforeunload` and marked the user offline globally even when other tabs remained open. | Low | Fixed | Removed the unconditional `beforeunload` offline write so server-side socket tracking manages multi-session presence accurately. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Call Credentials | `server/config/env.ts` | `LIVEKIT_API_SECRET`, `TURN_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL` load from server-side `process.env` only and were verified absent from built frontend `dist/` bundles. |
| API Payload Validation | `shared/validation/schemas.ts` | All request bodies validate strictly via Zod bounds before reaching business handlers, rejecting path traversal IDs and dangerous MIME types. |
| PII Separation | `firestore.rules` | Public profiles (`users_public`) contain zero email or privacy settings, while `users_private` forbids collection listing and restricts `get`/`write` strictly to the owning user. |
| Rate Limiting & Circuit Breaking | `server/middleware/rateLimiter.ts`, `server/services/circuitBreaker.ts` | Per-IP and per-user rate limiters plus Opossum circuit breakers guard API endpoints and LiveKit calls cleanly. |

## PoC Verification

### Unverified Account Access to Protected API & WebSocket Hub

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Email Verification Enforcement |
| Impact | High |
| Affected File | `server/middleware/auth.ts:34` and `server/services/wsHub.ts:114` |
| Test Scenario | Send an HTTP request (`Authorization: Bearer unverified-user-c`) to `/api/v1/users/me` and send `{ "type": "auth", "token": "unverified-user-c" }` over `/ws`. |

#### How It Was Fixed
Both the Express authentication middleware and the WebSocket first-frame authentication handler now verify `decoded.email_verified === true` immediately after validating the Firebase ID token.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unverified request arrives at `requireAuth` (`server/middleware/auth.ts:33`) or `wsHub` (`server/services/wsHub.ts:113`) | Firebase token decodes with `email_verified: false` |
| 2 | Reaches check `if (!decoded.email_verified)` at `server/middleware/auth.ts:34` and `server/services/wsHub.ts:114` | Guard triggers immediately |
| 3 | Final result | HTTP returns **403 Forbidden**; WebSocket closes with **4003** |

#### Conclusion
**Fix Verified** — Verified in `tests/unit/e2e-audit.test.tsx` and `tests/unit/circuitBreaker-and-api.test.ts` that unverified Firebase accounts cannot access backend API routes or real-time WebSocket channels.

---

### Disallowed Cross-Origin Request & Unauthorized Direct-Message Room Subscription

#### Summary
| Field | Value |
|---|---|
| Issue Type | Permissive CORS Allowlist & Missing DM Room Check |
| Impact | High |
| Affected File | `server/app.ts:10` and `server/services/wsHub.ts:30` |
| Test Scenario | Send `Origin: https://evil-attacker.example.com` to `/api/v1/users/me` and send `{ "type": "chat:subscribe", "chatId": "dm_uid_bob_uid_charlie" }` authenticated as `uid_alice`. |

#### How It Was Fixed
`getAllowedCorsOrigins()` builds a strict explicit origin set (`CORS_ALLOWED_ORIGINS`, `APP_URL`, dev localhost) without wildcards, and `isAuthorizedChatSubscription()` verifies that any `dm_*` room subscription matches `dm_<uid>_` or `_<uid>`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Cross-origin request reaches `cors` origin validator (`server/app.ts:45`) | Origin missing from `allowedOrigins` throws `HttpError(403, ...)` |
| 2 | Malicious `chat:subscribe` reaches `server/services/wsHub.ts:254` | `isAuthorizedChatSubscription('dm_uid_bob_uid_charlie', 'uid_alice')` evaluates to `false` |
| 3 | Final result | CORS request returns **403 Forbidden**; WebSocket returns `{ type: 'error', message: 'Forbidden chat room' }` |

#### Conclusion
**Fix Verified** — Disallowed origins and cross-user DM subscriptions are deterministically blocked and covered by automated regression tests.

---

### Unsafe Dynamic Media URI Schemes

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated URL Scheme in `src` / `href` |
| Impact | Medium |
| Affected File | `src/utils/urlSafety.ts:1` and `src/components/chat/ChatWindow.tsx:557` |
| Test Scenario | Supply `javascript:alert(1)` or `data:text/html,<script>alert(1)</script>` as `mediaUrl` or avatar `src`. |

#### How It Was Fixed
Added `getSafeHttpUrl()` to parse URLs and permit only `http:`, `https:`, and single-slash relative asset paths before binding them to `<img>`, `<video>`, `<audio>`, `<a>`, or the image lightbox.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Dynamic URL enters `getSafeHttpUrl()` at `src/utils/urlSafety.ts:1` | URL parsed via `new URL(...)` |
| 2 | Reaches protocol check at `src/utils/urlSafety.ts:10` | Non-`http:`/`https:` scheme returns `undefined` |
| 3 | Final result | Unsafe media link is omitted from the DOM (**Handled Safely**) |

#### Conclusion
**Fix Verified** — Verified in `tests/unit/e2e-audit.test.tsx` that `javascript:`, `data:`, and `//` URLs return `undefined` while valid HTTPS storage and relative asset URLs pass cleanly.

---

### Firestore Group Leave, Receipt Erasure, and Unverified Storage Reads

#### Summary
| Field | Value |
|---|---|
| Issue Type | Incomplete Authorization & Monotonicity Constraints |
| Impact | High |
| Affected File | `firestore.rules:380` and `storage.rules:28` |
| Test Scenario | A leaving group member attempts to swap `participantIds`, inject an admin, inflate `unreadCount` past `+1`, strip `readBy` receipts, or read Storage files with an unverified account. |

#### How It Was Fixed
`firestore.rules` now enforces `existing().participantIds.hasAll(incoming().participantIds)`, admin membership containment, `unreadCount <= existing().unreadCount + 1`, monotonic `hasAll` on `deliveredTo`/`readBy`, and chat membership on notification creation; `storage.rules` requires `isSignedIn()` (`email_verified == true`) for all reads.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Write or read reaches Firestore / Storage security rules | Enters collection rule matcher |
| 2 | Evaluates Action D / `unreadCount` / `deliveredTo.hasAll` / `isSignedIn()` | Rule predicate fails on tampered payload |
| 3 | Final result | Request rejected with **PERMISSION_DENIED** |

#### Conclusion
**Fix Verified** — Updated rules passed `eslint firestore.rules` and `firestore.rules.test.ts` with zero errors and were deployed to the active Firestore database via `DeployRules`.
