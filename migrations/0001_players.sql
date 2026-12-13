CREATE TABLE players (
    id TEXT PRIMARY KEY NOT NULL,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    display_name TEXT NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 40),
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
) STRICT;
