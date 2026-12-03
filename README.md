# O-I-DU

An ultralightweight, encrypted local dashboard that unifies your MTN 5G outdoor unit (ZTE G5FA) and indoor WiFi router (ZTE MF296A) into one clean interface. Works on macOS, Windows, Linux, and mobile phones over your home WiFi.

## Screenshots

### Live overview and 3 hop connection check

![O-I-DU live overview dashboard](docs/screenshots/overview.png)

### Connected devices and live per device traffic

![O-I-DU connected devices and traffic monitor](docs/screenshots/devices.png)

### SMS inbox and verification code catcher

![O-I-DU SMS inbox and OTP catcher](docs/screenshots/messages.png)

### One click calibrated setup explanation modal

![O-I-DU calibrated setup modal](docs/screenshots/calibration.png)

### Mobile home WiFi view (PWA)

<p>
  <img src="docs/screenshots/mobile.png" alt="O-I-DU mobile PWA view" width="320" />
</p>

## What it does

- **Unified live overview**: Streams real time download speed, upload speed, 5G and 4G signal quality, uptime, monthly data usage, and connected device counts every 2 seconds over Server Sent Events with no page reloads.
- **Data usage trend chart**: Logs periodic usage snapshots into local SQLite for 24 hour, 7 day, and 30 day trend views with mouse hover and mobile touch scrubbing, daily averages, and projected monthly pace.
- **Plan purchase and expiry tracker**: Tracks your broadband start date, renewal countdown, and router SIM number, with optional SMS sync from MTN inbox messages.
- **Messages and OTP catcher**: Reads and sends SMS through the outdoor unit SIM and highlights the latest verification code with one tap copy.
- **Balance checks (USSD)**: Runs quick MTN USSD codes (`*323#`, `*461*4#`, `*310#`, `*123*1*1#`, or custom codes) and saves encrypted reply history locally.
- **Connected devices and per device traffic**: Lists active WiFi and wired devices from the indoor router with 5 GHz and 2.4 GHz band detection, live download and upload speeds, total data consumed per device (tracked past ZTE's 2.15 GB 32 bit counter limit), friendly nicknames, and WiFi access pause controls.
- **Guest WiFi QR and equipment controls**: Displays scannable QR codes and revealable passwords for both WiFi bands, a 3 hop latency check (Indoor WiFi, Outdoor unit, Internet), and separate restart controls for each box.
- **One click calibrated setup and revert**: Audits 8 speed, WiFi channel, reach, and firewall settings across both routers, explains each in plain language behind an info modal, saves an AES 256 GCM encrypted backup snapshot before applying, and provides a one click Revert button if anything feels off.
- **Phone access on home WiFi (PWA)**: Opt in toggle in Settings lets you open O-I-DU from your iPhone or Android phone on the same WiFi by scanning a QR code and adding it to your home screen.

## Security

- Router credentials, cached SMS messages, and saved USSD replies are encrypted at rest with **AES 256 GCM** (per value random 12 byte IV and AAD binding) inside `~/.oidu/oidu.db` (`0600` permissions on macOS and Linux).
- The 256 bit master encryption key is sealed automatically using your OS key store: **macOS Keychain** on macOS, **Windows DPAPI** (`CurrentUser` scope) on Windows, and an owner only `0600` keyfile fallback on Linux.
- Optional dashboard passcode lock backed by **scrypt** (`timingSafeEqual`), signed `HttpOnly` `SameSite=Strict` session cookies, and exponential brute force rate limiting.
- Local server binds strictly to `127.0.0.1` by default, validates `Host` and `Origin` headers, enforces a custom CSRF header on mutating endpoints, validates all payloads with Zod, and requires live router verification before saving credentials.
- Phone access on WiFi is strictly disabled by default and cannot be turned on unless Dashboard Lock is enabled first.

## Requirements

- **Node.js 22.5 or newer** (uses built in `node:sqlite` and `node:crypto` with zero native C++ build tools)
- **pnpm** (`corepack enable` or `npm install -g pnpm`)
- MTN 5G outdoor unit (ZTE G5FA, default `192.168.254.1`) and indoor WiFi router (ZTE MF296A, default `192.168.0.1`)

## Getting started (macOS, Windows, Linux)

```bash
git clone https://github.com/wisdomdivine/O-I-DU.git
cd O-I-DU
pnpm install
pnpm dev
```

Open `http://127.0.0.1:5173` and sign in once with your outdoor unit (`192.168.254.1`) and indoor router (`192.168.0.1`) passwords. If your routers use different local IP addresses, click **Change router IP addresses** on the sign in screen.

### Standalone local production mode

```bash
pnpm build
pnpm start
```

This runs the single lightweight server on `http://127.0.0.1:4719` (override the port with the `OIDU_PORT` environment variable).

### Using O-I-DU on your phone

1. Build and run the app (`pnpm build && pnpm start`, or keep `pnpm dev` running after building once).
2. Open **Settings** on your computer and turn on **Dashboard lock** with a passcode.
3. Turn on **Allow phone access on home WiFi** in Settings.
4. Scan the QR code from your phone while on the same home WiFi, enter your passcode, and tap **Add to Home Screen** for a full screen app experience.
5. On Windows, allow Node.js on Private networks if Windows Defender Firewall prompts you.

## Stack

- React, TypeScript, Tailwind CSS, Framer Motion, Hugeicons, Inter typography
- Hono on Node.js with built in `node:sqlite` and `node:crypto`

## License and copyright

Copyright (c) 2026 Wisdom (@wisdomdivine). All rights reserved under the terms of the [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE).

- Personal use, learning, and home hosting are free.
- Any fork, redistribution, or rebranded copy must preserve the original copyright notices, the [NOTICE](NOTICE) file, and the [LICENSE](LICENSE) file, and must clearly state what was changed.
- Any modified version that is distributed or served over a network must release its complete corresponding source code under AGPL-3.0.

## Disclaimer

O-I-DU is an independent, unofficial open source tool built for personal home router management. It is not affiliated with, endorsed by, or connected to MTN Group, MTN Nigeria, or ZTE Corporation. All trademarks and logos belong to their respective owners.
