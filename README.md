# Creator Booth

**v1.5.6**

A football-only AI chat app for fans and creators: match and player analysis, research with sources, match-day scripts and club banter, backed by Gemini's live Google Search, our own checked **data bank** (fixtures, results, tables, facts) and real match/coach data (API-Football), not just whatever the model remembers from training. Runs as a website and as an Android app (see the `creator-booth-app` project).

## Admin 2.2.9 — Requests spread 7 s apart, only inside the API window, one match per request

- **The free plan refuses `ids`** ("Free plans do not have access to the Ids parameter", seen in the Log on 2 Jan). The daily run no longer tries batches (they wasted a request each time); set `API_IDS_BATCH=1` only on a paid plan. One request = one match.
- **Requests are spread out:** never two API-Football calls closer than 7 s, at most 6 in any minute, and the pass stops before Vercel's 60 s limit. What is left is continued by the next ping (every 2 hours from 05:00 to 21:00 UTC, see `due-sync.yml`); a day is finished when no match in the window is waiting, otherwise the next ping continues 90 minutes later. Each pass asks for at most 8 match details and 6 absentee lists.
- **Only matches inside the API window are asked for** (today +/- 1 day); older ones stay queued for a match file and cost no request.

## Admin 2.2.8 — One phone message when anything needs you

- **One phone message when anything needs you**, not only when API-Football fails: after the daily run, if the list changed (or once a week while it stays the same) it names up to 3 items — API failing, the daily update not finished, matches that can still be saved for under a day, clubs where the line-up coach differs, matches past the API window. Reads stored data only.

## Admin 2.2.7 — Database health check, retries while it is down

- **While Supabase is down/restricted nothing is wasted:** the daily run asks the database first and does not call API-Football if it cannot be read; a run that hit a database error is retried by the later pings (05, 09, 13, 19 UTC). New `health.yml` checks the database every 6 hours (`?mode=health`); a red run means it did not answer.

## Admin 2.2.6 — Everything runs once a day: results, line-ups, absentees, in batches; coach watch removed

- **The background work now runs once a day** (05:00 UTC, 06:00 in Nigeria). It was running about every 10 minutes and re-read the database each time, which used about 540 MB of Supabase egress a day (8.6 GB against the 5 GB free limit). The site also refuses a second run on the same day, so extra pings cost nothing; a run that hit an API error may try once more 3 hours later.
- **The daily run, in order:** the open matches and today's/tomorrow's list (moved days, kick-offs), results of matches that are over, line-ups/events/stats of finished matches (up to 20 per request, up to 3 requests), absentees (up to 20 matches per request, `injuries?ids=`), then football-data.org (its own quota) and the stored-data coverage check. About 6-10 API-Football requests a day.
- **Removed from the automatic run:** coach watch, coach photos, squads, transfers, kick-off stamping and the Highlightly top-up. The Coach check card (line-up coach versus our table) stays. The Admin buttons for squads, transfers and Highlightly still work by hand.
- The GitHub schedule file `due-sync.yml` now says `0 5 * * *`.

## Admin 2.2.5 — Coach check: the coach who started last wins when API-Football lists two open spells

- Wrong coach fix: when API-Football listed two coaches with an open spell at a club (Wenger and Arteta at Arsenal), the first one listed won. Now the one who started last wins. Arsenal was corrected by hand (Mikel Arteta, locked).

## Admin 2.2.4 — API-Football: pauses 3 hours after a suspended answer instead of knocking again

- When API-Football answers "account is suspended", every job and the live proxy now stop asking for 3 hours (before, each job kept knocking). "Run the daily update now" clears the pause at once, for after you fix the account.

## Admin 2.2.3 — API-Football: one shared per-minute budget, match details in batches

