-- Askmedi schema. One "profiles" table holds all five listing types that the
-- legacy app kept in separate tables (doctor, medical facility, alternative
-- treatment centre, alternative practitioner, medical tourism provider).

CREATE TABLE IF NOT EXISTS users (
  id              SERIAL PRIMARY KEY,
  email           TEXT NOT NULL UNIQUE,
  name            TEXT NOT NULL DEFAULT '',
  password_hash   TEXT NOT NULL,
  role            TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','owner','admin')),
  email_verified  BOOLEAN NOT NULL DEFAULT FALSE,
  two_factor      BOOLEAN NOT NULL DEFAULT FALSE,
  phone           TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  failed_logins   INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  last_login_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS auth_codes (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     TEXT NOT NULL CHECK (purpose IN ('verify','reset','2fa')),
  code_hash   TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used_at     TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_codes_user ON auth_codes(user_id, purpose);

CREATE TABLE IF NOT EXISTS settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL DEFAULT '',
  is_secret   BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Specialties master. group_types lists the profile types the specialty applies to.
CREATE TABLE IF NOT EXISTS specialties (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  plural       TEXT,
  title        TEXT,
  image        TEXT,
  group_types  TEXT[] NOT NULL DEFAULT '{doctor}',
  sort         INTEGER NOT NULL DEFAULT 0,
  is_pub       BOOLEAN NOT NULL DEFAULT TRUE,
  is_del       BOOLEAN NOT NULL DEFAULT FALSE
);

-- Procedures (P) and conditions (C) master.
CREATE TABLE IF NOT EXISTS conditions (
  id           SERIAL PRIMARY KEY,
  name         TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'P' CHECK (kind IN ('P','C')),
  group_types  TEXT[] NOT NULL DEFAULT '{doctor,facility,alt_centre,alt_practitioner,tourism}',
  is_pub       BOOLEAN NOT NULL DEFAULT TRUE,
  is_del       BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (name, kind)
);

-- "Acronym variables": admin-managed dropdown values (billing options, facility types, languages...).
CREATE TABLE IF NOT EXISTS lookups (
  id           SERIAL PRIMARY KEY,
  group_key    TEXT NOT NULL,
  value        TEXT NOT NULL,
  label        TEXT NOT NULL,
  description  TEXT,
  sort         INTEGER NOT NULL DEFAULT 0,
  is_pub       BOOLEAN NOT NULL DEFAULT TRUE,
  is_del       BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (group_key, value)
);

CREATE TABLE IF NOT EXISTS profiles (
  id                      SERIAL PRIMARY KEY,
  type                    TEXT NOT NULL CHECK (type IN ('doctor','facility','alt_centre','alt_practitioner','tourism')),
  name                    TEXT NOT NULL,
  first_name              TEXT,
  middle_name             TEXT,
  last_name               TEXT,
  gender                  TEXT,
  trading_name            TEXT,
  abn                     TEXT,
  primary_practice        TEXT,
  specialty_id            INTEGER REFERENCES specialties(id) ON DELETE SET NULL,
  summary                 TEXT,
  biography               TEXT,
  email                   TEXT,
  email2                  TEXT,
  phone                   TEXT,
  phone2                  TEXT,
  website                 TEXT,
  twitter                 TEXT,
  facebook                TEXT,
  building                TEXT,
  level_number            TEXT,
  unit_number             TEXT,
  street_number           TEXT,
  street                  TEXT,
  suburb                  TEXT,
  state                   TEXT,
  postcode                TEXT,
  country                 TEXT DEFAULT 'Australia',
  lat                     DOUBLE PRECISION,
  lng                     DOUBLE PRECISION,
  mailing                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  details                 JSONB NOT NULL DEFAULT '{}'::jsonb,
  photo_url               TEXT,
  accepting_new_patients  BOOLEAN,
  telehealth              BOOLEAN,
  is_verified             BOOLEAN NOT NULL DEFAULT FALSE,
  call_for_action_title   TEXT,
  call_for_action_url     TEXT,
  plan                    TEXT,
  claimed_by              INTEGER REFERENCES users(id) ON DELETE SET NULL,
  claim_expires_at        TIMESTAMPTZ,
  priority                INTEGER NOT NULL DEFAULT 0,
  rating_count            INTEGER NOT NULL DEFAULT 0,
  rating_avg              NUMERIC(4,2) NOT NULL DEFAULT 0,
  rating_scores           JSONB NOT NULL DEFAULT '{}'::jsonb,
  ai_summary              TEXT,
  ai_summary_at           TIMESTAMPTZ,
  is_sample               BOOLEAN NOT NULL DEFAULT FALSE,
  is_pub                  BOOLEAN NOT NULL DEFAULT TRUE,
  is_hld                  BOOLEAN NOT NULL DEFAULT FALSE,
  is_del                  BOOLEAN NOT NULL DEFAULT FALSE,
  del_reason              TEXT,
  created_by              INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ NOT NULL DEFAULT now(),
  search_doc              TEXT NOT NULL DEFAULT '',
  search                  TSVECTOR GENERATED ALWAYS AS (to_tsvector('english', search_doc)) STORED
);
CREATE INDEX IF NOT EXISTS profiles_type ON profiles(type) WHERE NOT is_del;
CREATE INDEX IF NOT EXISTS profiles_search ON profiles USING GIN(search);
CREATE INDEX IF NOT EXISTS profiles_loc ON profiles(lat, lng);
CREATE INDEX IF NOT EXISTS profiles_suburb ON profiles(lower(suburb));

CREATE TABLE IF NOT EXISTS profile_specialties (
  profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  specialty_id  INTEGER NOT NULL REFERENCES specialties(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, specialty_id)
);

CREATE TABLE IF NOT EXISTS profile_conditions (
  profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  condition_id  INTEGER NOT NULL REFERENCES conditions(id) ON DELETE CASCADE,
  PRIMARY KEY (profile_id, condition_id)
);

-- Doctor works at facility, tourism partner doctors / hospitals, etc. (undirected)
CREATE TABLE IF NOT EXISTS profile_links (
  a_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  b_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  PRIMARY KEY (a_id, b_id),
  CHECK (a_id < b_id)
);

CREATE TABLE IF NOT EXISTS working_hours (
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  weekday     SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_time  TEXT,
  end_time    TEXT,
  is_holiday  BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (profile_id, weekday)
);

CREATE TABLE IF NOT EXISTS ratings (
  id          SERIAL PRIMARY KEY,
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scores      JSONB NOT NULL DEFAULT '{}'::jsonb,
  overall     NUMERIC(4,2) NOT NULL DEFAULT 0,
  comment     TEXT,
  likes       INTEGER NOT NULL DEFAULT 0,
  dislikes    INTEGER NOT NULL DEFAULT 0,
  is_pub      BOOLEAN NOT NULL DEFAULT TRUE,
  is_hld      BOOLEAN NOT NULL DEFAULT FALSE,
  is_del      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (profile_id, user_id)
);

CREATE TABLE IF NOT EXISTS rating_votes (
  rating_id  INTEGER NOT NULL REFERENCES ratings(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vote       SMALLINT NOT NULL CHECK (vote IN (-1, 1)),
  PRIMARY KEY (rating_id, user_id)
);

CREATE TABLE IF NOT EXISTS rating_replies (
  id            SERIAL PRIMARY KEY,
  rating_id     INTEGER NOT NULL REFERENCES ratings(id) ON DELETE CASCADE,
  profile_id    INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  from_user_id  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  subject       TEXT,
  message       TEXT NOT NULL,
  is_public     BOOLEAN NOT NULL DEFAULT TRUE,
  emailed       BOOLEAN NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS profile_visits (
  id          BIGSERIAL PRIMARY KEY,
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ip          TEXT,
  source      TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profile_visits_profile ON profile_visits(profile_id, created_at);

CREATE TABLE IF NOT EXISTS profile_images (
  id          SERIAL PRIMARY KEY,
  profile_id  INTEGER REFERENCES profiles(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  mime        TEXT NOT NULL,
  size        INTEGER NOT NULL,
  data        BYTEA NOT NULL,
  is_photo    BOOLEAN NOT NULL DEFAULT FALSE,
  created_by  INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS claims (
  id               SERIAL PRIMARY KEY,
  profile_id       INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan             TEXT NOT NULL CHECK (plan IN ('basic','standard','premium')),
  status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','expired','cancelled','rejected')),
  started_at       TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ,
  renewed_at       TIMESTAMPTZ,
  is_renewal       BOOLEAN NOT NULL DEFAULT FALSE,
  note             TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS claims_profile ON claims(profile_id);

CREATE TABLE IF NOT EXISTS payments (
  id           SERIAL PRIMARY KEY,
  claim_id     INTEGER REFERENCES claims(id) ON DELETE SET NULL,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  profile_id   INTEGER REFERENCES profiles(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('claim','renewal')),
  plan         TEXT NOT NULL,
  amount       NUMERIC(10,2) NOT NULL,
  currency     TEXT NOT NULL DEFAULT 'AUD',
  gateway      TEXT NOT NULL,
  gateway_ref  TEXT,
  status       TEXT NOT NULL DEFAULT 'created',
  details      JSONB NOT NULL DEFAULT '{}'::jsonb,
  error        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS quotes (
  id          SERIAL PRIMARY KEY,
  profile_id  INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  phone       TEXT,
  country     TEXT,
  treatment   TEXT,
  travel_date TEXT,
  message     TEXT,
  status      TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','replied','closed')),
  reply       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id          SERIAL PRIMARY KEY,
  name        TEXT NOT NULL,
  email       TEXT NOT NULL,
  subject     TEXT,
  message     TEXT NOT NULL,
  handled     BOOLEAN NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  target      TEXT,
  details     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
