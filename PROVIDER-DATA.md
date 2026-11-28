# Loading real Australian providers

## Quick start (Windows)
1. Copy `load-providers.cmd` into your Askmedi folder and `backend/scripts/fetch-au-providers.js` into `backend/scripts/`.
2. Double-click `load-providers.cmd`. It stops Askmedi, downloads every state from OpenStreetMap
   (about 10 to 20 minutes), imports the listings, then starts Askmedi again.
   - One state only: `load-providers.cmd --states NSW`
   - Several: `load-providers.cmd --states NSW,VIC,QLD`
3. CSV copies land in `docs\data\providers\` (one per listing type). You can also upload these
   in Admin Console > Import instead of using `--load`.

Each state is downloaded in small map areas. Slow areas are split automatically, busy servers are
skipped for the next mirror, and finished areas are kept, so if a run is interrupted, running it again
carries on where it stopped (use `--refresh` to download everything again).

Running it again updates existing listings (same name and postcode) instead of duplicating them.
With a `DATABASE_URL` in `.env` it loads into that PostgreSQL database instead of the local one.

## What gets loaded
| OpenStreetMap tag | Askmedi type | Facility type / specialty |
|---|---|---|
| hospital | Medical facility | Public / Private hospital (from operator:type), beds, emergency |
| doctors, clinic, healthcare centre | Medical facility | Medical centre or Specialist clinic |
| doctors named "Dr First Last" | Doctor | from healthcare:speciality, default General Practice |
| dentist | Medical facility | Dentistry |
| laboratory, sample collection | Medical facility | Pathology |
| rehabilitation, dialysis, birthing centre, hospice | Medical facility | matching specialty |
| psychotherapist, counselling, OT, speech, audiology, optometry | Medical facility | Allied health clinic |
| alternative (acupuncture, chiro, naturopathy, TCM...), physio, podiatry, massage shops | Alternative treatment centre | from healthcare:speciality |

Fields filled where OSM has them: name, brand, street address, suburb, state, postcode
(missing ones filled from the bundled suburb list), map coordinates, phone, mobile, email,
website, Facebook, opening hours (in the summary), wheelchair access, beds.

Not covered by open data: alternative practitioners as individuals, medical tourism providers,
and ratings. Listings start with no ratings; Askmedi users rate them, and owners can claim them.

## Licence
OpenStreetMap data is (c) OpenStreetMap contributors under the ODbL. Show
"© OpenStreetMap contributors" linked to https://www.openstreetmap.org/copyright on the site
(for example in the footer) once this data is live.
