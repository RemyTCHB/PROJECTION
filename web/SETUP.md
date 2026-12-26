# Setting Up The Projection Tool

About 15 minutes to be live, then two extras. Keys go straight from Firebase into Vercel: never into a chat, a file or GitHub.

## 1. Firebase (the database and sign-in)
1. Go to console.firebase.google.com with your company account. **Create a project**, name it `tchb-projections`, Google Analytics off.
2. **Authentication > Get started > Google**: turn it on, pick your support email, Save.
3. **Firestore Database > Create database**: location `nam5 (United States)`, **production mode**.
4. **Firestore > Rules**: delete what's there, paste all of `web/firebase/firestore.rules`, **Publish**.
5. **Gear > Project settings > General > Your apps > Web (</>)**: name it `Projection Tool`, Register. Leave the page open: you'll copy the `firebaseConfig` block.
6. **Project settings > Service accounts > Generate new private key**: a file downloads. Delete it once you've pasted it into Vercel.

## 2. Vercel (the website)
1. vercel.com > **Add New > Project** > import `RemyTCHB/PROJECTION`.
2. **Root Directory > Edit** > choose `web`. Framework: **Other**. Leave the build settings alone.
3. Add these **Environment Variables**:

| Name | Value |
| --- | --- |
| `FIREBASE_WEB_CONFIG` | The `firebaseConfig` block, copied exactly as Firebase shows it |
| `FIREBASE_SERVICE_ACCOUNT` | Everything inside the downloaded key file |
| `OWNER_EMAILS` | The Google address you sign in with. It always has full access. Separate several with commas |

4. **Deploy**, and copy the `….vercel.app` address it gives you.
5. Back in Firebase: **Authentication > Settings > Authorized domains > Add domain**: paste that address, without `https://`.

## 3. Load The Data
1. Open the address and sign in. Your photo > **Settings > Load Starting Data** > choose the load file > **Load Everything**.
2. **Import Projections**: choose the backup from the old app (its Settings > Download Backup).

You're live.

## 4. Your Own Address (any time)
Vercel > **Settings > Domains > Add** `projections.totalchb.com`, then add the DNS record it shows where totalchb.com is managed. Add the same address to Firebase's Authorized domains.

## 5. The Team Hub (before inviting the team)
Until this is done, people get in only if you add them by email in the Access Panel.
1. In the Hub's Claude session, paste: *"Accept a new app secret named PROJECTIONS_SECRET for the read-only team list in api/title-agent/team.js, the same way HEAT_MAP_SECRET is accepted."*
2. Make up a long random password. Add it in the Hub's Vercel settings as `PROJECTIONS_SECRET`, and in this project's as `HUB_SYNC_SECRET`. Redeploy both.

If someone signs in with a second address, add `EMAIL_ALIASES` = `second@address=first@address`.
