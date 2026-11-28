# Features, and how the legacy Askmedi maps to 2.0

The legacy app (ASP.NET MVC 5, SQL Server stored procedures, `AskMedi_VS2016`) kept each listing type in its own table with its own controller and views. Askmedi 2.0 has one `profiles` table with a `type` column, shared columns, and type-specific fields in `details` (JSONB). The fields per type are defined once in `backend/src/catalog.js`.

| Legacy | Askmedi 2.0 |
|---|---|
| Doctors (`DoctorController`, `*_dpd`) | type `doctor` |
| Medical facilities (`MedicalFacilityController`, `*_mfd`) | type `facility` |
| Alternative treatment centres (`AlternativeTreatmentController`, `*_atd`) | type `alt_centre` |
| Alternative treatment doctors (`AlternativeTreatmentDoctorController`, `*_atcd`) | type `alt_practitioner` |
| Medical tourism / agents (`TourismController`, `MedicalTourismController`, `*_mts`) | type `tourism` (with an "is agent" flag) |

## Public site
- Home: Askmedi logo and the original home-page video (mother and baby) behind the search, the original "How AskMedi Works" banner, browse by type, highly rated listings, provider call to action.
- Location: on the first visit the browser asks for the visitor's location and the nearest Australian suburb is filled in (remembered on that device). Country dropdown (Australia first, then every country), State/territory dropdown for Australia, and a suburb/postcode typeahead over 16,000+ Australian suburbs. Picking a suburb searches within 25 km, nearest first. "Use my location" button and a clear (x) button. Other countries filter by country plus an optional city.
- Mobile friendly: stacked search on phones, collapsed "Change" search bar on results, slide-down menu, full-screen Ask Medi and dialogs, scrollable admin tabs and tables. Checked on iPhone 13 and Pixel 7 sizes with no sideways scrolling.
- Search results: list and map (Leaflet/OpenStreetMap, no API key), filters (specialty, condition/procedure, gender, minimum rating, distance, accepting new patients, telehealth, verified, country for tourism), sort (best match, rating, reviews, nearest, name), paging. Premium and Standard listings rank higher (legacy `priority`).
- Profile page: header with badges (verified, premium), specialties, procedures and conditions, credentials and type-specific details (including tourism hotels nearby, sightseeing, connectivity, finance and insurance tie-ups), gallery, linked listings (doctor works at facility, practitioners at facility, partner doctors/hospitals), contact, map and directions, opening hours (legacy week-day work hours), mailing address, call-to-action button (paid plans).
- Ratings: category scores per type (doctor 8, facility 9, tourism 6, as in the legacy resource files), written review, helpful / not helpful votes, public replies from the provider, sort. One review per member per listing, editable.
- Medical tourism quote request (legacy `TourismQuote`), emailed to the provider and kept in their inbox.
- Add a listing (legacy "Add a doctor"): members suggest a listing; it is unpublished until an admin publishes it.
- Profile visit tracking (legacy `profiles_user_visits`).
- About, FAQ, Contact (stored and emailed), Privacy, Terms, Pricing.

## Accounts
- Register, sign in, sign out, email confirmation code, forgot / reset password, change password, two-step sign-in by emailed code (legacy `VerifyCode`/`SendCode`), lockout after 5 failed attempts, phone number on profile.
- Not carried over: Google/Facebook external sign-in and SMS phone verification. They need provider app registrations; add them later if wanted.

## Providers (owners)
- Claim a listing (legacy `ClaimProfileManage`): Basic (free, approved by admin or automatically), Standard and Premium (paid through PayPal, 12 months). Renew or upgrade; renewals extend from the current expiry. Claim log and payment log.
- My listings dashboard: plan and renewal date, rating, 30-day views, new quote requests.
- Edit everything about the listing, opening hours, profile photo, gallery (Standard+), call-to-action button (Standard+), "Draft with AI" for the biography.
- Reviews: see all reviews, reply publicly and/or email the reviewer privately (legacy `ReplyToUser`).
- Visits chart, quote request inbox (tourism).

## Admin Console
- Dashboard: users, reviews, revenue, pending claims, suggested listings, messages, 30-day views and reviews charts, listings by type and status, most viewed (legacy `DashBoard`, `ChartDetails`).
- Listings: search and filter by type/status/sample, create, edit all fields, link listings, rating report per listing; bulk publish/unpublish, hold/unhold, verify, release claim, delete/undelete, permanent delete of deleted ones (legacy Hold / Delete / UnDelete / PermanentDelete).
- Reviews: moderation (approve, hold, delete, restore), reply to the reviewer by email.
- Claims and payments: approve/reject claims, view payment log.
- Specialties, procedures and conditions, dropdown values (legacy Acronym variables): add, edit, hide, delete, restore, permanent delete.
- CSV import with *Check file* (dry run) for every listing type, specialties and conditions. It accepts the new templates and the legacy Askmedi CSV templates (`docs/legacy-csv-templates`). CSV export per type.
- Users (role, activate/deactivate), messages (contact form, quote requests), images, settings (AI, SMTP, PayPal, plans, moderation, site), audit log.

## AI (Groq via LangChain JS)
- **Ask Medi** assistant: understands a plain-language need, picks the listing type and specialty with structured output (tool calling), runs the directory search and shows matching listings. It flags emergencies (call 000) and never diagnoses.
- **Review summary**: summarises published reviews on a profile (cached for 7 days, refreshed after new reviews).
- **Draft with AI**: writes a factual biography draft for owners and admins from the listing's own details.
- The model and key are set in Admin Console. AI features hide themselves when no key is set.
