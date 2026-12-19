# Interface guide

[main.css](backend/public/css/main.css) defines the shared styles. Use the same header, footer and typography on list, detail, form and error pages.

- Use Calibri throughout the portal, including headings, totals, forms and code. Fall back to Carlito, Segoe UI, Arial or the system sans-serif. Use the fonts installed on the device.
- Use burgundy (#7a1f2e) for primary actions and dark burgundy (#5b1521) behind light counters. Set dark text (#1f1b1c) on paper (#f4f4f3). Pair status colours with words.
- Keep square corners. Limit content to 1140 px with 16 px side margins and 24 px between sections. Use thin dividers for groups of links.
- Mark the current navigation link and offer a skip link. Keep keyboard focus visible. At 720 px and below, stack the home page, wrap actions and keep wide tables scrollable inside their containers.
- Use a primary button for the main action. Label destructive actions explicitly. Give inputs visible labels and keep errors near the form. Use a GET form for filters.
- Open quick actions in native dialogs. Focus the first input and restore focus after Escape. Keep a standard page link available when scripts are disabled. Show success messages after redirects, and keep rejected editor values on the page.
- Run `npm run test:browser` in `backend` with Chrome installed. The browser suite checks widths of 360, 768 and 1440 px. Set `SCREENSHOT_DIR` to an external directory to save full-page captures.