- API-Football safety: every call now takes a slot from one shared per-minute budget (`lib/api-budget.js`): at most 8 calls in any rolling minute across the background jobs, Admin buttons and the public football proxy (visitors only get a slot while 4 or fewer were used, and never wait; the proxy answers 429 "busy" instead). The free plan allows 10 a minute and API-Football may block a key or IP after repeated bursts; before this, one busy evening could send 11 calls within seconds (1 results check + up to 8 details + 2 absentee checks). Match details are now read in batches with `fixtures?ids=` (up to 20 matches in 1 request, API-Football's documented multi-id call); if the plan refuses it the job falls back to one request per match and says so in the Log. The football proxy now keeps answers 60 s at the edge (was 15 s).

## Admin 2.2.2 — Chat briefing shows the exact kick-off time

- The chat's match briefing now shows the exact stamped kick-off (UTC) in each match header instead of the schedule's guessed time (it said 15:00 for matches that kick off at 12:30 or 20:00 UTC).

## 1.8.8 — Chat waits longer for the data bank

- Chat fix: asking "Today's games" got "no data bank" because building the briefing read about 11 MB of match details across every league and the app gave up after 6 s. The briefing now reads all match lists at once, reads details only for the last 8 matches of the clubs it describes, is kept for 90 s, and lists EVERY fixture of the match day (one line each, kick-off in UTC), not just the ten biggest. See `matchdayBriefing` in `lib/bank-context.js`; new store read `listDetailsByIds`.

## Admin 2.2.1 — Chat: today's games answered in full, data bank much faster

- The chat now waits up to 9 s (was 6 s) for the data bank before answering without it. Web files update over the air, no new APK needed.

## 1.8.7 — Match screen: injured and suspended players under the line-ups

- The match screen's Line-up tab now shows an "Injured and suspended players" card under the bench: one column per club, with a red cross (injured), red card (suspended) or amber ? (doubtful), the player and the reason. Read from the absentees the data bank already saves with each match; "Nobody was listed" is shown when the list was asked and came back empty, and nothing is shown when it was never asked. Return dates are not part of the data. Web files update over the air, no new APK needed.

## Admin 2.2.0 — Morning check: moved matches are found every day

- Morning check: once a day from 06:00 Lagos the data bank asks API-Football for today's and tomorrow's matches (2 requests). A league match listed on a different day than our season schedule (brought forward or moved) is moved to its real day with its real kick-off, so results, details and absentees look at the right day. Matches the bank has no row for are only named in the Log. See `lib/day-fixtures.js`.

## Admin 2.1.9 — Broken accents repaired, match card shows fresh absentees

- **Broken accents in player names are repaired.** API-Football sometimes sends a name whose bytes were read in the wrong encoding ("JovanoviÄ‡" for "Jovanović", "HÃ¸jlund" for "Højlund"). New `lib/fix-text.js` turns it back (two-byte sequences only, only when the result is valid UTF-8) and `compactDetail` now applies it to every match detail it builds, so it cannot come back. The existing damage was repaired directly in the data: 50 match details and 8 players (M. Ljubičić, N. Čelik, R. Obrić, C. Inao Oulaï, L. Jovanović, O. Søe, A. Maksimović, O. Højlund; none had flags or profiles).
- **The match card shows what was just saved.** The public match answer is cached for a minute, so after "Saved 9 absentees" the reloaded card showed the old copy without the list. The card now asks for a fresh copy.
- **Rennes coach recorded by hand** (Haise left 27 Nov 2026, S. Tambouret interim from 27 Nov) and the phantom Saudi row Abha v Al Riyadh (26 Nov) marked as a provisional date: data changes only, no code.

## Admin 2.1.8 — Restore Absentees action, try-anyway button

- **Fix: the match card's "Absentees" button did nothing since 2.1.5.** When the alert code was added, the server action `injuries` was deleted by mistake. It is back. A new test (`tests/admin-actions.test.mjs`) now checks that every action `admin.html` calls exists in `api/admin.js`, so this cannot happen silently again. (The automatic absentees job in the 20-minute run was not affected.)
- **Absentees for a match outside the date window:** the card says no request was sent and offers **Try anyway (1 request)**, in case API-Football still answers for that fixture. Nothing is asked unless you tap it.

## Admin 2.1.7 — Test alert with a 15 second delay

- **"Test in 15 s (leave the app)" button** next to the test notification. While CB Admin is open and in front, Android does not draw an alert in the tray: the app shows it as a message inside the page instead (that is what happened in the first test). The delayed test gives you time to press Home so you see the real phone alert and can tap it.

## Admin 2.1.6 — Alerts for the CB Admin app, calmer Log

- **Alerts for the CB Admin Android app (Firebase).** CB Admin is only a shell around this page, and an Android shell cannot use browser alerts, so the app registers its own Firebase token (table `admin_device_tokens`; saved by the admin actions `pushToken` / `pushTokenOff`) and the server sends it a normal Firebase notification with the existing `FIREBASE_SERVICE_ACCOUNT`. Tapping it opens CB Admin and, after you unlock, the Log. The browser (Web Push) way from 2.1.5 stays for Chrome. Alerts go to CB Admin first; the main Creator Booth app is only the fallback when no admin phone is registered. **Needs the new CB Admin app file (v1.2.0)**, built with the Firebase file for `com.creatorbooth.admin` (see that repo's README).
- **Log: matches past the API window are written down once, not every 6 hours, and are no longer marked "failed".** The line now says "no requests sent". Only matches still inside the window (still fetchable) are reminded every 6 hours.
- **Coach watch no longer runs back to back.** The slow re-check of every club's coach now waits at least 2 hours between requests (still at most 8 a day); vacancies are unaffected.

## Admin 2.1.5 — Absentees saved automatically, alerts open the CB Admin app, request-waste fixes

- **Alerts now go to the installed CB Admin app itself** (the commit message calls this release 2.2.0; the number is 2.1.5) (Web Push, no new package). On Overview tap **Turn on alerts on this phone** once inside the installed CB Admin app and allow notifications; **Send test notification** then reaches that app, and tapping an alert opens CB Admin and, after you unlock it, the Log. Until a phone is subscribed, alerts still go to the main Creator Booth app (which opens Admin in the browser). Needs the Vercel variables `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (set) and the table `admin_push_subs` (created; also in `supabase/bank.sql`).
- **Absentees are saved automatically.** For finished matches whose day is still inside the free plan's date window, oldest day first, the 20-minute job asks API-Football who is absent (type and reason; the API gives no return date) and stores it in the match's detail (`absent`; an empty list means "asked, nobody listed"). It costs 1 request per match, runs only when no match details are waiting and 30+ requests are left, takes at most 2 a run, asks each match once and pauses an hour after an API error. The match card shows the saved list; the **Absentees** button asks (and saves) by hand.
- **No request is sent for a match outside the date window.** *Fetch details now* and *Absentees* on the match card now refuse older matches with a plain message and send nothing.
- **Fix: Coach watch repeated one failing request.** Saving a coach change (Arsenal) failed with "All object keys must match" and the job asked the API again every 10 minutes (8 requests in a morning). The save now groups rows by their keys, and coach watch pauses 3 hours after any error.
- **Kick-off stamping no longer asks for matches whose date is only a schedule guess** (the Saudi rows), which cost 2 requests every 6 hours for nothing.
- *About the red "Coverage watch ... already past it" Log lines:* they cost no requests. They list finished matches that have no details and whose day left the window; they disappear when the details are loaded another way (file import).

## Admin 2.1.4 — Alert taps open the Log

- **Admin opens on the page named in the link** (`admin.html?go=log`). The alert and test notifications now carry that link, so after you unlock, the Log opens.

## 1.8.6 — Admin alerts open the Admin page

- **Tapping an admin alert (for example "API-Football is failing") now opens the Admin page** instead of the chat screen. After you unlock Admin it goes straight to the Log. Web update only (the push and browser plugins are already in APK 1.4.4+), so no new APK is needed.

## Admin 2.1.3 — Match card: venue shown properly

- **Match card fix:** the venue showed as "[object Object]"; it now shows the stadium name and city.

## Admin 2.1.2 — Match card: Absentees check

- **Match card: "Absentees (1 request)" button.** Asks API-Football which players it lists as absent for that match and shows team, player, type and reason, plus the raw first row so we can see every field the API sends. Nothing is saved. Added to test whether the API gives reasons or return dates. (A duplicate `injuriesGetter` in the first push of 2.1.2 broke the build; fixed straight after. It reuses the existing getter.)

## Admin 2.1.1 — Test notification button on Overview

- **"Send test notification to my phone" button on Overview.** It sends a push to the account in `ADMIN_ALERT_USER_ID` and says plainly if no phone is registered or push is not configured. The result is also written to the Log.

## Admin 2.1.0 — Matches tab: tap a match for its card, and fetch its details now

- **Tap a match in the Matches tab to see its card:** score, status, date, round, venue and referee, events (goals, cards, subs), line-ups with formation, coach and ratings, and statistics. It carries the same information as the app's match screen but is not pixel-identical. "Edit result" is a button on the card.
- **"Fetch details now" button:** gets the details of that one finished match straight away instead of waiting for the 20-minute job. It costs 1 API-Football request, or 2 if the match's fixture id is not known yet. The free plan only serves days close to today, so older matches may be refused; the API's own message is shown plainly, with the requests left today.

## Admin 2.0.9 — Guessed-date matches hidden from Gaps and Overview

- **Matches whose date is only a schedule guess are now hidden from the Gaps tab and the Overview coverage watch** (they were shown at the bottom / as "date guessed" in 2.0.8). They stay in the database untouched; the real date will come from API-Football. Test updated (`tests/coverage-watch.test.mjs`).
- **Al-Faisaly coach recorded (data):** Giovanni Solinas resigned, club announced it on Saturday evening 21 Nov 2026 (ysscores.com, article of 22 Nov: left by mutual consent, no reason given; spl.com.sa 25 Nov: "resigned"). Tunisian Mohamed Dahmane (spelled "Dahman" by both sources) took over as interim; first match v Al Diriyah 26 Nov. Neither source gives his exact start date, so none is stored. The pasted report's "poor start" reason and "22 Nov same-day" dates were not supported by the sources and were not recorded. Spelling "Mohamed Dahman" is stored as the same person as "Mohamed Dahmane".

## Admin 2.0.8 — Gaps no longer counts matches whose date is only a schedule guess

- **Gaps no longer counts matches whose date is only a guess.** Matches from a pasted schedule carry the note "date provisional (round date)". Until a real kick-off is known they are not shown to have been played, so they are not counted as gaps (badge, overview, coverage). The Gaps tab still lists them at the bottom with a warning "Date is a guess ... do not type a score". Reason: 9 Saudi rows labelled round 15 had a placeholder date of 26 Nov, but the real round-13 matches for all 18 clubs already exist (3 typed, 6 from API-Football), so those 9 are the schedule's later fixtures with a wrong date, not missed results. Their true dates will come from API-Football when they are within its window. Test `tests/gaps.test.mjs`.
- Data facts checked 29 Nov: the Saudi League revised calendar (matchweeks 13-21, 26 Nov 2026 to 30 Jan 2027, announced 9 Nov) is published only as a PDF the app could not read, so no revised Saudi dates were entered by hand. Seven European matches of 26 Nov (5 Conference League, 2 Europa League) were played; their scores were confirmed from the supplied match file.

## Admin 2.0.7 — Admin lock waits 3 minutes while a file is being chosen

- **Admin no longer locks while you choose a file.** Leaving the Admin for 10 seconds still locks it, but when you tap a file chooser (import boxes, coach list file, zip) the wait becomes 3 minutes, so you can browse your files slowly. Coming back or choosing a file ends the long wait. Leaving for any other reason is unchanged (10 seconds).

## Admin 2.0.6 — Import preview: what-could-go-wrong checks

- **Match-details import now checks "what could go wrong" before you save** (`lib/detail-check.js`, test `tests/detail-check.test.mjs`; runs in the Preview of the Import tab, stored data only, no API requests, nothing blocks a save). For every match it flags: players not in our squad list of that club, and names spelled differently from our squad (they would not join the player's page); a club we have no squad for (names cannot be checked, they stay inside the match); the file's coach against our coach table; stored score or date different from the file; not 11 starters, a player or shirt number listed twice, strange minutes; names in the events who are in neither line-up; yellow/red cards in the statistics that differ from the events; events after a player was sent off or substituted. The multi-file box now lists every warning of every match (it showed only the first one).
- File prepared for the 26 Nov gaps: cards shown to coaches/staff were removed (not a player, not collected by our data).

## Admin 2.0.5 — Coach check: outgoing coaches are history; Same person button; Champions League results from football-data.org

- **Coach check no longer flags a coach who has left.** If a line-up still names a coach whose recorded spell (history) ended on or up to 3 days before that match, it is history, not a mismatch. This clears D.C. United (R. Weiler, line-up 7 Nov, left 14 Nov) and Abha (D. Burić, line-up 30 Oct, left 28 Oct). A line-up well after the end date still flags.
- **New "Same person" button** next to "Keep ours" on every Coach check card, for two spellings the app did not recognise as one person. It asks for confirmation, then merges them like "Merge as ..." (every spelling remembered, row renamed). It is NOT for different people: Weiler and Pareja are two coaches, use "Keep ours" there.
- **Champions League results from football-data.org** (`lib/fd-results.js`, test `tests/fd-results.test.mjs`): when UCL matches of the last 30 days have no score, the 30-minute job asks football-data.org once (at most every 3 hours, key `FOOTBALL_DATA_API_KEY`, no API-Football request) and fills full-time scores and half-time only for matches without a score. Extra-time and penalty matches are left for a person (not guessed). Europa League, Conference League and Saudi are not on that free plan; those gaps still need a hand-typed score on the Gaps tab or another source.

## Admin 2.0.4 — Phone alert when API-Football refuses our requests

- **Phone alert when API-Football refuses us.** The 30-minute due check now reads our own log (no API request) and, if API-Football says the account is suspended, the key is wrong or the daily limit is reached in the last 3 hours, sends a push to your phone: reason plus the date it started failing (since the last good API-Football sync in the log). At most one alert every 12 hours; each alert is also written to the Log tab (kind `alert`). New file `lib/api-alert.js`, test `tests/api-alert.test.mjs`.
- **Needs one Vercel variable:** `ADMIN_ALERT_USER_ID` = the id of the app account that should get the alert (push also needs the existing `FIREBASE_SERVICE_ACCOUNT`). Without it the alert is only written to the log.
- Where the key lives: `API_SPORTS_KEY` (API-Football). Right now API-Football itself answers "Your account is suspended", so a new key from the same account will not help until the account is active again.

## 1.8.5 — Page address spelled Creator Booth for Google

- **Public football pages for Google** (plain server-rendered HTML from our data bank, no JavaScript needed): `/football` (index), `/football/<league>-table` for the six single-table domestic leagues (Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Saudi Pro League; MLS is left out because its official standings are two conference tables) (table, latest results, next fixtures, with a description that carries the real numbers) and `/football/<club>` for every club in them (position, head coach, latest results, next fixtures, squad). Each page has a canonical address, a title and description, breadcrumb data and links to the others. `sitemap.xml` is now generated from the same data (every league and club page) instead of a fixed file. Served by `/api/bank?mode=page` through `vercel.json` rewrites (still 12 functions) and cached at the edge for 15 minutes. Code: `lib/seo-pages.js`, test `tests/seo-pages.test.mjs`.
- **Correctly spelled address.** The site was only at `creator-boot.vercel.app` (no "h"), which is why a search for "Creator Booth" did not match it. `creator-booth.vercel.app` is now added to the Vercel project; the page address, sitemap and structured data use it. The old address keeps working (the installed Android apps call it, so it must not change or redirect).
- What this can and cannot do: the pages make the site eligible to appear for searches like "premier league table 2026/27" or "arsenal head coach". Google decides ranking. Big sites (BBC, Sky, ESPN) hold the top places for the plain "premier league table" search, and the box with the table that Google itself shows comes from Google's own data. A new site normally needs weeks to be crawled.
- Owner steps in Search Console for the new address are in the app README.

## Admin 2.0.3 — Public football pages for Google (tables, results, clubs), sitemap, correctly spelled address

- The same public pages and the correctly spelled address, shipped with the web release above; the app only changes its page address metadata.

## 1.8.4 — Search box: clubs, players, coaches and football questions answered from our own data

- **Search box in the app** (magnifier in the top bar, app 1.8.4). Type a club, player or coach (a few letters is enough) or a football question ("Arsenal next match", "Premier League table"). It shows the matches and competition cards, short answer lines (table position, latest results, next fixtures, head coach, form), clubs, players and coaches; tapping one opens the club, player or match screen already in the app. It answers from our own data bank only: no AI, no API-Football request, no web search, so it can never use the daily requests. Anything it cannot find says so and offers "Ask Creator Booth" (sends the same text to the chat).
- Server: `GET /api/bank?mode=quick&q=...` (same function as before, so no new Vercel function), `lib/quick-search.js`; `planContext` now also returns `quick` (clean lines, none of the instructions meant for the AI). Test: `tests/quick-search.test.mjs`.
- **Google finds the site**: what was already in place (domain verified file, `robots.txt`, `sitemap.xml`, canonical, description, Open Graph, WebApplication data) is kept; added WebSite data with alternate names (CreatorBooth), a plain-text `<noscript>` description for crawlers, sitemap dates refreshed. Nothing here can promise a ranking: Google decides, and a new `*.vercel.app` address for a two-word name can take weeks. The steps only the owner can do are in the app README.

## Admin 2.0.2 — Merge everywhere also catches names that differ only by a prefix (Hoffenheim / TSG 1899 Hoffenheim)

- "Merge them everywhere" skipped names that differ only by a prefix or year the matcher ignores: "Hoffenheim" (8 Europa League matches) stayed apart from "TSG 1899 Hoffenheim". It now compares the stored names themselves, so this one shows up in the warning card too. Test added.

## Admin 2.0.1 — Coach history uses the merged coach name when a coach is replaced

- When a coach is replaced in the Coach check, the old coach is looked up in the coach history under his merged (canonical) name, so "R. Weiler" and "René Weiler" are one history entry, not two.
- Data recorded today (sources in each entry, shown with the club's previous coaches): Espanyol: Manolo González sacked 27 Oct 2026 (Copa del Rey exit to Sestao, 18th in LaLiga), Eder Sarabia from 28 Oct. D.C. United: René Weiler parted ways 14 Nov (no reason given). Inter Miami: Javier Mascherano stepped down 14 Apr 2026 (personal reasons). Abha: Damir Burić parted ways 28 Oct (results). Name merges added: R. Weiler, J. Mascherano, D. Burić, Kily / Cristian González.
- Not recorded (no source yet): who coached Inter Miami between Mascherano and Kily González (our line-ups list Angel Guillermo Hoyos from 18 Apr to 12 Sep), the date Kily González and Óscar Pareja started, and who Abha's table coach "Abdulrazak Alshabi" is.

## Admin 2.0.0 — Replaced coaches are kept in the coach history; nicknames count as spelling variants

- **A coach replaced in the Coach check is no longer erased.** "Use <name>" (one at a time, or from a coach list) now closes the old coach's spell in the coach history (shown as a previous coach, with the date) and opens the new one, the same as the automatic change detection. The reason (sacked, resigned, ...) is not known to us, so it is saved as "reason not recorded yet" until you set it on the coach's history entry; nothing is called "sacked" without a source. A spelling or nickname change is not a replacement and writes no history.
- **Nicknames are spelling variants.** Same surname with two different first names at the same club (José / Pepe Bordalás, Cristian / Kily González) is now offered under "Same person, different spelling" instead of as a different coach. It is only a suggestion: if a club really changed between two people with the same surname, do not merge them. (The earlier note that Diego and Giovanni Simeone stay separate no longer holds for the same club; a shared first name alone is still nothing.)
- Test added for both (`tests/coach-names.test.mjs`).

## Admin 1.9.9 — Coach names and club names: one spelling each (strict club match, merge everywhere, coach spelling merge)

- **Why it happened.** (1) The new Coach check matched a line-up club to our club row with a loose "one name inside the other" rule, so "Barcelona" was read as part of "RCD Espanyol de Barcelona" and Flick was shown for Espanyol. The saved line-ups themselves were correct (Espanyol's say Eder Sarabia). (2) "Merge" renames a club inside ONE league only. Leipzig was merged in the Bundesliga but stayed split in the Champions League (4 matches under "Leipzig", one of them a duplicate), and the coach row was created from that name. The same split existed for Celta and Hoffenheim (Europa League) and St. Truiden (Conference League). (3) Coach names had no merge at all: "M. Mićović", "Marko Mitrović" were three sources, one coach.
- **Club matching is strict** (`strictSameClub`): a name that is exactly another stored club is never read as a short form of this one. Used by the coach flag and the coach list compare. (Chat context already used an exact match, so chat players and coaches were not mixed.) "Paris" is still refused as ambiguous.
- **Coach rows are written under the canonical club name** (`lib/coach-canon.js`, applied inside both stores' `upsertCoaches`): a club with an alias can no longer get a second coach row.
- **Merge them everywhere** (Overview → Coach check, new warning card and `healApply` action, `lib/heal-names.js`): lists every club still stored under a name that has an alias, in any league, and merges it with the existing league merge (duplicate matches are dropped); also joins duplicate coach rows (keeps the locked row, then the one under the canonical name, then the one with a photo id). Asks to confirm first.
- **Coach spelling merge**: new table `bank_coach_names` (alias → canonical, in `supabase/bank.sql`). "Same person, different spelling" lists coaches whose table / line-up / file names share the first initial and have a surname within 2 letters (suggestion only, never automatic). One tap (or "Merge all") saves every spelling; from then on every source is read, and written, as the one canonical name. Photo id and lock stay as they were. A spelling difference no longer shows as a "different coach" flag; the compare file shows it as "spelling only".
- Tests: `tests/coach-names.test.mjs` (Barcelona/Espanyol, spellings, canonical writes, the Leipzig split with a duplicate match).
- To do after deploy: open Admin → Overview → Coach check, tap **Merge them everywhere**, then **Merge all** under spellings.

## Admin 1.9.8 — Coach list compare: club names written differently match our clubs, rows confirmed by a saved line-up are marked, and the file can be applied in one tap (all, or only line-up confirmed)

- **Coach list compare, improved** (tested on a 144-club file: 78 same, 66 different, 0 unmatched): another source's club names are matched to ours (exact name, then a known alternative like Inter → Internazionale Milano, then a looser rule only when it is unambiguous, so "Paris FC" and "Paris Saint-Germain" are never mixed); "Carille Fabio" = "Fábio Carille". Each difference says whether the latest saved line-up agrees with the file. Buttons **Use the file for the N confirmed by line-ups** and **Use the file for all N** (one confirmation, one request: action `coachResolveMany`, rows are locked).

## Admin 1.9.7 — Coach check: flags clubs whose line-up coach differs from our coach table, with Use / Keep buttons, and a compare-with-a-coach-list-file check (no API requests)

- **Coach check** (Admin → Overview): `lib/coach-flags.js` compares each club's coach in `bank_coaches` with the coach named in the club's last 3 saved line-ups (`store.lineupCoaches`, stored data only, **no API requests**). Differences are listed with **Use ‹name›** (saves it, locks the row, `api_id` 0 so the coach photo sync does not ask again) and **Keep ours** (locks the row and remembers the line-up name in the new column `bank_coaches.lineup_ack`, so it is not flagged again until a different name shows up). Same person written differently ("A. Hütter" / "Adolf Hütter") is not flagged.
- **Compare with a coach list file**: pick a JSON list `[{"club":…,"coach":…,"league":…}]` collected from another source (Colab script, run by hand now and then); differences get the same Use button, clubs not found are listed.
- Admin actions: `coachFlags`, `coachCompare`, `coachResolve`. Tests: `tests/coach-flags.test.mjs`.

## 1.8.3 — Matches without a confirmed date show their matchday ('Matchday 14 · date to be announced') instead of a date

- A match with no confirmed date (status `postponed`, or a schedule-guess date with no kick-off) is shown by its **matchday**, e.g. "Matchday 14 · Date to be announced", on the chat card, the match screen (Round / Date rows) and in the data given to the AI (`dateUnknown`, `roundLabel` in `lib/bank-context.js`). Postponed matches are now listed in a club's chat data ("postponed, no new date announced yet").
- 9 Saudi Pro League matchday-14 matches set to `postponed` on 22 Nov 2026 (see Admin 1.9.5 notes). When the league announces dates and API-Football lists them, the daily sync is expected to move them; if not, set the date by hand.

## 1.8.2 — Match screen: 'Highest rated player' is now 'MVP' with the player's photo (initials while it loads)

- Match screen: the "Highest rated player" card is now **MVP**, with the player's round photo (API-Football image from the line-up id; initials show while it loads or if there is no photo) and the rating on the right.
- Coach check list for the 58 mismatching coaches: postponed by the owner to Monday so the busy-day API credits are not used.

## 1.8.1 — Match events: no 'yellow/red' text under cards; players going off are shown in red

- Match events: the word "yellow"/"red" under a card is removed (the coloured card icon says it); the player going off (▼) is red, so it no longer looks like the grey assist line.

## 1.8.0 — Match screen: one timeline of goals (assist by), cards and substitutions (in and out) with Half-time and Full time divider lines

- The match screen's "Goals and cards" block is now **Match events**: goals (with "assist by"), cards and substitutions (▲ in, ▼ out, with minute) in one timeline, with a **Half-time · score** line after the first half and a **Full time · score** line at the end. The separate collapsed Substitutions box is gone.
- Needs the new app file (web updates reach the app through the bundle; the installed app updates via the Update sheet).

## Admin 1.9.6 — Hand-checked coaches can be locked (the automatic checks no longer overwrite them); chat now receives the saved goals, assists, cards and starting players of a match finished in the last 3 days and shows that match's card

- **Why the chat said "Guardiola coaches Man City":** our own coach table said so (written from API-Football on 12 Nov; Guardiola left in May 2026, Enzo Maresca was appointed on 29 June 2026). The chat is told our coach overrides memory, so the wrong row won. The row is corrected and **locked**: new column `bank_coaches.locked`; `upsertCoaches` never changes a locked row, and the coach re-check (`coach-chain`) and squad sync (`sync-squads`) skip it, so API-Football cannot put the old name back.
- **Match just finished:** for a club whose match finished in the last 3 days the chat data now includes a `LAST MATCH` line from the saved details: goals with minute and assist, cards, formations and starting players (never the line-up coach name). Disallowed goals / VAR / possession are not stored, and the line says so.
- **Match card:** a match finished in the last 3 days is now the card, unless the question is about fixtures (before, "analyze" showed the next fixture).
- Tests: `tests/context.test.mjs` (3 new).
- Not changed: the chat still adds a Google search to nearly every message; players named in a web result (e.g. Lewandowski at Barcelona) are not checked against our squads.

## Admin 1.9.5 — Coverage watch: matches with only a guessed (round) date are shown as 'date not confirmed', not as an alarm; the checker asks such dates every 3 hours instead of every 30 minutes (saves API-Football requests)

- A match whose date is only a schedule guess (no kick-off, note "date provisional") is shown as `date-unconfirmed`, not as closing/missed. `sync-due` asks a date with only such matches every 3 h (RETRY_UNSURE_MIN = 180) instead of every 25 min, saving API-Football requests. Tests: `tests/coverage-watch.test.mjs`.

## Vercel settings (Project → Settings → Environment Variables, then redeploy)

- `GEMINI_API_KEY` — your Gemini key (free tier, no card)
- `GEMINI_MODEL` — comma-separated, in priority order. **Recommended and now the default: `gemini-2.5-flash,gemini-2.5-flash-lite`.** Gemini 2.5 is used because Google Search grounding is free on it (500 searches/day shared); Gemini 3.x search needs a paid account. If a model is gone, busy or out of quota, the next one answers.
- `GROQ_API_KEY` — backup AI only (plain `openai/gpt-oss-120b`, no search) plus small helper tasks (`openai/gpt-oss-20b`). Groq's search models (`groq/compound*`) were retired and are no longer used.
- `API_SPORTS_KEY` — API-Football key (no spaces or quotes). Free plan: 100 requests/day, today ±1 day only.
- `SUPABASE_URL` — `https://krmjvfemsufduqdofuqy.supabase.co` (same project as the app's database)
- `SUPABASE_SERVICE_KEY` — Supabase → Project Settings → API Keys → the **secret** / `service_role` key. Server only; never put it in the website. Used by the data bank.
- `ADMIN_KEY` — a long password you invent. It opens `/admin.html`.
- `CRON_SECRET` — another long random string. Vercel sends it to the daily update so nobody else can trigger it.

## Data bank (v1.3.6)

Our own database of results so answers come from checked data, not the model's memory. Leagues covered: Premier League, La Liga, Serie A, Bundesliga, Ligue 1, Saudi Pro League, UEFA Champions League, Europa League, Conference League, and Inter Miami (any competition). Seasons are named by the year they start (2025 = 2025/26).

**One-time setup**
1. Supabase → SQL Editor → New query → paste the contents of `bank.sql` (kept outside this repo; already run for this project) → Run. The tables are private: the public key in the website cannot read or change them.
2. Add the five env vars above in Vercel and redeploy.
3. Open `https://creator-boot.vercel.app/admin.html`, enter `ADMIN_KEY`.
4. Import tab → **Load from openfootball** → pick a season and the leagues → Preview → Save. Do the current and previous seasons first. (The file names for leagues other than the Premier League are not verified; if one fails it says so and nothing else is affected. Then paste JSON instead.)
5. Gaps tab: type any missing results.

**How it stays current**
- Every day at 01:00 UTC = 02:00 Nigerian time (`vercel.json` cron → `/api/cron-sync`): API-Football for yesterday/today/tomorrow (fills results, kick-off times, postponements), then the openfootball file for the current season. Overview shows a red banner if the last run failed and an amber one if it is over 36 hours old. "Run the daily update now" is on the Log tab.
- Free API-Football only serves today ±1 day, so a result missing for longer than that has to come from openfootball or you.
- Rules: a stored final score is never silently overwritten. If another source disagrees it is flagged as a **conflict** for you to decide; anything you saved by hand is marked **verified** and kept. A club name nobody recognises goes to the **Inbox** instead of creating a duplicate club.

**Admin tabs** — Overview (completeness per league and season, gaps, conflicts, sync health) · Gaps (type scores or mark postponed) · Import (paste JSON with a preview of what changes, or load from openfootball; "Copy format" gives you text to paste to ChatGPT/Gemini so it returns JSON in our shape) · Matches (filter, edit, delete, see the computed table) · Clubs (merge two spellings) · Inbox · Facts (hand-checked facts such as honours; shown to the AI only when a question contains one of their keywords) · Log.

**How the chat uses it** — `GET /api/bank?q=…&today=…` works out which leagues, clubs and seasons the question is about and returns a block starting `=== VERIFIED DATA BANK ===` with the table, champion, recent results, next fixtures or head-to-head. It states how complete the season is (`COMPLETE`, or "N of 380 stored" plus which results are missing) so the AI says "not stored yet" instead of guessing. If the bank is down or empty the chat works as before.

**Known limits** — Tables are computed from results: Serie A and the Saudi league tie-break rules are not verified (flagged in code), UEFA competitions show results/finals only, no tables. Only the leagues above exist; other competitions are ignored on import. Hobby-plan cron frequency was not verified against Vercel's docs; daily is the lowest limit I know of.

## Versioning

**Version numbers count like an odometer.** Each release raises the LAST number by one. When the last number
would pass 9, it goes back to 0 and the MIDDLE number goes up by one; when the middle number would pass 9, it
goes back to 0 and the FIRST number goes up by one. So: 1.3.3 → 1.3.4 → 1.3.5 → 1.3.1 … 1.9.9 → **2.0.0**.
(An earlier version of this note said 1.2.9 → 1.2.10; the owner's rule is the odometer rule above.) One release =
one increment, no matter how many changes it contains. The Android app project (`package.json` + the app README)
uses the same number.

**This README must be updated on every change, in the same commit/patch as
the code.** Not just the version number — the relevant sections above too
(features, known gaps, deploy steps) if they changed. A README that
describes an old version is worse than no README, because it actively
misleads whoever reads it next.

On every update:
1. Bump `APP_VERSION` in `index.html` (single source of truth — it drives
   both the header tag and the Settings screen automatically).
2. Bump `"version"` in `package.json` to match.
3. Add a line to the changelog below.
4. Update whichever sections of this README are now stale.

### Setup: feedback table (required for Settings → Send feedback, v1.2.3)

Run this once in Supabase → SQL Editor. Until you do, the feedback form shows "Couldn't send it just now".

```sql
create table if not exists feedback (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  rating smallint not null check (rating between 1 and 5),
  category text check (category in ('bug','idea','confusing','praise')),
  message text not null check (char_length(message) between 5 and 2000),
  contact text check (contact is null or char_length(contact) <= 200),
  app_version text,
  platform text,
  viewport text
);
alter table feedback enable row level security;
create policy "Anyone can send feedback" on feedback
  for insert to anon, authenticated
  with check (user_id is null or user_id = auth.uid());
-- Deliberately no SELECT policy: nobody can read feedback through the app.
-- You read it in Supabase → Table Editor → feedback.
```

### Setup: profiles table (required for onboarding survey + personalization)

v1.4.0 adds a personalization survey and Profile settings backed by a new Supabase table. Run this once in your Supabase project's SQL Editor:

```sql
create table if not exists profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  surname text default '',
  other_names text default '',
  nickname text default '',
  referral_source text default '',
  referral_other text default '',
  use_case text default '',
  favorite_club text default '',
  notes text default '',
  script_preferences text default '',
  onboarded boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table profiles enable row level security;
create policy "Users manage own profile" on profiles
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
```

Until this table exists, profile/onboarding features fail silently (no onboarding prompt, greeting falls back to email prefix) rather than breaking sign-in — but run this before shipping v1.4.0 so personalization actually works.

### Setup: feedback column (required for persisted thumbs up/down)

v1.7.0 makes the thumbs up/down buttons actually persist instead of being local-only UI. Run this once in your Supabase project's SQL Editor:

```sql
alter table messages add column if not exists feedback text;
```

Until this column exists, tapping thumbs up/down still gives visual feedback but the save silently fails (caught and ignored, same fail-open pattern as the rest of this app) — so it's safe to deploy before running this, just won't actually persist until you do.

### A note on image storage (v1.7.0)

Attached images are now compressed client-side (max 1024px, JPEG ~70% quality) and saved as base64 directly in the `messages.media` jsonb column — not Supabase Storage. This is the simpler option and fine for personal/moderate use, but it counts against Supabase's free-tier **database** size limit (500MB), not the separate Storage limit (1GB), and base64 is ~33% larger than the raw bytes. If image use grows heavy, migrating to Supabase Storage (storing a URL instead of the bytes) would be the next step — flagging now so it's a deliberate choice later, not a surprise.

### Changelog

- **v1.3.6** — **Gemini 2.5 + data bank.** Gemini 2.5 Flash / Flash-Lite are the primary models (free Google Search grounding); a model that is gone, busy or out of quota hands over to the next. Groq live research (`groq/compound*`) is **removed** — it was retired by Groq. If Gemini's search is refused, the answer is written without search and the orange note says why ("Gemini search limit reached for now"). Groq is now only a plain backup (`gpt-oss-120b`, no tools); with an attached image and Gemini down the app says so honestly instead of guessing. New: data bank (`/api/bank`, `/api/cron-sync`, `/api/admin`, `admin.html`, `supabase/bank.sql`) — see "Data bank". `/api/groq` now only accepts `openai/gpt-oss-120b` and `openai/gpt-oss-20b` and caps request size. The "denial" guard no longer blocks an answer that used verified data. The Verified badge no longer says "API-Football". Tests: bank 36, API handlers 21, chat flow 20, update flow 28, unit 10.

- **v1.3.5** — The orange "no live web search" note now ends with the reason the research step failed, e.g. `[research: too slow]` or the Groq error text, so a failure can be diagnosed from a screenshot. No other change.

- **v1.3.4** — Update notice in the Android app, and a better-researched, more honest chat. (Website code is shared with the app, so the update code is inert in a browser tab.)
  1. **Update notice (app only).** The app reads `version.json` from the GitHub release and, when a newer version exists, opens an "Update available" sheet with **Update now** (downloads the web files and restarts). If that fails, or the release needs a fresh install, the sheet shows **Download update** (the APK, via `/download` on this site). Before this, the notice only appeared after a silent background download had already succeeded, so any failure meant no notice at all.
  2. **Settings → App updates** (app only) shows the installed version, the newest published version, the last check time and the exact error if a check failed, plus a "Check now" tap. "Not now" snoozes that version for 12 hours.
  3. **Research depth no longer depends on the Short/Deep toggle.** Debates, awards, rumours, theories and "why did X lose" questions (`isDebatedTopic`) always use the multi-search model (`groq/compound`). Short now only controls how long the answer is, and may use about 200 words on a debated topic. Plain questions in Short still use the fast model, and if it fails the stronger one is tried (never more than about 40 s of trying).
  4. **No more confident "correcting" without evidence.** If no live search happened (Gemini's own or the research step) and the answer reads like a denial ("slight confusion", "never happened", "famously won..."), it is not shown. The person gets the normal retry message instead. The no-search notes now also forbid calling the person confused or mistaken.
  5. The date note no longer tells the model to use a search tool it may not have; it says to use the web research when provided, otherwise to say it cannot confirm.
  6. Settings groups round the last *visible* row (a hidden row used to leave the group with square corners).
  7. This README was stale (it still said v1.2.4). Releases v1.2.5 to v1.3.3 are described in the Android app project's README, which shares this code.

- **v1.2.4** — About the author filled in (About page → "About the author"): name, short bio, a round avatar made from the pPrince logo, and a link to the freeCodeCamp Responsive Web Design certificate. Personal email and phone number are deliberately NOT shown on the public page. Edit the `ABOUT_AUTHOR` object in `index.html` to change any of it; leave `bio` empty to hide the section again. Inside the app, links open in the phone's browser.
- **v1.2.3** — Everything since v1.2.2, in one release. (An earlier build of this work was labelled v1.3.0; the correct number is v1.2.3 because only the last number is bumped.)
  1. **Offline start.** Chat list and the latest chat show straight from the phone's saved copy (about 0.2s in testing); the 12 most recent chats are saved while online so they open offline. The welcome form never appears offline; it only shows after the server confirms a new user.
  2. **Sidebar account name.** Nickname, then first name, then surname; the email only when the profile is empty. The name sits in a box that ends in "…" when long, and the Google profile photo is used when available, with the initial as fallback.
  3. **Small and zoomed phones.** Home cards stay clear of the input box (checked at 360x640, 360x800, 553x1270); the send button fits narrow screens.
  4. **Theme.** Settings → Appearance cycles System / Light / Dark (System is the default). **Dark is now true black (#000)** so it matches the phone's status bar; the Android status bar colour follows the theme.
  5. **Typing reveal** no longer scrolls the page while text appears; a "Jump to latest" button shows if the text runs below the screen.
  6. **Thinking animation:** the star rolls once, then the ball comes out of its centre.
  7. **Reply length pill:** Short (about 60-150 words, default) or Deep (about 400-800 words).
  8. **No more blank chats.** "New chat" is just a blank screen until the first message is sent; the chat is saved then. Old empty "New chat" entries (older than 2 minutes, zero messages) are cleaned up once per sign-in. Guest chats too.
  9. **About Creator Booth page** (Settings → About): what it is, the problem, how it helps, how it differs from a general chatbot, and (website only) a Website-vs-App comparison. It contains only claims that are true of the code. The "About the author" block is controlled by `ABOUT_AUTHOR` in `index.html` (hidden while `bio` is empty).
  10. **Send feedback page** (Settings → Send feedback): star rating, optional category, message, optional reply email. Works signed in or as a guest. Needs the `feedback` table above. Terms and Privacy updated to say what is stored.
  11. **"Get the app" popup** on the website for Android browsers (after about 9s, never over sign-in, and hidden for 14 days once dismissed). Its button goes to `/download`, a redirect defined in `vercel.json`, so the GitHub address isn't printed on the page. Also available from Settings → Get the Android app. Not shown inside the app.
  12. Removed the dead Voice and Help & FAQ rows from Settings (the FAQ now lives on the About page); Terms and Privacy rows open those pages.
- **v1.2.2** — New logo everywhere; version label reset to v1.2.2 (entries below used a higher internal numbering and are kept for history).
  1. The asterisk-and-ball logo replaces the old three-bar mark on the home screen, sign-in and welcome screens, sidebar, reply footer, and the "Thinking…" loader (which now pulses the logo). Terms and Privacy pages carry it too.
  2. The site finally has a favicon (`favicon.svg`, `favicon.ico`), an iOS home-screen icon (`apple-touch-icon.png`), and a link-preview image (`icon-512.png`).
  3. Logo orange is `#FF6A1A` (CSS variable `--brand`); the interface accent colour is unchanged.
- **v2.2.0** — Desktop layout. Phones are pixel-identical to v2.1.0.
  1. From 900px wide: wider reading column (800px), larger text, bigger home screen and centered composer.
  2. From 1100px wide: the chat list is a permanent left sidebar (no hamburger, no dimming overlay).
  3. Short windows (under 750px tall) get a compact home screen so nothing overlaps.
- **v2.1.0** — Groundwork for the Android app; the website itself behaves the same.
  1. **Google + email sign-in can return to the app.** Inside the app, Google opens in the phone's real browser (Google blocks sign-in inside embedded WebViews) and comes back through a `com.creatorbooth.app://login-callback` link; email sign-in links use the same return link. On the website nothing changes. **Supabase → Authentication → URL Configuration → Redirect URLs must also contain `com.creatorbooth.app://**`.**
  2. **In-app updates.** The app checks GitHub for a newer web build, downloads it quietly, and offers a one-tap restart. Inactive on the website.
  3. Everything above is gated behind `NATIVE` in `index.html`; the build script in the app project injects the pieces it needs. The placeholder `'__GITHUB_REPO__'` is replaced at app-build time and is harmless on the website.
- **v2.0.0** — Two decisions actually built this time, not just discussed:
  1. **Football-only, for real.** The other 5 modes (Story, Secret Web Tools, Hidden AI/Prompting Guides, Conspiracy/History, AI News Roundup) are gone — `MODES` is now a single football entry, the mode-picker dropdown is removed entirely (the pill is now a static badge, nothing left to pick), and the header now carries a permanent "FOOTBALL AI" tag under the Creator Booth name. The football system prompt itself was rewritten to explicitly cover **two registers** instead of being a narrow video-scriptwriter prompt: an OFFICIAL register (research, analysis, scripts — accurate, respects verified data) and a BANTER register (jokes, hot takes, rivalry roasts — only when actually asked for, grounded in real well-known context, never a fabricated specific incident stated as fact). Added a 5th Home quick-start card, **Banter**, styled distinctly (dashed border) from the 4 "official" cards to make that duality visible rather than hidden behind a system-prompt detail. A caught-by-testing bug from this pass: the removed mode-switcher was calling a function immediately at page-load that read a `let`-declared variable before its declaration had run (a temporal dead zone crash) — would have broken the entire app on load; found by actually loading the page in a real browser, not by reading the diff.
  2. **Supabase done properly — a real local cache, not a replacement.** Signed-in users' chats/messages now mirror into IndexedDB (not `localStorage` — realistically hundreds of MB+ of quota instead of ~5-10MB, available identically on the website and inside the Android app) every time they're fetched from or written to Supabase. `refreshChatList()` and `openChat()` try Supabase first; if that fails (offline, or Supabase unreachable), they fall back to the local cache instead of showing nothing or throwing — verified in a real headless-Chrome test where the fake backend was made to genuinely throw when offline, confirming the fallback path (not just lucky mock behavior) returns the correct chat list and message content. Supabase remains the only source of truth; this is purely a read cache, so signing in on a second phone still works exactly as before. **Scoped per account on purpose:** the entire cache is wiped the moment a different user signs in on the same device (verified: after switching from one test account to another, the first account's cached chats are completely gone, never visible to the second) — directly addresses the "someone logs in on another person's phone" concern, by never trying to filter a shared cache and instead just not sharing it at all. Also wired into chat delete and account delete, so removed chats don't linger in the cache indefinitely. Found and fixed two real gaps while building this: `refreshChatList`/`openChat` had no error handling around their Supabase calls at all before this (a network failure there would have thrown uncaught), and `createChat` now fails with a clear toast instead of an uncaught exception when attempted while offline.
- **v1.9.0** — An audit pass plus three concrete fixes from the offline-experience discussion:
  - **Audit findings.** Ran a real dependency check (which functions are actually called anywhere) plus Chrome's CSS coverage tool across multiple app states. Confirmed dead code, removed: `addChips()` and its `.chips`/`.chip` CSS — leftover from the old numbered-chip feature that was removed from the UI a while back, but the function itself was never deleted; `summarizeFixtureList()` — an orphaned helper, never wired to anything; `api/google-tts.js` and `api/elevenlabs.js` — unused backend routes from before the chat-UI rebuild, already flagged as dead in this README but never actually deleted until now. **Not removed, flagged as a decision for you instead:** 5 of the 6 chat modes (Story, Secret Web Tools, Hidden AI/Prompting Guides, Conspiracy/History, AI News Roundup) have had zero feature investment for a long time — no quickstart card, no onboarding tie-in, no verified-data badge, nothing — while Football has gotten every enhancement. That's not a bug, but it is a product question worth deciding on purpose: keep maintaining all 6 as general-purpose modes, or lean fully into football and simplify/remove the rest. (The CSS coverage run also flagged ~178 "unused" selectors, but almost all of those are hover/active/modal/error states a quick synthetic script doesn't trigger — not a reliable dead-code signal, so nothing was removed on that basis alone.)
  - **Offline sends now detected honestly and retried automatically.** Sending while offline no longer shows a generic "couldn't save" warning — it shows "You're offline — this will send automatically once you're back online," and actually does exactly that the moment the connection returns (via the browser's `online` event), with no button to press. Applies to both the AI reply and the message-save step. Found and fixed a related gap while building this: the signed-in (Supabase) save path had no `try/catch` around its network calls, so a genuine network failure there could throw unhandled and hang silently with no warning and no queued retry at all — guest/local saves were already resilient to this since localStorage doesn't care about network.
  - **Suggested-question chips now explain themselves.** They previously appeared as unlabeled buttons with no context for why they were there. Each set now gets a short, naturally-varied lead-in generated by the model itself (e.g. "If you want, I can also:", "A few directions I could take this:") instead of the same static caption every time.
  - **On local/offline chat storage — deliberately not built this round, see chat for the full reasoning:** the "only cache accounts in Supabase, keep chats local" framing conflates two separate things — offline access and Supabase storage cost — and solving the actual ask (read chats with no signal, without breaking multi-device login) means a proper local *cache* of the cloud data (IndexedDB, not localStorage — much larger quota, available on both the website and the app), namespaced per signed-in user so a second person on the same device never sees the first person's chats, with Supabase staying the source of truth rather than being replaced. That's a real subsystem, not a quick patch — flagged for a deliberate go/no-go rather than built alongside a cleanup pass whose whole point was reducing scope.
- **v1.8.0** — Four real regressions from v1.7.x, all root-caused and fixed — see the chat for how each was actually verified (a headless-Chrome test with a mocked backend, inspecting the real network requests and DOM, not just reading the code):
  1. **The AI never actually had memory.** Every message was sent as a standalone request — no prior turns included, ever, since the very first version of the chat pipeline. `buildHistoryContents()` now reconstructs the earlier turns from the thread itself (works correctly for a fresh send, a regenerate, an edit, or a chat reloaded from history) and includes them in the request, with an explicit instruction telling the model to treat follow-ups like "what of France and Mbappé" as continuations of the topic rather than standalone questions. History is capped (~16 turns / ~14k characters) so a very long chat doesn't blow up the request.
  2. **"Everything goes blank until you scroll up."** Root cause: the scroll spacer added in v1.6.0 sat at the end of the thread, but every new message was being appended with plain `.appendChild()`, which — since the spacer was already the last child — pushed each new message in *after* it, behind a few hundred pixels of blank space. Fixed by routing every message insertion through one `appendToThread()` helper that always inserts before the spacer, so the spacer stays a trailing buffer instead of a wall in the middle of the conversation.
  3. **Copy/thumbs only showing on the last message.** Root cause: reloading a chat only ever wired action buttons onto the single last assistant message — every older reply in history rendered with no buttons at all, and this got worse once v1.7.0 made thumbs actually persist, since there was no working button to press. Every reply now gets its own action row on reload, each correctly paired with the user message that actually preceded it (not the chat's last one).
  4. **Long-press showed Chrome's own selection/search popup instead of an app menu.** Never actually built — v1.6.0's action-row redesign added buttons but no long-press handling. Built now: touch-and-hold a message for a custom menu (Select text / Copy, plus Regenerate + thumbs on the last reply, or Edit on your last message) instead of the browser's native text-selection toolbar. "Select text" opens a sheet where normal text selection still works, since it's disabled on the bubbles themselves to make room for the long-press gesture. Desktop mouse users are unaffected.
  - **Also fixed while diagnosing the above:** replies now render actual structure — paragraphs, bullet/numbered lists, and **bold** — instead of a wall of text with stray asterisks (the prompt was explicitly telling the model to avoid all formatting, a leftover from when only spoken-script mode existed); a failed or missing reply now shows a "Try again" button instead of a dead end; save failures (network hiccup mid-send) show a small warning instead of silently vanishing on reload; and the old single global "last message" pointer — which could end up aimed at the wrong row after a reload or a failed insert — was replaced with a per-message reference, so regenerate/edit/feedback always act on the exact message they were pressed on.
- **v1.7.1** — Backend groundwork for the Android app (see the new `app/` folder):
  - Every frontend call to `/api/gemini`, `/api/groq`, and `/api/football/...` now goes through an absolute `API_ORIGIN` (`https://creator-boot.vercel.app`) constant instead of a same-origin relative path. Behaves identically on the website (still same-origin, no functional change) but is what makes the app work at all — the app bundles this same file locally at a different origin (`https://localhost`), and a relative `/api/...` path there would have resolved against the app's own local origin and failed outright.
  - Added CORS headers (`Access-Control-Allow-Origin: *` + `OPTIONS` preflight handling) to `api/gemini.js`, `api/groq.js`, and `api/football/[...path].js`, since the app now calls them cross-origin. No change in behavior for same-origin website calls.
- **v1.7.0** — Decided against a native app for now (see chat discussion — Capacitor wrapper is real future work, not this pass) and built the three flagged ideas instead:
  1. **Images now persist in chat history.** Attached images are compressed client-side (max 1024px, JPEG ~70%) before both sending to the AI and saving — see the "note on image storage" section above for the storage tradeoff (DB jsonb column, not Supabase Storage). Reloading a chat now shows the actual photo again instead of nothing. Regenerating the last reply after a reload also now correctly re-sends the original image(s) — previously it silently dropped them even when they were the last live message in a session. Editing a message's text no longer wipes its attached images (was a real bug introduced by this change — replace-saves overwrite `content` and `media` together, so the fix now re-reads the existing images from the DOM before saving an edit).
  2. **Thumbs up/down now actually persist** to a new `feedback` column on `messages` (SQL above) via a `msgFeedbackRef` map from DOM element → storage row, set right after each message saves. Tapping an already-active thumb clears it rather than getting stuck on. Reloading a chat restores whichever thumb was previously pressed on the last message.
  3. **Favorite-club narrative lean for scripts.** When writing a video script (not a neutral factual answer) about a match involving the person's favorite club, the model may narrate with a light sympathetic lean — more emphasis on their good moments, a charitable read on an ambiguous call — the way a fan channel naturally would. Explicitly scoped to framing/word-choice only: every score, stat, and fact must stay accurate regardless of lean, and neutral factual questions ("who won") get a neutral answer with no lean at all.
- **v1.6.0** — A big batch from one review session:
  1. **Investigated the "stray n" glitch** reported at the bottom-left corner — found nothing in source (no stray text node, no NaN-producing calculation) that would explain it, and it showed up identically on an old v1.4.0 screenshot, before any of this session's layout changes. Best guess: Vercel's own "Toolbar" widget, which auto-injects on your deployment for any browser signed into your Vercel account — not part of this app's code at all. Test in an Incognito tab (signed out of Vercel) to confirm.
  2. **Responsive layout** — capped and centered the content column above ~720px viewport width (desktop/tablet browsers), so it no longer stretches edge-to-edge on a PC. Below that breakpoint (phones, including narrow ~360dp ones), nothing changed.
  3. **Header icon pill** — the top-right action icons (export/new chat/options/delete) now sit inside a small rounded pill background, matching the grouped-icon treatment you pointed out.
  4. **Sources redesigned** — collapsed by default into a small favicon-stack + "Sources · N" toggle; tapping it expands the full card list inline, instead of always dumping full cards into every reply.
  5. **Football research scope fix** — football mode's prompt now explicitly says not to limit "what happened" questions to one league and not to conclude "no football happened" just because e.g. the Premier League has no fixture that day — international windows (World Cup/AFCON qualifiers, Nations League, friendlies) and other competitions are accounted for.
  6. **Suggested follow-up questions** — substantive replies now end with 2-4 tappable follow-up prompts (parsed out of the model's own response via a `===SUGGESTIONS===` marker, never shown as raw text); tapping one sends it immediately, same as the ChatGPT pattern that prompted this.
  7. **Playful club banter** — when a favorite club is set in the profile (from the onboarding survey) and the person explicitly asks for a joke/banter, the model can lean into good-natured rival-club ribbing grounded in real, well-known struggles (trophy droughts, bad form) — never invented specific incidents, never unprompted.
  8. **Scroll anchoring** — sending a message now scrolls it to just below the top of the screen instead of jamming it at the very bottom edge, leaving room for the reply to fill in below; long replies still naturally follow to the bottom as they grow.
  9. **Custom icons** — all 6 mode icons and the 4 Home quick-start card icons are now custom line-SVGs matching the app's existing icon style, replacing the emoji placeholders.
  10. **Real chat titles** — a chat now shows "Generating title…" (styled distinctly) instead of the first 40 characters of your message, then gets a short AI-generated title (e.g. "Man City manager check") once the first reply actually lands — one lightweight extra Gemini call per new chat, only once.
  - **Also fixed while in this code:** suggestion-chip taps could theoretically fire a second generation while one was already running — added a proper `isGenerating` guard rather than leaving that unprotected.
- **v1.5.0** — Built the two lowest-risk pieces of the football-first redesign discussion (see README history / chat for the full reasoning on what was deferred and why):
  1. **Home quick-start cards** — 4 small cards (Match Analysis, Player Analysis, Football Research, Script Studio) under the greeting on an empty chat. They don't open new screens — each just switches to football mode and pre-fills the composer with a starter phrase, so the person finishes typing and sends as normal. Kept small and Claude-like on purpose, not dashboard tiles.
  2. **Verified / Research split** — football replies that actually found live API-Football data now show a small, muted-green "Verified football data" badge listing exactly which facts were confirmed (score, scorers, cards, match stats, current coach, etc.) — never a generic "verified" stamp, always the specific fields that were real for that reply. Source chips were upgraded into proper cards (favicon, title, domain, "→" link) under a "Web research · N sources" label. Deliberately did **not** add a fabricated "Used for: X" line per source — grounding metadata doesn't tell us which source contributed which fact, and guessing would undermine the whole point of a "verified" section.
  - **Explicitly not built this round** (flagged as bigger, separate work): full Match Analysis / Player Analysis screens with timelines, tactics, and formations — the current API-Football free tier only reliably covers *today's* fixtures, not historical match search or formation data, so those screens would mostly show "no data available." Numeric "AI Assessment" player rating bars (9.1 Vision, etc.) were also deliberately skipped — they'd contradict the app's own "never invent a stat" principle. A persistent bottom tab bar was skipped too — it's a layout-architecture change (composer/keyboard interaction, view structure), not a styling one.
- **v1.4.1** — Fixed the onboarding trigger: it only fired for accounts that already had a `profiles` row with `onboarded: false`, so every account that existed *before* v1.4.0 (which has no `profiles` row at all) was silently skipped and never asked. Now it fires whenever there's no profile row yet, not just when there's an unfinished one — every pre-existing account gets asked exactly once, next time they sign in.
- **v1.4.0** — Three things:
  1. **Onboarding survey + personalization.** Right after a genuinely new sign-in (Google or email — never for guests, and never twice), a full-screen survey asks for surname (required), other names, nickname, how you heard about us (chip select + "Other, specify"), what you plan to use Creator Booth for, favorite club, and any other notes — all editable later in Settings → Profile, all optional except surname, "Skip for now" always available. Stored in the new `profiles` table (SQL above), synced across devices for signed-in users; guests get the same form saved to local storage instead. The chat greeting now prefers nickname → other names → surname → email prefix, in that order, instead of always using the email prefix. Terms and Privacy rewritten to disclose this data collection plainly (Section 4/2 respectively) — personalization only, never sold, deletable anytime.
  2. **Centered composer on a new chat** — on an empty chat, the input box lifts off the bottom edge and centers itself with the greeting (fixed position, capped width, more shadow) instead of sitting pinned to the screen edge. Reverts to the normal full-width bottom bar the moment a message is sent.
  3. **Word-by-word reply reveal** — freshly generated replies now type out word by word instead of appearing all at once, with a blinking cursor while typing; sources and action buttons fade in once typing finishes. **This is a client-side typewriter effect, not real token streaming** — the full response still has to finish generating before typing starts, so it doesn't reduce time-to-first-word. True streaming (Gemini's `:streamGenerateContent`) is possible but is a real backend change that complicates the Gemini→Groq automatic fallback and the timing of grounding source links — worth doing later if the typewriter effect isn't enough on its own.
- **v1.3.0** — Four things:
  1. **Loading indicator redesign** — the blinking orange dot is gone;
     the "thinking" state now shows three bars of the brand mark pulsing
     tall/short on a stagger, matching the logo instead of a generic dot.
  2. **Edit last message** — the single most-recent user message now has
     an edit (pencil) icon. Tapping it swaps the bubble for a textarea with
     a notice that saving will regenerate the response below it. Saving
     updates the message in place (storage + DOM) and regenerates the
     following assistant reply against the edited text; if that
     regeneration fails, the previous response is restored with a brief
     notice, same fallback behavior as plain regenerate.
  3. **Football club/coach verification** — football mode now runs a
     small deterministic pipeline before generating: a tool-free Gemini
     call extracts up to 3 club names mentioned in the request, each is
     looked up against API-Football's `teams` + `coachs` endpoints for
     its actual current manager, and the result is injected as a
     `=== VERIFIED CLUB/COACH DATA ===` block the model is told to treat
     as ground truth over its own memory — this is what actually catches
     cases like "Maresca manages Man City" (it doesn't; Guardiola does).
     **Why not a real tool-calling loop:** combining Gemini's built-in
     `google_search` grounding with custom function declarations in one
     request is a Gemini 3-only preview feature — this app runs on
     `gemini-2.5-flash`, so the model can't be handed a "look up the
     coach" tool to call itself. This is a fixed extract → verify →
     inject pipeline instead, not the model deciding when to check.
     **Known limitation:** only catches club/coach facts, only for up to
     3 clubs per request, and only when API-Football's team-name search
     resolves a match — anything else still relies on Gemini's own
     search grounding (and the v1.2.2 date/time nudge) as before.
  4. Football mode's system prompt updated to reference the new verified
     block alongside the existing match-data one.
- **v1.2.2** — Every request now gets the visitor's current date/time
  injected into the system prompt, plus an explicit instruction to verify
  role/roster-type facts (managers, staff, club affiliations) via search
  rather than trusting memorized training data. **Known limitation:**
  Gemini's `google_search` tool has no API setting to force a search on
  every request (that existed for older Gemini 1.5 models via
  `dynamicRetrievalConfig`, removed for the tool used here) — this is a
  prompt-level nudge that improves the odds, not a guarantee. If stale
  facts keep slipping through, the real fix is a deterministic pre-search
  step (like `gatherFootballContext` already does for fixtures) feeding
  verified results in as required context — bigger lift, needs its own
  search API key, not yet built.
- **v1.2.1** — Regenerate now snapshots the previous response before
  clearing the message; if the regeneration attempt fails (both Gemini
  and Groq down), the old response is restored with a brief "couldn't
  regenerate" notice instead of being permanently lost behind an error
  box. Closes the tradeoff noted in v1.2.0.
- **v1.2.0** — Redesigned message actions to match a "reference layout":
  every assistant reply gets copy + thumbs up/down; only the current last
  reply also gets regenerate, plus a brand-mark/disclaimer footer row.
  Regenerate now actually replaces the message in place (same DOM element,
  same DB row updated via `saveMessage(..., {replace:true})`) instead of
  appending a second reply below the old one. Thumbs up/down are local-only
  UI feedback for now — no backend collects them yet. Per-message Share was
  removed (the header-level "Export chat" feature covers that need).
- **v1.1.1** — Added a GitHub Actions keep-alive workflow
  (`.github/workflows/supabase-keepalive.yml`) that pings Supabase every
  3 days so the free-tier project doesn't auto-pause after 7 days of
  inactivity. No app code changed.
- **v1.1.0** — Export chat as a "Speaker:- text" transcript, either copied
  to clipboard or downloaded as a PDF (jsPDF, lazy-loaded). Available from
  a header icon in both normal and incognito chats.
- **v1.0.0** — Merged the prototype chat UI into the production repo.
  6 content modes, Gemini + Google Search grounding, Groq automatic
  fallback (text + vision), best-effort football fixture context,
  Google/email auth via Supabase, incognito chats, image attachments
  (up to 4/message), message actions (copy/regenerate/share), Terms &
  Privacy pages, visible version tag. Voiceover, project/workspace
  management, and the old football tool-calling loop were not carried
  over — see "What this version doesn't do yet" below.

This is a rebuild of an earlier project (previously "Match Day Script Booth").
The backend proxy pattern carried over; the frontend was replaced with a new
chat-style UI, and the feature set was intentionally slimmed down in the
process — see **What this version doesn't do yet** below before assuming
parity with the old app.

## What it does

- **6 content modes** (Football, Story, Secret Web Tools, Hidden AI/Prompting
  Guides, Conspiracy/History, AI News Roundup) — pick one from the pill above
  the composer. Each mode is just a different system prompt; adding a 7th
  mode is a few lines in `MODES` in `index.html`, no architecture changes.
- **Gemini with live Google Search grounding** on every request — responses
  come with real source links, not just the model's training data.
- **Automatic Groq fallback** if Gemini's quota runs out mid-conversation, so
  the chat doesn't just die. Groq has no web-search tool, so a
  Groq-sourced answer is flagged in the UI (no grounding, and it's from the
  model's training data — treat it with more caution).
- **Best-effort live football context**: for Football mode, the app checks
  today's fixtures via API-Football for a team name match, and if it finds
  one, feeds Gemini real score/scorer/card/stat data as ground truth it can't
  contradict. This is a simple one-shot lookup, not a tool-calling loop (see
  below).
- **Image attachments**: the **+** button lets you attach up to 4 photos per
  message, sent to Gemini as native multimodal input. Attachments reset after
  each send — you can attach fresh images on your next message in the same
  chat, it's not a once-per-chat limit. If Gemini's down and an image is
  attached, the Groq fallback switches to a vision-capable model
  (`meta-llama/llama-4-scout-17b-16e-instruct`) instead of the usual
  text-only one.
- **Auth**: Google OAuth or email magic link via Supabase, with a full-screen
  sign-in take-over and a dedicated "check your email" confirmation screen.
  Guests can use the app fully — chats just save to `localStorage` instead of
  the account.
- **Incognito chats**: a dedicated ghost-mode landing screen, never
  persisted, with its own header controls (new chat / delete, both
  confirmation-gated so you don't lose a conversation by accident).
- **Per-chat management**: rename/delete from a header menu once a normal
  chat has messages.
- **Message actions**: copy + thumbs up/down under every assistant reply;
  the current last reply also gets regenerate (replaces that message in
  place — doesn't stack a second reply below it) plus a brand/disclaimer
  footer.
- **Export chat**: header icon (available in incognito too, not just normal
  chats) exports the full transcript as `Speaker:- text` turns, either
  copied to clipboard or downloaded as a PDF. PDF generation uses jsPDF,
  lazy-loaded from a CDN only when Download is actually clicked.
- **Terms & Privacy pages** (`/terms.html`, `/privacy.html`) — short,
  accurate placeholders, not full legal documents.

## What this version doesn't do yet

Carried over from the old app's README/code review, for anyone expecting
parity — these were cut or simplified during the rebuild, not forgotten:

| Feature | Status |
|---|---|
| Voiceover / TTS (ElevenLabs, Google Cloud TTS) | **Removed.** Deferred intentionally; no voice UI in this version at all. |
| Projects / saved workspaces (`createProject`, `saveWorkspace`, etc.) | **Not carried over.** Current app only has chats — no separate "project" concept. |
| Football tool-calling loop (`toolGetMatchFacts`, `toolGetHeadToHead`, live function-calling) | **Simplified.** Replaced with a single one-shot fixture lookup for *today's* matches only. No head-to-head, no multi-turn tool use. |
| Chat images persisted to history | **Not yet.** An attached image is used for that one request only; reloading a chat shows a text placeholder, not the image. |
| Custom email sender (vs. default "Supabase Auth") | **Not set up.** Requires a domain + SMTP provider (Resend, etc.) — see in-app disclaimer instead. |

If you want any of these back, the architecture (see below) is set up to
make that additive rather than a rewrite.

## Architecture

Everything lives in one `index.html` (~55KB) plus a handful of serverless
proxies under `api/`. It's intentionally still a single file at this size —
see the "splitting it up" note below for when that stops being true.

- **`callAI()`** centralizes all model calls: tries Gemini first (with
  whatever `tools`/`system_instruction` were requested, including search
  grounding), falls back to Groq on any failure. `geminiToolsToOpenAI()` /
  `geminiContentsToOpenAIMessages()` / `openAIResponseToGeminiShape()` handle
  the format translation between the two APIs, including image content.
- **`MODES`** is a flat array of `{id, icon, label, system}` — the entire
  "personality" surface of the app. No per-mode branching anywhere else in
  the pipeline.
- **`gatherFootballContext()`** does the one-shot API-Football lookup;
  `runPipeline()` is the single request/response flow every mode goes
  through.
- Supabase handles auth + chat/message storage for signed-in users;
  signed-out users get the same UI backed by `localStorage`.

### If this grows past a few more modes

At some point — a "Movie Creator" mode, a "Gaming" mode, real tool-calling
coming back — this stops being comfortable as one file. The natural split,
whenever that's warranted:

```
js/
  chat.js       runPipeline, callAI, MODES
  football.js   gatherFootballContext + any tool-calling that comes back
  auth.js       Supabase auth screens
  ui.js         drawer, settings, modals, header state machine
  storage.js    chats/messages persistence (Supabase + localStorage)
```

Not needed yet at this size — noted here so it's a deliberate choice later,
not a surprise.

## Deploy steps

1. **Push this folder to a GitHub repo**, or replace the contents of an
   existing one.
2. **Go to [vercel.com](https://vercel.com) → New Project → Import** that
   repo. No build settings needed — Vercel auto-detects `api/` as
   serverless functions and serves `index.html` as-is.
3. **Add your keys**: Project → Settings → Environment Variables →
   - `GEMINI_API_KEY` — from aistudio.google.com/apikey
   - `API_SPORTS_KEY` — free key from dashboard.api-football.com (Account → My Access)
   - `GROQ_API_KEY` — (optional) free key from console.groq.com/keys, no card
     required. Automatic backup when Gemini's quota runs out. The chat still
     works without it, it just has no fallback.

   Then **redeploy** (Deployments tab → ⋯ → Redeploy) — Vercel doesn't
   hot-reload env vars into an existing deployment.
4. **Configure Supabase auth redirect URLs** (separate from Vercel): in your
   Supabase project → Authentication → URL Configuration, set **Site URL**
   to your deployed domain (e.g. `https://creator-boot.vercel.app`) and add
   it to **Redirect URLs** as `https://your-domain/**`. If this is still set
   to `localhost`, both Google and email sign-in will redirect to a dead
   `localhost` URL after auth — this bit us once already.
5. Open the deployed URL and click through: sign-in (both methods), each
   mode, a football request, an image attach, and incognito — before
   trusting it's fully working. None of this has had a real end-to-end test
   pass yet as of v1.0.0.

## Keep Supabase from auto-pausing

Supabase pauses free-tier projects after **7 days with no database
activity** — the project goes offline (`DNS_PROBE_FINISHED_NXDOMAIN` when
you hit its URL directly) until manually restored from the dashboard. This
happened once already, after a 2-month pause between working sessions.
Restoring is free and keeps all data, but it's an avoidable interruption —
the project resolves this the same day it happens, but only if someone
notices and restores it.

`.github/workflows/supabase-keepalive.yml` runs a real `SELECT` against the
`chats` table every 3 days (safe margin under the 7-day limit), so the
project never goes quiet long enough to trigger a pause. It needs no setup
— it's already wired to this project's URL/anon key (same ones hardcoded in
`index.html`; the anon key is public by design, so there's no security
reason to hide it as a GitHub secret here too). Confirm it's running: repo
→ **Actions** tab → "Supabase Keep-Alive" should show green runs every 3
days. You can also trigger it manually from there (**Run workflow** button)
to test it immediately.

If the project ever does get paused again anyway (workflow got disabled, a
run failed silently, etc.) — restoring from the dashboard is safe up to
**90 days** paused; past that, the "Restore" button is disabled entirely and
you'd need to download the backup and create a fresh project instead. Don't
let it sit paused for months on the assumption it's fine.

## Local testing (optional)

```bash
npm i -g vercel
vercel dev
```

Runs the same `api/` functions locally on `http://localhost:3000`. Put your
keys in a local `.env` file — `vercel dev` loads it automatically. Don't
commit `.env`. Note: if you test locally, your Supabase redirect URL config
needs `http://localhost:3000` in it *too* (in addition to, not instead of,
your production domain) or auth will break in one environment or the other.

## Files

```
index.html                    the app — chat UI, all client-side logic
terms.html                    Terms of Service (short placeholder)
privacy.html                  Privacy Policy (short placeholder)
api/gemini.js                 proxies Gemini generateContent (grounding + vision + system_instruction passthrough)
api/groq.js                   proxies Groq chat completions (plain backup only; two allowed models)
api/download.js               /download: newest APK (Supabase copy first, GitHub fallback)
api/bank.js                   public read: verified-data block for a question
api/admin.js                  admin actions (needs ADMIN_KEY)
api/cron-sync.js              daily update (Vercel cron, needs CRON_SECRET)
lib/                          bank logic: bank-core, bank-sync, bank-context, bank-store, sync-run, apisports
(SQL files are run in Supabase and not stored in this repo)
admin.html                    the admin page (website only; not bundled in the Android app)
api/football/[...path].js     proxies any API-Football endpoint, e.g.
                               /api/football/fixtures?date=2026-07-27
api/google-tts.js             unused by the current frontend — leftover from the old voiceover pipeline
api/elevenlabs.js             unused by the current frontend — leftover from the old voiceover pipeline
vercel.json                   function config
package.json                  name/version/description only — no build step
```

`api/google-tts.js` and `api/elevenlabs.js` are dead code from the pre-rebuild
version — safe to delete if you're not planning to bring voiceover back, kept
for now since removing voiceover was a UI decision, not evidence the backend
routes are broken.


## v1.6.3 — squads from API-Football, matched to Transfermarkt profiles

Each club's current squad (`players/squads?team=`, 1 request per club) is fetched on spare requests only: quiet hours 02:00-07:00 UTC, the same busy-day limits as the transfers job, and squads and transfers share one daily allowance and the 3-requests-per-run cap (squads go first). Refreshed weekly.
- **Matching.** API names are short ("K. Darlow", with age and shirt number). Each is matched to ONE Transfermarkt profile by name pattern + age (+ club); a profile at another club is accepted only if it is the unique name+age match (he may have moved since the 6 July snapshot). The saved player gets the full name, birth date and nationality from the profile; position, shirt and age come from the API. Players with no unique match are saved with the API's short name and no birth date, so they are easy to spot.
- **Never overwrites.** A club that already has a squad for the season (all the EPL squads, anything you imported) is kept as it is; only the API snapshot is stored. Clubs with no squad (the Saudi league, for example) are filled in.
- Admin → Profiles has a **Squads from API-Football** card (clubs fetched, squads filled in, last run, Fetch now). New table `bank_api_squads` (applied). Tests: `tests/squads.test.mjs`. Not filled by the API: coaches, joined dates, club status beyond "active".

## v1.6.2 — admin: no more reloads after a change, tabs remember what they loaded, easier sign-in

- **Changes apply in place.** Merging clubs, "Different clubs", answering profile flags and adding an inbox club now update or remove just that item on the page (scroll position kept). Counts are confirmed from the server in the background.
- **Tab memory.** Each tab's data is kept while you stay on the site (overview 2 min, log 30 s, the rest 5-10 min), so going back to a tab is instant. Any change you make empties the memory so nothing stale is shown. Tap the tab you are already on to force a fresh load.
- **Sign-in.** The login is now a proper form (account + password) so Chrome offers to save the key and can fill it with one tap; a **Use my saved password** button asks Chrome for it. **Keep me signed in on this device** (off by default, remembered once ticked) keeps the key in this browser or app until you press **Lock**, which forgets it everywhere. Use this in the Android admin app, whose built-in browser cannot offer saved passwords. Trade-off: anyone who can open the unlocked phone can open the bank.

## v1.6.1 — Clubs: "Needs checking" list for duplicate club spellings

Admin → Clubs now lists names in the chosen league that are probably one club spelled two ways: one name's words are inside the other's ("Celta" / "Celta Vigo", "Bologna" / "Bologna FC 1909") or the names differ by 1-2 letters ("Al Taawoun" / "Al Taawon"). Two names that have played **each other** in that league are different clubs and never appear. Each pair has **Merge A into B**, **Merge the other way** and **Different clubs** (remembered in the new table `bank_not_dupes`, already applied). Merging uses the same move as before (matches moved, double matches dropped, spelling learned). Spellings that look nothing alike ("Olympiakos Piraeus" / "Olympiacos") are still found by hand in the full list. Tests: `tests/suspects.test.mjs`.

## v1.6.0 — match details by hand (scorers, cards, stats, line-ups)

For matches API-Football does not cover. Admin → Import → **Match details by hand**: paste one match or `{"matches": [...]}` (up to 40), press **Check**, then **Save**. "Copy format for ChatGPT / Gemini" gives the exact shape and rules to give an AI with the match report.
- Accepted: `score` (sets the result, marks it verified), `venue`, `referee`, `events` (goal, own goal, penalty, yellow, red, sub, each with minute and optional stoppage `extra`), `stats` as `[home, away]` pairs (possession, xg, shots, shots_on_target, shots_off_target, blocked, corners, offsides, fouls, yellow_cards, red_cards, saves, passes, passes_accurate), `lineups` (formation, coach, 11 starters with optional `grid` like "2:3" for the pitch picture, subs, optional ratings).
- Everything left out shows as "data unavailable" in the match screen. The match facts show "Details: Entered by hand" so you can tell hand entries from API ones.
- Checks before saving: club names/league/season must find a stored match; minutes 0-130; the goals listed are compared with the score (warning only); starters other than 11 and partial grids are warned about.
- A match that already has API-Football details is left alone unless "replace API details" is ticked. Highest-rated player is only shown when ratings were given.
- The database column `bank_match_details.api_fixture_id` is now optional (already applied). Tests: `tests/manualdetail.test.mjs`.

## v1.5.9 — transfers job: La Liga and Ligue 1 were skipped

The few team ids learned free from fixtures made the job think a league was already mapped, so the one-off `teams` request never ran for La Liga and Ligue 1 (only 2 clubs each). It now runs that request once per league regardless. Test added.

## v1.5.8 — change a match's date from Gaps

Every row in Admin → Gaps has a **Change date** button: pick the new date (and optionally a UTC kick-off time) and press Move. The match stays scheduled with its score cleared, is marked verified, and the daily result check then looks for it on the new day. New admin action `setDate`; cup match ids that include the date are re-keyed. Tests added.

## v1.5.7 — daily transfers job (API-Football, spare requests only)

Every club in the leagues that API-Football covers (EPL, La Liga, Serie A, Bundesliga, Ligue 1, Saudi Pro League, Inter Miami) gets its recent transfers (since 1 July 2025) with **date and type** (Loan / Free / fee text), 1 request per club.
- **Runs inside the existing 20-minute check**, after results and match details, at most **3 requests per run**, so the 10-per-minute limit is never hit.
- **Only spare quota.** Quiet hours only (02:00–07:00 UTC, just after the daily reset). Daily allowance by how busy today and tomorrow are in our schedule: under 15 matches = 36 requests, 15–29 = 12, 30 or more = none. Results always come first.
- **Refresh every 14 days**, never-fetched clubs first. An API error pauses the job for an hour.
- **Club ids** are learned free from the fixtures the result check already sees, plus one `teams` request per league that has none (season 2024, the newest the free plan allows). Clubs that could not be matched are listed in Admin → Profiles.
- **Merge with Transfermarkt**: API moves newer than Transfermarkt's last move for that player are added (source *api-football*, with their type). API names like "K. Darlow" are matched by first initial + surname AND a club the player is known to have been at. A newer API move to our club also silences a "may have left" flag. A squad join date is not listed twice if the API has the same move within 45 days.
- Admin → Profiles has a new card: clubs matched / fetched, requests used today, last run, and **Fetch now** (ignores quiet hours, still 3 requests).
- New tables `bank_team_ids`, `bank_club_transfers` (already applied). Tests: `tests/transfers.test.mjs` (8).

## v1.5.6 — wrong fixture dates and wasted requests fixed

Found while checking the gaps list against independent match pages:
- **Provisional dates.** The season schedule (openfootball) gives a weekend date, but TV picks move many matches (Sevilla v Osasuna and PSG v Lyon to Monday 26 Oct, Alavés v Málaga to Friday 23 Oct, Toulouse v Troyes to Sunday 25 Oct, three La Liga games to Saturday 24 Oct). When a result was filled, the date was kept as it was. Now the API's date wins when a result is filled, and the due-match check asks for the real kick-off day when it is known.
- **Wasted requests.** The free plan only answers yesterday to tomorrow (UTC). The due-match check kept asking for older dates (refused, but each still cost 1 of 100). It now skips them and says "enter them by hand". `API_DATE_WINDOW_DAYS` (default 1) widens this on a paid plan.
- Tests: two new sync-due tests.

## v1.5.5 — squads can carry "joined" dates; they fill the gap after Transfermarkt's snapshot

Each squad player may now have `joined` (`2026-08` or `2026-08-30`) and `joined_from` (club). Both are optional; leave out what is not known. Stored in `bank_players.joined / joined_from` (already applied).

- Our own join date is used when it is **newer than Transfermarkt's latest move** for that player: it is added to his transfer history as a move marked *squad* (`mergeHistory`), and the "may have left" check no longer flags him (our data is newer, so there is nothing to confirm).
- Re-importing a squad **without** join dates does not erase dates already stored.
- A join date after the squad's `as_of`, before the birth date, or not in `YYYY-MM[-DD]` form is rejected.
- Dates from an AI are unverified. The prompt tells it to leave a date out when unsure. Transfermarkt dates remain the source for everything up to 6 July 2026.

## v1.5.4 — Profiles: answer the flags in one go

In Admin → Profiles, tapping **He left** or **Our data is right** now only marks your choice (highlighted, tap again to undo); the page no longer reloads each time. A bar at the bottom shows the count and **Confirm N answers** saves them all at once (`resolveFlags`). **Everything unanswered: our data is right** fills the rest in one tap. Players marked *He left* are removed from their squads only when you confirm.

## v1.5.3 — player profiles from Transfermarkt, and "may have left" flags

Admin → **Profiles** (new tab). Nothing changes in the chat yet: this release only stores the data and checks our squads against it.

- **Profiles**: about 6,600 players (everyone at our matched clubs plus about 670 who left them since June 2025) from the Transfermarkt dataset, snapshot 6 July 2026. Each has nationality, date of birth, position and sub-position, foot, height, contract end, market value and peak value, caps and goals, full transfer history, yearly value points, and goals/assists/cards/minutes per season and competition. No portraits and no numeric ratings. Stored in `bank_player_profiles` (`8-player-profiles.sql`, already applied).
- **Our data is the truth.** The check never edits a squad. It looks for players in our latest squads whom Transfermarkt places at another club and writes a **flag**:
  - *left?*: Transfermarkt lists a move away from our club (date, destination), and he is now at another club. Could be a loan.
  - *mismatch*: Transfermarkt has him elsewhere and never mentions our club. One source is wrong, or he came back after the snapshot.
  - Skipped: players on loan from the club Transfermarkt shows, retired players, older seasons, and players that cannot be matched safely (same name needs the same date of birth, or a unique name when our data has none).
- You answer each flag: **He left** (the player is marked as gone from that club and drops out of the squad) or **Our data is right** (dismissed for good; it does not come back).
- The check can only judge players that are in our squads. Only the Premier League squads are loaded today; load the other leagues' squads and run the check again.
- Club matching: 143 of our 186 clubs matched to Transfermarkt. Unmatched are mostly promoted or second-tier clubs and small European clubs that Transfermarkt's data does not cover; their players are simply not in the profiles.
- Admin `importProfiles`, `profileStats`, `checkFlags`, `flags`, `resolveFlag`. Tests: `tests/profiles.test.mjs`.

## v1.5.2 — daily sync moved to 02:00 Nigerian time

`vercel.json` cron changed from `0 5 * * *` to `0 1 * * *` (Vercel cron times are UTC; Nigeria is UTC+1 all year). Vercel's free plan may start a daily job at any point within that hour, so expect it between 02:00 and 03:00 Nigerian time. The 20-minute result check (GitHub Actions) is unchanged.

## v1.5.1 — app download fixes

- The Supabase storage bucket `app-updates` was private, so every Supabase address answered HTTP 400. The app's quick update and the `/download` link therefore always fell back to GitHub. The bucket is now public (it only holds the public update files: `version.json`, `bundle.zip`, `creator-booth.apk`). If the update screen ever shows "Supabase 400" again, check Supabase → Storage → app-updates → Public bucket.
- The "Get the Android app" box now also recognises a phone whose Chrome is in "Desktop site" mode (that mode hides the word Android), and always offers a "Download anyway" link.

## v1.5.0 — match screen (tap a fixture card)

Tapping the fixture card under a chat answer opens a full-screen match screen with Facts, Lineup, Table, Stats and (for the European cups) Play-offs. It reads our own data bank through `/api/match`; it never calls the football API itself.

- **Facts**: competition, round, date, kick-off (shown in the phone's time zone), venue, referee, goals and cards on a timeline, substitutions, highest-rated player.
- **Lineup**: both starting XIs on a pitch from the API's formation grid, ratings, goals, cards, minutes, substitutes, coach.
- **Table**: league table computed from the stored results, both teams highlighted, with qualification and relegation colours and a legend. Champions League, Europa League and Conference League use the league-phase table: 1-8 Qualified, 9-24 Play-offs, 25+ Eliminated. The usual domestic places are in `ZONES` in `lib/match-view.js` (one place to edit). Extra European places depend on UEFA rankings and cup winners, so check them each season.
- **Stats**: team statistics as bars (possession first).
- **Play-offs**: knockout rounds with two-leg ties and aggregate. Empty until the knockout matches are stored.
- Any tab with nothing to show says "No data available" and why. The table is always shown for league and league-phase competitions.

**Where line-ups and stats come from.** When the due-match check fills a result it also records API-Football's fixture id. The same 20-minute run (`/api/cron-sync?mode=due`) then fetches `fixtures?id=` once per finished match: 1 API credit, saved in `bank_match_details`, free for every later view. At most 3 per run, only for matches finished in the last 3 days, and an API error pauses detail fetching for an hour so it cannot use up the 100 daily requests. Matches before this release, and matches the 02:00 (Nigerian time) daily sync filled first, have no details and show "No data available".

**Setup (once):** run `7-match-details.sql` in Supabase (already applied to the project). No new environment variables. No new APK needed.

Tests: `tests/matchview.test.mjs` (13).

## v1.4.7 — results are checked after each match, not once a day

- **Due-match check.** A stored match is "due" about 110 minutes after its kick-off (if the kick-off time is stored) or after 22:30 UTC on its date (if not). For due matches the site asks API-Football for that date (one request covers the whole day; at most 2 per run, a date is not asked again for 25 minutes) and fills the score. A match still being played keeps its real kick-off so the next check is exact; postponed or cancelled matches are marked as such.
- **Any competition in the bank**, including national-team games, cups and friendlies: it matches on team names, so no competition list has to be kept up to date.
- **Two triggers:** a free GitHub schedule (`.github/workflows/due-sync.yml`, every 20 minutes, calls `/api/cron-sync?mode=due`) and every chat question (`/api/bank`, 4-second limit). Nothing due means no API request. The daily Vercel sync stays as it was.
- The `?mode=due` address needs no key: it only reads stored matches and cannot spend more than the limits above. No SQL, no new env vars or secrets.
- Log entries of kind `sync-due` appear on the admin Log tab.

## v1.4.6 — player import no longer duplicates accented names

- Importing a squad now replaces older copies of the same player that were stored with a different spelling (for example "Victor Lindelof" and "Victor Lindelöf", same club and season) instead of adding a second row. The preview says how many will be replaced.
- The player JSON has the Saudi and Racing club names matched to the bank's spellings.
- Admin page version label now follows the app version.

## v1.4.5 — fixture card under chat answers

- When an answer is about one or two clubs, a card appears under it: competition and round, both clubs, the score (or kick-off date and time) and "Full time" / "Upcoming". Two clubs: their next meeting this season, else the latest. One club: its next fixture (latest result when results were asked for).
- Only matches stored in the data bank are shown. The card is saved with the message, so it is still there when the chat is reopened.
- **No club crests**: clubs get a text badge (PSG, BAR, MCI…) with a colour from the name. Crests can be added later in one place (`clubBadgeHtml`) without touching anything else.
- `/api/bank` now also returns `cards`. No SQL, no new env vars.

## v1.4.4 — phone notification when a script is ready

- When a background script finishes, the server sends a push notification through Firebase Cloud Messaging (free). It works with the app closed; tapping it opens the chat with the script.
- Needs: Vercel env var `FIREBASE_SERVICE_ACCOUNT` (the whole service-account JSON), and **`6-device-tokens.sql`** run once in Supabase (paste the contents).
- New endpoint `api/device-token.js` links a phone to the signed-in person (also removed on sign-out). Code: `lib/push.js` (no dependencies; signs the Google token with Node's crypto).
- Needs the **new APK** (v1.4.4 app repo build). Older app files keep working but get no push; they still show the in-app notice.
- If nothing is configured, the notifier is skipped silently and the script still lands in the chat.

## v1.4.3 — Script Studio: plan first, then write in the background

- A script request now gets a **short plan first** (angle, structure, what will be checked) with a **Start writing** button. Type a change and the plan is rewritten; nothing long is written until Start is pressed.
- Signed-in people: Start sends the job to `/api/script-job` (up to 300 s, runs server-side). The chat says "I'm on it", you can leave, and the finished script is saved into the chat. The app shows a notice when it is ready (and when you next open it). A failure saves a visible message with a Regenerate hint.
- Guests / offline / server unavailable: the script is written in the open chat as before.
- **Run `5-script-jobs.sql`** once in the Supabase SQL Editor (paste the contents).
- `vercel.json` now sets 300 s only for `api/script-job.js` (60 s for the others). On Vercel Hobby, 300 s needs **Fluid compute** (Settings → Functions) on older projects.
- Push notification with the app closed comes in the next release (needs Firebase and a new APK).

## v1.4.2 — squads with age, status and head coaches

- **Squad import accepts what a research sheet really contains.** Per club group: `league`, `season`, `club`, `as_of` (date the list is true), `coach {name, nationality}` and `players` with `name`, `shirt`, `dob`, `age`, `position`, `nationality`, `club_status` ("Active" or "Retired (2026)") and `national_status` ("Active", "Retired (2022)" or "Not capped"). "NOT FOUND", blanks, N/A and "-" are stored as empty, never as text. A player with an age but no date of birth keeps the age and the `as_of` date it was true on.
- **Checks:** league key, season, as_of not in the future, shirt 0-999, ISO dates, age 14-60, statuses, positions. Warnings (not blockers): age that disagrees with the date of birth, implausible ages, duplicate shirt numbers in a club, a player listed in two clubs, players with no birth info, no coach.
- **Club names are matched to the bank's spelling** ("Man City FC" becomes "Manchester City") when the league already has matches stored; otherwise the name is kept as written with a warning.
- **Loans and national-team levels:** club status accepts Active / Permanent / On Loan (from club) / Retired (year); national status accepts Active (senior), Youth International, Former international, Former youth international, Retired (year), Not capped / Uncapped. Loans store `on_loan` and `loan_from`.
- **Chats are listed by last use.** A chat moves to the top when you send, edit or regenerate in it, so the app opens the chat you used last. Needs `4-chats-last-used.sql` (adds `chats.updated_at`); until it is run, the order still works on the device you use but is not shared between devices.
- **Loading logo is orange** (the brand colour) instead of white while the app starts.
- **Coach, squad and form now reach the chat.** For any club named in a question, the data bank block now carries the head coach (from the squads you imported), the registered squad (names, shirt numbers, loans), the club's record and current run in the stored matches, and its league finishes in completed stored seasons (so "back-to-back champions" can be stated from data). If a club has no coach on file the block says so and forbids naming one from memory. The older API-Football coach lookup now runs when the bank has no coach, and only trusts a coach whose spell at the club is still open (it used to take the first name in the list, which can be a former manager). Fixes the "Xavi's Barcelona" mistake. Only competitions you have stored are counted: the chat cannot state a Champions League run that is not in the bank.
- **Mode chips instead of editable starter text.** Tapping Match Analysis, Player Analysis, Football Research, Script Studio or Banter puts a locked chip (e.g. "Write a script") in the composer. You type only the topic; the chip is added when you send. Tap the chip's ✕ (or Backspace in an empty box) to remove it in one go.
- Tests: `node tests/context.test.mjs`.
- **Admin, Players tab:** new example, per-club summary (players, retired, no birth info, coach), search, and Players / Delete buttons per club squad. New actions `deleteClubSquad`; `players` now returns per-club totals.
- **Reliability:** the Supabase helper retries a transient 401 "JWT issued at future" (and 5xx on reads).
- **Database:** run `3-squads-status-coaches.sql` once in Supabase -> SQL Editor (after `1-competitions-and-players.sql`). It is NOT inside the zip. Paste its contents, not the file name.
- Tests: `node tests/squad.test.mjs`, `node tests/retry.test.mjs`, plus the older career and matcher tests.

## v1.4.1 — nations, clubs and tournaments in career profiles

- **Nationality travels with the player.** `nationality` is the country he represents at senior level (or is eligible for if uncapped); `other_nationalities` lists any other citizenships. A national team is built later by grouping on this, so players are never entered twice.
- **`tournaments`: registered squads only.** Each entry is `tournament`, `year`, `nation`, `status` (`registered` or `withdrew_injured`) and optional `stats`. Allowed tournaments: FIFA World Cup, UEFA European Championship, Copa América, Africa Cup of Nations, AFC Asian Cup, CONCACAF Gold Cup, Olympic Games (common short names such as "World Cup" or "Euros" are accepted). A player who was not in the final squad simply has no entry, so each tournament's squad can be rebuilt from the profiles.
- **`totals` now means club career only.** National-team figures live in the new **`international`** list: one row per nation and level (`senior`, `Olympic`, `U23` … `U16`), so a player who switched nations has one row for each.
- **`by_club`:** one row per spell at a club (`from`, `to`, and that spell's stats). Dates alone are fine; stats are optional. The rows can never add up to more than `totals`.
- **Seasons:** an "All competitions" row can no longer be mixed with per-competition rows for the same club and season (it would be counted twice).
- **Awards** take `kind`: `individual` or `team`.
- Merging: tournaments, clubs and national-team rows are matched by their own keys and added to; any value that would be replaced is listed in the preview. The `as_of` rule is unchanged and covers club, season and national-team stats alike.
- **Research prompts** for Deep Research (one per league plus Inter Miami) are kept outside the repo. Their example JSON is checked against this importer.
- No SQL change (profiles are stored as JSON). Only `admin.html`, `lib/bank-career.js`, `tests/career.test.mjs`, `README.md` and `package.json` changed.

## v1.4.0 — career profiles

- **Players tab → Career profiles.** One profile per player with any of: career `totals`, per-season stats (`seasons`), `awards`, `market_values` (each with a date) and `transfers`. Every section is optional; only `name` is required, plus `as_of` whenever totals or seasons are given.
- **`as_of` is the guard.** It is the date the figures are correct up to. Matches recorded in the bank count from that date on, so recorded matches and imported career figures are never added together. A newer import replaces older stats; an import dated *older* than what is stored leaves the stored totals and seasons alone (awards, transfers and values are still added).
- **Importing again adds, it does not wipe.** Values that already exist are replaced only when you give a new one, and the preview lists every one it would replace ("totals.goals: 50 → 55"). Same file loading and chunking as squads (several files, parts under 1 MB).
- **Checks before saving:** stat values must be plain numbers ≥ 0; successful can't exceed attempted (dribbles, passes, crosses, shots on target, penalties); seasons can't add up to more than the career total; no future `as_of`; money must be a plain number with a date; duplicate season rows are refused. A stat name that isn't a standard one is kept but warned about (catches `assits`).
- **Matching players:** by normalised name plus date of birth. Without a dob a profile matches a unique stored name; two stored players with the same name need a dob. Adding a dob later to a profile saved without one updates that profile rather than creating a second.
- **Copy prompt for ChatGPT / Gemini** button gives a ready prompt that returns JSON in this format, told not to guess.
- **Needs a database change first:** run `2-career-profiles.sql` once in Supabase (creates the private `bank_career` table). Until then the card shows a "not ready" notice and nothing else on the page breaks.
- **Not wired into the chat yet.** Neither squads nor career profiles are read by the AI; they are stored and reviewable only. That is the next step.
- Tests: `node tests/career.test.mjs`.

## v1.3.9 — import JSON from a file

- **Players tab:** new **Choose JSON file(s)…** button. Pick one file or several at once (for example one per club). The file is read in the browser, split into parts of under 1 MB and sent one part at a time, so the clipboard limit and the server's ~4.5 MB request limit no longer matter. A progress label shows "Checking 2/3…" or "Saving 2/3…".
- Preview first, then Save, as before. Problems in the file are now listed on the page (before, a bad file only showed "Server answered 400"). A repeated player inside the import is flagged. Pasted text is ignored while files are loaded; **Clear files** goes back to pasting. A file that is not valid JSON, or was cut off, is rejected with nothing loaded.
- If a later part fails during Save, the earlier parts are already saved; saving again is safe (same players overwrite themselves).
- **Import tab (results):** new **Choose JSON file…** button that loads the file into the box, then Preview as usual. Files over 4 MB are refused with a message.
- Known limit: the repeated-shirt and two-clubs warnings are checked per part against what is already stored, not across parts of the same file. The in-file repeated-player check covers the whole file.
- **Version tag on the admin page** (header, next to the date), from `ADMIN_VERSION` in `admin.html`. Bump it with `package.json` on every release.
- **APK file name carries the version.** `/download` now saves the file as `creator-booth-v<version>.apk` (read from the published `version.json`), so downloads are recognisable. The browser still adds `(1)`, `(2)` if you download the same version twice; delete old copies. Once the app is on v1.3.8 or later, updates arrive inside the app and the APK is not needed again. If the Supabase copy is missing, GitHub is used and keeps the plain name `creator-booth.apk`.
- Changed: `admin.html`, `api/download.js`, `README.md`, `package.json`. No SQL, no environment variables, no app update.

## v1.3.8 — faster app updates, installable admin

- **App updates no longer depend on GitHub's download speed.** Each app build also uploads `bundle.zip`, `version.json` and the APK to a public Supabase Storage bucket named `app-updates` (the same host the app already uses for chats and sign-in). The app checks both Supabase and GitHub, takes the newest version, downloads from that host and automatically tries the other if it fails. The update is the web files only (expected to be well under 1 MB; not measured here because the real build needs the app repo's CI), not the 5 MB app file.
- **If an update still fails the sheet now says why:** it shows a connection test for each host (status code and seconds), so a screenshot tells us whether the phone, GitHub or Supabase is the problem.
- **`/download`** (the APK link) now goes to the Supabase copy when it exists (`api/download.js`), otherwise GitHub as before.
- **Admin is installable.** Open `/admin.html` in Chrome on the phone → ⋮ → Install app (or tap **Install app** in the page header). It gets its own "ADMIN" icon. It caches nothing, so it is always the newest admin page; deploying the website IS the admin update. `admin.webmanifest`, `admin-sw.js`, `admin-*.png`.
- The app files needed from the website are only `index.html` (unchanged flow: copy it into the app repo's `www/`). `admin.html` is never part of the app.
- **One-time setup** (see the app README): create the bucket `app-updates` (public) in Supabase and add two GitHub secrets to the APP repo, `SUPABASE_URL` and `SUPABASE_SERVICE_KEY`. Without them the build still works and updates come from GitHub as before.
- A phone on an older app version (v1.3.4 or earlier) still uses the old GitHub path, so it needs one APK install to get the new updater.
- Tests: update flow 35, chat flow 20, bank 36, API handlers 27, players 4, unit 10.

## v1.3.7 — players, more competitions, two fixes

- **Players tab** (admin): paste a squad as JSON, one club per group, e.g. `{"league":"EPL","season":2026,"club":"Arsenal","players":[{"name":"…","shirt":7,"dob":"2000-01-31","position":"Forward","nationality":"England"}]}` (or an array of groups). Preview warns about a repeated shirt number in a club/season and about the same player at two clubs. Date of birth is stored; age is calculated when shown. Do not import unverified players.
- **New competition keys** for manual import: `CLUBFRIENDLY`, `NATIONFRIENDLY`, `WORLD_CUP`, `EURO`, `AFCON`, `COPA_AMERICA`, `WC_QUALIFIERS`, `EURO_QUALIFIERS`, `AFCON_QUALIFIERS`. They are competition categories; no results are included.
- **Needs a database change first.** Run `1-competitions-and-players.sql` once in Supabase (paste its contents into SQL Editor). It widens the allowed competition list and creates the private `bank_players` table. The SQL is kept out of this repo on purpose.
- Fix: the Supabase store now really saves/loads players (before, only the test store could).
- Fix: club-spelling aliases that name several spellings (Union SG etc.) crashed the chat's bank lookup; they no longer do.
- Ligue 1 matcher fix (Paris FC vs Paris Saint-Germain) is included: `node tests/matcher.test.mjs`.
- Not changed: `index.html` (still v1.3.6), so the Android app needs no update.

## Admin v1.6.4 — Matches tab: date filter
- New **From date / To date** fields, **Order** (oldest or newest first), and quick buttons **Yesterday / Today / Tomorrow / Any date**.
- The count line splits the total by league, so "Today" shows how many matches there are per league.
- Admin-only change; the app version is unchanged.

## Admin v1.6.5 — bulk squad fetch, API-day plan
- Profiles → Squads: **Fetch in batches**. It fetches only clubs that have no squad (clubs that already have one cost no request), 5 requests every 40 seconds to respect the 10-a-minute limit, and stops by itself when the day's remaining requests drop to the "keep for live scores" number (default 30). Keep the page open while it runs.
- The squads card now shows the **API day (UTC)**: matches today and tomorrow, and requests left at the last run. API-Football's day resets at 00:00 UTC (01:00 Lagos).
- "Fetch now" is a manual call, so it is no longer blocked by the busy-day allowance (the reserve still protects live scores). The automatic job keeps its rules.
- Matches tab: the **Today / Yesterday / Tomorrow** buttons use the UTC date, like API-Football.
- Transfers "Fetch now" still follows the busy-day rule; say if you want it changed too.

## Admin v1.6.6 — pick leagues / clubs for the squad fetch
- Profiles → Squads → **Choose leagues / clubs…**: each league is a drop-down with a tick for the whole league, and a tick per club (each shows "no squad" or its player count). **Tick all clubs with no squad** is a shortcut.
- Optional **coach** fetch (`coachs?team=`, +1 request per club); the current coach is the one whose career entry at that club has no end date.
- While it runs the page shows the league and club in progress, then a result card per club as it finishes: players stored, how many have no Transfermarkt match, coach, and a drop-down listing the players (shirt, name, position, age).
- 5 requests per batch then a 40-second pause; it stops by itself when the day's requests drop to the "keep for live scores" number or on an API error.
- A club that already has a squad is never overwritten (the card says so and shows the stored players).
- Replaces the v1.6.5 "Fetch in batches" count box.

## Admin v1.6.7 — squad picker: all clubs, tidy rows, link clubs to API-Football
- The picker now lists **every** club of the current season. Clubs without an API-Football id are greyed, with "not linked to API-Football yet" and a disabled tick (before, they were silently missing: La Liga 2 of 20, Ligue 1 2 of 18, Premier League 16 of 20 …).
- Each league row: drop-down arrow on the left, small tick on the right (ticks the whole league); each club row has its small tick on the right.
- **Link clubs** button (`lib/link-clubs.js`): 1) a league with no club list yet costs 1 request (La Liga and Ligue 1 had never been read); 2) free re-match of API teams we already know but could not name-match, with a looser rule ("Leverkusen" = "Bayer 04 Leverkusen"); 3) optional search by name, 1 request per club, accepted only when exactly one plausible club of the right country comes back. Unclear ones stay unlinked, never guessed. 5 requests per batch, 40-second pause.
- Not covered: Inter Miami's Mexican guests (no single country), and the cups.

## Admin v1.6.8 — daily API requests shown under the version
- The header shows **API requests today: N left of 100** (resets 00:00 UTC = 01:00 Lagos). It refreshes every 2 minutes, after every fetch or link batch, and when tapped. It turns orange at 30 or fewer.
- It reads API-Football's own `status` call, which per its documentation does not use a request. If the answer has an unexpected shape the line says "unavailable" instead of guessing.

## Admin v1.6.9 — link only the clubs that are not linked
- The "not linked" card now lists just those clubs (ticked by default, small tick on the right). **Link ticked clubs** searches only those by name (1 request each), instead of going league by league.

## Admin v1.7.0 (was numbered v1.6.10 by mistake) — linking shows why a club was not linked
- Each club the name search could not link now shows the reason and what API-Football answered ("API returned nothing", "none fits — API said: …"), also saved in the Log.

## Admin v1.7.1 (was numbered v1.6.11 by mistake) — link clubs by hand, and spot second spellings
- Each unlinked club now has a drop-down of the **API-Football club names we already hold** (free, no request) and a **Link** button. Linking is saved with source "manual".
- Clubs that are just a second spelling of an already-linked club (SSC Napoli / Napoli, SS Lazio / Lazio, Como 1907 / Como, Leipzig / RB Leipzig) are flagged "Merge them in Clubs → Needs checking", not linked: they need merging, not a new API id.
- **Read more API-Football club lists** (Ligue 2, 2. Bundesliga, Liga MX; 1 request each) adds the names of clubs that were in a lower league in 2024, so they can be picked by hand.
- "D.C. United" now matches "DC United" (dots ignored).
- The name search was dropped from the screen (it returned nothing for names with prefixes such as "SSC Napoli"); the code stays for later.

## Admin v1.7.2 (was numbered v1.6.12 by mistake) — picker fixes
- Opening the picker now name-matches known API clubs for free ("DC United" = "D.C. United").
- The drop-down also offers API clubs that were linked from fixtures under a name we no longer use (e.g. "Lazio · now linked as Lazio" for our "SS Lazio"). Choosing one re-links it to our spelling. Links to a club that is in this season's list are still refused.

## Admin v1.7.3 (was numbered v1.6.13 by mistake) — search one club by hand
- Each unlinked club has a text box (pre-filled with its name) and **Search API (1 request)**. The API's matches are added to that club's drop-down, labelled "search result"; nothing is linked until you pick one and tap **Link**. Edit the text to try a shorter name ("San Diego FC").

## Admin v1.7.4 — faster squad fetch
- 8 requests per batch and one batch a minute (was 4–5 requests then a 40-second pause), so ticked clubs with coaches take about 4 clubs a minute. The pause counts from the start of the batch. The screen is kept awake while it runs (where the phone allows it).
- Version numbering: the last digit runs 0–9, then the middle one goes up (the four updates before this were numbered 1.6.10–1.6.13 by mistake and are now listed as 1.7.0–1.7.3).

## v1.7.5 — full match statistics for Premier League and La Liga only; request guard
- **Match details** (events, line-ups, ratings, statistics: 1 request per finished match) are now fetched only for **EPL and LALIGA** matches. Other leagues still get their result (one request per date covers every league). Set `DETAIL_LEAGUES` (e.g. `EPL,LALIGA,SERIEA` or `*`) to change this.
- **Request guard:** the due-sync and details jobs now record the API's own "requests left today". When 15 or fewer are left, details wait so the results of the day still get fetched. A number from a previous UTC day never blocks anything.
- **Dates follow the API:** when the API reports a different kick-off day for a match that has not been played, our date moves to it (not for cups, whose ids contain the date). A rescheduled import drops the old kick-off. Done by hand today: Deportivo La Coruña v Osasuna (2 Nov), Lorient v Brest (2 Nov), Lyon v Angers (1 Nov); three postponed Saudi matches lost their stale kick-off.
- Header version is the admin version (1.7.5).

## v1.7.6 — MLS is a real league
- **MLS** (Major League Soccer, 30 clubs, calendar-year season such as 2026) is now its own league. API-Football's "Major League Soccer / USA" matches go to MLS, Inter Miami's included. League matches use ids without the date (`MLS|2026|home|away`), so a rescheduled game stays one match.
- **Inter Miami (cups and other competitions)** stays as a separate section for Inter Miami's games outside the league (Leagues Cup, Campeones Cup and similar). League key `INTERMIAMI` is unchanged.
- Transfers and squads read MLS through API-Football league 253. Key lists in the import help now include `MLS`.
- The admin shows MLS and Inter Miami seasons as `2026`, not `2026/27`.
- Fixed three older tests that broke when details became EPL/LaLiga-only (they now pass `leagues: null`).
- New test file `tests/mls.test.mjs`. Header version is the admin version (1.7.6).

## v1.7.7 — exact result timing for matches without a kick-off
- **Why:** a match is checked 110 minutes after its kick-off, but only when a kick-off is stored. Matches from pasted/imported files (all of MLS) had none, so they fell back to 22:30 UTC on their stored date. US games usually kick off after that (and the stored date is the US-local day, often one day before the UTC day the API uses), so results could wait for the next day's check.
- **Fix:** `stampKickoffs` runs inside the 20-minute job. When a stored upcoming match has no kick-off it asks the API for today's and tomorrow's matches (UTC; 2 requests, at most once every 6 hours, never when 20 or fewer requests are left) and saves the exact kick-off (and the UTC day, when the id has no date). From then on the normal 110-minute rule applies, so results arrive about 2 hours after kick-off whatever the time zone. Nothing is asked when every upcoming match already has a kick-off.
- Shown as "kickoffs" in the job's answer and as `stamp-kickoffs` in the Log.
- Header version is the admin version (1.7.7).

## v1.7.8 — merged clubs stay merged
- **Bug:** after "Merge Leipzig into RB Leipzig" the club came back every day. An older merge in the opposite direction had left the spelling rule `rb leipzig → Leipzig`, so the daily openfootball sync turned "RB Leipzig" back into "Leipzig" and re-added 34 matches.
- **Fix:** a merge now also stores `kept name → kept name`, which overrides any old reverse rule. The wrong rule in the database was corrected by hand. If "Leipzig" is listed again in Clubs → Needs checking, merge it once more; it will not come back.
- Header version is the admin version (1.7.8).

## Site — one shared pitch for the line-up tab
- The **Lineup** tab now shows both teams on **one pitch** like FotMob: the home team in the top half (goalkeeper at the top, its left side on the viewer's right), the away team in the bottom half (goalkeeper at the bottom). Team name and formation sit in a bar above and below the pitch.
- Under the pitch: **Coach** (home name on the left, away name on the right), **Substitutes** (those who came on, home left and away right, with rating) and **Bench** (unused).
- "Injured and suspended players" (FotMob) is not shown: the data we store has no injury list.
- Site only (`index.html`). The Android app gets it with its next release.

## App v1.6.4 — one shared pitch on the Lineup tab
- The website and the Android app (web update, no new APK needed) show both teams on one pitch with coaches and substitutes side by side. The version shown in the app header is 1.6.4.

## Site — competition card and competition screen
- **Card:** when a question is about a competition and names no club ("today's champion league matches", "what's the group stage situation?", "premier league table", "top scorers in la liga") the answer gets a **competition card** (logo, name, season) instead of a match card. A short follow-up such as "which match is the biggest?" or "what's the situation?" reuses the competition shown just before. Question about one or two clubs still gets the match card.
- **Screen:** tapping the card opens the competition on the tab that fits the question: fixtures for "matches/today/results", table for "table/standings/situation/group stage", stats for "scorers/assists", knockout for "round of 16/semi-finals". The person can switch tabs.
  - **Table / League phase:** table with qualification colours; tap a club to see its matches.
  - **Fixtures:** one round at a time (‹ ›), the round with today's matches opens first, today is marked; tap a match to open it, back returns to the competition.
  - **Stats:** Players (top scorers, assists) and Clubs (goals scored, conceded, clean sheets, goals per match). Player stats come from full match details, which are saved for the Premier League and La Liga only, so other competitions say so. Corners, passes and possession are not shown (no reliable source yet).
  - **Knockout:** Champions League, Europa League and Conference League, once knockout matches are stored.
- Data: new `GET /api/competition?league=UCL&season=2026&today=…` (read-only, from the data bank, no API credits). Logos load from API-Football's public image host; if one cannot load, a text badge is shown.
- Fixed: the lineup team bars shared a style name with the match screen's top bar and darkened it (renamed `mv-tbar`). Table titles use the right season label for calendar-year leagues (MLS shows 2026).
- New test file `tests/competition.test.mjs`.

## Champions League details backfill (site)
- `DETAIL_LEAGUES` default is now `EPL,LALIGA,UCL`.
- New `lib/backfill-ids.js` + `GET /api/cron-sync?mode=backfill&league=UCL&season=2026` (admin key or cron secret): ONE API request lists the whole season, matches each finished bank match to its API id and queues it. `syncDetails` then fetches 3 matches per 20-minute run (1 request each), always keeping 15 requests for results. If the free plan refuses the season, the answer and the log (`backfill-ids`) say so and nothing is queued.
- Admin v1.7.9: Overview has a button "Queue Champions League match details (1 request)" (admin action `backfill-details`) that runs the lookup above.

## League logos and theme colours (site)
- Logos are our own files in `logos/` (256×256 PNG: epl, laliga, seriea, bundesliga, ligue1, spl, mls, ucl, uel, uecl, supercup). The old api-sports logo URL is no longer used. `spl.png` has white lettering, so it sits on a dark chip; the others sit on a white chip.
- Each league has a colour set in `index.html` (`.lg-<KEY>`: `--lg` fill, `--lg-ink` readable text colour for dark and light theme; all pass 4.5:1 contrast). Used by the competition card, the competition screen (header line, active tab, active chips) and league fixture cards (left edge). Ligue 1 and the Super Cup use neutral greys because their logos are black/grey; the Saudi league uses the green of its logo.
- The Super Cup has a logo and colour ready but no card yet (it is a single match, not a league).

## StrikerAPI test (Champions League match data)
- Admin action `striker` (`lib/striker.js`, inside `api/admin.js` because the free Vercel plan allows only 12 serverless functions and the site already uses all 12): POST `/api/admin` `{action:'striker', tool, args}` with header `x-admin-key`; forwards to `https://mcp.strikerapi.com/v1/ucl/<tool>` using the Vercel env var `STRIKERAPI_KEY` (never in code). Allowed tools: list_games (2 credits), get_standings (2), get_game (5), get_lineups (5), get_leaders (5), get_events (10). Free plan: 500 credits/month.
- `striker-test.html` (open `/striker-test.html`): phone-friendly test page that asks for the admin key, runs a tool, lists matches with buttons for stats/lineups/events, shows credits used/left and what the answer contains. Nothing is written to our database; this is only to judge coverage first.
- Every StrikerAPI call made through the admin action is saved in the Supabase table `striker_results` (full answer, credits used/left). StrikerAPI takes ONE match per request (no bulk option in its docs), so `striker-bulk` loops on our server: step `list` (2 credits, whole season) then step `games` (5 credits per match, 6 per call, skips matches already saved, stops at 60 credits left). Buttons for both are on `/striker-test.html`.
- API-Football refused UCL season 2026 on the free plan ("Free plans do not have access to this season, try from 2022 to 2024"), so the admin button "Queue Champions League match details" cannot work on this plan.

## StrikerAPI -> match details (Champions League)
- `lib/striker-import.js`: converts each saved `get_game` answer into our match-detail format (`source: 'strikerapi'`): team stats (possession, xG, shots, corners, fouls, cards, saves, passes, tackles, interceptions, clearances), line-ups from player lines (minutes on/off, goals, assists, cards, saves, shots) and venue. Matches are placed by date + score, names settle ties. Details from another source are never overwritten; re-running is safe.
- StrikerAPI's `get_game` has NO goal minutes, substitution events, formations or coaches, so those are empty (the match header lists scorers without minutes; the Facts tab says so). `get_events` (10 credits/match) would add minutes.
- Competition Stats tab: for these matches scorers and assists are tallied from the player lines (own goals are not counted as goals).
- Admin action `striker-import` / button "3 · Put the saved matches into the app" on `/striker-test.html`.

## Fix: youth / women's look-alike matches (UCL, 3 Nov 2026)
- Cause: `syncDue` and `stampKickoffs` looked a due match up by club names among ALL fixtures of the day. Fixtures such as "Atletico Madrid U19 v Bayern Munich U19" (UEFA Youth League, same match day) passed the loose name test, so 5 Champions League matches got the youth score and the youth fixture's id (so `syncDetails` then saved youth line-ups/stats). The daily sync (which only takes fixtures of the exact competition name) later flagged them as 5 conflicts.
- Fix: `findFixture` in `lib/sync-due.js` only accepts fixtures of the match's own competition (exact API competition name + country); for competitions without an API name, youth/women/reserve look-alikes are skipped. Test added in `tests/syncdue.test.mjs`.
- Data repaired by hand: the 5 scores set to the values the daily sync had put in `conflict` (they match FotMob), half-time cleared, and the 5 wrong detail rows marked unavailable.

## League brand colours (replaces the colours sampled from the logos)
- `index.html` `.lg-<KEY>`: primary and accent hex per competition as supplied by the owner (MLS #001F5B/#E2231A, EPL #3D195B/#00FF87, La Liga #FF4B44/#111111, Serie A #0081C6/#00239C, Bundesliga #D10214/#1A1A1A, Ligue 1 #B2F600/#0B1B3D, Saudi Pro League #006C35/#C5A059, UCL #000B29/#0052B4, UEL #FF6600/#111111, UECL #00FF66/#121212). These values were not checked against the leagues' own brand guides. Super Cup stays grey (no colour supplied).
- Derived per league so text stays readable on both themes: `--lg-fill` (chips, header glow: the primary, or the accent/lightened primary when the primary is too dark to see on the dark card), `--lg-edge` (left edge, active tab, links; at least 4.5:1 on the dark and the light card), `--lg-pill` (season pill, the accent), `--lg-on` / `--lg-pill-on` (text on those fills).

## Analysis-style chat answers (site, v1.6.5 content)
Chat answers about matches now come from form, table and stakes, not club reputation.
- **`lib/match-dossier.js`** builds a briefing per match from stored results only: competition table position and zone (a club with no played match gets no position), last 5 results across all stored competitions, current run, goals for and against, previous meetings, and the points gap.
- **`matchdayBriefing()` in `lib/bank-context.js`**: questions like "which match is the biggest", "tonight", "matchday", "who plays" with no club named get the briefing for the next match day (and the day after), up to 10 matches ordered by combined table position. A named league, or the competition screen the user just opened (`&lg=KEY` sent by the chat and read by `api/bank.js` as `focus`), limits it.
- **System prompt**: new paragraph "ANALYSE WHAT IS HAPPENING NOW": analyse current strength and form, never rank by size or history, back claims with the data block or a web search, and never state injuries, line-ups or availability unless a source says so. Injuries, suspensions and line-ups are not in our data.
- Not included yet: goal and assist leaders per club (saved match stats exist only for some matches).
- Tests: `tests/dossier.test.mjs`.

## Release v1.6.5 (site + app)
Competition cards and screens, own league logos (`logos/`, bundled inside the app), per-league brand colours, StrikerAPI match data, and analysis-style chat answers (match briefings). The app gets it as an over-the-air update from the creator-booth-app repo.

## v1.6.6: update sheet goes straight to the file download
The quick update (bundle.zip) failed on the phone every time with "Failed to download" even though both download links answered 200 and the zip is valid, so `OTA_ENABLED = false` in `index.html`: the update sheet now has one button, "Download update", which opens the APK (installs over the app, login and chats stay). Set it to true to try the quick update again. Cause of the quick-update failure is not found.

## Injuries test (admin)
`injuries-probe` admin action + a box on `/striker-test.html`: one API-Football `injuries` request for a club (and optional season, date). Why: the earlier tests through a browser tool added an extra `_vercel_share` parameter, which makes API-Football return an empty list, so they proved nothing. Run it from the test page to see what the plan really returns. Nothing is saved.

## Player season stats and "Creator Booth rating" (first part)
`lib/player-season.js` builds one season of player numbers from the match details we already store: appearances, minutes, goals, assists, cards, a list of matches with the rating in each, and the **Creator Booth rating** = the average of the stored per-match ratings (it will differ a little from other sites, as ratings always do). Also `clubLeaders` (best recent performers of a club) and `leaderboard` (goals, assists, rating, per league or overall).
- The match briefings now carry "Best recent performers" per club (needs at least 2 rated matches in the last 5 stored).
- **Coverage limit:** only matches with stored details count. Today that is about 6-17 matches per league (of 70-110 played) and 58 of 63 in the Champions League, so a "top scorer in La Liga" computed now would be wrong. Leaderboards and the player card must say "from N matches we have data for" until the details catch up.
- StrikerAPI matches (UCL) have goals, assists and minutes but no ratings.
- Tests: `tests/player-season.test.mjs`.

## Full match stats for all five big leagues
Default `DETAIL_LEAGUES` is now `EPL,LALIGA,SERIEA,BUNDESLIGA,LIGUE1,UCL` (was EPL, LALIGA, UCL). Finding: only matches that finished after the detail job went live have an API-Football fixture id (stub); the older matches of the season have none, and the season-wide fixture lookup is refused on the free plan, so those cannot be filled from API-Football. Player season stats therefore build forward from the first stored match. Set `DETAIL_LEAGUES=*` in Vercel to include every league.

## Catch-up for older matches (1 request per day)
`backfillByDates` (lib/backfill-ids.js), admin action `backfill-dates`, button on `/striker-test.html`. For each past day that has finished matches without full stats, one `fixtures?date=` request returns that day's fixtures for every league; our matches are matched to them (same competition and team rules as the result sync) and queued, newest day first, 10 days per press, stopping when fewer than 30 requests remain today. The normal details job then fetches them, 1 request each. New matches already get their stats as they finish. Whether the free plan allows past dates is not known until the button is pressed: the API's refusal is shown and nothing more is spent. Matches the API marks as unavailable are not remembered, so they may be asked again.

## Full match stats for every competition, from now on
Default `DETAIL_LEAGUES` is now `*` (all competitions). Each finished match gets its result about 110 minutes after kick-off (`syncDue`), a details slot at that moment, and its full stats (events, line-ups, ratings) from the details job, 1 request each, 3 per 20-minute run, stopping when 15 requests are left for results. About 17 matches finish per day across all competitions (MLS 3, Serie A 2, the rest about 1.3 each), so this costs about 17 of the 100 daily requests.
**Older matches cannot be filled from API-Football on the free plan:** a date lookup only allows today +/- 1 day ("try from 2026-11-03 to 2026-11-05"), and season lookups are refused. football-data.org's free plan has no line-ups, scorers or ratings (those need its paid Deep Data plan), and StrikerAPI covers the Champions League only. No free source for older matches' ratings is known. The "Queue older matches" button stays for the days still inside the 3-day window.

## Missing-stats list (CSV)
Admin action `missing-csv` and a button on `/striker-test.html`: downloads every finished match of the current season without full stats (id, league, date, teams, score, and "waiting (fixture id N)" or "no fixture id").

## Recovered match stats (CSV import)
`lib/openmatchday-import.js`, admin action `openmatchday-import`, file box on `/striker-test.html`. The user recovered 390 older matches (Premier League 76, La Liga 95, Serie A 83, Ligue 1 70, Bundesliga 66) as a CSV from OpenLigaDB and fixture downloads. Each row is saved as a detail with `source: 'openmatchday'` only when its score equals our stored score (all 390 do). Saved: shots, shots on target, corners, fouls, yellow and red cards, half-time score (Facts tab), and goal minutes when the list has every goal (not shown yet; side and scorer unknown). Not available from this source: line-ups, player ratings, goal scorers, so these matches do not feed player stats or Creator Booth ratings. Details from any other source are never overwritten; repeating the import is safe. 30 rows were flagged "REVIEW TEAM MATCH" because the team names are written differently (Spurs, Man Utd...); their scores match, and the stats are saved the same.
Tests: `tests/openmatchday.test.mjs`.

## Source tests: Highlightly and OpenLigaDB (for older matches)
`lib/probes.js`, admin actions `highlightly-probe` (3 requests: matches of one date, events and lineups of the first finished match; key `HIGHLIGHTLY_API_KEY`, never returned) and `openliga-probe` (free, no key: one Bundesliga matchday), and two boxes on `/striker-test.html`. They only show what each source returns; nothing is saved. Highlightly's documented lineup fields are name, number and position only (no goals, assists or ratings); goals would have to come from its events endpoint. Decision rule agreed with the user: if neither source helps, player stats and ratings stay forward-only ("from N matches").
Tests: `tests/probes.test.mjs`.

## Test results and the Bundesliga goals import (OpenLigaDB)
- **OpenLigaDB works:** each finished match carries its goals with scorer (abbreviated, e.g. "D. Upamecano"), minute, penalty and own-goal flags, the running score and the half-time result. No assists, cards or line-ups. `lib/openliga-import.js` + admin action `openliga-import` (reads matchdays 1..34 until one is empty) + button on `/striker-test.html`: the goal events are saved on each Bundesliga match whose goals add up to our stored score (the side comes from the running score), added to the recovered team stats when those exist, details from API-Football are never touched. Tests: `tests/openliga.test.mjs`.
- **Highlightly, first test (date 1 Oct 2026):** the free plan answers for an old date and its events endpoint has goals with scorer, assist and minute, cards and substitutions with player ids. But `leagueName=Premier League` alone matched Ghana and Mongolia leagues (no country filter) and the lineup of that match was empty. The probe now sends `countryName` too (default England, date 2026-10-10). Not decided yet.

## Older matches from Highlightly (Premier League, La Liga, Serie A, Ligue 1)
Test result: the free plan (100 requests/day, its own quota, separate from API-Football) answers for old dates. For a Premier League match on 10 Oct 2026 it returned goals with scorer, assist and minute, yellow/red cards, substitutions and both line-ups (11 starters + 9 substitutes, formation). No ratings, no per-player stats.
- `lib/highlightly.js`: `hlList` (league id found from a probe date, then every match of the 2026 season, 100 per page; saved as `hl_list` in `striker_results`), `hlFetch` (events + line-ups of not-yet-saved finished matches, 2 requests each, newest first, saved raw as `hl_match`), `convertHl` (our detail format: goal events with assists, cards, substitutions, line-ups with minutes played derived from the substitutions, goals/assists/cards per player), `applyHl` (saves only when the goals add up to our stored score; merges into the recovered team stats; never overwrites API-Football or StrikerAPI details).
- Admin action `highlightly-sync` (`step: list` or `fetch`) and two buttons on `/striker-test.html`.
- The 20-minute job (`/api/cron-sync?mode=due`) also fetches 2 matches per run, at most 45 a day (90 of the 100 requests), so about 324 matches fill in over roughly 8 days once the lists are loaded. A match that Highlightly answers with 400/404/422 is marked failed and not asked again; other errors are retried.
- Not covered: Bundesliga (goals already come from OpenLigaDB), MLS, SPL, UEL, UECL, and the Champions League (StrikerAPI/API-Football).
- Team names in the last-stage matching use the same loose rule as the result sync plus the exact score and a date within one day.
Tests: `tests/highlightly.test.mjs`.

## Match data progress page (`/highlightly.html`) and request counting
Admin action `highlightly-status` (`lib/highlightly-status.js`) and the page `/highlightly.html` (admin key, phone layout): requests used today (2 per match; our own cap is 45 matches = 90 of Highlightly's 100 a day; the page also shows Highlightly's own remaining count when the service sends the rate-limit header, which is saved in `credits_left` on each fetched row), matches fetched today, time of the last fetch (Lagos time), progress bar per league, a filterable match list (Fetched, Waiting, Kept = better data from API-Football/StrikerAPI, Not available = Highlightly answered 400/404/422, Goals differ = its goals do not add up to our score) with a tap-to-open review of each fetched match (goals, assists, cards, substitutions, line-up sizes, the events), the gap count, and a log of the last 30 fetches. Requests spent on loading the lists and on the test boxes are not counted. The progress page link is also on `/striker-test.html`. Store: `strikerMeta` (select with `data->>` fields so raw answers are not downloaded).

## Admin v1.8.0: Tools tab
New last tab "Tools" in `admin.html`: a list of the helper pages (`TOOL_PAGES`: Match data progress `/highlightly.html`, Data sources and imports `/striker-test.html`). A page opens inside the admin (iframe) with the key already filled in (the admin writes it to `sessionStorage.stk_ak` for the page), a back button, shortcuts to the other pages and "Open in a new tab". To add a page, add one line to `TOOL_PAGES`.

## Player card and rating leaderboard (app 1.6.7)
- **Stats tab** of a competition now has three lists: Scorers, Assists and **Rating**. Every player name is tappable.
- **Creator Booth rating** = the average of the per-match ratings we stored for that player (only matches collected from API-Football carry ratings). It is our own number; other sites rate differently, and the app says so. A player enters the rating list after `MIN_RATED = 2` rated matches (`lib/competition-view.js`).
- **Player card** (`#pl-sheet` in `index.html`): name, club, position, "this season" label, Creator Booth rating, games, minutes, goals, assists, yellow and red cards, a row per competition, and the list of matches (newest first, with the rating of each). Android back, Escape and the back button close it without closing the competition screen underneath.
- **API:** `GET /api/competition?player=<key>&today=YYYY-MM-DD` returns the card (`lib/player-card.js`, 5-minute cache, no extra function). Key = club|surname|initial (`playerKey` in `lib/player-season.js`), which merges one player across sources.
- **Coverage:** every list says "From X of Y finished matches with saved details". Goals and assists exist for older matches from Highlightly/OpenLigaDB/CSV; ratings and minutes exist only for matches collected from API-Football since 4 November. Old matches cannot get ratings on the free plan.
- Own goals are not counted. The old per-player penalty count was removed from the stats rows (it was never shown).
- Tests: `tests/player-season.test.mjs` (15 checks), `tests/competition.test.mjs`.

## Security: guest limit, admin lock-outs, fingerprint (app 1.6.8, admin 1.8.1)
- **Guests:** `lib/guard.js` `checkAi`. `/api/gemini` and `/api/groq` accept a signed-in person (Supabase token in `Authorization`) or a guest. A guest gets `GUEST_FREE_MESSAGES = 3` messages per phone/network per day (resets 00:00 UTC = 01:00 Lagos); the 4th gets `403 code: login_required` and the app opens the sign-in screen. One chat message can make several calls, so the app sends `x-msg-id` and calls with the same id count once (max 8 calls per id). Signed-in accounts: 150 calls/hour ceiling. IPs are stored only as a keyed hash.
- **Switch:** the guard only blocks when the Vercel variable `AI_GUARD=enforce`. Without it, it counts but lets everything through ("watch mode"). Turn it on after the new APK is installed, because apps older than 1.6.8 do not send the login token and would be treated as guests.
- **Admin key time-outs** (`checkAdminKey`, used by `/api/admin`, `/api/cron-sync` and `/api/search`), per phone/network, in a row since the last good login: 5th wrong key locks 30 s; 6th and 7th free; 8th locks 1 min; 9th-13th lock 5 min each; 14th locks 1 h; 15th and later lock 2 h. While locked even the right key is refused. A wrong-key streak older than 24 h starts again. If 50 wrong keys arrive in an hour from anywhere, admin login pauses 10 min for everyone.
- **Alert:** every lock sends a push to the account in `ADMIN_USER_ID` (set in Vercel). It reaches you only when that account has the app installed and logged in with notifications on (device tokens are saved by the app).
- **Closed or throttled addresses:** `/api/search` now needs the admin key (the app never used it). `/api/football/*` allows only the 6 endpoints the app uses and 90 requests/hour per phone/network. `/api/cron-sync?mode=due` runs at most once every 5 minutes for the whole site (calls with `CRON_SECRET` skip this).
- **State table:** `security_state(key, data)` in Supabase, RLS on, no policies (server only). If it cannot be reached the guard uses memory inside the running instance and never takes the chat down.
- **Admin page:** "Keep me signed in" (plain key in the browser) is removed and any old copy is deleted. The key is forgotten 10 s after you leave the page. Fingerprint unlock: after signing in press "Fingerprint" once; the key is then encrypted with a secret that only your fingerprint/screen lock can release (WebAuthn PRF). If the phone or browser does not support PRF, the button does not appear and the key must be typed.
- Tests: `tests/guard.test.mjs` (11 checks).

### Update: old apps and the fingerprint button (admin 1.8.2)
- When `AI_GUARD=enforce`, a request with neither a login token nor `x-msg-id` (apps before 1.6.8) is refused with `code: update_required` and the text "This version of Creator Booth is out of date. Please download the latest app...". That is how old apps are discontinued. Do not switch it on before the new APK is installed on your own phone.
- The admin page is a website page (Chrome / installed from Chrome), not part of the APK, so its fingerprint unlock works in Chrome only. The Fingerprint button in the header is now always visible; if the browser cannot do it, pressing it says why. "Fingerprint: on" appears when it is enabled; press it again to turn it off.

### Fingerprint inside the Admin app (admin 1.8.3)
The Creator Booth Admin Android app (repo `creator-booth-admin-app`, v1.1.0) now carries a native plugin, `CbBiometric`. When the admin page runs inside that app it uses it (key kept in the phone's secure store, released only by a fingerprint); in Chrome it still uses the WebAuthn way. Same button, same behaviour.

### Fix: app did not respond (1.6.9)
Since v1.6.5 a paragraph of the chat instructions ("ANALYSE WHAT IS HAPPENING NOW...") sat outside its quotes, which is a syntax error: the whole app script failed to load, so no button worked and the app looked signed out. The paragraph is back inside the instructions. Check scripts with `.mjs` (module) syntax checking from now on; a plain `.js` check had missed it. Browser-tested with a stubbed sign-in service: page loads without errors, a message sends, calls carry `x-msg-id`, and a `login_required` answer opens the sign-in screen.

## Club crests, stats warning, fetch per league (app 1.6.10, admin 1.8.4)
- **Crests:** `/api/competition` now returns `crests` (club name -> API-Football team id, from `bank_team_ids`). The app shows the crest from API-Sports' free image host (`media.api-sports.io/football/teams/<id>.png`) next to club names in the table, fixtures and club stats. A crest that fails to load disappears and the name stays. Clubs without an id get no crest yet.
- **Stats warning:** when fewer than 90% of the played matches have saved details, the Players lists show an "Incomplete" note with the real numbers ("only 16 of 110 played matches"). Goals and assists are lower than the true totals until the fill-in catches up.
- **Fetch per league:** the progress page (`/highlightly.html`, Tools tab) has a "Fetch <league> now" button next to every league with waiting matches (up to 20 per press, newest first). `highlightly-sync` accepts `league`. It spends the same Highlightly allowance as the automatic fetch (100 requests a day, 2 per match): it lets you spend the day's allowance on the league you choose instead of waiting for the 20-minute rhythm; it cannot go faster than the allowance.

### football-data.org test (admin 1.8.5)
`FOOTBALL_DATA_API_KEY` was already set in Vercel (July) but no code used it. Tools → Data sources and imports has a new box **Test: football-data.org**: pick a league and it asks for the season's top scorers (2 requests, nothing saved, key never shown). It tells us whether the free plan returns goals and assists for the whole season. Only if it does will it replace the "from N matches" scorer lists.

## Season top scorers from football-data.org (app 1.6.11, admin 1.8.6)
- **Why:** our own scorer count only covered matches with saved details (16 of 110 in La Liga), so goals were far too low (Raphinha 3 instead of 15). football-data.org's free plan returns the whole season in one request per league (tested: goals, penalties, games; assists only for some players).
- **How:** `lib/fd-scorers.js`. `fdFetchLeague` asks `/competitions/<PL|PD|SA|FL1|BL1|CL>/scorers?limit=100`, saves the raw list in `striker_results` (tool `fd_scorers`) only when it changed. The automatic sync (`cron-sync?mode=due`, at most once per 5 min) refreshes the stalest league that is older than 6 hours, one request per run. Admin action `fd-sync` (Tools → "Fetch season top scorers now") fetches all leagues or one now (about 6 s apart: the plan allows 10 requests a minute).
- **App:** the Top scorers list uses these totals ("Season totals from football-data.org ... Updated <date>"), with games and penalties under each name, and our club names (same matching as the other imports; scorers whose club cannot be placed are left out). A player is tappable only when we also have him in our own matches under the same name (the source says "Raphinha", ours says "Raphael Dias Belloli", so some cards do not link). **Assists and Rating** still come from our own saved matches and keep the "Incomplete" note.
- **Copy button:** the Raw answer box on the test page has a Copy button, and a tap inside the box selects only the box.
- Tests: `tests/fd-scorers.test.mjs` (3), `tests/probes.test.mjs` (6).

### Test page feedback (admin 1.8.7)
Every button on `/striker-test.html` now shows a busy bar at the bottom ("Fetching scorers 12s. Please wait, do not press again."), disables all buttons until the answer arrives (so one press cannot become many), animates when pressed, and after a test scrolls to the Raw answer box and flashes it.

### Quiet fingerprint sign-in and the logo loader (admin 1.8.8)
- After the fingerprint (or "Use my saved password") the key goes straight to the check as a value; it is never written into the visible Admin key box, so nothing appears on screen.
- While the key is checked and the data loads, the admin shows the same rolling Creator Booth logo as the main app (`#splash`), instead of the "Checking…" text. It fades out when the page is ready.

### Loader adjustment (admin 1.8.9)
- The rolling logo now sits on top of the login screen with no black background; the login form is only dimmed and slightly blurred.
- The plain solid background shows only in the short moment after the key is confirmed and before the page finishes loading.
- The logo is smaller (58px) and sits in a round 104px badge, so its full shape shows with room to spare and nothing is clipped.

### Invisible loader badge (admin 1.9.0)
- The round badge behind the rolling logo is gone (no fill, border or shadow). Only the logo shows over the dimmed login, and over the solid background right after sign-in.
- A sparkler/lightning/glow effect was previewed and shelved. Seasonal effects (winter, Christmas) are planned for the main page only, not the admin.

### Scorer club fix, no banner, season total on cards (site 1.7.2)
- **Wrong club fixed:** the top-scorer import used the first loosely matching club, so "FC Barcelona" landed on "RCD Espanyol de Barcelona" and those players had no card link. `placeScorers` now prefers an exact (or alias) name and only then the closest loose match. All six saved lists were checked; PAE AEK and PSV were added as aliases (AEK Athens, PSV Eindhoven).
- **"Incomplete" banner removed.** The small footnote under the Assists and Rating lists still says how many matches they cover.
- **Season total on the card:** tapping a top scorer shows e.g. "13 La Liga goals in 15 games this season (football-data.org, every match)" above the card's own figures, which only cover matches with saved details and can be lower.
- **No double counting:** match details have one row per match (match id is the primary key) and a new fetch replaces it. The player aggregation now also ignores a repeated row, covered by a test.

### Quick update switched back on (site 1.7.3)
`OTA_ENABLED` is `true` again, so "Update now" downloads only the changed web files (`bundle.zip`) instead of the whole APK. The earlier failure ("Failed to download") was never traced, so if it fails again the sheet falls back to "Download update" and Settings -> App updates shows the error and a connection test. The first test needs this build installed once (older installs have the quick update switched off inside them); the update after it is the real test.

### Player card redesign, table note, missing details fix (site 1.7.4)
- **Player card:** hero with the player's photo (API-Football image host, same as the club crests; initials if it cannot load), club crest, position and shirt number, in the league's colours. A rating ring coloured by tier with a strip of the last rated matches, coloured stat tiles (goals, assists, yellow, red), a card per competition with its logo, and a match list with W/D/L chips, goal/assist/card marks and rating pills. The card now carries `pid` and `num` taken from the saved line-ups.
- **Table:** La Liga uses the official head-to-head rule before goal difference, so Real Madrid (beat Barcelona 2-1) sit above Barcelona on equal points. This is deliberate; the table now says so under it when a club with the worse goal difference is placed higher (`tiebreak` is sent with the competition).
- **Missing line-ups:** a match was queued for details only by the due-match check. On 7 Nov the API key was suspended and then missing, and the later 3-day sync filled 26 results without queueing them, so no details were fetched. `queueMissingStubs` (runs with the 20-minute check) now looks at finished matches of the last 3 days that have no details row, asks the API for each missing day (1 request per day, 2 per run, within the free date window yesterday to tomorrow) and queues them. Details are fetched 5 per run instead of 3 while a backlog exists. Logged as `queue-details` in Log.

### Age and nationality on the player card (site 1.7.5)
- The squad we already store (`bank_players`: Transfermarkt profiles matched to API-Football squads) holds nationality, birth date, age and shirt number. The card now looks the player up in his club's stored squad (exact name, then "R. Dias" style names; only a single clear match is used, nothing is guessed) and shows Age, Nationality (with flag) and Born. Players missing from the squad data, or without those fields, simply show no facts row.
- Coverage today (rows with nationality and birth date): Premier League 679 of 726, Serie A 470 of 663, La Liga 431 of 643, Bundesliga 396 of 576, Ligue 1 361 of 542, MLS 93 of 913 (MLS ages exist for all, but not birth dates or nationality).
- The admin "Test football-data.org" box now also checks `/competitions/{code}/teams` and reports whether the free plan returns squads (birth date, nationality, position, shirt number) so those gaps can be filled from football-data.org for the top leagues.

### Fill player birth dates and nationality from football-data.org (site 1.7.6)
- The admin test showed the free plan returns every club's squad with birth date and nationality (La Liga: 20 clubs, 522 players, all with both; position for 510; no shirt numbers).
- New admin tool (Tools -> "Fill missing birth dates and nationality"): `fd-squads` reads `/competitions/{code}/teams` (1 request per league, 6.2 s apart; the five domestic leagues) and fills only EMPTY dob, nationality, position (and age) on players we already have in `bank_players`. Existing values are never overwritten and unmatched players are counted, not added. Clubs are matched exact-name first (so FC Barcelona never lands on Espanyol); players by one clear name match inside the club (`lib/player-match.js`, shared with the player card). Each run is logged as `fd-squads`.
- The player card (age, nationality, born) picks the new data up automatically.

### Overwrite mode for player details (site 1.7.7)
The admin box "Update birth dates and nationality (football-data.org)" has three modes: **Overwrite** (football-data.org wins when it disagrees; default), **Preview** (changes nothing, lists conflicts), **Fill gaps only**. Overwrite changes birth date (age recomputed) and nationality only; position is still only filled when empty, because the two sources name positions differently. Spelling variants of the same country (Ivory Coast / Côte d'Ivoire, Korea Republic / South Korea, Türkiye / Turkey, Czechia, Bosnia, DR Congo, Cabo Verde, USA) are not counted as conflicts. Before any overwrite the old values are saved in `striker_results` (tool `fd_squads_backup`, per league), so a run can be undone. The answer lists the number of conflicts and the first 30 per league.

### Player-details preview findings (site 1.7.8)
The first preview over the five leagues matched ~2,400 players, would fill 485 empty entries and found 103 conflicts. Nationality conflicts are mostly a difference of definition: football-data.org gives citizenship/birth country, ours is largely the national team the player represents (e.g. Lookman Nigeria vs England, Le Normand Spain vs France, Cairney Scotland vs England). Birth-date conflicts are a mix of day/month slips and a few whole-year differences where either source can be the wrong one. So "Fill gaps only" is now the default mode and "Overwrite" is for deliberate use. "Korea, South" is treated as "South Korea".

### Full conflict list (site 1.7.9)
The player-details preview now lists up to 80 conflicts per league (was 30) so every conflict can be reviewed. Tip: run the preview one league at a time so the result is small enough to copy whole.

### Preview saved to Supabase (site 1.7.10)
Every "Preview conflicts only" run now saves its full, uncapped conflict list (and the unmatched sample) to `striker_results`, tool `fd_squads_preview`, one row per league, so it can be reviewed without copying the result from the screen.

### Player data clean-up (2026-11-09, data only, no code change)
- Conflict review of the 102 football-data.org vs our-data differences, checked against FotMob profile screenshots. Changed: Remi Matthews, Joel Latibeaudiere, Mahdi Nicoll-Jazuli, George Hemmings, Modou Kéba Cissé, Jules Ahoka, Jocelin Ta Bi, Rafa Rodríguez (dob); Konan N'Dri, Daniel Jebbison (nationality). The Troyes #34 row was renamed from "Issa Traoré" to "Ibrahim Traoré" (dob 2006-03-12, France). Everything else kept as ours (Faye, Lefort, Sagnan, Pablo García confirmed correct).
- Duplicate club names merged in `bank_players` (AFC Bournemouth, Ipswich Town, Leeds United, Newcastle United, Brighton & Hove Albion, Leipzig) with aliases added. Backups are in `striker_results` (`player_merge_backup`, `fd_squads_backup`).
- "Fill gaps only" run: 466 players saved. Complete birth date + nationality: EPL 93%, Serie A 89%, Bundesliga 88%, Ligue 1 87%, La Liga 86%, SPL 59%, MLS 10%.

### Unmatched squad players saved (site 1.7.11)
Every fill/preview run of the football-data.org player tool now also saves the players it could not match to ours (club, name, birth date, nationality, position) to `striker_results`, tool `fd_squads_unmatched`, one row per league, so they can be matched by hand.

## MLS and Saudi birth-date fill (2026-11-09, data only)
- MLS: 602 players got a birth date from the Transfermarkt export (no dob before: 820, now: 218). Nationality was filled only where blank.
- SPL: 8 players matched (no dob now: 223). Most Saudi squad names are not in the dataset or are spelled differently, so they stay blank.
- Transfermarkt nationality is citizenship, not always the national team we show.
- Before-values saved in `striker_results` (tool `fd_squads_backup`, source `transfermarkt_mls` / `transfermarkt_spl`).

### Star-player fill from FotMob screenshots (2026-11-09, data only)
- Inter Miami: 6 players filled (Caicedo, Sumalla, Berterame, Delinois, Galarza, Riquelme). Rey, Urkidi and Zeltzer-Zubida (reserve team) stay blank.
- Saudi: 10 foreign players filled (Sangaré, Moura, Lázaro, Mboge, Pedro Henrique, Lopy, Samú Costa, Spertsyan, Trincão, Meïté). Mboge's Transfermarkt date was wrong and was corrected from FotMob.
- Benzema is not in our Saudi squad data. Left as is.
- Coverage (players with a birth date): Bundesliga 90%, EPL 93%, La Liga 88%, Ligue 1 89%, Serie A 90%, MLS 77%, SPL 62%.

## Match details catch-up (admin 1.9.1)
- Why details were slow: the 20-minute job (`.github/workflows/due-sync.yml`, GitHub schedule) really ran only every 4 to 9 hours (GitHub delays scheduled runs; see `sync-details` entries in `bank_log`). Each run did 5 API-Football details and 2 Highlightly matches, so about 20 and 8 a day. On 7 Nov the API-Football key also failed twice (account suspended, then missing key), so that day's results came a day late.
- Now each run does up to 8 API-Football details (the 15-request reserve for results is unchanged) and up to 6 Highlightly matches (20 s budget).
- Highlightly daily cap raised from 45 to 48 matches = 96 of its 100 requests; the last 4 stay free for loading lists and the test boxes.
- API-Football still only serves today +/- 1 day on the free plan; matches older than that stay with Highlightly.

## 1.7.12 — line-up screen redone (FotMob style), club crests on the match screen
- Line-up: no green pitch any more (dark neutral pitch). Each player is a round photo from API-Football (`media.api-sports.io/football/players/<id>.png`); with no id, or if the photo fails to load, a blank portrait stays.
- A rating shows only for players who played (rating above 0 and minutes not 0). Unused substitutes show none.
- Substitutions: red arrow + minute = subbed off, green arrow + minute = subbed on (minutes from the match events, e.g. 90+1). A legend under the line-up explains the icons.
- Bench is one grid like FotMob: players who came on first, then the unused ones, each with shirt number and position.
- Club crests: `lib/crests.js` finds a club's API-Football id by exact name, then `bank_aliases`, then its distinctive words ("Leipzig" finds "RB Leipzig"). Used by the competition screen and the match screen (head and line-up bars); a letter badge stays when no id is known.
- Clubs with no crest yet are mostly European-cup clubs from outside our five leagues (about 80). Their ids arrive when their fixtures are fetched from API-Football.
- Tests: `tests/crests.test.mjs`, `tests/lineup-ui.test.mjs`.

## 1.7.13 — update failures now explain themselves
- Settings > App updates now shows a **Detail** line after a failed update: every field the phone's updater returned (name, code, message, status, data) plus the `downloadFailed` event if one fired.
- The connection test now also downloads the real `bundle.zip` with the phone's own HTTP and reports status, size and time. If that works but the update still fails, the updater itself is the problem; if it fails, the phone's network is.
- Server side was checked on 2026-11-10: the release has `bundle.zip` (valid zip, `index.html` at the top) and `version.json`; the download works.
- To see the new lines: install the APK of this version once, then press the update button and open Settings > App updates.

## Test: upcoming Champions League matches from StrikerAPI

`striker-test.html` has a new button "Test: does it give upcoming matches? (2 credits)" (admin action `striker-bulk`, step `upcoming`, `lib/striker.js`). It asks StrikerAPI's list for status `scheduled`, shows how many matches come back, the dates and a sample, and saves nothing (so it cannot replace the saved season list). If matches come back, a later step can put them into the app as upcoming fixtures. Test: `tests/striker-upcoming.test.mjs`.

## Admin 1.9.4 (server) — export players with missing data

- **Players tab → Export names → "Export players with missing data (CSV)".** One row per player (latest season of each league) that lacks anything. Columns: `name, club, league, season, position, shirt, birth_date, age, nationality, has_transfer_history, has_market_value, missing`. The last column lists what is missing: nationality, exact birth date (only an age stored), birth date and age, shirt number, position, and the Transfermarkt data (no profile = no transfer history and no market value; or a profile without transfers or without a value).
- A player is matched to a Transfermarkt profile the same way the "may have left" flags do it (`profileFinder` in `lib/bank-profiles.js`: same name and birth date; with no birth date only a unique name counts), so players with no birth date can be listed as "no profile" even when one exists under a different spelling.
- New admin action `exportMissing`, new `lib/missing-report.js`, new store method `profileIndex` (reads only id, name key, birth date, value and transfer list of the profiles, not the season stats). No API requests, no SQL, no env vars. Tests: `tests/missing-report.test.mjs`.

## Admin 1.9.3 (server) — export players & coaches

- **Players tab → "Export names" → "Export players & coaches (CSV)".** One file with every stored player and head coach: `name, role, club, league, season`. Role is `Player` or `Coach`. Sorted by league, club, then the coach first, then players A–Z. UTF-8 with a BOM so accented names open correctly in Excel and Google Sheets.
- New admin action `exportPeople` (in `api/admin.js`, no new function file). Reads the stored squads and coaches only; no API requests, no SQL, no env vars.
- Not changed: how squads are stored. The file shows what is in the data bank, so a club with no stored squad has no rows.

## Admin 1.9.2 (server) — coverage watch: API-Football can no longer skip matches unnoticed

- **Why matches were skipped.** The free API-Football plan answers a date only from yesterday to tomorrow. A match whose result or details were not caught inside that window can never be fetched from API-Football again, and nothing warned about it.
- **What changed.** `lib/coverage-watch.js` reads what is stored (no API requests) and lists every finished match of the last 7 days without usable details (from any source: API-Football, manual file, Highlightly, StrikerAPI) and every due match without a result (last 14 days), with the hours left before its day leaves the window: *closing* (24 h or less), *open*, or *past the window* (needs another source).
- **Where it shows.** A "Coverage watch" banner on the admin Overview (red = something is past the window, amber = something is closing, green = all covered). The 20-minute job (`/api/cron-sync?mode=due`) runs the same check and writes a `coverage-watch` line to the Log tab when something is closing or newly past the window (at most every 6 hours, at once when it gets worse).
- **Oldest day first.** When requests are limited, the due-match check and the details queue now ask the OLDEST day first, because it is the closest to leaving the window (before, the newest day went first).
- **Limits (honest).** It warns and prioritises; it cannot fetch a day API-Football will not answer. Past-the-window matches are filled from Highlightly, StrikerAPI or a match file. Needs the 20-minute trigger to keep running (see the cron-job.org note above).
- Tests: `tests/coverage-watch.test.mjs`. No SQL, no new env vars. New store method `detailStatus` reads only two small JSON fields per row.

## Release rule — version numbers and README are now automatic

- **Version numbers.** The last number only goes 0-9; after 9 it carries (`1.7.9` -> `1.8.0`, `1.9.9` -> `2.0.0`). `node tools/bump-version.mjs app "what changed"` raises `APP_VERSION` in `index.html`, updates `../creator-booth-app` (`package.json` and the `www/index.html` copy) and adds the README heading in both repos; `... admin "what changed"` does the same for `ADMIN_VERSION` in `admin.html`. The current `1.7.30` is above 9, so the next app bump gives `1.8.0`.
- **Pre-commit hook (`tools/hooks/pre-commit`).** If `index.html` or `admin.html` is committed without a new version, the hook bumps it. Any commit that changes code without changing `README.md` is refused, so the README cannot be forgotten.
- **Once per fresh clone:** `sh tools/install-hooks.sh` (sets `core.hooksPath`). Git does not copy hooks by itself, so a new session must run it before the first commit.
- Limits: the hook cannot commit the app repo for you; it only updates its files. Tests: `tests/version.test.mjs`.

## 1.7.30 — fix: edit-message box froze after a long-press (Send, Cancel and copy/cut did nothing)

- **Symptom.** After editing a message, the text box accepted typing but Send, Cancel and the phone's copy/cut pop-up did nothing.
- **Cause.** Opening the long-press menu sets a flag (`lpFired`) that makes the next touch-end cancel the tap that would follow a long-press. The flag was only cleared by the next touch on a message bubble, and touches inside the edit box returned early before clearing it, so every tap in the edit box (buttons, selection handles) was cancelled.
- **Fix.** Every new touch clears the flag first; touch-end never cancels taps inside the edit box, buttons, links or inputs, and always clears the flag; opening the edit box clears it too. Test: `tests/longpress-edit.test.mjs`. Not verified on a real phone: the cause was found by reading the code and matches the symptoms; please test editing a message.
- Version 1.7.30 (`APP_VERSION`, `package.json`); `www/index.html` is an exact copy. The Android app needs a new build to get it; the web version updates with the deployment.

## 1.7.29 (server) — bulk match files in Admin > Match details
- Admin > Match details has a new **Choose a ZIP or JSON files** button: pick one ZIP of match-JSON files (read in the browser with JSZip 3.10.1 from cdnjs, loaded only when a ZIP is chosen) or several JSON files, every match is checked first (ready / kept as is / problems), then **Save all checked files** saves them in groups of 30 through the same `importDetails` action (so the same rules: API-Football details are kept unless "replace API details" is ticked).
- `tools/convert_to_match_json.py` turns match page-data files, downloaded once in a while by hand in Colab, into our own match JSON (events with minutes, assists, cards, substitutions, statistics, line-ups with formation, coach, shirt numbers, `grid`, ratings, minutes, referee, stadium). Own goals are filed under the side the goal counts for. A match page that is not the match asked for (same two teams, another fixture) is skipped by the Colab script and the converter. Nothing from that source is kept except our own match JSON; it is a manual, occasional fill, not a data source.
- Aliases added for the club names these files use (AGF, FC København, Jagiellonia Białystok, NK Celje, Sparta Prague).
- Found on the way: the bank has duplicate rows for a few matches (UCL Leipzig / RB Leipzig v Man City; UECL Midtjylland v Sint-Truidense / St. Truiden; UEL Rennes v Olympiacos twice and Celta / Celta Vigo v Union SG). That is why we hold 73/74/55 matches where the source has 72/72/54. To merge later.

## 1.7.29 (server) — retry missing line-ups (Highlightly)
- 9 matches saved from Highlightly in La Liga, Ligue 1 and Serie A have events but no line-ups: Highlightly's own answer had empty line-ups when they were fetched (formation "Unknown"). Nothing else in our stack has line-ups for those August dates (API-Football's free plan only reaches a few days around today; StrikerAPI is Champions League only).
- New Highlightly page button **Retry missing line-ups** (`highlightly-sync` step `lineups`, `hlRefetchLineups`): asks only `/lineups/{id}` again (1 request each, up to 12 a press, inside the daily cap) and saves when both teams have 9+ starters; otherwise nothing changes and the match is counted as still empty.
- The 3 goals-differ matches (Villa–Arsenal, Rennes–Le Mans, Levante–Athletic) are applied by the existing "Fetch 15 matches now" button (it re-converts from saved data first, no requests); they have no line-up data at Highlightly at all.
- **Timeout fix (60 s):** the first versions of the re-apply and line-up retry read every saved match one by one (hundreds of queries) and timed out on Vercel. They now do one query per league for matches and details, and read a raw Highlightly answer only for a match that needs it (`store.strikerRowFor`).
- Highlightly page: the "Retry missing line-ups" result was wiped by the page reload that follows it (looked like "it just loads"). The result text is now shown after the reload and stays.
- Test: `tests/highlightly.test.mjs`.

## 1.7.29 (server) — `get_events` answers are converted
- The `get_events` answer is the whole play-by-play in ONE answer (e.g. 83 events, `next_offset` null): goals carry `is_goal`, cards, substitutions, VAR decisions, shots. `importStriker` now prefers it (`store.strikerEvents()`) over `key_events`, keeping goals, cards and substitutions only.
- Still never guessed: events are saved only when the goals add up to the final score; a game with an own goal is left without events (the answer does not say which side an own goal is filed under).
- StrikerAPI credits: real balance 120 of 500 (refills to 500 on 3 December); the earlier "about 470" came from an old header. 3 games were fetched (30 credits); with the 60-credit reserve 6 more can be fetched now, 29 more after the refill.
- Test: `tests/striker-import.test.mjs`.

## 1.7.29 (server) — full goal lists for the Champions League games StrikerAPI left short
- New StrikerAPI test-page button "Fetch full goal lists" (`striker-bulk` step `events`): asks `get_events` (10 credits) only for saved games whose `key_events` goals do not add up to the score, 3 per press, never below the 60-credit reserve, each game once. Answers are saved raw in `striker_results` (tool `get_events`).
- The converter for the `get_events` answer is written after the first saved answer is inspected (its shape is not documented here), so nothing is guessed.
- Test: `tests/striker.test.mjs`.

## 1.7.29 (server) — Champions League events from the StrikerAPI answers we already saved
- Correction to an old note: StrikerAPI's `get_game` answer DOES carry `key_events` (goals with minute and assist, penalty/own-goal flags, cards, substitutions). `lib/striker-import.js` `eventsFromKey()` now converts them, no extra credits.
- But `key_events` is only a subset: in our 63 saved games the goals add up to the final score in 25 only. A game's events are saved only when the goals add up (nothing guessed); the other 38 keep line-ups and stats but no event list. Filling them needs `get_events` (10 credits a game).
- To apply: StrikerAPI test page, "import" button again (it re-saves StrikerAPI-sourced details only, never other sources).
- Test: `tests/striker-import.test.mjs`.

## 1.7.29 (server fixes) — coach-watch error, goals-differ matches
- **Log error fixed** ("null value in column club of bank_coach_watch"): the coach watch saved "last checked" as a partial upsert, which Postgres rejects before it reaches the conflict. Partial updates are now PATCHed. Before the fix the watch could not record that it had checked Manchester United, so it spent 1 request every 10 minutes (about 50 wasted today).
- **Goals differ (Highlightly):** it lists a VAR-cancelled goal twice (a "VAR … Cancelled" row plus a nameless Goal). The nameless goal is now ignored when the same team has a cancelled row. Fixes Aston Villa 0-1 Arsenal and Rennes 3-2 Le Mans.
- Levante 3-1 Athletic: Highlightly lacks the 4th goal. Added by hand from a named report in `lib/data/goal-patches.js` (Karl Etta Eyong, stoppage time, minute marked approximate); only used when the source is short by exactly that goal.
- `hlReapply` re-converts saved raw answers with no requests. The Highlightly page's fetch buttons now send `reapply: true`.
- Tests added to `tests/highlightly.test.mjs`.

## 1.7.29 — player trophies, fetched only for players people open
- Opening a player card now shows a **Trophies** block: his club trophies grouped by club (like Messi's page in FotMob), with the count and the seasons of each.
- How it is worked out: his transfer history (`transfers?player=ID`, 1 request, only when somebody opens him; kept 60 days in `bank_player_career`) gives the clubs and dates; every club trophy we store (European + 7 domestic leagues) is credited for the seasons he was at that club at the end of the season (left in January = not credited; loans count for the loan club).
- Free-plan safety: at most `PLAYER_CAREER_DAILY_CAP` (default 25) player fetches a day, never below the 15-request reserve; over that the card says "queued". These requests also count in the coach daily cap.
- Limits (stated on the card): counted by seasons at the club, not games played; no national-team trophies and no personal awards yet; clubs outside our stored trophies show nothing.
- Files: `lib/player-trophies.js`, `lib/player-career.js`, `playerTransfersGetter` in `lib/apisports.js`, `GET /api/competition?trophiesof=<api id>`, table `bank_player_career`, test `tests/player-trophies.test.mjs`.

## 1.7.28 — coach chain (follow a vacancy down the line)

When a club loses its coach it goes on a WATCH list (table `bank_coach_watch`: Manchester United is on it now, since Carrick left on 12 Nov 2026). The cron checks each vacancy at most twice a day (1 API-Football request, `coachs?team=`). When a new coach shows up we:
1. record him (`bank_coach_spells`: start date and the club he came from, from his career in the same API answer);
2. if he came straight from another club or a national team (his last job ended no more than 90 days before the new one, or is still listed), that job is now vacant, so it goes on the watch list and the chain continues (Man United -> Chelsea -> Barcelona -> ...);
3. if he was a free agent (no job for more than 90 days, or no earlier job), the chain ends and the log says so.
Every move is written to the Log tab as `coach-watch`. The team screen shows "Joined <date> from <club>" under the current coach.
Also: every club's coach is re-checked every 14 days (at most 8 requests a day, none on busy match days) so a sacking nobody told us about is noticed; the same daily coach cap (`COACH_DAILY_CAP`, default 72) covers photos, watch and re-checks, and the 15-request reserve is kept. Rumours are not stored: only facts.

## 1.7.27 — domestic league titles on the Trophies tab

Added top-flight champions for England (1888-89 on), Spain (1928-29 on), Italy (1898 on), Germany (1902-03 on, the German championship, Bundesliga from 1963-64), France (1932-33 on), Saudi Arabia (1976-77 on), plus the MLS Cup (1996 on) and the MLS Supporters' Shield. 655 rows in `lib/data/domestic-trophies.js` with the source of each list.
Rules: wartime and abandoned seasons are left out; revoked titles are not counted (Italy 1926-27 and 2004-05; France 1992-93); the Spezia 1944 decoration is not counted; Italy 1921-22 lists both Novese (FIGC) and Pro Vercelli (CCI); Germany 1940-41 lists Rapid Wien, who were the German champions that year.
To load it: StrikerAPI test page > "Load league titles (no credits)" (admin action `trophies-seed`, safe to press again). No API-Football or StrikerAPI requests are used.
Totals checked against the known counts, for example Liverpool and Manchester United 20 each, Real Madrid 36 in LaLiga, Juventus 36, Bayern 35, PSG 14.

## 1.7.26 — Trophies tab (European club trophies)

New table `bank_club_trophies` (competition, season, club, runner-up, source) with every final of: European Cup / Champions League (1955-56 to 2025-26, 71), UEFA Cup / Europa League (1971-72 to 2025-26, 55), Conference League (2021-22 to 2025-26, 5) and the UEFA Super Cup (1972 to 2026, 52; not held 1974, 1981, 1985). Friendlies are not stored; the Inter-Cities Fairs Cup and the Cup Winners' Cup are not included.
Sources: Wikipedia lists (UEFA Cup/Europa League), a Champions League winners list up to 2022-23, RSSSF (Conference League, Super Cup), and news reports for the 2023-24 to 2025-26 Champions League finals (Real Madrid, PSG, PSG). Totals were checked against the known all-time counts (for example Real Madrid 15 Champions League titles, Sevilla 7 Europa League titles).
Team screen > Trophies: for each competition the number of wins and the seasons, newest first. A club name is matched through a small alias list (AC Milan/Milan, Inter Milan/Internazionale Milano, Olympiacos/Olympiakos, and so on). Domestic leagues and cups, and the player trophies, are the next step.

## 1.7.25 — coach history (nobody is erased when a coach leaves)

Before: `bank_coaches` kept one row per club and season, so a new coach overwrote the old name and nothing said when or why he left.
Now: a new table `bank_coach_spells` (club, coach, role, started_on, ended_on, end_reason, source). It is filled by:
- the sync: when the source shows a different coach for a club, the old coach's spell is closed (date = the day we noticed, reason says "exact date and reason not recorded yet") and the new coach's spell opens;
- the admin action `coach-spell` (club, name, league, started_on, ended_on, end_reason) which sets the real dates and reason and wins over the automatic note.
Already recorded by hand from news reports: Rúben Amorim (Manchester United, left 5 Jan 2026) and Michael Carrick (left 12 Nov 2026, the club cited a disappointing start to the season).
Team screen > Overview > Coach: shows the coach in charge, "Left <date> · <reason>" when the stored coach has left and no successor is listed yet, and a "Previous coaches" list.

## 1.7.24 — team screen: dates, last starting XI, boot icon

- Team > Matches: every row now shows the date (for example "Sat 21 Nov") with the competition, not only the time.
- Team > Overview: "Best XI by rating" became "Last starting XI". It uses the line-up and formation of the club's last match whose line-up we hold (formation worked out from the pitch grid when the source gives none). Each player shows the SEASON average rating, goals and assists, not that match's rating. If no line-up is stored yet it falls back to the best-rated players in a 4-3-3.
- Assists are now shown with a boot icon (like FotMob) instead of the letter A, on the pitch and in the legend.

## 1.7.23 — upcoming Champions League matches from StrikerAPI

On the StrikerAPI test page there is a new button "Save the upcoming matches (2 credits)". It asks StrikerAPI for the scheduled 2026 Champions League matches and adds the ones we do not hold as `scheduled` matches. Rules: only club names we already know (by name or alias) are used, an unknown name is listed and skipped, a match we already hold (same two clubs within 3 days) is left alone, and finished matches are never changed. Safe to press again.

## 1.7.22 — transfer sync paused

The transfer sync (the part of the 5-minute cron that asks API-Football for player transfers) is now OFF by default. Each run logs "transfers paused". To turn it back on, set the Vercel env var SYNC_TRANSFERS to `on` (you set the value yourself) and redeploy. Squads, coach photos and match syncs are not affected.

## 1.7.21 — stop the squad refresh, coach photos in two days

- **Squad refresh stopped:** the 5-minute scheduler made the old weekly squad refresh run all day (3 clubs per run, 39 requests in one morning), and it only compared the answer with the stored squad and kept the old one. `REFRESH_DAYS` is now 60. Clubs that were never fetched are still done; the saved squads (with player photo ids) stay.
- **Coach photos, split over two days (`lib/sync-coaches.js`):** 1 `coachs?team=` request per club that has no coach id yet (about 144 clubs). At most 72 requests a day (`COACH_DAILY_CAP`, half the clubs), 3 per run, never below 15 requests left, and nothing on match days (15 or more matches today and tomorrow). The result is stored in `bank_coaches.api_id` (0 means the API has no coach, so it is not asked again). Logged as `sync-coaches` in the Log tab; the due-check answer has a `coaches` line.
- Test: `tests/sync-coaches.test.mjs`.

## 1.7.20 — team screen polish

- **Squad photos for the whole squad:** the squad list now takes each player's photo id from the API-Football squad we already saved for the club (id + shirt + name), so no new API requests. Players it cannot match show initials.
- **No more duplicate players:** a player stored twice (abbreviated API name without a birth date, plus the full Transfermarkt name) is shown once, the complete one.
- **Coach photo:** the coach row and the Overview coach card show a photo when `bank_coaches.api_id` is known (new column). `compactCoach` now keeps the coach id, so each club's next squad refresh (1 coach request) stores it. Clubs without it show initials.
- **Initials circles** in the squad list were drawn too large when a photo failed to load; fixed.
- **Matches tab order:** results first (oldest to newest), upcoming below, and the tab opens at the next match; scroll up for results.
- **Champions League upcoming:** we hold no scheduled UCL fixtures (only the 73 finished ones; Europa and Conference League have theirs). API-Football's free plan refuses UCL 2026. A football-data.org fixture import for UCL is the proposed next step.

## 1.7.19 — team screen fix

The team screen failed with "Cannot read properties of undefined (reading 'toUpperCase')": a player known only from goal events (no line-up position) broke the position check in `lib/team-view.js`. Every stored squad player (4,497) has a position. A missing line-up position is now handled and filled from the stored squad list. Test added to `tests/team-view.test.mjs`. Server-only fix: it works without a new APK (version number bumped for the record).

## 1.7.18 — team screen

Tap a club (the crest or name at the top of a match, a row in any table, or a club in a competition) to open its team screen. Back returns to where you were.
- **Overview:** form, next match, last 5 results (oldest to newest), best XI by Creator Booth rating (4-3-3, players with 2 or more rated matches, photos from API-Sports), coach.
- **Matches:** upcoming and results across every competition we store, with a filter per competition.
- **Table:** a dropdown of the competitions the club is in, with the Short / Full / Form views; the club's row is highlighted; tapping another club opens its team.
- **Stats:** record per competition (P, W, D, L, goals, clean sheets) and player leaders (rating, goals, assists, yellow cards); tapping a player opens the player card.
- **Squad:** coach and players grouped by position with shirt, nationality and age (age worked out for today).
- No trophies tab (we hold no trophy data). Ratings and player stats come only from matches whose details we hold; each screen says how many.
- Server: `GET /api/competition?team=<club>` (no new function file, so the 12-function limit is unchanged), built by `lib/team-view.js`; `lib/player-card.js` now also exposes the season's matches. Test: `tests/team-view.test.mjs`.

## 1.7.17 — league table: Short, Full and Form views, crests on every row

- The table now has a **Short / Full / Form** switch (your choice is remembered). Short: P, GD, Pts. Full: P, W, D, L, goals for-against, GD, Pts. Form: each club's last five results as W/D/L badges, oldest first, newest underlined. Form comes from `formByTeam` in `lib/match-view.js` (finished matches only, sorted by date). Test: `tests/table-form.test.mjs`.
- The match screen's table now shows a crest for every club, not just the two playing (the server sends crest ids for all clubs of the competition).
- Next up: a full team tab (overview, matches, table, stats, squad) and the player card in the chat. No trophies tab: we hold no trophy data.

## 1.7.16 — the backup AI now reads our data bank about players

- **Player facts (lib/player-facts.js):** when a question names a player, the chat adds a `PLAYER (data bank)` line: club, position, shirt, nationality, birth date, age worked out for today, loan, and this season's appearances, goals, assists and average rating from the stored matches. A name counts only when it matches exactly one stored player (a surname shared by two players adds nothing). It goes to every answering AI, so Groq (the backup) no longer invents age or club. Test: `tests/player-facts.test.mjs`.
- **Honest backup note:** without live search the AI is told not to give exact ages, heights, stats, fees or a current club unless they are in the data bank block.
- **More Gemini rotation:** when every listed model is over its quota (429), gone (404) or busy, the server now tries other stable Flash models the key can use (each has its own free quota), not only after 404.

## Backup / Gemini model retirement (api/gemini.js)

The chat showed "Backup AI used (Gemini model unavailable)": every model in `GEMINI_MODEL` answered 404 ("no longer available"), so the weaker backup (Groq, from memory) answered and made mistakes (e.g. Raphinha's foot). Google has been retiring Gemini 2.5 models early (reported from 9 July 2026). Now, when every listed model answers 404, the server asks Google for the Flash models the key can use, tries the newest stable ones, remembers the one that works for an hour and skips 404 models for an hour. `GEMINI_MODEL` still wins when its models work. Test: `tests/gemini-discover.test.mjs`.

## External scheduler (cron-job.org) — optional, free

The GitHub "Check finished matches" schedule is meant to run every 20 minutes but really runs every 4–9 hours. To make it reliable, add a free cron-job.org job that opens `https://creator-boot.vercel.app/api/cron-sync?mode=due` every 5 minutes (GET, no key or header needed). The site throttles it to one real run per 5 minutes, so it cannot waste API requests. Keep the GitHub schedule as a backup.

## 1.7.15 — why the app update failed, and the fix

**Cause:** the update plugin (Capgo 7.51.23) refuses any bundle download that has no SHA-256 checksum. It throws "Checksum required" before touching the network, and the app only showed the generic "Failed to download from…". That is why the connection test showed bundle.zip reachable (200, 287 KB) while the update still failed.

**Fix:** the build workflow now computes the SHA-256 of `bundle.zip` and writes it into the published `version.json` (`checksum`, on both Supabase and the GitHub release). The app passes it to the download. Install this APK once; updates after it can download.

## 1.7.14 — fixture cards stay current, crests on the cards, 18-yard boxes on the pitch
- Fixture cards under a chat answer were snapshots: a card made before a match stayed "Upcoming" after it was played. They now refresh themselves from our data bank (`GET /api/match?cards=...`, no new function file, still 12 in `api/`): score and "Full time", "Postponed", or "Result pending" when the date has passed but no result is saved yet. A card checks when it appears, when the app comes back to the front, and every 3 minutes while open; finished cards are checked once.
- The same call returns the clubs' API-Football ids, so the cards show club crests (kept in the phone for next time); the letter badge stays where no id is known yet.
- Line-up pitch: 18-yard and 6-yard boxes at both ends, and the centre circle now scales with the pitch.
- `lib/match-view.js` `cardStates()`; test `tests/cardstate.test.mjs`.
