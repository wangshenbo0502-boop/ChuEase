"""Same-origin ChuEase API. Run from the repository root with uvicorn services.api.main:app."""
import asyncio
import hmac
import json
import os
import secrets
import time
from contextlib import asynccontextmanager, suppress
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from functools import wraps
from pathlib import Path
from sqlite3 import Connection, Row
from typing import Annotated
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import BackgroundTasks, Depends, FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles

from . import accounts, models, rtc, sessions
from .database import create_identity, digest, event, find_device, initialize, iso, new_id, prune, transaction
from .recommendations import decide
from .sessions import ApiError, active_session, load_session, snapshot

COOKIE = "cy_device"
WEEK = 7 * 86400


async def maintain():
    counter = 0
    while True:
        await asyncio.sleep(1)
        await asyncio.to_thread(sessions.expire_leases)
        counter = (counter + 1) % 300
        if counter == 0:
            await asyncio.to_thread(cleanup)


def cleanup():
    with transaction(write=True) as db:
        prune(db, time.time())


@asynccontextmanager
async def lifespan(_app):
    initialize()
    cleanup()
    sessions.expire_leases()
    task = asyncio.create_task(maintain())
    try:
        yield
    finally:
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task


app = FastAPI(title="杵韵·轻养", lifespan=lifespan)


@app.exception_handler(ApiError)
async def api_error(_request: Request, error: ApiError):
    return JSONResponse({"code": error.code, "message": error.message, "request_id": new_id()},
                        status_code=error.status)


@app.exception_handler(RequestValidationError)
async def input_error(request: Request, _error: RequestValidationError):
    return await api_error(request, ApiError(422, "invalid_payload", "请检查输入的字段、数值与时间格式。"))


def require_origin(request: Request):
    origin = request.headers.get("origin")
    allowed = os.getenv("PUBLIC_ORIGIN") or str(request.base_url)
    if origin and origin.rstrip("/") != allowed.rstrip("/"):
        raise ApiError(403, "origin", "请使用当前站点完成操作。")


def key_for(request: Request):
    key = request.headers.get("idempotency-key", "").strip()
    if not key or len(key) > 200:
        raise ApiError(422, "request_key", "请提供有效的 Idempotency-Key。")
    return digest(key)


def extract_token(request: Request):
    authorization = request.headers.get("authorization", "")
    if authorization.startswith("Bearer "):
        return authorization[7:], True
    return request.cookies.get(COOKIE, ""), False


def require_actor(db, token):
    actor = find_device(db, token)
    if not actor:
        raise ApiError(401, "unauthorized", "请重新建立设备身份。")
    return actor


def csrf(token):
    return digest("csrf:" + token)


@dataclass
class Client:
    db: Connection
    actor: Row
    request: Request
    token: str

    @property
    def profile(self):
        return self.actor["profile_id"]

    def identity(self):
        return {
            "username": self.actor["username"],
            "device": {k: self.actor[k] for k in ("id", "type", "name")},
            "profile_id": self.profile, "profile_mode": self.actor["mode"], "csrf_token": csrf(self.token),
        }


def authenticated(request: Request):
    write = request.method != "GET"
    key, bearer = extract_token(request)
    if write:
        require_origin(request)
        key_for(request)
    with transaction(write=write) as db:
        actor = require_actor(db, key)
        if write and not bearer:
            supplied = request.headers.get("x-csrf-token", "")
            if not hmac.compare_digest(csrf(key), supplied):
                raise ApiError(403, "csrf", "页面凭证已过期，请刷新。")
        yield Client(db, actor, request, key)


Auth = Annotated[Client, Depends(authenticated)]


def committed(handler):
    """Release the SQLite writer before the response, regardless of FastAPI's dependency teardown order."""
    @wraps(handler)
    def wrapped(*args, **kwargs):
        result = handler(*args, **kwargs)
        kwargs["client"].db.commit()
        return result
    return wrapped


def idempotent(handler):
    """Scope cached responses to the authenticated device, profile, path and request body."""
    @wraps(handler)
    def wrapped(*args, **kwargs):
        client = kwargs["client"]
        data = kwargs["data"]
        db = client.db
        scope = (client.profile, client.actor["id"], client.request.url.path, key_for(client.request))
        fingerprint = digest(data.model_dump_json(exclude_unset=True))
        found = db.execute(
            "SELECT * FROM commands WHERE profile_id=? AND device_id=? AND route=? AND key_hash=?", scope,
        ).fetchone()
        if found:
            if found["request_hash"] != fingerprint:
                raise ApiError(409, "key_conflict", "同一请求编号对应的内容已改变。")
            return json.loads(found["response"])
        result = handler(*args, **kwargs)
        db.execute("INSERT INTO commands VALUES(?,?,?,?,?,?,?)",
                   (*scope, fingerprint, json.dumps(result, ensure_ascii=False), time.time()))
        return result
    return committed(wrapped)


