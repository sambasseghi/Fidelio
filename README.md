# Fidelio

Name as many films as you can before the timer runs out.

This repo has everything the site needs:

| Folder | What it is |
| --- | --- |
| `public/` | The website itself: the game, the admin page and the legal pages |
| `supabase/schema.sql` | The database: tables, security rules and every server function |
| `supabase/blocked_terms.sql` | Words that can't be used in usernames, based on [UsernameBlockList](https://github.com/MaybeGriffin/UsernameBlockList), MIT licence |
| `scripts/sync-films.mjs` | Pulls the top 10,000 films from TMDB into the database |
| `.github/workflows/sync-films.yml` | Runs that film sync every Monday morning |

## How it works

The website is plain HTML and JavaScript, hosted on **Vercel**. Everything else lives in **Supabase**:

* **Accounts.** Sign up, email confirmation and password resets are handled by Supabase.
* **The game.** When someone presses Play, the server starts the clock. Every answer is sent to the server, which decides if it counts. The browser never decides the score, so scores can't be faked.
* **Leaderboards, friends, profiles and reports** are all stored in the database.
* **Security.** Every table is locked. The site can only use the functions in `schema.sql`, and each one checks who is asking.

## Setting it up

You only need to do this once. It takes about 30 minutes.

### 1. Create the Supabase project

1. In Supabase, click **New project**.
2. Name it `fidelio`. Choose a strong database password and save it in your password manager.
3. For the region, pick **West EU (London)** so player data stays close to the UK.
4. Wait a minute or two for it to finish setting up.

### 2. Create the database

1. Open the project and click **SQL Editor** in the left menu.
2. Click **New query**.
3. Open `supabase/schema.sql` in this repo, copy all of it, paste it into the editor and click **Run**.
4. You should see **Success. No rows returned**.
5. Do the same with `supabase/blocked_terms.sql`. That loads the list of words that can't be used in usernames.

You can run the file again any time after an update. It only adds or replaces things and never deletes player data.

### 3. Set up sign in

1. Go to **Authentication**, then **Sign In / Providers**, then **Email**.
2. Make sure **Email** is turned on and **Confirm email** is turned on.
3. Set the minimum password length to **8**.
4. Go to **Authentication**, then **URL Configuration**. You'll come back here in step 6 to add your live address.

Supabase's built in email service only sends a few emails an hour. That's fine for testing. Before launch, set up your own email sender under **Authentication**, then **Emails**, then **SMTP Settings**. Resend has a free plan that works well.

### 4. Connect the website to Supabase

1. In Supabase, go to **Project Settings**, then **API Keys**. Copy the **Publishable key**. It starts with `sb_publishable_`.
2. Go to **Project Settings**, then **Data API**, and copy the **Project URL**.
3. On GitHub, open `public/config.js`, click the pencil icon to edit, and paste in both values.
4. Click **Commit changes**.

Both values are safe to be public. **Never** put the secret key in `config.js`.

### 5. Load the films

1. Get your TMDB token. On TMDB, go to **Settings**, then **API**, and copy the **API Read Access Token**. It's the long one.
2. In Supabase, go to **Project Settings**, then **API Keys**, and create or copy a **Secret key**. It starts with `sb_secret_`. Treat it like a password.
3. On GitHub, open this repo's **Settings**, then **Secrets and variables**, then **Actions**. Click **New repository secret** and add these three:

   | Name | Value |
   | --- | --- |
   | `TMDB_TOKEN` | Your TMDB API Read Access Token |
   | `SUPABASE_URL` | Your Supabase Project URL |
   | `SUPABASE_SERVICE_ROLE_KEY` | Your Supabase secret key |

4. Open the **Actions** tab, click **Sync films from TMDB**, then **Run workflow**.
5. It takes about 10 minutes. After that it runs by itself every Monday, so new releases appear automatically.

### 6. Put the site live on Vercel

1. In Vercel, click **Add New**, then **Project**, and import **sambasseghi/Fidelio**.
2. Leave the framework preset as **Other** and click **Deploy**.
3. Vercel gives you an address ending in `.vercel.app`. Open it to check the game loads.
4. Back in Supabase, under **Authentication**, then **URL Configuration**:
   * Set **Site URL** to your live address.
   * Under **Redirect URLs**, add your live address and your `.vercel.app` address.

Every time something changes in this repo, Vercel updates the live site within a minute.

### 7. Add your domain

1. In Vercel, open the project, then **Settings**, then **Domains**.
2. Add your domain, for example `fidelio.uk.com`.
3. Vercel shows you one or two DNS records. Add them where you bought the domain.
4. Once it works, update the **Site URL** in Supabase to your domain.

### 8. Make yourself the admin

1. Create an account on the live site with the username you want and confirm your email.
2. In Supabase, open the **SQL Editor** and run this, using your username:

   ```sql
   update public.profiles set is_admin = true where username = 'Sam';
   ```

3. Refresh the site. An **Admin** link appears next to your name, or go straight to `/admin.html`.

## The admin page

* **Overview.** Player numbers, games played and open reports.
* **Reports.** See what players have reported, then suspend, rename or delete scores. Mark each report resolved or dismissed.
* **Players.** Search by username or email to suspend, unsuspend, rename or delete scores.
* **Films.** Test what an answer counts as, search films and add your own aliases, like `LOTR`.
* **Usernames.** Check whether a username is allowed, and add or remove blocked words.
* **Leaderboards.** Reset a whole board if you ever need to.

Anything else can be seen and edited directly in Supabase under **Table Editor**.

## Before launch

* Have a solicitor check the Terms of use, Privacy policy and Cookies page. They're in `public/app.js`, near the bottom.
* Add the TMDB logo next to the credit in the footer, as TMDB's terms ask.
* Set up your own email sender, see step 3.
* Run the ICO data protection fee checker and Ofcom's Online Safety Act checker.

## Costs

Supabase, Vercel and GitHub all have free plans that are plenty for launch. The only cost to start with is the domain.
