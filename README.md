# DNA Express LLC website

Static site for dnaexpressllc.com (English + Spanish) with one PHP quote-form handler.

- `public_html/` is the built site and is what gets uploaded to the host. Do not hand-edit it; run the generator.
- `src/` holds templates, copy and assets. `build/build.py` renders `src/` into `public_html/`.
- `server/` is code and config that live **outside** the web root on the host.

See `docs/DEVELOPMENT.md` for build and test commands.
