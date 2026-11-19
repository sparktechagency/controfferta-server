# CORS and cookies

How Controfferta API clients authenticate from a browser, a native app, or a server. Implementation lives in `src/app/modules/auth/auth.cookies.ts` and `src/app.ts`.

---

## Two client types

The API treats a request as a **browser** when it sends any of:

- `Sec-Fetch-Mode`
- `Sec-Fetch-Site`
- `Sec-Fetch-Dest`

Browsers and WebViews send these. Native apps and server clients usually do not.

| Client | Login / refresh response | How to call protected routes |
| :--- | :--- | :--- |
| Browser | Sets `HttpOnly` cookies. Body has `sessionId`, `role`, `_id` (tokens only in the fallback case below) | `credentials: 'include'` so cookies are sent |
| Native / server | Body includes `accessToken` and `refreshToken` | `Authorization: Bearer <accessToken>` |

Logout clears cookies for browser clients.

---

## CORS

`credentials: true` is always on. The `Origin` header must be trusted or the browser will block credentialed responses.

### Trusted origins

1. `FRONTEND_URL`
2. `DASHBOARD_URL`
3. `BACKEND_URL`
4. Every origin listed in `CORS_EXTRA_ORIGINS` (comma-separated)
5. Any `localhost`, `*.localhost`, or `127.0.0.1` origin (any port), in every environment

Empty or invalid URLs in env are skipped. Requests with **no** `Origin` (same-origin navigation, curl, Postman, native apps) are allowed.

### Configuring extra origins

```env
FRONTEND_URL=https://controfferta.it
DASHBOARD_URL=https://dashboard.controfferta.it
BACKEND_URL=https://api.controfferta.it
# Optional LAN / preview frontends
CORS_EXTRA_ORIGINS=http://10.10.26.188:3000,https://preview.example.com
```

The origin must match **exactly**, including scheme and port (`http://10.10.26.188:3000` ≠ `https://10.10.26.188:3000`).

### Frontend checklist

```js
fetch(`${API}/api/v1/auth/login`, {
  method: 'POST',
  credentials: 'include',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password }),
});
```

Without `credentials: 'include'`, the browser will not store or send auth cookies.

---

## Auth cookies

| Cookie | Purpose | Path |
| :--- | :--- | :--- |
| `accessToken` | Short-lived JWT for protected routes | `/api` |
| `refreshToken` | Longer-lived JWT for `POST /api/v1/auth/refresh-token` | `/api` |

Both are `HttpOnly` (not readable from JavaScript). Path `/api` covers `/api/v1` and future versions.

On refresh, a browser with the refresh cookie does not need to send the token in the body; the API copies the cookie into the validated body.

### SameSite and Secure

These follow the **request**, not only env URLs:

| Situation | SameSite | Secure |
| :--- | :--- | :--- |
| Request is plain HTTP | `Lax` | off |
| HTTPS, frontend and API are the same site (e.g. `app.example.com` + `api.example.com`) | `Lax` | on in production, or when `SameSite=None` |
| HTTPS, configured frontend/dashboard is on another site than `BACKEND_URL` | `None` | on |
| HTTPS, `Origin` is localhost and `BACKEND_URL` is not localhost | `None` | on |

**Hard rule:** browsers reject `Secure` / `SameSite=None` cookies on plain HTTP. A LAN API such as `http://10.x.x.x` always gets `Lax` + non-Secure cookies, even if env URLs look cross-site.

`X-Forwarded-Proto: https` (typical behind a reverse proxy) counts as HTTPS.

---

## What works where

CORS allows the request. Cookie rules decide whether the browser will **keep and send** the session. Use this table when choosing a setup.

| Frontend origin | API base URL | CORS | Cookies | What the client should do |
| :--- | :--- | :--- | :--- | :--- |
| `http://localhost:3000` | `http://localhost:5013` | Allowed | Work (`Lax`) | `credentials: 'include'` |
| `http://localhost:3000` | `https://api.example.com` | Allowed | Work if HTTPS (`None`+`Secure`) | `credentials: 'include'` |
| `http://localhost:3000` | `http://10.x.x.x:5013` | Allowed | **Do not work** (cross-site + HTTP) | Use Bearer tokens from the login body |
| `http://10.x.x.x:3000` | `http://10.x.x.x:5013` | Needs matching `CORS_EXTRA_ORIGINS` (or that URL in `FRONTEND_URL`) | Work if same host (`Lax`) | `credentials: 'include'` |
| `https://app.example.com` | `https://api.example.com` | Needs configured URLs | Work | `credentials: 'include'` |
| Native app / Postman | any | N/A (no Origin / not a browser) | Not used | Read tokens from the body; send Bearer |

### Localhost → LAN HTTP fallback

When a browser on localhost calls a **non-localhost HTTP** API, cookies cannot be relied on. Login still sets cookies for completeness, and the JSON body **also** includes `accessToken` and `refreshToken`. Store them and send:

```http
Authorization: Bearer <accessToken>
```

On HTTPS APIs this fallback is not used; prefer cookies with `credentials: 'include'`.

---

## Common failures

| Symptom | Likely cause |
| :--- | :--- |
| Login `200`, then `/me` is `401` | Cookies not sent: missing `credentials: 'include'`, wrong API host, or localhost → LAN HTTP (use Bearer) |
| Browser CORS error on credentialed request | Origin not in trusted list; add it to `FRONTEND_URL` / `DASHBOARD_URL` / `CORS_EXTRA_ORIGINS` |
| Cookies present in response but not stored | Expecting `SameSite=None` on HTTP — not allowed; use same host or HTTPS, or Bearer |
| Refresh `400` missing `refreshToken` | Non-browser client must send `{ "refreshToken": "..." }` in the body |

---

## Env reference

| Variable | Role |
| :--- | :--- |
| `FRONTEND_URL` | Primary website origin (CORS + cross-site cookie detection) |
| `DASHBOARD_URL` | Admin dashboard origin |
| `BACKEND_URL` | Public API URL (CORS + whether the API is treated as localhost) |
| `CORS_EXTRA_ORIGINS` | Optional comma-separated extra browser origins |

Restart the API process after changing these values.
