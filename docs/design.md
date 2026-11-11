# Shared interface design

All station screens use the tokens at the top of `public/styles.css`. Change
colors there rather than adding page-specific palettes or inline colors.

- Page: `--bg`; cards, inputs and menus: `--surface`.
- Headings and content: `--text`; supporting text: `--text-muted`.
- Primary actions and active navigation: `--accent` with `--on-accent` text.
- Selected options: `--selected` with an accent border or text.
- Borders: `--border`; input and secondary-button outlines: `--border-strong`.
- Warnings: `--alert-bg`, `--alert-border`, `--alert-text`.
- Errors: `--danger` and `--danger-bg`; positive results: `--positive`.
  Always retain a written status or icon so color is not the only signal.

Reuse `.card`, `.primary`, `.secondary`, `.text-button`, `.section-heading`,
`.form-grid`, `.form-actions`, `.table-card` and `.muted` before adding new
components. Shared cards use 20px padding and 14px corners; standard controls
use 10px corners and a 48px minimum height. Compact controls retain their
existing layouts for People and Reports. Focus outlines use `--focus`.

Keep the four Reports KPI cards in their existing order and format. Their
responsive layout remains four columns on desktop and two on smaller screens.
Station-specific layouts and print rules remain independent of the palette.

The browser theme color in `public/index.html` and the installable app colors
in `public/manifest.webmanifest` should match the shared palette. Bump the
cache version in `public/sw.js` when updating frontend assets, then rebuild.
