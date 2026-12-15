# DIT STUDY [TEST]

A responsive student homework-sharing community starter for GitHub Pages.

## Included
- Community feed with homework, questions and resource posts
- Search by subject, course code, title and description
- Subject filter and latest/popular sorting
- Post composer with subject, course code, title, description, status, link and file picker
- Comments, likes, bookmarks, reports and a demo leaderboard
- My homework, saved posts, notifications placeholder and admin preview
- Dark mode and English/Bahasa Melayu UI toggle
- Mobile and desktop layouts

## Important: demo mode vs real multi-user website
The site runs immediately on GitHub Pages in **demo mode**. Demo posts, likes, bookmarks and accounts are saved in the current browser using `localStorage`. They are NOT shared with classmates and uploaded file bytes are NOT persisted.

For the real public sharing experience, use **Supabase**:
- Supabase Auth for secure user accounts
- Supabase Postgres for posts, comments, likes, bookmarks and reports
- Supabase Storage for image/PDF/Word attachments
- Row Level Security (RLS) so users can only edit their own posts and admins can moderate

GitHub Pages is static hosting. It cannot safely process passwords or store shared uploads by itself.

## Recommended setup
1. Create a Supabase project at https://supabase.com/.
2. In the Supabase SQL Editor, run `supabase-schema.sql`.
3. Create a Storage bucket named `homework-files` and set it to public if attachments should be publicly viewable. For a class-only/private setup, use a private bucket and signed URLs instead.
4. In `app.js`, set `SUPABASE_URL` and `SUPABASE_ANON_KEY` to the project's Project URL and anon/public key. The anon key is intended for browser use; never use the `service_role` key in frontend code.
5. Deploy this folder to a GitHub repository and enable GitHub Pages (Settings → Pages → Deploy from a branch → main → /root).

### Username and password
The included username/password screen is **demo-only**. It does not authenticate securely and is not suitable for a public production account system. For production, use Supabase Auth email/password and store a unique username in the `profiles` table. If you require login by username (not email), add a Supabase Edge Function that securely resolves username to the account email before calling Auth. Do not create a public password table or store raw passwords.

## Admin
The demo recognizes username `admin` with any password of 6+ characters to preview the admin panel. This is only a local UI preview, not real security. In production, assign admin roles through a trusted server-side process and enforce them in RLS policies.

## GitHub Pages
All paths are relative, so this project can be served from a GitHub Pages project site. No build step is required.

## Next production steps
The current starter's cloud connection is not yet wired to every UI action. The SQL schema is provided as the backend foundation; the JavaScript currently runs in local demo mode. Complete Supabase Auth, database queries, realtime notifications and Storage upload integration before announcing the site as a live class platform.
