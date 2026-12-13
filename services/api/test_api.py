"""Exercise the ASGI app with isolated databases and independent device cookies."""
import json
import os
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

import jwt
from fastapi.testclient import TestClient

from services.api.database import transaction
from services.api.main import app, next_events
from services.api.sessions import expire_leases


class ApiTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        env = patch.dict(os.environ, {
            "CHUEASE_DB": os.path.join(temp.name, "test.db"),
            "DEMO_ENABLED": "1", "PUBLIC_ORIGIN": "http://testserver",
            "LIVEKIT_URL": "", "LIVEKIT_API_KEY": "", "LIVEKIT_API_SECRET": "",
        })
        env.start()
        self.addCleanup(env.stop)
        self.pc, self.actor = self.register("pc_web")

    def register(self, kind, mode="real"):
        client = self.enterContext(TestClient(app))
        actor = self.write("/devices", {"name": kind, "type": kind, "profile_mode": mode},
                           client=client, status=201)
        client.headers["X-CSRF-Token"] = actor["csrf_token"]
        return client, actor

    def write(self, path, data=None, *, client=None, method="POST", key=None, status=200):
        response = (client or self.pc).request(method, "/v1" + path, json=data,
                                               headers={"Idempotency-Key": key or uuid4().hex})
        self.assertEqual(response.status_code, status, response.text)
        return response.json() if status != 204 else None

    def recommend(self, **extras):
        data = {"feelings": [], "scene": "unknown", "turn": 1, "sound_ok": "yes", "tool": "none"}
        return self.write("/recommendations", data | extras)

    def create(self, plan="taiji_cloud", mode="silent"):
        rec = self.recommend(preferred_plan=plan)
        return self.write("/sessions", {"recommendation_id": rec["id"], "plan_id": plan, "mode": mode},
                          status=201)

    def command(self, session, action, client=None, status=200, **args):
        return self.write("/sessions/" + session["id"] + "/commands",
                          {"action": action, "expected_revision": session["revision"], **args},
                          client=client, status=status)

    def test_three_routes_and_fallbacks(self):
        library = self.recommend(scene="library", sound_ok="no", feelings=["eyes"],
                                 tool="cap", utterance="桌上只有笔帽")["choices"][0]
        self.assertEqual(library["plan_id"], "chu_rhythm")
        self.assertIn("放下笔帽", library["reason"])
        self.assertNotIn("voice", library["modes"])
        self.assertEqual(self.recommend(utterance="想试试太极云手")["choices"][0]["plan_id"], "taiji_cloud")
        self.assertEqual(self.recommend(utterance="我想学八段锦")["choices"][0]["plan_id"], "baduanjin_lift")
        small = self.recommend(utterance="图书馆不便大动作，只有笔帽")
        self.assertEqual([c["plan_id"] for c in small["choices"]], ["chu_rhythm", "quiet_rest"])
        for route, plan in [("chu", "chu_rhythm"), ("taiji", "taiji_cloud"), ("baduanjin", "baduanjin_lift")]:
            result = self.recommend(route=route, space="seat")
            self.assertEqual(result["choices"][0]["plan_id"], plan)
            self.assertEqual(len(result["choices"]), 3)
            self.assertEqual(self.command(self.create(plan), "stop")["state"], "stopped")
        bed = self.recommend(scene="bedside", sound_ok="no")
        self.assertEqual({c["plan_id"] for c in bed["choices"]}, {"quiet_rest", "unwind"})
        self.assertTrue(all(c["modes"] == ["silent"] for c in bed["choices"]))
        self.write("/sessions", {"recommendation_id": bed["id"], "plan_id": "palm_break", "mode": "silent"},
                   status=403)
        self.assertEqual(self.recommend(utterance="我没有头晕，是室友头晕")["decision"], "clarify")
        self.assertEqual(self.recommend(skip=True)["decision"], "skip")

    def account(self, client, path, data, method="POST"):
        actor = self.write("/account/" + path, data, method=method, client=client)
        client.headers["X-CSRF-Token"] = actor["csrf_token"]
        return actor

    def test_account_history_handoff_rotation_and_deletion(self):
        credentials = {"username": "Reader_1", "password": uuid4().hex}
        self.write("/preferences", {"language": "zh-TW", "guidance": "voice", "voice_volume": 45}, method="PUT")
        old_cookie = self.pc.cookies.get("cy_device")
        profile = self.account(self.pc, "register", credentials)
        self.assertEqual(profile["profile_id"], self.actor["profile_id"])
        self.assertEqual(profile["username"], "reader_1")
        self.assertNotEqual(old_cookie, self.pc.cookies.get("cy_device"))
        self.assertIsNone(next_events(old_cookie, profile["profile_id"], 0))
        phone, _ = self.register("mobile_web")
        self.write("/account/register", credentials | {"username": "reader_1"}, client=phone, status=409)
        self.write("/account/login", credentials | {"password": "incorrect"}, client=phone, status=403)
        self.assertEqual(self.account(phone, "login", credentials)["profile_id"], profile["profile_id"])
        self.assertEqual(phone.get("/v1/preferences").json()["voice_volume"], 45)
        session = self.command(self.create(), "start")
        self.write("/account/logout", status=409)
        session = self.command(session, "pause")
        session = self.command(session, "handoff", target_device_id=phone.get("/v1/me").json()["device"]["id"])
        self.command(session, "stop", client=phone)
        changed = credentials | {"password": uuid4().hex}
        self.account(self.pc, "password", {"password": credentials["password"],
                     "new_password": changed["password"]}, "PUT")
        self.assertEqual(phone.get("/v1/me").status_code, 401)
        self.write("/account/logout", status=204)
        self.assertEqual(self.pc.get("/v1/me").status_code, 401)
        fresh, _ = self.register("pc_web")
        self.assertEqual(fresh.get("/v1/insights").json()["sessions"], 0)
        self.write("/account/login", credentials, client=fresh, status=403)
        self.account(fresh, "login", changed)
        self.assertEqual(fresh.get("/v1/insights").json()["sessions"], 1)
        self.write("/profile", method="DELETE", client=fresh, status=403)
        self.write("/profile", {"password": "incorrect"}, method="DELETE", client=fresh, status=403)
        self.write("/profile", {"password": changed["password"]}, method="DELETE", client=fresh, status=204)
        with transaction() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM accounts").fetchone()[0], 0)

    def test_guest_confirmation_and_pairing_out_of_account(self):
        credentials = {"username": "测试账号", "password": uuid4().hex}
        profile = self.account(self.pc, "register", credentials)
        other, _ = self.register("mobile_web")
        code = self.write("/pairings", client=other, status=201)["token"]
        self.write("/pairings/redeem", {"token": code, "confirm_switch": True})
        self.command(self.create(), "stop")
        self.write("/account/login", credentials, status=409)
        self.assertEqual(self.pc.get("/v1/insights").json()["sessions"], 1)
        restored = self.account(self.pc, "login", credentials | {"confirm_switch": True})
        self.assertEqual(restored["profile_id"], profile["profile_id"])
        self.assertEqual(self.pc.get("/v1/insights").json()["sessions"], 0)
        self.assertEqual(other.get("/v1/insights").json()["sessions"], 1)

    def test_account_validation_and_throttle(self):
        credentials = {"username": "test_member", "password": uuid4().hex}
        self.write("/account/register", credentials | {"password": "        "}, status=422)
        for _ in range(6):
            self.write("/account/login", credentials, status=403)
        self.write("/account/login", credentials, status=429)

    def test_contract_and_shared_steps(self):
        root = Path(__file__).resolve().parents[2]
        contract = json.loads((root / "开发文档/openapi.json").read_text(encoding="utf-8"))
        expected = {("/v1" + path, method) for path, ops in contract["paths"].items() for method in ops}
        actual = {(path.replace("{session_id}", "{id}"), method)
                  for path, ops in app.openapi()["paths"].items() for method in ops}
        self.assertEqual(actual, expected)
        cues = json.loads((root / "services/coach/cues.json").read_text(encoding="utf-8"))
        self.assertEqual(cues["stages"], [0, 20, 60, 100, 150])
        for plan, action in [("chu_rhythm", "画小圈"), ("taiji_cloud", "向左划弧"),
                             ("baduanjin_lift", "缓落"), ("quiet_rest", "安静"), ("unwind", "留白")]:
            steps = cues["lessons"][plan]
            self.assertEqual(len(steps), 5)
            self.assertTrue(all(title and text for title, text in steps))
            self.assertIn(action, steps[2][0])

    def test_session_retry_and_actual_plan_attribution(self):
        rec = self.recommend(route="chu")
        data = {"recommendation_id": rec["id"], "plan_id": "taiji_cloud", "mode": "silent"}
        ready = self.write("/sessions", data, key="start-once", status=201)
        self.assertEqual(self.write("/sessions", data, key="start-once", status=201), ready)
        self.write("/sessions", data | {"plan_id": "chu_rhythm"}, key="start-once", status=409)
        self.assertEqual(self.pc.get("/v1/insights").json()["sessions"], 0)
        paused = self.command(self.command(ready, "start"), "pause")
        self.command(ready, "resume", status=409)
        self.command(paused, "stop")
        path = f"/sessions/{ready['id']}/feedback"
        self.write(path, {"rating": "better"}, method="PUT")
        self.write(path, {"rating": "skipped"}, method="PUT")
        stats = self.pc.get("/v1/insights").json()
        self.assertEqual(stats["by_plan"], {"taiji_cloud": 1})
        self.assertEqual(stats["positive_7d"], 0)
        rows = self.pc.get("/v1/timeline", params={"date": ready["server_time"][:10], "timezone": "UTC"})
        self.assertEqual([(row["type"], row["plan_id"]) for row in rows.json()], [("session", "taiji_cloud")])

    def test_stopping_each_route_prevents_resume_and_feedback(self):
        for plan in ("chu_rhythm", "taiji_cloud", "baduanjin_lift"):
            with self.subTest(plan=plan):
                running = self.command(self.create(plan), "start")
                final = self.command(running, "risk_stop")
                self.assertEqual(final["state"], "safety_stopped")
                self.assertEqual(self.command(running, "resume")["state"], "safety_stopped")
                self.write(f"/sessions/{running['id']}/feedback", {"rating": "better"},
                           method="PUT", status=409)
        self.assertEqual(self.recommend(utterance="室友说他头晕")["decision"], "clarify")
        self.assertEqual(self.recommend(utterance="室友说他头晕", turn=2)["decision"], "stop")

    def test_pairing_handoff_risk_and_clear(self):
        phone, _ = self.register("mobile_web")
        session = self.command(self.create(), "start")
        self.assertEqual(phone.get("/v1/sessions/" + session["id"]).status_code, 404)
        token = self.write("/pairings", status=201, key="issue")["token"]
        request = {"token": token, "confirm_switch": True}
        actor = self.write("/pairings/redeem", request, client=phone)
        self.write("/pairings/redeem", request, client=phone, status=410)
        self.write("/pairings", key="issue", status=410)
        self.assertEqual(actor["profile_id"], self.actor["profile_id"])
        self.assertEqual(len(self.pc.get("/v1/devices").json()), 2)
        moved = self.command(session, "handoff", target_device_id=actor["device"]["id"])
        self.assertEqual(moved["state"], "paused")
        self.command(moved, "resume", status=403)
        self.command(moved, "resume", client=phone)
        self.assertEqual(self.command(session, "risk_stop")["state"], "safety_stopped")
        self.assertEqual(self.command(session, "resume")["state"], "safety_stopped")
        self.write(f"/sessions/{session['id']}/feedback", {"rating": "better"}, method="PUT", status=409)
        cookie = phone.cookies["cy_device"]
        self.write("/profile", method="DELETE", status=204)
        self.assertEqual(phone.get("/v1/me").status_code, 401)
        self.assertIsNone(next_events(cookie, actor["profile_id"], 0))
        with transaction() as db:
            for table in ("profiles", "events", "commands", "sessions", "devices", "feedback", "recommendations"):
                self.assertEqual(db.execute(f"SELECT count(*) FROM {table}").fetchone()[0], 0)

    def test_immediate_interruption_revokes_recommendations(self):
        pending = self.recommend()
        current = self.command(self.create(), "start")
        result = self.recommend(utterance="没有发烧，但我突然一侧手臂无力", skip=True)
        self.assertEqual(result["decision"], "stop")
        self.assertEqual(result["choices"], [])
        self.assertIn("急救", result["message"])
        self.assertEqual(self.pc.get("/v1/sessions/" + current["id"]).json()["state"], "safety_stopped")
        self.write("/sessions", {"recommendation_id": pending["id"], "plan_id": "taiji_cloud",
                                "mode": "silent"}, status=410)

    def test_progress_and_feedback_are_server_authoritative(self):
        ready = self.create()
        running = self.command(ready, "start")
        self.command(ready, "start", status=409)
        tick = self.command(running, "heartbeat", elapsed_ms=180000)
        self.assertLess(tick["elapsed_ms"], 9000)
        self.command(tick, "finish", status=409)
        with transaction(write=True) as db:
            db.execute("UPDATE sessions SET elapsed_ms=179000, running_since=running_since-2 WHERE id=?",
                       (ready["id"],))
        final = self.command(tick, "finish")
        self.assertEqual(final["state"], "completed")
        self.assertEqual(final["elapsed_ms"], 180000)
        path = f"/sessions/{ready['id']}/feedback"
        for _ in range(2):
            self.write(path, {"rating": "better"}, method="PUT")
        result = self.pc.get("/v1/insights").json()
        self.assertEqual((result["completed"], result["positive_7d"], result["minutes"]), (1, 1, 3))
        self.write(path, {"rating": "neutral"}, method="PUT")
        self.assertEqual(self.pc.get("/v1/insights").json()["positive_7d"], 0)
        self.assertIsNone(self.pc.get("/v1/sessions/active").json())

    def test_heartbeat_expiry(self):
        running = self.command(self.create(), "start")
        with transaction(write=True) as db:
            db.execute("UPDATE sessions SET running_since=running_since-15, elapsed_ms=45000 WHERE id=?",
                       (running["id"],))
        expire_leases()
        paused = self.pc.get("/v1/sessions/active").json()
        self.assertEqual((paused["state"], paused["elapsed_ms"]), ("paused", 45000))

    def test_edit_feedback_across_dates(self):
        done = self.command(self.command(self.create(), "start"), "stop")
        yesterday = datetime.now(UTC) - timedelta(days=1)
        with transaction(write=True) as db:
            db.execute("UPDATE sessions SET created=? WHERE id=?", (yesterday.timestamp(), done["id"]))
        params = {"date": yesterday.date().isoformat(), "timezone": "UTC"}
        for rating in ["neutral", "better", "skipped"]:
            self.write(f"/sessions/{done['id']}/feedback", {"rating": rating}, method="PUT")
            items = self.pc.get("/v1/timeline", params=params).json()
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["type"], "session")
            self.assertNotIn("rating", items[0])
            self.assertEqual(items[0].get("current_rating"), None if rating == "skipped" else rating)

    def test_concurrent_browser_startup_and_single_active_session(self):
        paths = ["/v1/preferences", "/v1/insights", "/v1/sessions/active", "/v1/me"] * 4
        with ThreadPoolExecutor(max_workers=8) as pool:
            self.assertTrue(all(r.status_code == 200 for r in pool.map(self.pc.get, paths)))
            rec = self.recommend()
            payload = {"recommendation_id": rec["id"], "plan_id": "chu_rhythm", "mode": "silent"}
            attempts = [
                pool.submit(self.pc.post, "/v1/sessions", json=payload, headers={"Idempotency-Key": key})
                for key in ("first", "second")
            ]
            self.assertEqual(sorted(job.result().status_code for job in attempts), [201, 409])

    def test_privacy_sources_idempotency_and_preferences(self):
        now = datetime.now(UTC)
        record = {"kind": "steps", "value": 0, "unit": "count", "start": now.isoformat(),
                  "end": now.isoformat(), "source": "self_report", "origin": "web", "source_key": "daily"}
        self.write("/observations", record | {"source": "simulated"}, status=403)
        self.write("/observations", record | {"unit": "min"}, status=422)
        first = self.write("/observations", record, key="one")
        self.assertEqual(first, self.write("/observations", record, key="one"))
        self.write("/observations", record | {"value": 3}, key="one", status=409)
        self.assertEqual(first, self.write("/observations", record | {"value": 3}))
        history = self.pc.get("/v1/timeline", params={"date": now.date().isoformat(), "timezone": "UTC"})
        self.assertEqual(len(history.json()), 1)
        self.assertEqual(history.json()[0]["observation"]["value"], 3)
        self.write("/preferences", {"dnd_start": "22:45"}, method="PUT")
        prefs = self.write("/preferences", {"haptics": True}, method="PUT")
        self.assertEqual(prefs["dnd_start"], "22:45")
        self.assertTrue(prefs["haptics"])
        self.pc.headers["X-CSRF-Token"] = "invalid"
        self.write("/preferences", {"haptics": False}, method="PUT", status=403)
        self.assertTrue(self.pc.get("/v1/preferences").json()["haptics"])

    def test_record_edits_and_atomic_deletion(self):
        now = datetime.now(UTC)
        record = {"kind": "steps", "value": 1, "unit": "count", "start": now.isoformat(),
                  "end": now.isoformat(), "source": "self_report", "origin": "web", "source_key": "d"}
        item = self.write("/observations", record)
        other, _ = self.register("mobile_web")
        self.write("/records/value", item | {"value": 3}, method="PUT", client=other, status=404)
        self.write("/records/value", item | {"value": 1.5}, method="PUT", status=422)
        self.write("/records/value", item | {"value": 3}, method="PUT")
        session = self.create()
        ids = [item["id"], session["id"]]
        self.write("/records/delete", {"ids": ids}, status=409)
        self.command(session, "stop")
        self.write("/sessions/" + session["id"] + "/feedback", {"rating": "better"}, method="PUT")
        rating = "feedback-" + session["id"]
        foreign = self.write("/observations", record, client=other)
        self.write("/records/delete", {"ids": [rating, foreign["id"]]}, status=409)
        self.assertEqual(self.pc.get("/v1/insights").json()["positive_7d"], 1)
        rows = self.pc.get("/v1/timeline", params={"date": now.date().isoformat(), "timezone": "UTC"}).json()
        self.assertEqual(next(r["observation"]["value"] for r in rows if r["id"] == item["id"]), 3)
        for _ in range(2):
            self.assertEqual(self.write("/records/delete", {"ids": ids}, key="batch"), {"deleted": 2})
        self.assertEqual(self.pc.get("/v1/insights").json()["positive_7d"], 0)
        self.assertEqual(self.pc.get("/v1/insights").json()["sessions"], 0)

    def test_health_connect_pairing_window_and_sources(self):
        android, native = self.register("android")
        android.headers["Authorization"] = "Bearer " + native["access_token"]
        android.headers.pop("X-CSRF-Token")
        code = self.write("/pairings", status=201)["token"]
        self.write("/pairings/redeem", {"token": code, "confirm_switch": True}, client=android)
        end = datetime.now(UTC).replace(minute=0, second=0, microsecond=0)
        record = {"kind": "steps", "value": 0, "unit": "count", "origin": "test.provider",
                  "start": (end - timedelta(days=1)).isoformat(), "end": end.isoformat(),
                  "source": "health_connect", "source_key": f"steps:{int(end.timestamp())}"}
        self.write("/observations", record, status=403)
        for invalid in [{"source_key": "random"}, {"start": end.isoformat()},
                        {"recording_method": "manual"}, {"kind": "focus_min", "unit": "min"}]:
            self.write("/observations", record | invalid, client=android, status=422)
        for kind, unit, value in [("steps", "count", 0), ("heart_avg", "bpm", 72), ("sleep_min", "min", 450)]:
            payload = record | {"kind": kind, "unit": unit, "value": value,
                                "source_key": f"{kind}:{int(end.timestamp())}"}
            first = self.write("/observations", payload, client=android)
            self.assertEqual(first, self.write("/observations", payload, client=android))
        self.write("/observations", record | {"value": 25}, client=android)
        rows = self.pc.get("/v1/timeline", params={"date": end.date().isoformat(), "timezone": "UTC"}).json()
        self.assertEqual(len(rows), 3)
        self.assertEqual({r["observation"]["kind"]: r["observation"]["value"] for r in rows},
                         {"steps": 25, "heart_avg": 72, "sleep_min": 450})
        self.write("/profile", method="DELETE", status=204)
        self.write("/observations", record, client=android, status=401)

    def test_native_bearer_and_rtc_scope(self):
        android, native = self.register("android")
        android.headers["Authorization"] = "Bearer " + native["access_token"]
        android.headers.pop("X-CSRF-Token")
        self.assertEqual(android.get("/v1/me").json()["profile_id"], native["profile_id"])
        self.write("/preferences", {"haptics": True}, client=android, method="PUT")
        exercise = self.create(mode="voice")
        path = f"/sessions/{exercise['id']}/rtc-token"
        consent = {"audio_consent": True, "video_consent": False}
        self.write(path, consent, status=403)
        exercise = self.command(exercise, "start")
        self.write(path, consent | {"audio_consent": False}, status=403)
        self.write(path, consent, status=503)
        secret = "x" * 32
        with patch.dict(os.environ, LIVEKIT_URL="wss://example.org", LIVEKIT_API_KEY="test",
                        LIVEKIT_API_SECRET=secret):
            self.write(path, consent | {"video_consent": True}, status=403)
            token = self.write(path, consent)["token"]
            claims = jwt.decode(token, secret, algorithms=["HS256"])
            self.assertEqual(claims["video"]["canPublishSources"], ["microphone"])
            self.assertFalse(claims["video"]["canPublishData"])
            self.assertEqual(claims["video"]["room"], "chuease-" + exercise["id"])
        paused = self.command(exercise, "pause")
        self.write(path, consent, status=403)
        self.command(paused, "resume")
        with transaction(write=True) as db:
            db.execute("UPDATE sessions SET running_since=running_since-12 WHERE id=?", (exercise["id"],))
        self.write(path, consent, status=403)


if __name__ == "__main__":
    unittest.main()
