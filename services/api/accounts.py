"""Password operations for a profile. Credentials never enter command replay storage."""
import hashlib
import hmac
import secrets
import time

from .database import digest
from .sessions import ApiError


def derive(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=2**15, r=8, p=3, maxmem=64 * 1024**2)


def create(db, profile, username, password):
    if db.execute("SELECT 1 FROM accounts WHERE username=?", (username,)).fetchone():
        raise ApiError(409, "duplicate", "该账号名已被使用，请登录或换一个名称。")
    salt = secrets.token_bytes(16)
    db.execute("INSERT INTO accounts VALUES(?,?,?,?)", (profile, username, salt, derive(password, salt)))


def verify(db, username, password, host):
    now = time.time()
    scopes = [(digest("name:" + username), 6), (digest("host:" + host), 30)]
    for scope, limit in scopes:
        if db.execute("SELECT 1 FROM auth_failures WHERE scope=? AND expires>? AND failures>=?",
                      (scope, now, limit)).fetchone():
            raise ApiError(429, "retry_later", "尝试次数过多，请稍后再试。")
    account = db.execute("SELECT * FROM accounts WHERE username=?", (username,)).fetchone()
    candidate = derive(password, account["salt"] if account else bytes(16))
    if not account or not hmac.compare_digest(candidate, account["password_hash"]):
        for scope, _ in scopes:
            db.execute("DELETE FROM auth_failures WHERE scope=? AND expires<=?", (scope, now))
            db.execute("INSERT INTO auth_failures VALUES(?,1,?) ON CONFLICT(scope) "
                       "DO UPDATE SET failures=failures+1", (scope, now + 300))
        # Called before any profile changes. Retain failed attempts across request rollback.
        db.commit()
        raise ApiError(403, "invalid_credentials", "账号或密码不正确。")
    db.execute("DELETE FROM auth_failures WHERE scope=?", (scopes[0][0],))
    return account["profile_id"]


def replace_password(db, profile, password):
    salt = secrets.token_bytes(16)
    db.execute("UPDATE accounts SET salt=?,password_hash=? WHERE profile_id=?",
               (salt, derive(password, salt), profile))
