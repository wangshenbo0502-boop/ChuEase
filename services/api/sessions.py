import json
import time

from .database import event, iso, new_id, transaction
from .models import Command, NewSession
from .recommendations import CATALOG
from .rtc import close_room

ACTIVE = ("ready", "running", "paused")
ACTIVE_SQL = "state IN ('ready','running','paused')"
TOTAL_MS = 180_000
LEASE_SECONDS = 9


class ApiError(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message


def load_session(db, profile_id, session_id):
    row = db.execute("SELECT * FROM sessions WHERE id=? AND profile_id=?", (session_id, profile_id)).fetchone()
    if not row:
        raise ApiError(404, "not_found", "找不到这次练习。")
    return row


def active_session(db, profile_id):
    return db.execute(f"SELECT * FROM sessions WHERE profile_id=? AND {ACTIVE_SQL}", (profile_id,)).fetchone()


def snapshot(row):
    if row is None:
        return None
    return {
        "id": row["id"], "plan_id": row["plan_id"], "mode": row["mode"], "state": row["state"],
        "owner_device": row["owner_device"], "revision": row["revision"], "elapsed_ms": row["elapsed_ms"],
        "running_since": iso(row["running_since"]) if row["running_since"] is not None else None,
        "catalog_version": "2026.12.1", "server_time": iso(time.time()),
    }


def begin_session(db, actor, data: NewSession):
    profile, session_id = actor["profile_id"], new_id()
    row = db.execute(
        "SELECT * FROM recommendations WHERE profile_id=? AND id=?", (profile, data.recommendation_id)
    ).fetchone()
    if not row or row["expires"] <= time.time():
        raise ApiError(410, "expired", "推荐已过期，请重新选择。")
    options = {item["plan_id"]: item["modes"] for item in json.loads(row["choices"])}
    if data.plan_id not in CATALOG or data.mode not in options.get(data.plan_id, ()):
        raise ApiError(403, "not_offered", "请选择本次推荐中可用的方案和模式。")
    if active_session(db, profile):
        raise ApiError(409, "already_active", "已有一段练习，请先继续或结束。")
    db.execute(
        "INSERT INTO sessions VALUES(?,?,?,?,'ready',?,0,0,NULL,?)",
        (session_id, profile, data.plan_id, data.mode, actor["id"], time.time()),
    )
    event(db, profile, "session.changed", session_id, 0)
    return snapshot(load_session(db, profile, session_id))


def apply_command(db, actor, row, cmd: Command, tasks):
    action = cmd.action
    state, owner, revision = row["state"], row["owner_device"], row["revision"]
    profile = row["profile_id"]
    urgent = action in {"stop", "risk_stop"}
    if state not in ACTIVE:
        return snapshot(row)
    if not urgent:
        if owner != actor["id"]:
            raise ApiError(403, "not_owner", "请在当前控制设备上操作。")
        if revision != cmd.expected_revision:
            raise ApiError(409, "stale", "练习状态已更新，请刷新后重试。")
    now = time.time()
    elapsed = row["elapsed_ms"]
    if state == "running":
        delta = max(0, now - row["running_since"])
        if delta > LEASE_SECONDS and not urgent:
            raise ApiError(409, "lease_expired", "设备连接已超时，练习已暂停，请刷新后继续。")
        if delta <= LEASE_SECONDS:
            elapsed = min(TOTAL_MS, elapsed + round(delta * 1000))

    if urgent:
        state = "safety_stopped" if action == "risk_stop" else "stopped"
        if action == "risk_stop":
            db.execute("DELETE FROM recommendations WHERE profile_id=?", (profile,))
    elif action == "handoff":
        target = db.execute("SELECT id FROM devices WHERE profile_id=? AND id=? AND type!='android'",
                            (profile, cmd.target_device_id)).fetchone()
        if not target or target["id"] == owner:
            raise ApiError(422, "invalid_target", "请选择另一台已配对设备。")
        owner, state = target["id"], "paused"
    elif (action, state) in {("start", "ready"), ("resume", "paused")}:
        state = "running"
    elif action == "pause" and state == "running":
        state = "paused"
    elif action == "finish" and state == "running" and elapsed >= TOTAL_MS:
        state = "completed"
    elif action != "heartbeat" or state != "running":
        raise ApiError(409, "invalid_transition", "当前进度不允许这一操作。")

    # Heartbeats commit server-measured time without invalidating racing pause/stop intents.
    if action != "heartbeat":
        revision += 1
        event(db, profile, "session.changed", row["id"], revision)
    db.execute(
        "UPDATE sessions SET state=?,owner_device=?,revision=?,elapsed_ms=?,running_since=? WHERE id=?",
        (state, owner, revision, elapsed, now if state == "running" else None, row["id"]),
    )
    if state != "running" and row["mode"] == "voice":
        tasks.add_task(close_room, row["id"])
    return snapshot(load_session(db, profile, row["id"]))


def expire_leases():
    rooms = []
    with transaction(write=True) as db:
        rows = db.execute("SELECT * FROM sessions WHERE state='running' AND running_since<?",
                          (time.time() - LEASE_SECONDS,)).fetchall()
        for row in rows:
            db.execute("UPDATE sessions SET state='paused',running_since=NULL,revision=revision+1 WHERE id=?",
                       (row["id"],))
            event(db, row["profile_id"], "session.changed", row["id"], row["revision"] + 1)
            if row["mode"] == "voice":
                rooms.append(row["id"])
    for session_id in rooms:
        close_room(session_id)
