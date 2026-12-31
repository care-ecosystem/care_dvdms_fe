# care_dvdms_fe

CARE frontend plugin. PRs are reviewed by care_ci; the rules live in
`care-ecosystem/care_reviewer`. Keep this file under 60 lines — it is read on every review run.

## Identity
**These four do not all agree.** Only `PLUGIN_SLUG` is load-bearing — the host keys this
plugin's runtime config by it, and a registered name that does not match makes every config key
fall back to its default with no error and no warning.

- `PLUGIN_SLUG`: `care_dvdms_fe` — in `src/lib/constants.ts` (note: not `src/constants.ts`)
- vite `federation({ name })`: `care_dvdms` — controls shared-dep scope and the CSS global only
- manifest `plugin:`: `care_dvdms` — cosmetic
- `package.json` name: `care_dvdms_fe` — no runtime effect

Read the slug from `src/lib/constants.ts`. Do not infer it from the vite config or the manifest;
both say `care_dvdms` and both are wrong for that purpose.

## Entry points
`src/manifest.tsx` exposes:
- `components`: `FacilityHomeActions`
- `overrides`: `RequestOrderShow` → `RequestOrderShowDvdmsFooter`, priority 10, matched by route
  regex only (the condition sees the path, not the query string); the component decides whether
  the order is a DVDMS one. Must be **appended** to the deployment's
  `REACT_MFE_REGISTERED_COMPONENTS`, never assigned over it.
- `overrides`: `PrintRequestOrder` → `PrintRequestOrderDvdms`, priority 10, route regex only. Prints
  the DVDMS version for a DVDMS order with a submitted record order, otherwise renders core's print.
  Same rule: `PrintRequestOrder` must be appended to `REACT_MFE_REGISTERED_COMPONENTS`.
- `overrides`: `RequestOrderTable` → `RequestOrderTableDvdms`, priority 10, route regex matches only the
  external outgoing list. Renders core's table and adds a "Repeat order" menu to each row. Same rule:
  `RequestOrderTable` must be appended to `REACT_MFE_REGISTERED_COMPONENTS`.
- `overrides`: `AddItemsForm` → `AddItemsFormDvdms`, priority 10, route regex matches only the external
  outgoing order page. Shows the unsaved items of an order made with "Repeat order" for editing, otherwise
  renders core's form. Same rule: `AddItemsForm` must be appended to `REACT_MFE_REGISTERED_COMPONENTS`.
- The last two are gated on `REPEAT_ORDER_ENABLED` in `src/lib/constants.ts`, which is
  currently **false**, so they are not registered and "Repeat order" is off. The same flag
  hides the menu `RecordOrderTable` puts on the DVDMS record order rows — that is a second,
  separate entry point, easy to miss. Flip the flag to bring the whole feature back.
- `navItems`: DVDMS
- `routes` from `src/routes.tsx`

## Integrates with
- Backend plugin: `care_dvdms` (`/api/care_dvdms/`), which in turn talks to the external DVDMS
  system. Anything here that triggers an order or delivery write is on that path.
- Shared singletons in `vite.config.ts`: react, react-dom, react-i18next,
  @tanstack/react-query, @tanstack/react-router (core dropped raviger), sonner

## Deliberate deviations
- `LocationTypeIcons` (`src/types/location.ts`): `ro` is `DoorOpen`, not core's `Home`.
  Core maps ward, room and house all to `Home`, which made every location row look alike.
