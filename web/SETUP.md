# Setting Up The Projection Tool

About 30 minutes, once. Keys go straight from Firebase into Vercel: never into a chat, a file or GitHub.

## 1. Firebase (the database and sign-in)
1. Open console.firebase.google.com signed in with your company account. Click **Create a project**, name it `tchb-projections`, and leave Google Analytics off.
2. **Build > Authentication > Get started > Google**: turn it on, choose your support email, Save.
3. **Authentication > Settings > Authorized domains > Add domain**: `projections.totalchb.com`. After step 2 of Vercel below, also add the `….vercel.app` address it gives you.
4. **Build > Firestore Database > Create database**: location `nam5 (United States)`, **production mode**.
5. **Firestore > Rules**: delete what's there, paste all of `web/firebase/firestore.rules`, click **Publish**.
6. **Project settings (gear) > General > Your apps > Web (</>)**: name it `Projection Tool`, Register. Keep the page open: you need the `firebaseConfig` values.
7. **Project settings > Service accounts > Generate new private key**: a file downloads. You need it once, in the next part. Then delete it from your computer.

## 2. Vercel (the website)
1. vercel.com > **Add New > Project** > import `RemyTCHB/PROJECTION`.
2. **Root Directory**: click Edit and choose `web`. Framework: **Other**. Leave the build settings empty.
3. **Environment Variables**, one by one:

| Name | Value |
| --- | --- |
| `FIREBASE_WEB_CONFIG` | The `firebaseConfig` values as JSON, with every name in quotes: `{"apiKey":"…","authDomain":"…","projectId":"…","appId":"…"}` |
| `FIREBASE_SERVICE_ACCOUNT` | Everything in the downloaded key file, pasted as it is (mark it Sensitive) |
| `OWNER_EMAILS` | Your sign-in address. Always has full access. Separate several with commas |
| `HUB_SYNC_SECRET` | A long random password you make up (30+ characters). The Hub needs the same one, see part 3 |
| `EMAIL_ALIASES` | Only if someone signs in with a second address: `second@address=first@address` |

4. **Deploy**. If the site doesn't pick up the newest code, set **Settings > Environments > Production > Branch** to `web-app`.
5. **Settings > Domains > Add** `projections.totalchb.com`, then add the DNS record it shows where totalchb.com is managed.

## 3. The Team Hub (who is on the team, and their roles)
The Hub must accept this app's secret. In the Hub's Claude session, paste: *"Accept a new app secret named PROJECTIONS_SECRET for the read-only team list in api/title-agent/team.js, the same way HEAT_MAP_SECRET is accepted."*
Then in the Hub's Vercel settings add `PROJECTIONS_SECRET` with the same value as `HUB_SYNC_SECRET`, and redeploy the Hub. Until then only the owner, and people added by email in the Access Panel, can get in.

## 4. Load The Data
1. Sign in. Click your photo > **Settings** > **Load Starting Data** > choose the load file > check the totals > **Load Everything**.
2. **Import Projections**: choose the backup from the old app (its Settings > Download Backup).
3. Open **Projections** and compare a finished quarter with the old app.
4. Click your photo > **Access Panel** and decide who can see and change what. It starts as Managers only.
