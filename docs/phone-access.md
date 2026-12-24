# Plania on the phone (2.12)

Plania stays bound to `127.0.0.1:3737` on the machine. The phone reaches it through Tailscale: `tailscale serve`
terminates HTTPS on the machine with a real certificate for its tailnet name and forwards to the loopback port.
Nothing listens on the LAN, and only devices signed in to your tailnet can open it.

HTTPS is what the phone needs: the home-screen app, the service worker and push notifications only work
in a secure context, and the session cookie is `Secure`.

## 1. Expose the server on the tailnet (once)

Prerequisites, in the Tailscale admin console (DNS page): MagicDNS on, and HTTPS Certificates enabled.
Tailscale installed and signed in on the machine and on the phone, with the same account.

On the machine:

```bash
tailscale serve --bg --https=443 http://127.0.0.1:3737
```

`--bg` keeps the serve config after the terminal closes and across reboots. Without it
(`tailscale serve --https=443 http://127.0.0.1:3737`) it serves only while the command runs.

Check it, and read the URL:

```bash
tailscale serve status
```

It prints `https://<mac-name>.<tailnet>.ts.net` → `http://127.0.0.1:3737`. That is Plania's phone URL.
The first request may take a few seconds while Tailscale gets the certificate.

To stop it:

```bash
tailscale serve --https=443 off
```

### Why this works with the session cookie

`tailscale serve` sends `X-Forwarded-Proto: https` (and `X-Forwarded-Host`) to the server. Plania trusts
those headers only because the server is bound to `127.0.0.1`: every request comes from this machine, either a
local browser or `tailscaled`. Login marks the cookie `Secure` when the request is HTTPS (directly or per
`X-Forwarded-Proto`) or comes to a loopback host (`localhost`, `127.0.0.1`), which browsers treat as secure.
Cookies are per host name, so log in once on the tailnet URL even if you are logged in on `localhost:3737`. Over HTTPS
the cookie is `__Host-plania_session`: no other page on that name can set or replace one. A session from before takes
the new name by itself on the next visit.

**A write counts only from Plania's own page (PLA-394).** A cookie goes by host name and not by port, so any page served
on this machine sends the owner's session along with what it asks. Every write that carries the session must name
Plania's own page (`Origin`, or `Sec-Fetch-Site` when there is none), else it is `403 FOREIGN_ORIGIN`. Whatever sits in
front of Plania must therefore keep `Host` or send `X-Forwarded-Host`; `tailscale serve` does both. Requests with a
Bearer token are not affected.

## 2. VAPID keys for push (once)

Push messages are signed with a VAPID key pair that lives in the main checkout's `.env`. Generate one:

```bash
pnpm vapid
```

It prints three lines. Paste them into the `.env` in your Plania folder:

```
PLANIA_VAPID_PUBLIC=<the public key it printed>
PLANIA_VAPID_PRIVATE=<the private key it printed>
PLANIA_VAPID_SUBJECT=mailto:<your email>
```

The subject must be a `mailto:` or `https:` URL; Apple's push service refuses the message otherwise.
Keep the private key out of git (`.env` is ignored). Changing the pair later invalidates every
subscription: each device turns the switch off and on again.

Restart the service so it reads the keys (see the deploy steps on PLA-I5). Without the keys the server
runs as before: `GET /api/push/public-key` answers `PUSH_NOT_CONFIGURED` and the switch says so.

## 3. Install the app

### iPhone (iOS 16.4 or later)

1. Open the tailnet URL in **Safari** (push for web apps needs Safari's Add to Home Screen; other iOS
   browsers can install too from iOS 16.4, but Safari is the tested path).
2. Log in.
3. Share button → **Add to Home Screen** → Add.
4. Open Plania **from the home-screen icon**. iOS only offers push to the installed app, never to a tab.

### Android (Chrome)

1. Open the tailnet URL in Chrome and log in.
2. Menu (⋮) → **Install app** (or **Add to Home screen**).
3. Open it from the launcher. On Android, push also works in a normal Chrome tab.

## 4. Turn push on