@app.post("/v1/devices", status_code=201)
def register(data: models.NewDevice, request: Request, response: Response):
    require_origin(request)
    key = key_for(request)
    if data.profile_mode == "demo" and os.getenv("DEMO_ENABLED", "true").lower() in {"0", "false", "no"}:
        raise ApiError(403, "demo_disabled", "当前服务已关闭模拟模式。")
    token, _ = extract_token(request)
    with transaction(write=True) as db:
        previous = find_device(db, token)
        if previous:
            record = db.execute(
                "SELECT request_hash FROM commands WHERE device_id=? AND route='/v1/devices' AND key_hash=?",
                (previous["id"], key),
            ).fetchone()
            if record:
                if record["request_hash"] != digest(data.model_dump_json()):
                    raise ApiError(409, "key_conflict", "请求编号已使用。")
            return Client(db, previous, request, token).identity()
        access = create_identity(db, data)
        actor = require_actor(db, access)
        client = Client(db, actor, request, access)
        db.execute("INSERT INTO commands VALUES(?,?, '/v1/devices',?,?, '{}',?)",
                   (client.profile, actor["id"], key, digest(data.model_dump_json()), time.time()))
        result = client.identity()
        if data.type == "android" and not request.headers.get("origin"):
            result["access_token"] = access
        else:
            set_access_cookie(request, response, access)
        return result


def set_access_cookie(request, response, token):
    secure = (os.getenv("PUBLIC_ORIGIN") or str(request.url)).startswith("https://")
    response.set_cookie(COOKIE, token, httponly=True, secure=secure, samesite="lax",
                        max_age=90 * 86400, path="/")


def require_web(client: Client, signed_in: bool):
    if extract_token(client.request)[1] or client.actor["type"] == "android":
        raise ApiError(403, "web_only", "请从网页端管理账号。")
    if bool(client.actor["username"]) != signed_in:
        raise ApiError(409, "identity_changed", "登录状态已变化，请刷新后重新操作。")


def verify_password(client: Client, username: str, password: str):
    host = client.request.client.host if client.request.client else ""
    return accounts.verify(client.db, username, password, host)


def rotate(client: Client, response: Response):
    token = secrets.token_urlsafe(32)
    client.db.execute("UPDATE devices SET token_hash=? WHERE id=?", (digest(token), client.actor["id"]))
    set_access_cookie(client.request, response, token)
    return Client(client.db, require_actor(client.db, token), client.request, token).identity()


def check_owner(client: Client):
    current = active_session(client.db, client.profile)
    if current and current["owner_device"] == client.actor["id"]:
        raise ApiError(409, "active_device", "请先结束或交接当前设备的练习。")


def switch_profile(client: Client, target: str):
    db = client.db
    check_owner(client)
    db.execute("UPDATE devices SET profile_id=? WHERE id=?", (target, client.actor["id"]))
    if not client.actor["username"] and not db.execute(
        "SELECT 1 FROM devices WHERE profile_id=?", (client.profile,)
    ).fetchone():
        db.execute("DELETE FROM profiles WHERE id=?", (client.profile,))
    else:
        event(db, client.profile, "device.changed", client.actor["id"])
    event(db, target, "device.changed", client.actor["id"])


@app.post("/v1/account/register")
@committed
def create_account(client: Auth, data: models.Credentials, response: Response):
    require_web(client, False)
    accounts.create(client.db, client.profile, data.username, data.password)
    client.db.execute("DELETE FROM pair_codes WHERE profile_id=?", (client.profile,))
    event(client.db, client.profile, "device.changed", client.actor["id"])
    return rotate(client, response)


@app.post("/v1/account/login")
@committed
def login(client: Auth, data: models.Login, response: Response):
    require_web(client, False)
    target = verify_password(client, data.username, data.password)
    if not data.confirm_switch and client.db.execute(
        "SELECT 1 FROM observations WHERE profile_id=? UNION ALL SELECT 1 FROM sessions WHERE profile_id=? LIMIT 1",
        (client.profile, client.profile),
    ).fetchone():
        raise ApiError(409, "guest_data", "本机访客档案有记录，请先注册保留，或确认放弃后再登录。")
    switch_profile(client, target)
    return rotate(client, response)


