# DIT STUDY [TEST]

A GitHub Pages-ready, browser-local student hub prototype.

## Publish on GitHub Pages
1. Extract the ZIP.
2. Create a GitHub repository (for example `dit-study-test`).
3. Upload `index.html`, `style.css`, and `app.js` to the repository root.
4. Open **Settings → Pages**.
5. Under **Build and deployment**, choose **Deploy from a branch**.
6. Select `main` and `/ (root)`, then Save.
7. Open the published URL after GitHub finishes deployment.

## First run
On first opening, the page asks you to create a local demo password for Admin username `Anzz`. This is not a secure server-side account. It is stored in this browser only.

Students can register from the Register tab. All content begins empty.

## Important limitations
This version intentionally uses only GitHub Pages and browser `localStorage`.
- Accounts, posts, categories, likes, bookmarks and notifications exist only in the browser profile that created them.
- Data is not synchronized between classmates, browsers or devices.
- Clearing browser data may erase the demo data.
- Frontend-only login and admin controls are not secure. Do not use real/reused passwords or sensitive/private information.
- Private/Public is a local display filter, not real access control.
- File attachments are limited to 1.5 MB per file in this demo and stored in browser storage; large files may exceed browser quota.
- Forgot-password is an Admin-assisted local demo flow. Admin can reset a student's password in the Admin Dashboard.
- This is a prototype, not a production multi-user platform.

## Files
- `index.html` – page structure
- `style.css` – responsive Cyber Gaming theme
- `app.js` – local demo interactions and storage
