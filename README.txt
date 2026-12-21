DIT STUDY [TEST] — SOURCE PACKAGE

Files included:
- index.html
- app.js
- style.css

Change in this package:
- Admin role is now determined by the signed-in user's Firestore document at admins/{uid}.
- The username "Anzz" alone no longer grants Admin access.

Before testing:
1. Keep these three files together in the same website folder/repository.
2. Replace the existing index.html, app.js and style.css with these versions.
3. Confirm the intended Admin account has a document in Firestore collection "admins" whose document ID is that account's Firebase Auth UID.
4. Do not delete or rename that Admin document.
5. Sign in and test both the Admin account and a normal student account.

No Firestore Security Rules changes are included in this ZIP.
The package retains the existing project features and current Firebase/Cloudflare configuration.