@app.post("/v1/account/logout", status_code=204)
@committed
def logout(client: Auth, response: Response):
    require_web(client, True)
    check_owner(client)
    client.db.execute("DELETE FROM devices WHERE id=?", (client.actor["id"],))
    client.db.execute("DELETE FROM pair_codes WHERE profile_id=?", (client.profile,))
    event(client.db, client.profile, "device.changed", client.actor["id"])
    response.delete_cookie(COOKIE)


@app.put("/v1/account/password")
@committed
def change_password(client: Auth, data: models.ChangePassword, response: Response):
    require_web(client, True)
    verify_password(client, client.actor["username"], data.password)
    if data.password == data.new_password:
        raise ApiError(422, "same_password", "新密码需要与原密码不同。")
    current = active_session(client.db, client.profile)
    if current and current["owner_device"] != client.actor["id"]:
        raise ApiError(409, "active_device", "请先结束另一台设备的练习。")
    accounts.replace_password(client.db, client.profile, data.new_password)
    client.db.execute("DELETE FROM devices WHERE profile_id=? AND id!=?", (client.profile, client.actor["id"]))
    client.db.execute("DELETE FROM pair_codes WHERE profile_id=?", (client.profile,))
    event(client.db, client.profile, "device.changed", client.actor["id"])
    return rotate(client, response)


@app.get("/v1/me")
def me(client: Auth):
    return client.identity()


@app.get("/v1/devices")
def devices(client: Auth):
    return [dict(row) for row in client.db.execute(
        "SELECT id,name,type FROM devices WHERE profile_id=? ORDER BY created", (client.profile,)
    )]


@app.post("/v1/pairings", status_code=201)
@committed
def pair(client: Auth):
    key = key_for(client.request)
    scope = (client.profile, client.actor["id"], "/v1/pairings", key)
    prior = client.db.execute(
        "SELECT response FROM commands WHERE profile_id=? AND device_id=? AND route=? AND key_hash=?", scope
    ).fetchone()
    salt = prior["response"] if prior else new_id()
    token = hmac.digest(client.token.encode(), ("pair:" + key + salt).encode(), "sha256").hex()[:32]
    row = client.db.execute("SELECT expires FROM pair_codes WHERE token_hash=?", (digest(token),)).fetchone()
    if row and row["expires"] > time.time():
        return {"token": token, "expires_at": iso(row["expires"])}
    if prior:
        raise ApiError(410, "invalid_token", "配对码已用或过期，请生成新的配对码。")
    expires = time.time() + 120
    client.db.execute("INSERT INTO commands VALUES(?,?,?,?,'',?,?)", (*scope, salt, time.time()))
    client.db.execute("INSERT INTO pair_codes VALUES(?,?,?)", (digest(token), client.profile, expires))
    return {"token": token, "expires_at": iso(expires)}


@app.post("/v1/pairings/redeem")
@committed
def redeem(client: Auth, data: models.Redeem):
    db = client.db
    row = db.execute("SELECT * FROM pair_codes WHERE token_hash=?", (digest(data.token),)).fetchone()
    if not row or row["expires"] <= time.time():
        raise ApiError(410, "invalid_token", "配对码已使用或已过期，请重新生成。")
    target = row["profile_id"]
    if target == client.profile:
        raise ApiError(409, "already_paired", "设备已经在同一档案中。")
    db.execute("DELETE FROM pair_codes WHERE token_hash=?", (digest(data.token),))
    switch_profile(client, target)
    return Client(db, require_actor(db, client.token), client.request, client.token).identity()


