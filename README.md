# DIT STUDY [TEST] — Firebase version

This version keeps the original Cyber Gaming layout and uses Firebase Authentication + Cloud Firestore for shared accounts and content.

## Files
- `index.html` — page structure; loads the JavaScript module.
- `app.js` — Firebase login, registration, content, bookmarks and announcements.
- `style.css` — original responsive Cyber Gaming styling.

## GitHub Pages deployment
1. Replace the old `index.html`, `app.js`, and `README.md` with these files.
2. Keep `style.css` unchanged.
3. Commit the changes to the `main` branch.
4. Open **Settings → Pages** and confirm deployment from `main` / root.
5. Open the published website and test admin login.

## Username login
The visible login form uses username + password. Internally, the app maps usernames to Firebase Auth aliases in the format:
`username@dit-study-test.firebaseapp.com`

The admin account must therefore use the alias `anzz@dit-study-test.firebaseapp.com`, and `usernames/anzz` must contain the correct UID.

## Important notes
- Do not share passwords or service-account private keys.
- The Firebase web configuration is intended for client-side use; Firestore Security Rules are what protect database access.
- Password reset by email is not enabled because these accounts use internal email aliases. Account recovery needs an administrator-managed process.
- This version does not upload files to Firebase Storage. Put shared files in the public GitHub repository (for example, `files/`) and paste their public URL into the content form. Anyone with access to the repository/file URL may be able to view them.
- Do not upload private, sensitive, or personal documents to a public GitHub repository.
- Student registration requires a password of at least 6 characters.
- The first login may require the browser to be online.
