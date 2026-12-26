ALTER TABLE players ADD COLUMN avatar TEXT;
ALTER TABLE players ADD COLUMN session_hash TEXT;
ALTER TABLE players ADD COLUMN email_verified_at INTEGER;
CREATE UNIQUE INDEX players_session_hash ON players(session_hash);
CREATE TABLE match_results (
  id TEXT PRIMARY KEY NOT NULL,
  winner_id TEXT NOT NULL REFERENCES players(id),
  loser_id TEXT NOT NULL REFERENCES players(id),
  points INTEGER NOT NULL CHECK (points IN (1, 2))
) STRICT;
CREATE INDEX match_results_winner ON match_results(winner_id);
CREATE INDEX match_results_loser ON match_results(loser_id);