@app.post("/v1/observations")
@idempotent
def add_observation(client: Auth, data: models.Observation):
    if (client.actor["mode"] == "demo") != (data.source == "simulated"):
        raise ApiError(403, "source_mismatch", "模拟记录和真实档案必须分开存放。")
    if data.source == "health_connect":
        if client.actor["type"] != "android" or not extract_token(client.request)[1]:
            raise ApiError(403, "native_only", "Health Connect 摘要需由 Android 健康同步端提交。")
        if data.kind == "focus_min" or data.recording_method == "manual":
            raise ApiError(422, "invalid_metric", "请选择健康同步支持的指标和记录方式。")
        end = data.end.timestamp()
        if end % 3600 or end - data.start.timestamp() != 86400:
            raise ApiError(422, "invalid_window", "请选择截至整点的 24 小时摘要。")
        # A retry for the same aggregate must update its existing row, even with a new HTTP key.
        if data.source_key != f"{data.kind}:{int(end)}":
            raise ApiError(422, "invalid_source_key", "同步编号与指标、时间窗不一致。")
    db = client.db
    scope = (client.profile, data.source, data.origin, data.source_key)
    previous = db.execute(
        "SELECT id,body FROM observations WHERE profile_id=? AND source=? AND origin=? AND source_key=?", scope
    ).fetchone()
    item_id = previous["id"] if previous else new_id()
    body = data.model_dump_json()
    if not previous or previous["body"] != body:
        db.execute(
            "INSERT INTO observations VALUES(?,?,?,?,?,?,?) "
            "ON CONFLICT(profile_id,source,origin,source_key) DO UPDATE SET at=excluded.at,body=excluded.body",
            (item_id, *scope, data.end.timestamp(), body),
        )
        event(db, client.profile, "observation.changed", item_id)
    return {"id": item_id}


@app.put("/v1/records/value")
@idempotent
def edit_record(client: Auth, data: models.RecordEdit):
    scope = (client.profile, data.id)
    row = client.db.execute("SELECT body FROM observations WHERE profile_id=? AND id=?", scope).fetchone()
    if not row:
        raise ApiError(404, "no_record", "记录已不存在，请刷新重试。")
    item = models.Observation.model_validate_json(row["body"])
    if item.source == "health_connect":
        raise ApiError(403, "read_only", "请在来源应用中修正同步数据。")
    if ((item.kind == "heart_avg" and data.value < 1)
            or (item.kind in {"steps", "sleep_min"} and not data.value.is_integer())
            or (item.kind == "sleep_min" and data.value > 1440)):
        raise ApiError(422, "invalid_value", "请检查指标数值。")
    if item.value != data.value:
        item.value = data.value
        if item.kind == "focus_min":
            item.quality_note = "时长已手动修正"
        client.db.execute("UPDATE observations SET body=? WHERE profile_id=? AND id=?",
                          (item.model_dump_json(), *scope))
        event(client.db, client.profile, "observation.changed", data.id)
    return {"id": data.id}


@app.post("/v1/records/delete")
@idempotent
def delete_records(client: Auth, data: models.RecordDeletion):
    # Delete explicit ratings first. A later session deletion cascades to any other rating.
    ids = set(data.ids)
    db = client.db
    for key in sorted(ids, key=lambda value: not value.startswith("feedback-")):
        if key.startswith("feedback-"):
            removed = db.execute(
                "DELETE FROM feedback WHERE rating!='skipped' AND session_id IN "
                "(SELECT id FROM sessions WHERE profile_id=? AND id=?)",
                (client.profile, key.removeprefix("feedback-")),
            )
        else:
            scope = (client.profile, key)
            removed = db.execute("DELETE FROM observations WHERE profile_id=? AND id=?", scope)
            if not removed.rowcount:
                removed = db.execute(
                    "DELETE FROM sessions WHERE profile_id=? AND id=? "
                    "AND state IN ('completed','stopped','safety_stopped')", scope,
                )
        if not removed.rowcount:
            # Roll back the whole selection, including any earlier feedback changes.
            raise ApiError(409, "record_changed", "记录已变化或练习尚未结束，请刷新后重新选择。")
    event(db, client.profile, "records.changed", new_id())
    return {"deleted": len(ids)}


def preferences_by_plan(client: Client):
    rows = client.db.execute(
        "SELECT s.plan_id,COUNT(*) AS n,SUM(f.rating='better') AS positive "
        "FROM feedback f JOIN sessions s ON s.id=f.session_id "
        "WHERE s.profile_id=? AND f.at>=? AND f.rating!='skipped' GROUP BY s.plan_id",
        (client.profile, time.time() - WEEK),
    )
    return {r["plan_id"]: (r["positive"] + 1) / (r["n"] + 2) for r in rows}


@app.post("/v1/recommendations")
@idempotent
def recommend(client: Auth, data: models.Calibration, tasks: BackgroundTasks):
    decision, message, choices = decide(data, preferences_by_plan(client))
    rec_id, expires = new_id(), time.time() + 600
    if decision == "choices":
        client.db.execute("INSERT INTO recommendations VALUES(?,?,?,?)",
                          (rec_id, client.profile, expires, json.dumps(choices, ensure_ascii=False)))
    elif decision == "stop":
        client.db.execute("DELETE FROM recommendations WHERE profile_id=?", (client.profile,))
        current = active_session(client.db, client.profile)
        if current:
            cmd = models.Command(action="risk_stop", expected_revision=current["revision"])
            sessions.apply_command(client.db, client.actor, current, cmd, tasks)
    return {"id": rec_id, "expires_at": iso(expires), "decision": decision, "message": message, "choices": choices}


