# Rebuild log

Branch: `rebuild-live-ui` (from `main` `5e4a300`). Not pushed. Live site and production data were not modified.

## Gap checklist (2026-11-06)

Live reference: https://lasa22.grok.me (empty book, read-only). Nav verified: Home, Field, Stock, Apply, Plan, Data. Plan empty state is `plan-page` with heading "Plan" and "No field yet" (`#soil`).

| Gap | Status |
|---|---|
| Plan tab, phenology rail, budget math, local weather stores | Done on this branch |
| Weather hub (`#wx` frost/spray/rain/ET/GDD/wetness) | Not started. Forecast client exists; hub UI does not |
| Data-tab stage advance | Not started. `advanceFrom` exists; Data screen is not wired |
| Stock cabinets (search, Unsorted, + Cabinet, Shelf) | Done on this branch. Tank sheet and spray logs still not started |
| Export / restore | Not started |
| `migrations/0014_book_snapshots.sql` | Missing. Not invented. Persistence of Plan inputs is device `localStorage` only (`fv.soil.budget.inputs.v1`, `fv.pheno.display.v1`, `fv.wx.module.v1`) |

## Completed

- Reused the labeled Plan reconstruction from `81c7c5d` (files only, not a branch merge): `plan-screen.tsx`, `plan-budget.ts`, `phenology.ts`, `wx-forecast.ts`, `wx-module.ts`, `plan-weather.css`, `plan-restore.test.ts`. Wired the `soil` tab to `PlanScreen` and labelled it Plan.
- Narrow screens wrap the water row so the forecast note does not cover the run prompt. Live CSS has no `.plan-note` rule; the 48px flex row collided at 390px.
- `node --experimental-strip-types --test src/lib/field/plan-restore.test.ts`: 15/15 pass. Includes live numbers N cap 32.8 lb and Bloom pace 17.4 lb. No network.
- `tsc --noEmit`: 128 errors, same count as the handoff baseline. None are in the new Plan files. The `field-app.tsx` errors are the pre-existing ones (around lines 2039–3524).
- `npm run build`: succeeded, including the water-row CSS tweak. `db:migrate` skipped because `DATABASE_URL` is unset.
- Local empty Plan matches live: heading "Plan", "No field yet".
- Local sample field only (not created on grok.me): Bloom budget shows N 17.4 lb, B and Cu "no data", confidence "Basic / Add last harvest weight", water prompt "Add emitter flow + spacing". Sulfur, zinc, manganese, and iron show 0 lb. The reconstruction notes call that a known live defect, kept on purpose.
- Stock tab now uses the live cabinet grid instead of the old inventory dashboard. Empty live Stock is "0 products · 0 cabinets", search, Unsorted, and + Cabinet. Local sample data shows Foliar 3, Soil amend. 2, Biologicals 0, Irrigation 0, Unsorted 0 new. Cabinets stay in this browser (`fieldview.stock.cabinets.v1`). Shelf still opens the older product list. `src/lib/stock/cabinets.test.ts`: 2/2 pass.

## Uncertainty

- Filled Plan, water, and phenology UI were not opened on the live site. That needs a field, and this pass did not create live data.
- Server persistence of the Plan budget is not established. This feature stores inputs in the browser only.
