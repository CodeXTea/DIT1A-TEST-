# DIT STUDY [TEST] — Google Drive Worker integration

This package connects the website attachment form to the Cloudflare Worker and the administrator's private Google Drive.

## Files
- `index.html` — website structure.
- `app.js` — Firebase username login, Firestore content, and private attachment upload/download integration.
- `style.css` — existing Cyber Gaming responsive styling.

## Before publishing
1. Deploy the Cloudflare Worker separately.
2. Confirm `/health` reports `configuration_present: true`, `encryption_key_present: true`, and `oauth_connected: true`.
3. Restrict the Worker CORS origin to your actual GitHub Pages website origin before public launch.
4. Confirm Firestore Security Rules allow signed-in users to create/update/delete only their own content and allow signed-in reads.
5. Upload `index.html`, `app.js`, and `style.css` to the repository root and publish with GitHub Pages.

## Attachments
- JPG, PNG, WEBP, GIF and PDF are accepted.
- Maximum size: 25 MB per file.
- Upload requires a valid Firebase ID token.
- Google Drive files remain private; downloads are proxied through the Worker after Firebase authentication.
- Signed-in users can download shared attachments.
- Only the account that uploaded an attachment can delete that file using the current Worker endpoint.
- Replacing a file uploads the new file and saves its metadata first, then attempts to delete the old file.
- If an administrator deletes another user's content, that user's Drive attachment may remain because the current Worker delete endpoint only permits the original uploader to delete it.

## Security notes
- Never put OAuth client secrets, setup keys, encryption keys, refresh tokens, or Firebase ID tokens in website files.
- Firestore Security Rules must enforce data permissions. Frontend visibility checks are not security boundaries.
- The current website determines the admin display role from the username `anzz`; this is not sufficient for privileged server-side Worker operations. The current Worker does not expose privileged admin operations.
- Test with a small non-sensitive sample file before using real class materials.