@app.post("/v1/sessions", status_code=201)
@idempotent
def start(client: Auth, data: models.NewSession):
    return sessions.begin_session(client.db, client.actor, data)


@app.get("/v1/sessions/active")
def active(client: Auth):
    return snapshot(active_session(client.db, client.profile))


@app.get("/v1/sessions/{session_id}")
def get_session(client: Auth, session_id: str):
    return snapshot(load_session(client.db, client.profile, session_id))


@app.post("/v1/sessions/{session_id}/commands")
@idempotent
def command(client: Auth, session_id: str, data: models.Command, tasks: BackgroundTasks):
    row = load_session(client.db, client.profile, session_id)
    return sessions.apply_command(client.db, client.actor, row, data, tasks)


@app.put("/v1/sessions/{session_id}/feedback")
@idempotent
def update_feedback(client: Auth, session_id: str, data: models.Feedback):
    row = load_session(client.db, client.profile, session_id)
    if row["state"] not in {"completed", "stopped"}:
        raise ApiError(409, "invalid_state", "此时无法提交练习反馈。")
    client.db.execute(
        "INSERT INTO feedback VALUES(?,?,?) ON CONFLICT(session_id) DO UPDATE SET rating=excluded.rating,"
        "at=excluded.at WHERE feedback.rating!=excluded.rating", (session_id, data.rating, time.time()),
    )
    event(client.db, client.profile, "feedback.changed", session_id)
    return data.model_dump()


@app.post("/v1/sessions/{session_id}/rtc-token")
def get_rtc_token(client: Auth, session_id: str, data: models.RtcRequest):
    row = load_session(client.db, client.profile, session_id)
    if (row["owner_device"] != client.actor["id"] or row["state"] != "running"
            or row["running_since"] < time.time() - sessions.LEASE_SECONDS
            or row["mode"] != "voice" or not data.audio_consent or data.video_consent):
        raise ApiError(403, "rtc_rejected", "请在控制端继续语音练习后授权麦克风。")
    if not rtc.configured():
        raise ApiError(503, "rtc_unavailable", "实时陪练未配置，可选择本地引导。")
    return rtc.issue_ticket(row, client.actor["id"])


@app.get("/v1/preferences")
def get_preferences(client: Auth):
    return models.Prefs.model_validate_json(client.actor["prefs"]).model_dump()


@app.put("/v1/preferences")
@idempotent
def set_preferences(client: Auth, data: models.Prefs):
    patch = data.model_dump(exclude_unset=True)
    if not patch:
        raise ApiError(422, "empty_patch", "请选择要更新的设置。")
    prefs = get_preferences(client)
    prefs.update(patch)
    client.db.execute("UPDATE profiles SET prefs=? WHERE id=?", (json.dumps(prefs), client.profile))
    event(client.db, client.profile, "preferences.changed", client.profile)
    return prefs


def zone(name: str):
    try:
        return ZoneInfo(name)
    except (ValueError, ZoneInfoNotFoundError):
        raise ApiError(422, "timezone", "时区无效。") from None


@app.get("/v1/timeline")
def timeline(client: Auth, date: date, timezone: str = "Asia/Shanghai"):
    day = datetime(date.year, date.month, date.day, tzinfo=zone(timezone))
    bounds = (client.profile, day.timestamp(), (day + timedelta(days=1)).timestamp())
    items = []
    for row in client.db.execute("SELECT * FROM observations WHERE profile_id=? AND at>=? AND at<?", bounds):
        items.append({"id": row["id"], "type": "observation", "at": iso(row["at"]),
                      "observation": json.loads(row["body"])})
    for row in client.db.execute(
        "SELECT s.*,f.rating AS current_rating FROM sessions s "
        "LEFT JOIN feedback f ON f.session_id=s.id AND f.rating!='skipped' "
        "WHERE s.profile_id=? AND s.created>=? AND s.created<?", bounds,
    ):
        item = {"type": "session", "at": iso(row["created"]), "id": row["id"], "session_id": row["id"],
                "plan_id": row["plan_id"], "state": row["state"], "elapsed_ms": row["elapsed_ms"]}
        if row["current_rating"]:
            item["current_rating"] = row["current_rating"]
        items.append(item)
    for row in client.db.execute(
        "SELECT f.*,s.plan_id FROM feedback f JOIN sessions s ON f.session_id=s.id "
        "WHERE s.profile_id=? AND f.at>=? AND f.at<? AND rating!='skipped'", bounds,
    ):
        items.append({"id": "feedback-" + row["session_id"], "type": "feedback", "at": iso(row["at"]),
                      "rating": row["rating"], "session_id": row["session_id"], "plan_id": row["plan_id"]})
    for item in items:
        item["profile_mode"] = client.actor["mode"]
    return sorted(items, key=lambda item: item["at"])


