# Instagram Pending Request Helper

A browser-console script that cancels your **pending (sent) Instagram follow requests** in bulk, automatically, without using any Instagram API.

It works by driving Instagram's own web interface: it opens each profile from your data export in a separate popup window, finds the **"Requested"** button, clicks it, confirms the dialog, and verifies that the profile now shows **"Follow"** again. This is exactly the path you would take by hand, just automated and paced like a human.

> **Version note:** this replaces the older canceller. The new version is still fully automatic, but it no longer hangs or locks up the page: all the work happens in a separate background popup window, and timers run in a Web Worker so they are not throttled when the window is in the background.

---

## Table of contents

1. [What it does](#what-it-does)
2. [What's new vs. the old version](#whats-new-vs-the-old-version)
3. [Requirements](#requirements)
4. [Getting your pending requests file](#getting-your-pending-requests-file)
5. [Usage](#usage)
6. [Controls and keyboard shortcuts](#controls-and-keyboard-shortcuts)
7. [Modes: automatic vs. keyboard](#modes-automatic-vs-keyboard)
8. [Speed presets](#speed-presets)
9. [Safety mechanisms](#safety-mechanisms)
10. [How it works internally](#how-it-works-internally)
11. [Progress saving and resuming](#progress-saving-and-resuming)
12. [Configuration reference](#configuration-reference)
13. [Supported input formats](#supported-input-formats)
14. [Language support](#language-support)
15. [Debugging](#debugging)
16. [Troubleshooting](#troubleshooting)
17. [Known quirks](#known-quirks)
18. [Disclaimer](#disclaimer)

---

## What it does

- Reads a list of usernames from your Instagram data export (`pending_follow_requests.html` or `.json`).
- Opens each profile in a popup window and checks its state.
- If the profile shows **Requested**, it clicks the button, handles the confirmation dialog, and checks that the request was really cancelled.
- Skips profiles where the request is already gone, was accepted (you now follow them), or the account no longer exists.
- Saves progress in `localStorage`, so you can stop at any time and resume later.
- Stops immediately if Instagram shows any warning or restriction dialog.

## What's new vs. the old version

| | Old version | This version |
|---|---|---|
| Runs automatically | Yes | Yes |
| Where it runs | In the main page; could get stuck / freeze the tab | In a separate popup window, in the background |
| Timers | Normal `setTimeout` (throttled in background tabs) | Web Worker timers (not throttled), with automatic fallback |
| Screen sleep | Could sleep and stall the run | Requests a Screen Wake Lock |
| Pacing | Fixed or simple delays | Human-like random delays, random long pauses, and periodic breaks |
| Safety | Basic | Block/warning detection, per-session cap, consecutive-failure stop, cancellation verification |
| Resume | Limited | Persistent per-username progress |
| Speed | One speed | Three presets (safe / fast / turbo) |

## Requirements

- A desktop browser (Chrome, Edge, Firefox; Chromium-based is the most tested).
- Logged in to **instagram.com** in the tab where you run the script.
- Pop-ups allowed for instagram.com (the script opens one popup window).
- Your Instagram data export containing the pending follow requests.

## Getting your pending requests file

1. Instagram → **Settings → Accounts Center → Your information and permissions → Download your information**.
2. Choose **Some of your information** → **Connections** → **Follow requests** (pending / recent follow requests).
3. Choose format **HTML** or **JSON**, then request the download.
4. Unzip the archive and find `pending_follow_requests.html` (or `.json`).

## Usage

1. Open **instagram.com** in a browser tab where you are logged in.
2. Press **F12** → **Console**.
3. Paste the entire contents of `instagram_pending_helper.js` and press **Enter**.
   - If your browser warns about pasting into the console, follow its instructions (for example, type `allow pasting` first in Chrome/Firefox).
4. A control panel appears in the top-right corner of the page.
5. Click the file picker and select your `pending_follow_requests.html` / `.json`.
6. Choose a **speed** and a **session limit**, and leave **Automatic mode** checked if you want it to run on its own.
7. Click **▶ Start**. A popup window opens and profiles load one after another.
8. Leave the popup open. You can keep working in other windows; the script keeps running in the background.
9. When it finishes (or hits the limit) the panel shows the summary. To continue another day, paste the script again, load the same file, and press Start; finished usernames are skipped automatically.

If the browser blocks the popup, allow pop-ups for the site via the address-bar icon and press Start again.

## Controls and keyboard shortcuts

**Panel (main page):**

| Control | Purpose |
|---|---|
| File picker | Load the `.html` / `.json` export |
| Speed | `Safe (slow)`, `Fast` (default), `Very fast (risky)` |
| Session limit | Max cancellations in one run (`0` = unlimited) |
| Automatic mode | Script cancels on its own after a random delay |
| ▶ Start | Begin processing the queue |
| ⏹ Stop | Stop after the current step; progress stays saved |
| 🗑 Reset saved progress | Clears the remembered "done" list |
| Log | Live log, newest on top (last 200 lines kept) |

**Popup overlay (bottom center of the popup):**

- Buttons: **Cancel (Enter)** and **Skip (S)**.
- Keys (work in both the panel page and the popup):
  - `Enter` or `C` → cancel this request now
  - `S` → skip this profile (not recorded as done, so it comes back next run)
- You can also click the "Requested" button yourself. The script detects it and moves on.
- Keys are ignored while you are typing in an input/textarea/select.

## Modes: automatic vs. keyboard

**Automatic mode (checkbox on):** after a profile loads and is recognized as "Requested", the script waits a human-like random time (the overlay shows a countdown) and then cancels it by itself. You can still press `S` to skip, or `Enter` to cancel early. If the page state is not understood, the profile is skipped and counted as a failure.

**Keyboard mode (checkbox off):** the script loads each profile and waits for you. Press `Enter`/`C` to cancel, `S` to skip. If a cancel cannot be verified, it stays on that profile so you can finish it by hand.

## Speed presets

Preset values (all in milliseconds unless noted):

| Preset | Wait per account | Gap after a cancel | Break every N cancels | Break length |
|---|---|---|---|---|
| **safe** | 6,000 – 18,000 | 1,500 – 3,500 | 10 – 20 | 3 – 8 min |
| **fast** (default) | 3,000 – 8,000 | 1,000 – 2,200 | 25 – 40 | 2 – 4 min |
| **turbo** | 1,500 – 4,000 | 700 – 1,500 | 40 – 60 | 1.5 – 3 min |

The "wait per account" is the average of two random draws in the range, so values cluster around the middle like a human would behave. With 10% probability, a **long pause** of 25–50 seconds is used instead.

`turbo` is faster but more likely to trigger Instagram's rate limiting. Use `safe` if you have a very large list or an account you care about.

## Safety mechanisms

- **Warning/restriction detection:** only inside `div[role="dialog"]` the script looks for phrases such as "Try again later", "Action blocked", "We restrict certain activity", "Suspicious", "Temporarily blocked" (English and Turkish variants). If found, it **stops immediately**. If this happens, read what Instagram says, wait 24–48 hours, and retry with a lower limit and the `safe` preset.
- **Session cap:** stops after the configured number of successful cancellations. Continue the next day with the same file.
- **Consecutive failure stop:** after 3 failures in a row (unrecognized page, unverified cancel), the script halts, since the Instagram UI may have changed or your session may have dropped.
- **Cancel verification:** after clicking, it polls for up to ~7 seconds until the profile shows "Follow". Only then is the account counted as done.
- **Safe skipping:**
  - Request already gone (shows Follow) → marked done.
  - Request was accepted (shows Following) → **left untouched**, marked done.
  - Page not found / deleted / renamed / blocked → marked done as "not found".
- **Confirm-button matching is strict:** it clicks only buttons matching cancel-request / unfollow wording and never buttons like "Cancel", "Not now", or "Close".
- **Breaks:** in automatic mode it takes a random long break every N cancels (see presets).
- **Wake Lock:** asks the browser to keep the screen on so the run is not interrupted by sleep.
- **No API, no tokens:** nothing is sent anywhere except normal page loads and clicks in your own browser session.

## How it works internally

1. **Parsing (`parseUsernames`)**
   - JSON: looks for `relationships_follow_requests_sent`, `follow_requests_sent`, `pending_follow_requests`, or a plain array. Extracts usernames from strings, `string_list_data[0].value`, `username`, or `href`.
   - HTML: first looks for table cells labelled "Username" / "Kullanıcı adı" and reads the next cell. If none, falls back to scanning `a[href*="instagram.com/"]` links, ignoring reserved paths (`explore`, `accounts`, `direct`, `p`, `tv`, `reel`, `reels`, `stories`).
   - Usernames are validated with `^[a-zA-Z0-9._]{1,30}$`, de-duplicated case-insensitively, and filtered against saved progress.
2. **Queue / state (`S`)** holds the queue, index, counters (`ok`, `skipped`, `notfound`, `already`), mode, cap, popup handle, failure counter, break counters, and the wake lock.
3. **Background timers:** a tiny Web Worker (`onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)`) is created from a Blob URL. `sleep()` posts a request to the worker and resolves when it answers, so timing is not throttled when the window is hidden. If the worker is blocked (for example by CSP), it falls back to normal `setTimeout`.
4. **Navigation (`navigate`)** sets the popup's location to `https://www.instagram.com/<username>/` and waits (up to 14 s) until the document is complete. A marker (`__ighMark`) on the old window object detects that a real navigation happened.
5. **State detection (`readState`)** looks at the popup page and returns one of:
   - `requested` – header has a "Requested / Request sent" button
   - `follow` – header shows "Follow / Follow back"
   - `following` – header shows "Following"
   - `notfound` – page says it isn't available
   - `unknown` – anything else (redirects, login page, still loading)

   Button texts are normalized (lowercase, Turkish characters folded, accents and apostrophes removed) so Turkish and English UIs both match.
6. **Settling (`settle`)** waits until the same non-unknown state is seen twice in a row (up to 12 s) so it does not act on a half-loaded page.
7. **Cancelling (`doCancel`)** clicks the Requested button, waits for the confirmation dialog (up to ~6 s), checks the dialog for block wording, then clicks the confirm button (unfollow / cancel request wording). It logs the dialog's button labels once to help debugging.
8. **Verification (`verifyCancelled`)** polls up to ~7 s for the Follow state.
9. **Waiting for action (`waitAction`)** runs a 500 ms loop that watches for: stop, popup closed, a block dialog, the user manually cancelling, or the auto-timer expiring.
10. **Main loop (`run`)** ties everything together: cap check, navigate, settle, handle special states, act, count, save progress, gap sleep, and breaks.

## Progress saving and resuming

- Done usernames are stored in `localStorage` under the key `ig_helper_done_v1` (lowercased).
- A username is recorded when it is cancelled, already gone, already accepted, or not found.
- **Skipped** profiles (via `S` or auto-skip on failure) are **not** recorded, so they are retried next run.
- On loading a file, already-done usernames are removed from the queue and shown as "Previously done".
- The reset button removes the key. Note that `localStorage` is per browser profile and per origin; clearing site data also clears progress.

## Configuration reference

All values live in the `CFG` object at the top of the script (the selected speed preset overwrites the pacing values at Start).

| Key | Default | Meaning |
|---|---|---|
| `DONE_KEY` | `ig_helper_done_v1` | `localStorage` key for saved progress |
| `DEFAULT_CAP` | 150 | Default session cap in the logic (the panel input defaults to 500 and overrides it) |
| `GAP_MIN` / `GAP_MAX` | 1500 / 3500 | Pause after a successful cancel before the next profile |
| `SETTLE_TIMEOUT` | 14000 | Max wait for the popup page to finish loading |
| `HUMAN_MIN` / `HUMAN_MAX` | 6000 / 18000 | Per-account wait range in auto mode |
| `LONG_PAUSE_CHANCE` | 0.1 | Probability of a longer pause instead |
| `LONG_MIN` / `LONG_MAX` | 25000 / 50000 | Long pause range |
| `BREAK_EVERY_MIN` / `BREAK_EVERY_MAX` | 10 / 20 | Cancels between long breaks |
| `BREAK_MIN` / `BREAK_MAX` | 180000 / 480000 | Long break length |
| `MAX_CONSEC_FAILS` | 3 | Stop after this many failures in a row |

## Supported input formats

- `pending_follow_requests.html` (Instagram HTML export, English or Turkish labels)
- `.json` exports with any of: `relationships_follow_requests_sent`, `follow_requests_sent`, `pending_follow_requests`, or a bare array of strings/objects.

## Language support

Button and message detection works for **English and Turkish** Instagram interfaces ("Requested" / "İstek gönderildi", "Follow" / "Takip et", "Following" / "Takiptesin", "Unfollow" / "Takibi bırak", etc.). Other languages would need extra patterns in `RE_REQ`, `RE_FOLLOW`, `RE_FOLLOWING`, `RE_BLOCK`, and the `CONFIRM` / `CANCEL` regexes inside `doCancel`.

## Debugging

The script exposes `window.__igh` in the main page console:

```js
__igh.S                 // current state (queue, counters, flags)
__igh.CFG               // current configuration
__igh.readState('user') // detected state of the profile in the popup
__igh.parseUsernames(text, 'file.json')
__igh.norm('İstek gönderildi') // normalization helper
```

Every log line is also printed to the console with the prefix `[IG Helper]`.

## Troubleshooting

| Problem | What to do |
|---|---|
| Popup does not open | Allow pop-ups for instagram.com, press Start again |
| "Could not read file" | Check the file type and structure; try the JSON export instead of HTML (or vice versa) |
| "Page state not understood" repeatedly | Make sure you are logged in inside the popup (it shares your session); Instagram's UI may have changed |
| "Confirm button not recognized" | Check the dialog button labels printed in the log and add the wording to the `CONFIRM` regex |
| Stopped with a warning/restriction message | Read the message, wait 24–48 hours, use the `safe` preset and a lower limit |
| 3 failures in a row | Session may have expired or the UI changed; reload, log in again, re-paste the script |
| Run pauses when computer sleeps | Disable sleep/screen saver; the wake lock helps but is not guaranteed on every browser |
| Closed the popup by accident | Press Start again; it reopens and continues from saved progress |

## Known quirks

- The panel input defaults the session limit to **500**, which overrides `DEFAULT_CAP` (150). `AUTO_MIN`, `AUTO_MAX` and `AUTO_DEFAULT_CAP` exist in `CFG` but are currently unused.
- The auto-mode checkbox label says "6–18 s random wait", but the actual waits follow the selected speed preset.
- Pasting the script a second time rebuilds the panel but appends the CSS block again (harmless).
- Progress lives in the browser's `localStorage`; it is not synced between browsers or machines.

## Disclaimer

This tool automates clicks on instagram.com in **your own logged-in session**, only for your own account's pending requests. Automating the web interface may go against Instagram's Terms of Use, and Instagram can rate-limit or temporarily restrict accounts that act too fast. The built-in pacing, caps, and stop conditions reduce that risk but cannot remove it. Use it at your own risk, prefer the `safe` preset for large lists, and stop immediately if Instagram shows any warning. Not affiliated with or endorsed by Instagram or Meta.
