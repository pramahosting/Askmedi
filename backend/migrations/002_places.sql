-- Australian suburbs / localities with coordinates, used for location dropdowns,
-- "near me" detection and distance search even where no listing exists yet.
CREATE TABLE IF NOT EXISTS au_localities (
  id        SERIAL PRIMARY KEY,
  locality  TEXT NOT NULL,
  state     TEXT NOT NULL,
  postcode  TEXT NOT NULL,
  lat       DOUBLE PRECISION NOT NULL,
  lng       DOUBLE PRECISION NOT NULL
);
CREATE INDEX IF NOT EXISTS au_localities_name ON au_localities (lower(locality) text_pattern_ops);
CREATE INDEX IF NOT EXISTS au_localities_postcode ON au_localities (postcode);
CREATE INDEX IF NOT EXISTS au_localities_state ON au_localities (state);
CREATE INDEX IF NOT EXISTS au_localities_geo ON au_localities (lat, lng);