@app.get("/v1/insights")
def insights(client: Auth, timezone: str = "Asia/Shanghai"):
    now = datetime.now(zone(timezone))
    monday = (now - timedelta(days=now.weekday())).replace(hour=0, minute=0, second=0, microsecond=0)
    rows = client.db.execute(
        "SELECT plan_id,COUNT(*) AS n,SUM(state='completed') AS done,SUM(elapsed_ms) AS duration "
        "FROM sessions WHERE profile_id=? AND created>=? AND state!='ready' GROUP BY plan_id",
        (client.profile, monday.timestamp()),
    ).fetchall()
    positive = client.db.execute(
        "SELECT COUNT(*) FROM feedback f JOIN sessions s ON f.session_id=s.id "
        "WHERE s.profile_id=? AND f.at>=? AND f.rating='better'",
        (client.profile, now.timestamp() - WEEK),
    ).fetchone()[0]
    return {"sessions": sum(r["n"] for r in rows), "completed": sum(r["done"] for r in rows),
            "minutes": round(sum(r["duration"] for r in rows) / 60000, 1), "positive_7d": positive,
            "by_plan": {r["plan_id"]: r["n"] for r in rows}}


@app.delete("/v1/profile", status_code=204)
@committed
def delete_profile(client: Auth, response: Response, tasks: BackgroundTasks, data: models.Password | None = None):
    if client.actor["username"]:
        require_web(client, True)
        if not data:
            raise ApiError(403, "password_required", "注销账号需要输入当前密码。")
        verify_password(client, client.actor["username"], data.password)
    current = active_session(client.db, client.profile)
    if current and current["mode"] == "voice":
        tasks.add_task(rtc.close_room, current["id"])
    client.db.execute("DELETE FROM profiles WHERE id=?", (client.profile,))
    response.delete_cookie(COOKIE)


def next_events(token, profile, cursor):
    with transaction() as db:
        actor = find_device(db, token)
        if not actor or actor["profile_id"] != profile:
            return None
        return db.execute(
            "SELECT seq,name,data FROM events WHERE profile_id=? AND seq>? ORDER BY seq LIMIT 100",
            (profile, cursor),
        ).fetchall()


@app.get("/v1/events")
def events(request: Request):
    token, _ = extract_token(request)
    with transaction() as db:
        profile = require_actor(db, token)["profile_id"]
        latest = db.execute("SELECT COALESCE(MAX(seq),0) FROM events WHERE profile_id=?", (profile,)).fetchone()[0]
        previous = request.headers.get("last-event-id", "")
        reset = bool(previous) and (
            not previous.isdigit() or len(previous) > 18 or not db.execute(
                "SELECT 1 FROM events WHERE profile_id=? AND seq=?", (profile, int(previous))
            ).fetchone()
        )

    async def stream():
        cursor = latest if reset or not previous else int(previous)
        if reset:
            yield f"id: {latest}\nevent: reset\ndata: {{}}\n\n"
        else:
            yield ": connected\n\n"
        last_ping = time.monotonic()
        while not await request.is_disconnected():
            rows = await asyncio.to_thread(next_events, token, profile, cursor)
            if rows is None:
                yield "event: profile.deleted\ndata: {}\n\n"
                return
            for row in rows:
                cursor = row["seq"]
                yield f"id: {cursor}\nevent: {row['name']}\ndata: {row['data']}\n\n"
            if time.monotonic() - last_ping > 15:
                yield ": keep-alive\n\n"
                last_ping = time.monotonic()
            await asyncio.sleep(.5)

    return StreamingResponse(stream(), media_type="text/event-stream",
                             headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


dist = Path(__file__).resolve().parents[2] / "apps" / "web" / "dist"
if dist.is_dir():
    app.mount("/", StaticFiles(directory=dist, html=True), name="web")
