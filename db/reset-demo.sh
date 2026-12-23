#!/usr/bin/env bash
set -euo pipefail

# Idempotently prepares the local Docker Postgres DB for a fresh viva demo.
# Works safely on both fresh volumes and older existing volumes.
CONTAINER="${POSTGRES_CONTAINER:-simoffice-postgres}"
DB_USER="${POSTGRES_USER:-postgres}"
DB_NAME="${POSTGRES_DB:-simoffice}"

echo "Resetting DEMO01 state in ${CONTAINER}/${DB_NAME}..."
docker exec -i "${CONTAINER}" psql -U "${DB_USER}" -d "${DB_NAME}" -v ON_ERROR_STOP=1 <<'SQL'
ALTER TABLE teams ADD COLUMN IF NOT EXISTS fix_revealed_at TIMESTAMPTZ NULL;

CREATE TABLE IF NOT EXISTS sandbox_files (
    env_id      TEXT NOT NULL,
    path        TEXT NOT NULL,
    content     TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (env_id, path)
);

-- Ensure DEMO01 is active and accepts unlimited fresh student joins
UPDATE sessions
SET status = 'active', max_roster_size = NULL
WHERE join_code = 'DEMO01';

-- Clear stale verification runs so checks reset cleanly to PENDING
DELETE FROM verification_runs
WHERE team_id IN (
  SELECT t.id FROM teams t JOIN sessions s ON s.id = t.session_id WHERE s.join_code = 'DEMO01'
);

-- Reset DEMO01 teams back to in_progress so live verification flips them to resolved
UPDATE teams t
SET outcome_state = 'in_progress', fix_revealed_at = NULL
FROM sessions s
WHERE t.session_id = s.id AND s.join_code = 'DEMO01';

-- Clear saved sandbox files for DEMO01 so opening a workstation re-seeds fresh buggy code
DELETE FROM sandbox_files
WHERE env_id IN (
  SELECT ei.provider_ref
  FROM environment_instances ei
  JOIN teams t ON t.id = ei.team_id
  JOIN sessions s ON s.id = t.session_id
  WHERE s.join_code = 'DEMO01'
);

-- Ensure returning demo student (Demo Engineer / DEMO-42) exists in DEMO01's class
INSERT INTO roster_entries (class_id, display_name, roster_passcode_hash, appearance, last_seen_at)
SELECT s.class_id,
       'Demo Engineer',
       '$2b$10$co36zWtsjbUJv1T5wJo/kute8QvGKSegOXiQ7j8SFRqRHG25CEgmK',
       '{"colorScheme":"ocean-teal"}'::jsonb,
       now()
FROM sessions s
WHERE s.join_code = 'DEMO01'
  AND NOT EXISTS (
    SELECT 1 FROM roster_entries r
    WHERE r.class_id = s.class_id AND r.display_name = 'Demo Engineer'
  );
SQL

echo "Done! DEMO01 is reset and ready (Student: DEMO01 / Demo Engineer + DEMO-42, Teacher: teacher@simoffice.edu / Password123!)."
