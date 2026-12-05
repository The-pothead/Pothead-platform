# The Pothead Platform

Private food truck preorder and pickup scheduling platform.

## Infrastructure
- GitHub: The-pothead/Pothead-platform (private)
- Vercel: the-pothead, V and L team (dedicated project), https://the-pothead.vercel.app/
- Supabase: Pothead-dec, project ref zwosrfdbjmdyieyorryt (dedicated database)
- Business timezone: America/Chicago; persist timestamps in UTC.

## Release 0.2
See docs/ROADMAP.md for milestone tracking. PH-010 project access, Git linkage, and direct database query verified 2026-12-05. Application runtime integration and automatic deployment remain to be tested.

## Security
Never commit credentials. Browser access is limited to authorized public data; server validates prices, capacity, identity and state transitions. Live payments remain disabled until explicit release gates are met.
