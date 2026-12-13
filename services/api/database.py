"""Single-file transactional store for the local dual-device server."""
import hashlib
import json
import os
import secrets
import sqlite3
import time
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

from .models import Prefs

SCHEMA = """
CREATE TABLE IF NOT EXISTS profiles (
 id TEXT PRIMARY KEY, mode TEXT NOT NULL, prefs TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS accounts (
 profile_id TEXT PRIMARY KEY REFERENCES profiles ON DELETE CASCADE,
 username TEXT NOT NULL UNIQUE, salt BLOB NOT NULL, password_hash BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS auth_failures (
 scope TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 name TEXT NOT NULL, type TEXT NOT NULL, token_hash TEXT UNIQUE NOT NULL, created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS pair_codes (
 token_hash TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS observations (
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 source TEXT NOT NULL, origin TEXT NOT NULL, source_key TEXT NOT NULL,
 at REAL NOT NULL, body TEXT NOT NULL, UNIQUE(profile_id, source, origin, source_key)
);
CREATE TABLE IF NOT EXISTS recommendations (
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 expires REAL NOT NULL, choices TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 plan_id TEXT NOT NULL, mode TEXT NOT NULL, state TEXT NOT NULL, owner_device TEXT NOT NULL,
 revision INTEGER NOT NULL, elapsed_ms INTEGER NOT NULL, running_since REAL, created REAL NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS single_active_session ON sessions(profile_id)
 WHERE state IN ('ready','running','paused');
CREATE TABLE IF NOT EXISTS feedback (
 session_id TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
 rating TEXT NOT NULL, at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS commands (
 profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 device_id TEXT NOT NULL, route TEXT NOT NULL, key_hash TEXT NOT NULL,
 request_hash TEXT NOT NULL, response TEXT NOT NULL, at REAL NOT NULL,
 PRIMARY KEY(profile_id,device_id,route,key_hash)
);
CREATE TABLE IF NOT EXISTS events (
 seq INTEGER PRIMARY KEY AUTOINCREMENT, profile_id TEXT NOT NULL REFERENCES profiles ON DELETE CASCADE,
 name TEXT NOT NULL, data TEXT NOT NULL, at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS events_cursor ON events(profile_id,seq);
CREATE INDEX IF NOT EXISTS session_history ON sessions(profile_id,created);
CREATE INDEX IF NOT EXISTS observations_by_date ON observations(profile_id,at);
CREATE INDEX IF NOT EXISTS event_retention ON events(at);
CREATE INDEX IF NOT EXISTS command_retention ON commands(at);
PRAGMA user_version = 2;
"""


def database_path():
    return Path(os.getenv("CHUEASE_DB", Path(__file__).parent / "data" / "chuease.sqlite3"))


@contextmanager
def transaction(*, write=False):
    # FastAPI can resume a sync dependency on another worker. Each request owns
    # its connection exclusively and uses it sequentially.
    db = sqlite3.connect(database_path(), timeout=10, isolation_level=None, check_same_thread=False)
    db.row_factory = sqlite3.Row
    try:
        db.execute("PRAGMA foreign_keys = ON")
        db.execute("BEGIN IMMEDIATE" if write else "BEGIN")
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


def initialize():
    database_path().parent.mkdir(parents=True, exist_ok=True)
    with transaction(write=True) as db:
        db.executescript(SCHEMA)


def new_id():
    return secrets.token_hex(16)


def digest(value: str):
    return hashlib.sha256(value.encode()).hexdigest()


def iso(epoch: float):
    return datetime.fromtimestamp(epoch, UTC).isoformat(timespec="milliseconds")


def event(db, profile_id, name, item_id, revision=None):
    payload = {"id": item_id}
    if revision is not None:
        payload["revision"] = revision
    db.execute("INSERT INTO events(profile_id,name,data,at) VALUES(?,?,?,?)",
               (profile_id, name, json.dumps(payload), time.time()))


def create_identity(db, data):
    profile_id, device_id, key = new_id(), new_id(), secrets.token_urlsafe(32)
    db.execute("INSERT INTO profiles VALUES(?,?,?)", (profile_id, data.profile_mode, Prefs().model_dump_json()))
    db.execute("INSERT INTO devices VALUES(?,?,?,?,?,?)",
               (device_id, profile_id, data.name, data.type, digest(key), time.time()))
    return key


def find_device(db, token):
    return db.execute(
        "SELECT d.id,d.name,d.type,d.profile_id,p.mode,p.prefs,a.username FROM devices d "
        "JOIN profiles p ON p.id=d.profile_id LEFT JOIN accounts a ON a.profile_id=p.id "
        "WHERE d.token_hash=?", (digest(token),)
    ).fetchone()


def prune(db, now):
    db.execute("DELETE FROM auth_failures WHERE expires<=?", (now,))
    db.execute("DELETE FROM events WHERE at<?", (now - 86400,))
    db.execute("DELETE FROM commands WHERE at<?", (now - 86400,))
    db.execute("DELETE FROM pair_codes WHERE expires<=?", (now,))
    db.execute("DELETE FROM recommendations WHERE expires<=?", (now,))
