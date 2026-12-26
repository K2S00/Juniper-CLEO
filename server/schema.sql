-- Every row belongs to one signed-in person. Holds no data itself.
CREATE TABLE IF NOT EXISTS users (email TEXT PRIMARY KEY, id TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces (owner TEXT PRIMARY KEY REFERENCES users(id), revision INTEGER NOT NULL DEFAULT 0, writer TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS records (owner TEXT NOT NULL REFERENCES users(id), area TEXT NOT NULL, id TEXT NOT NULL,
  body TEXT NOT NULL, revision INTEGER NOT NULL, PRIMARY KEY (owner, area, id)) WITHOUT ROWID;
