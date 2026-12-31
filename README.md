# LazyBox

Website of **LazyBox**, a digital community and web-solutions platform. The public pages are plain HTML, CSS and JavaScript with no build step, and are hosted on GitHub Pages. The enquiry form, meeting bookings, the chat assistant, visitor statistics and the team dashboard use [Supabase](https://supabase.com).

- [What works now, and what needs setup](#what-works-now-and-what-needs-setup)
- [Files](#files)
- [Run it locally](#run-it-locally)
- [Edit the content](#edit-the-content)
- [Set up Supabase](#set-up-supabase)
- [Use the dashboard](#use-the-dashboard)
- [Promotions](#promotions)
- [Answer customers without automatic emails](#answer-customers-without-automatic-emails)
- [Set up the chat assistant](#set-up-the-chat-assistant)
- [Set up meeting bookings](#set-up-meeting-bookings)
- [Publish](#publish)
- [Change the web address](#change-the-web-address)
- [Security](#security)
- [Deployment checklist](#deployment-checklist)

## What works now, and what needs setup

| Works on GitHub Pages alone | Needs Supabase | Needs Supabase and another account |
| --- | --- | --- |
| All pages, tips, projects, prices and estimates, the launch offer from `config.js`, themes, language menu | Enquiry form, meeting bookings, visitor statistics, team dashboard, managing promotions | Chat assistant (Anthropic), meeting emails and reminders (Resend), calendar check and Meet links (Google) |

Until `supabaseUrl` and `supabaseKey` are filled in in `config.js`, the form, the booking page and the assistant say that they aren't connected. They never pretend that a message was sent or a meeting booked.

## Files

| Path | What it is |
| --- | --- |
| `config.js` | **Settings**: site address, official contact details, Supabase connection, exchange rates, and the offer that is shown until Supabase is connected. Everything in it is public |
| `index.html`, `services.html`, `projects.html`, `platforms.html`, `pricing.html`, `about.html`, `contact.html`, `book.html`, `faq/`, `privacy.html`, `terms.html` | Public pages |
| `admin/` | Team dashboard |
| `styles.css`, `script.js`, `lang.js` | Shared design, shared behaviour, languages |
| `js/projects-data.js`, `js/tips-data.js` | Projects and the homepage tips |
| `js/tips.js`, `js/enquiry.js`, `js/booking.js`, `js/estimate.js`, `js/chat.js`, `js/analytics.js` | One feature each |
| `supabase/migrations/` | Database tables, access rules and database functions |
| `supabase/functions/` | Server code: `enquiry`, `chat`, `track`, `meetings` (bookings by visitors), `meetings-admin` (changes from the dashboard), `meeting-jobs` (reminders and retries), `promotion` (tells the website which offer is running). What the assistant knows is in `_shared/knowledge.ts`. `_shared/pricing.ts` and `_shared/site.ts` are written by `tools/sync-pages.mjs` |
| `tools/partials/`, `tools/sync-pages.mjs` | Shared header, footer and page metadata, and the script that copies them into every page |
| `tools/pricing.json` | **All prices**, in naira |
| `tools/update-rates.mjs` | Fetches new dollar and pound rates |
| `tools/check.mjs` | Finds broken links, exposed keys and facts that no longer agree |
| `Assets/`, `brand/` | Images, fonts, platform logos, LazyBox logo files |

## Run it locally

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Visitor statistics are not recorded on local copies. To use the form or the assistant from a local copy, add `http://localhost:8000` to `ALLOWED_ORIGINS`, together with the addresses of the published site (see [the settings](#3-deploy-the-server-functions)).

The scripts in `tools/` need [Node.js](https://nodejs.org) 22 or newer and nothing else. Before publishing, run:

```bash
node tools/check.mjs
node tools/sync-pages.mjs --check
```

## Edit the content

- **Header, footer or menu:** edit `tools/partials/`, then run `node tools/sync-pages.mjs`. Don't edit the text between `<!-- shared:… -->` markers in a page, because the script overwrites it.
- **New page:** add it to `PAGES` in `tools/sync-pages.mjs` and copy the markers from another page.
- **Projects:** add an entry to `js/projects-data.js`, with a 1280×720 image in `Assets/projects/` and a dark background colour from the project's own look. Add only real projects and real links.
- **Tips:** edit `js/tips-data.js`. Each topic there has a drawing with the same name in `Assets/tips.svg`.
- **Prices:** edit `tools/pricing.json`, run `node tools/sync-pages.mjs`, and deploy the `chat` and `enquiry` functions again. This updates every page, the search-engine data, the estimate and the assistant together. Always enter the **normal** price: the running promotion is taken off afterwards, in one place, so never lower a price by hand for an offer.
- **Dollar and pound amounts:** the naira price is the real one. The others are converted with `rates` in `config.js` and rounded to a whole dollar or pound. A discount is taken off the naira price first. Run `node tools/update-rates.mjs` and then `node tools/sync-pages.mjs` now and then, for example once a month. The rates come from [open.er-api.com](https://www.exchangerate-api.com), whose free service asks for a credit link on pages that use its rates. The site currently has no such link.
- **Choices in the enquiry form:** change both `contact.html` and `supabase/functions/_shared/enquiry-options.ts`, then deploy the `enquiry` and `chat` functions again.
- **Contact details:** fill in `contact` in `config.js`. An empty value shows as "to be announced". See also [what to change once there is an official email address](#when-there-is-an-official-email-address).
- **Languages:** the site opens in English. If a visitor's browser prefers one of the 16 languages in `lang.js`, a small card offers a translation. Translations open in Google Translate, which reads the published site.

## Set up Supabase

You need a Supabase project and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started). Run the commands in the root folder of this repository.

### 1. Create the database

1. Create a project on supabase.com. Its reference is the first part of its address: `https://<reference>.supabase.co`.
2. Put the reference in `supabase/config.toml` as `project_id`.
3. Connect and create the tables, access rules and functions:

```bash
supabase login
supabase link --project-ref <reference>
supabase db push
```

The last step also starts the 10% launch offer, from that moment and without an end date. Set an end date, or close it, under **Promotions** in the dashboard.

If it prints `Daily cleanup is NOT scheduled`, turn on `pg_cron` under **Database > Extensions**, then run in the SQL editor:

```sql
select cron.schedule('lazybox-daily-cleanup', '17 3 * * *', 'select public.purge_old_data()');
```

The privacy page promises this cleanup: conversations that don't become an enquiry are deleted after 90 days, and visitor records after 13 months, and meetings 12 months after they took place.

### 2. Create an administrator

No account or password exists until you make one here.

1. Under **Authentication > Sign In / Providers**, turn **off** "Allow new users to sign up".
2. Under **Authentication > Users**, choose **Add user > Create new user**. Enter an email address that you can read (it doesn't have to be a LazyBox address; password resets go there), a strong, unique password, and tick **Auto Confirm User**. Copy the user's UID.
3. In the SQL editor, add that user to the administrator list:

```sql
insert into public.admin_users (user_id) values ('<the user UID>');
```

Signing in is not enough on its own: the database gives nothing to an account that isn't on this list. To remove someone's access, delete their row.

4. Under **Authentication > URL Configuration**, set the **Site URL** to the address of the dashboard, for example `https://abayomiakinruli.github.io/Portfolio/admin/index.html`. Links for a new password lead there.
5. After the first sign-in, open your email address at the top of the dashboard and turn on the **second sign-in step** with an authenticator app. It is a choice per account: the dashboard reminds an administrator who hasn't done it, but doesn't force them. Once it is on, the database refuses that account until the code is entered.

**Change a password:** in the dashboard, on the same account page. **Forgot it:** in Supabase, under **Authentication > Users**, open the user and choose **Send password recovery**. The link in that email opens the dashboard, which asks for a new password. Supabase's built-in email service sends only to members of your Supabase project's team, and only two emails an hour. For another address, set up your own SMTP server in Supabase, or set the password with Supabase's admin API.

**Lost phone:** remove the second step in the SQL editor, then sign in with the password and set it up again:

```sql
delete from auth.mfa_factors where user_id = '<the user UID>';
```

### 3. Deploy the server functions

```bash
supabase functions deploy enquiry
supabase functions deploy track
supabase functions deploy chat
supabase functions deploy meetings
supabase functions deploy meetings-admin
supabase functions deploy meeting-jobs
supabase functions deploy promotion
```

Settings, under **Edge Functions > Secrets** (names and notes are also in `supabase/functions/.env.example`):

| Name | Needed? | What it does |
| --- | --- | --- |
| `ANTHROPIC_API_KEY` | For the assistant | Pays for and allows the AI answers |
| `ALLOWED_ORIGINS` | When the web address changes, or for local tests | Websites that may call the functions, separated by commas. It replaces the built-in list, so include every address |
| `CHAT_DAILY_LIMIT` | No | Most assistant replies per day for the whole site. Default: 300 |
| `ANTHROPIC_MODEL` | No | AI model. Default: `claude-opus-5-6` |

The settings for meetings are listed [below](#set-up-meeting-bookings).

Supabase adds its own address and secret key to the functions. Don't copy the secret key anywhere.

### 4. Connect the website

In `config.js`, fill in `supabaseUrl` and `supabaseKey`. Use the **publishable** key (`sb_publishable_…`), which is made to be public. Then publish the site, send a test enquiry, and open `/admin/` to see it.

If the project uses a custom Supabase domain, also add it to `connect-src` near the top of `admin/index.html`.

## Use the dashboard

| | Address |
| --- | --- |
| On your computer | `http://localhost:8000/admin/`, after starting [the local server](#run-it-locally) |
| Published | `https://abayomiakinruli.github.io/Portfolio/admin/`, once this version is published |

It works only after steps 1 to 4 above. Until then it says that it isn't connected.

## Promotions

Open **Promotions** in the dashboard, or go straight to `/admin/#promotions`. Only administrators can see or change it.

- **Extend Offer** sets a later last day. An offer runs until the end of that day in the team's time zone.
- **Edit details** changes the title, message, percentage and dates. If the message mentions the percentage, change both.
- **Close Offer** asks you to confirm, then brings back all normal prices and removes the announcement and labels. A closed offer can't be reopened, but its history stays.
- **Plan a new promotion** starts one today or on a later day. Two can't run at the same time.

New visitors see a change within a few seconds. A page that is already open looks again when the visitor comes back to its tab, and otherwise every five minutes. Offers start and end by themselves, by the clock of the database. If the website can't ask the database, it shows the normal prices.

The discount applies to website packages, online stores, custom builds, and setup and redesign (in `tools/pricing.json`: `packages`, and `services` with `start`), once, on the naira amount. The optional add-ons stay at their normal prices. An enquiry saves the prices and the offer of that moment, worked out by the server, so you can honour them in the quote. The prices that search engines read stay the normal ones.

While `supabaseUrl` in `config.js` is empty there is no dashboard, and the site uses `offer` in `config.js` instead: change `percent`, `starts` and `ends` there, or set `offer` to `null` to stop it. After Supabase is connected, that entry is ignored.

## Answer customers without automatic emails

LazyBox has no official email address yet, so **automatic emails are off** and the dashboard says so. Nothing depends on them:

- **Enquiries** are saved in the database and appear in the dashboard. **Reply to Customer** opens your own email app with the address, a subject and a draft. You send it yourself, from your own address, and then set the status to "Contacted". The dashboard can't see whether you sent it.
- **Meetings** are confirmed on the website, where the visitor gets a private link. **Email the customer** on the meeting's page opens a draft in the same way, with their current link and the joining link.
- Nobody is told about new enquiries or bookings, so check the dashboard regularly.

Emails you send this way stay in your own mailbox and theirs. The automatic deletion doesn't reach them: delete them yourself.

### When there is an official email address

1. Put it in `contact.email` in `config.js`.
2. To switch on automatic meeting emails, follow [Emails (Resend)](#emails-resend).
3. Update the sentences that describe today's situation: the one about replies in `contact.html`, "automatic email" in `js/enquiry.js` and `js/chat.js`, and the paragraphs about emails and Resend in `privacy.html`.

Enquiries never send an automatic email, with or without Resend.

## Set up the chat assistant

1. Create an API key in the [Claude Console](https://platform.claude.com) and set a monthly spending limit there.
2. Save it as a secret, without writing it in any file of this repository:

```bash
supabase secrets set ANTHROPIC_API_KEY=<your key>
```

3. Set `assistant` to `true` in `config.js` and publish the site.
4. Ask the assistant a question on the published site.

Good to know:

- The default model needs an Anthropic account with 30-day data retention. An account with zero data retention has to choose another model.
- If the model's safety check declines a message, the request is tried once more on another Claude model. This is the `fallbacks` line in `supabase/functions/chat/index.ts`.
- Limits: 12 messages a minute, 40 an hour and 80 a day per visitor, 30 messages per conversation, and `CHAT_DAILY_LIMIT` for everyone together.
- The assistant may only state facts from `knowledge.ts` and the price list. Keep them true.
- It can add up a starting estimate and offer a button to the booking page. It is told never to promise a final price, and it cannot book a meeting itself.
- When the AI service fails, the visitor sees an error and a link to the form, never an invented answer.

## Set up meeting bookings

After [setting up Supabase](#set-up-supabase), open **Meetings > Availability and setup** in the dashboard. Check the team time zone (it starts as `Africa/Lagos`) and add your weekly hours. **Until there are hours, nobody can book.** That is all bookings need. The same page shows which of the optional services below are set up, and has a button to test them.

Add the settings in this section under **Edge Functions > Secrets**, never in a file of this repository.

| Without | What happens |
| --- | --- |
| Email | The visitor sees the confirmation and a private link on the website, and is told that emails and reminders are unavailable for now. [You write to them yourself](#answer-customers-without-automatic-emails) |
| Google | Bookings only check each other, your hours and your blocked times. You add the joining link in the dashboard |
| Reminder job | No reminders, and failed emails and calendar entries aren't tried again |

### Emails (Resend)

This needs a domain that LazyBox owns. Leave it off until then: don't use a made-up or borrowed address.

1. Create an account at [resend.com](https://resend.com) and verify your domain there. A free mailbox address such as Gmail can't be used as the sender.
2. Create an API key that may only send emails.
3. Add `RESEND_API_KEY`, `EMAIL_FROM` (such as `LazyBox <meetings@your-domain>`), `TEAM_EMAIL` (where you want to hear about bookings) and, if replies should go elsewhere, `EMAIL_REPLY_TO`.
4. Add `EMAIL_SENDING` with the value `on`. Without it nothing is sent, even when the other settings are there. Use the test button in the dashboard, then book a test meeting with an address of your own.

### Google Calendar and Google Meet

1. In the [Google Cloud console](https://console.cloud.google.com), create a project and turn on the **Google Calendar API**.
2. Set up the OAuth consent screen, and **publish the app ("In production")**. While it is in "Testing", Google ends the access after seven days.
3. Create an OAuth client of type **Web application**, with the redirect address `https://developers.google.com/oauthplayground`.
4. Open the [OAuth Playground](https://developers.google.com/oauthplayground). In its settings, tick "Use your own OAuth credentials" and enter the client ID and secret. Ask for these two scopes, and sign in with the Google account that owns the calendar:

```text
https://www.googleapis.com/auth/calendar.events
https://www.googleapis.com/auth/calendar.freebusy
```

5. Exchange the code for tokens and copy the **refresh token**. Then remove the playground address from the client.
6. Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GOOGLE_REFRESH_TOKEN`. Add `GOOGLE_CALENDAR_ID` only if you don't use the account's main calendar.

Good to know:

- If Google can't be reached during a booking, the meeting isn't confirmed automatically: it waits in the dashboard for your approval.
- Every change marks the meeting as "calendar not up to date" in the same step, and the mark goes away only when Google has accepted the change. **Meetings > Needs attention** lists changes that failed.
- Visitors aren't added as guests to the calendar event, because anyone can type someone else's address into the form. They join with the link, and you let them in.
- The calendar and the database can't be locked together. An event that someone adds to Google in the same seconds as a booking, or later, can still overlap with it.
- When you approve or move a meeting in the dashboard and something in the calendar or a blocked time is in the way, you are asked before it is saved.

### Reminders and retries

A job every five minutes sends reminders (a day and an hour before), tries failed emails and calendar entries again, and deletes calendar entries before their meetings are deleted. Without it, delete old calendar entries by hand, because the privacy policy promises it.

1. Make a long random text, for example with `openssl rand -hex 32`, and add it as `CRON_SECRET`.
2. Turn on `pg_cron` and `pg_net` under **Database > Extensions**.
3. In the SQL editor, with your own project reference and the same secret:

```sql
select vault.create_secret('<the random text>', 'meeting_jobs_secret');
select cron.schedule('lazybox-meeting-jobs', '*/5 * * * *', $$
  select net.http_post(
    url := 'https://<reference>.supabase.co/functions/v1/meeting-jobs',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'meeting_jobs_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 30000);
$$);
```

Within five minutes, the setup page of the dashboard shows when the job last ran.

### How bookings are protected

- Free times are worked out in the database and checked again when someone books. The database itself refuses two meetings that overlap.
- Limits: five bookings an hour and ten a day per connection, three upcoming meetings per email address, five new bookings a day per email address, six moves a day per meeting, 60 bookings a day for the whole site. Someone who books that many could stop others from booking until the next day: cancel the false ones in the dashboard.
- A visitor changes a booking only with the private link. It can't be guessed. Moving the meeting ends it and gives a new one, cancelling or declining ends it, and in any case it stops working 30 days after the meeting. Whoever has the link can use it, like a key.
- The email address isn't checked, so anyone can book in someone else's name. Look at a booking before you prepare for it. Meeting types that need your approval are safer.
- The link's secret isn't stored: it is worked out from the Supabase secret key, so links that were already sent stop working if you replace that key.
- "Email sent" means that Resend accepted it. A wrong address or a spam filter shows up only in the Resend dashboard.

### Emails in other languages

The words are in `supabase/functions/_shared/meeting-texts.ts`. Copy `en`, translate it and give it the language's code. Bookings already remember the visitor's language; until there is a translation, they get English.

### Delete someone's booking early

Delete the event in Google Calendar, then the row in the `meetings` table in the Supabase table editor. Notes and the email history go with it.

## Publish

GitHub Pages publishes the root folder of the `main` branch (**Settings > Pages > Deploy from a branch**). Pushing to `main` updates the site. Database changes and server functions are separate: `supabase db push` and `supabase functions deploy`.

**Backups:** Supabase makes daily backups on its paid plans (kept 7 days on Pro when this was written). Its free plan doesn't list any, so export the data yourself with `supabase db dump --data-only` and delete old exports, because they contain personal details.

For later database changes, add a new file to `supabase/migrations/`. Don't edit one that has already been applied.

## Change the web address

1. Set the domain up in **Settings > Pages > Custom domain**.
2. Change `siteUrl` in `config.js` and run `node tools/sync-pages.mjs`. This updates every page, `robots.txt`, `sitemap.xml` and the server functions' list of allowed sites; the language links follow by themselves.
3. Deploy all seven functions again.
4. Remove `ALLOWED_ORIGINS` and `SITE_URL` from the Supabase secrets if you set them, or update them.
5. Change the **Site URL** in Supabase, which password links use.

LazyBox has no domain of its own yet. Buy and check it, including its spelling, before you enter it anywhere.

## Security

- Visitors can't read or write any table. They reach the database only through the server functions, which check the website of origin, the input and the request limits.
- The database itself decides who may see the dashboard's data (Row Level Security plus the `admin_users` list). The page at `/admin/` is public, but it is empty without an authorised account.
- Administrators can read records, change the status of enquiries and meetings, set the opening hours, manage promotions and add notes. They can't edit what a visitor wrote, or the history of promotions.
- Text from visitors and from the AI is always shown as plain text, never as HTML.
- Prices and discounts in an enquiry are worked out by the server. The browser only says which services were chosen.
- An account with a second sign-in step is refused by the database until the code is entered. Accounts without one are protected by their password only.
- The dashboard signs out after 30 minutes without activity and when its tab is closed.
- Visitor statistics use no cookies and store no network addresses. "Do Not Track" and Global Privacy Control are respected.
- Never commit a secret key, a password or `supabase/functions/.env`. If one is ever published, replace it straight away: deleting the file isn't enough, because Git keeps the history.

## Deployment checklist

- [ ] Official email address and WhatsApp number in `config.js`
- [ ] Web address confirmed, including its spelling
- [ ] Privacy policy and terms reviewed by the owner, and by a lawyer where needed
- [ ] `supabase db push` finished, and the daily cleanup is scheduled
- [ ] Public sign-up is off in Supabase
- [ ] Administrator created and added to `admin_users`, second sign-in step turned on
- [ ] Site URL in Supabase set to the dashboard, and a password recovery tried
- [ ] Launch offer checked under Promotions: percentage and last day
- [ ] Seven functions deployed, `ANTHROPIC_API_KEY` saved, spending limit set
- [ ] `supabaseUrl` and the publishable key in `config.js`
- [ ] `node tools/check.mjs` and `node tools/sync-pages.mjs --check` report no problems
- [ ] On the published site: a test enquiry arrives in the dashboard, and Reply to Customer opens your email app
- [ ] On the published site: extending and closing a test promotion changes the prices
- [ ] Prices in `tools/pricing.json` checked, exchange rates up to date
- [ ] Weekly meeting hours and the team time zone set in the dashboard
- [ ] Google (and email, once that is on) tested with the button in the dashboard, and the reminder job shows a recent run
- [ ] On the published site: a test meeting is booked, shows its private link, arrives in the calendar (and by email, once that is on), and can be moved and cancelled
- [ ] On the published site: the assistant answers, and its summary can be sent
- [ ] An account that isn't on the list is refused by the dashboard
- [ ] A translated page works, including Arabic
- [ ] Test records deleted in the Supabase table editor
