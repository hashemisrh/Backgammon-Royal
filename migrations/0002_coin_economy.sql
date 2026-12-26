ALTER TABLE players ADD COLUMN referral_code TEXT;
CREATE UNIQUE INDEX players_referral_code ON players(referral_code);

CREATE TABLE wallets (
    player_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id),
    balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0)
) STRICT;

CREATE TABLE coin_ledger (
    event_key TEXT NOT NULL,
    player_id TEXT NOT NULL REFERENCES players(id),
    amount INTEGER NOT NULL CHECK (amount <> 0),
    kind TEXT NOT NULL CHECK (kind IN ('stake', 'settlement', 'refund', 'daily', 'spin', 'referral')),
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (event_key, player_id)
) STRICT;
CREATE INDEX coin_ledger_player ON coin_ledger(player_id, created_at);

CREATE TABLE reward_claims (
    player_id TEXT NOT NULL REFERENCES players(id),
    reward_day TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('daily', 'spin')),
    slot INTEGER NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    PRIMARY KEY (player_id, reward_day, kind, slot),
    CHECK ((kind = 'daily' AND slot = 1) OR
           (kind = 'spin' AND slot IN (1, 2) AND amount BETWEEN 1000 AND 10000 AND amount % 1000 = 0))
) STRICT;

CREATE TABLE referrals (
    invited_id TEXT PRIMARY KEY NOT NULL REFERENCES players(id),
    inviter_id TEXT NOT NULL REFERENCES players(id),
    qualifying_match_id TEXT UNIQUE,
    rewarded_at INTEGER,
    CHECK (invited_id <> inviter_id),
    CHECK ((qualifying_match_id IS NULL) = (rewarded_at IS NULL))
) STRICT;

CREATE TABLE match_stakes (
    match_id TEXT PRIMARY KEY NOT NULL,
    player_one TEXT NOT NULL REFERENCES players(id),
    player_two TEXT NOT NULL REFERENCES players(id),
    stake INTEGER NOT NULL CHECK (stake > 0 AND stake <= 1000000000),
    status TEXT NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'refunded')),
    winner_id TEXT REFERENCES players(id),
    CHECK (player_one <> player_two),
    CHECK ((status = 'settled' AND winner_id IS NOT NULL AND winner_id IN (player_one, player_two))
        OR (status <> 'settled' AND winner_id IS NULL))
) STRICT;
