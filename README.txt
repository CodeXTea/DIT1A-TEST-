DIT STUDY [TEST] - source package

Files:
- index.html : application shell
- app.js     : Firebase Auth, username login, content CRUD, private file upload/download, bookmarks, admin announcement publishing
- style.css  : current cyber UI stylesheet

IMPORTANT IMPLEMENTATION AUDIT
This package contains the latest three source files available in the project library. The JavaScript passes `node --check` and the Worker request code uses valid template literals.

It is NOT yet the fully completed specification from the 10 answers. The available source does not currently implement:
- Like interactions (answer 7 = B)
- Admin editing/deleting existing announcements (additional requirement 11)
- The previously discussed profile photo/avatar upload and display (the current openProfile() is still text-only)
- Full selected upload types (the current attachment input only accepts images and PDF, not Word/PowerPoint)

Do not deploy this package as the final completed build until those items are implemented and Firestore Rules are updated/tested for the added data collections. Existing Firebase and Cloudflare Worker settings are not included; no secrets are bundled.

Deployment:
1. Extract the ZIP.
2. Keep index.html, app.js and style.css in the same folder.
3. Upload/commit all three files to the GitHub Pages repository root.
4. Keep the existing Firebase project and Cloudflare Worker configuration.