In the installed app: the **⋯** menu (top right) → **Avisarme cuando me toque**. The phone asks for
permission; allow it. The switch subscribes this device (`POST /api/push/subscribe`); turning it off
unsubscribes it (`DELETE /api/push/subscribe`). Each device has its own switch.

What sends a notification: a question an agent asks, a step that waits on you
(a `human_action` blocker, typed or parsed from a `The owner:` line) and a release that is ready to ship.
The server looks once a minute and sends one message per device for everything new in that minute, so a
burst is one notification. Tapping it opens the Bandeja on the right tab (Decisiones or Pasos).

A device whose subscription the push service rejects as gone (`404`/`410`) is removed on the next send;
turn the switch on again there. On iPhone, if notifications stop, check Settings → Notifications → Plania.

## Troubleshooting

- The switch is greyed out with "Abre Plania desde el icono": you are in a Safari tab on iPhone; open the
  installed app.
- "Push no está configurado en el servidor": the VAPID keys are missing from `.env`, or the service has not
  restarted since they were added.
- Login loops on the phone: you opened `http://` instead of the `https://…ts.net` URL.
- `tailscale serve status` shows nothing after a reboot: the command ran without `--bg`; run it again with it.

## El Probador's live copy (PLA-I52-5)

«Pruébala en vivo» on a delivery opens the delivery's own copy, already signed in as the project's test user.
Plania serves it through a small proxy on a loopback port (never the LAN; any other peer gets 403). When the machine
has Tailscale, Plania also runs `tailscale serve --bg --https=<that port> http://127.0.0.1:<that port>` so the
phone opens it at `https://<mac-name>.<tailnet>.ts.net:<port>`, and turns that entry off when the copy stops
(after 20 minutes unused, or when a newer delivery replaces it). On the machine it opens on the loopback name Plania's page
is not on (next section). Without Tailscale the card says so and the link
opens on the machine only. `PLANIA_TAILSCALE_BIN` points at the CLI when it is not in the usual places.

## The live app of a final review (PLA-I125-5)

«Probarla en vivo» on an initiative's final review opens `/ceo/sala/<project>/<initiative>`: the app inside Plania's
own page, beside what was asked for. It runs in the initiative's room (`src/captures/rooms.ts`: the exact commit, with
a database of its own) behind the same kind of proxy, so the phone reaches it through the tailnet the same way. What
is different from the copy above:

- **It is never on Plania's own host name on this machine** (both proxies): with Plania at `localhost:3737` it opens at
  `127.0.0.1:<port>`, and the other way round. Browsers keep cookies by host name, so the owner's session does not go to
  it and nothing it sets reaches Plania. It answers only to that name and to the machine's tailnet name. A room opens
  only when the page that asks is Plania's own.
- On the tailnet there is one name for both. There the proxy is what keeps them apart: Plania's cookies (`plania_*`) are
  taken out of every request and out of every answer, live sockets included, and so are `Clear-Site-Data`,
  `Strict-Transport-Security` and the headers that say who the owner is.
- Only Plania's page may frame it: `X-Frame-Options` and `frame-ancestors` are replaced in answers to that frame, and
  nowhere else. A live socket from any other page is refused.
- In the frame the browser takes it for another site and keeps none of its cookies, so the proxy keeps them for it. A
  cookie the app writes or reads from a script works only in a tab of its own.
- HTML pages in the frame carry one script of Plania's (`src/captures/vivo-overlay.ts`) that scrolls to a part and says
  which element was pointed at. A page opened in a tab of its own, and anything that is not HTML, passes untouched.
- One is on at a time. It stops when the owner leaves the page, after 20 minutes without use, after 2 hours whatever it
  does (turning it on again gives it two more), and at once when Plania needs the room.
- What it says of a thing the owner pointed at (address, element, words) reaches the builder's note cut short, between
  quotes and marked as the page's words, never the owner's.

What this does not cover: the app's server runs as the owner's own user on this machine, like everything the builder
runs, so it is not kept from the machine's files by any of this. And a tab the app opens by itself on Plania's host name and
its own port still receives the cookie: only a host name just for Plania would end that.
