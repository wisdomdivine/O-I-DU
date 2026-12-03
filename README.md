# O-I-DU

An ultralightweight, encrypted local dashboard that unifies your MTN 5G outdoor unit (ZTE G5FA) and indoor WiFi router (ZTE MF296A) into one clean interface.

## What it does

- **Unified live overview**: Streams real time download speed, upload speed, 5G and 4G signal quality, uptime, monthly data usage, and connected device counts every 2 seconds over Server Sent Events with no page reloads.
- **Data usage trend chart**: Logs periodic usage snapshots into local SQLite for 24 hour, 7 day, and 30 day trend views, daily averages, and projected monthly pace.
- **Plan purchase and expiry tracker**: Tracks your broadband start date, renewal countdown, and router SIM number, with optional SMS sync from MTN inbox messages.
- **Messages and OTP catcher**: Reads and sends SMS through the outdoor unit SIM and highlights the latest verification code with one click copy.
- **Balance checks (USSD)**: Runs quick MTN USSD codes (`*323#`, `*461*4#`, `*310#`, `*123*1*1#`, or custom codes) and saves encrypted reply history locally.
- **Connected devices and per device traffic**: Lists active WiFi and wired devices from the indoor router with 5 GHz and 2.4 GHz band detection, live download and upload speeds, total data consumed per device (tracked past ZTE's 2.15 GB 32 bit counter limit), friendly nicknames, and WiFi access pause controls.
- **Guest WiFi QR and equipment controls**: Displays scannable QR codes and revealable passwords for both WiFi bands, a 3 hop latency check (Indoor WiFi, Outdoor unit, Internet), and separate restart controls for each box.

## Security

- Router credentials, cached SMS messages, and saved USSD replies are encrypted at rest with **AES 256 GCM** (per value random 12 byte IV and AAD binding) inside `~/.oidu/oidu.db` (`0600` permissions).
- The 256 bit master encryption key is stored in **macOS Keychain** (`com.oidu.vault`), with an owner only `0600` keyfile fallback on non macOS environments.
- Optional dashboard passcode lock backed by **scrypt** (`timingSafeEqual`), signed `HttpOnly` `SameSite=Strict` session cookies, and exponential brute force rate limiting.
- Local server binds strictly to `127.0.0.1`, validates `Host` and `Origin` headers, enforces a custom CSRF header on mutating endpoints, validates all payloads with Zod, and requires mandatory live router verification before saving credentials.

## Stack

- React, TypeScript, Tailwind CSS, Framer Motion, Hugeicons, Inter typography
- Hono on Node.js with built in `node:sqlite` and `node:crypto`

## Getting started

```bash
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173` and sign in once with your outdoor unit (`192.168.254.1`) and indoor router (`192.168.0.1`) passwords.

For a standalone local production build:

```bash
pnpm build
pnpm start
```

The production server runs on `http://127.0.0.1:4719` (configurable via `OIDU_PORT`).
