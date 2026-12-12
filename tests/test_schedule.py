"""Contrats critiques du planning : isolation, bilans, révision et acceptation."""
import json
import tempfile
import unittest
from datetime import date, datetime, timezone
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.app import create_app
from backend.coach import schedule_guidance, tools
from backend.recording.metrics import VERSION
from backend.storage.models import RecordedEntry, RecordedSession, TrainingWeek
from backend.training.progress import _continuous_minutes
from tests.test_coach import Connected, capture_transport, completed


class ScheduleTests(unittest.TestCase):
    url = "/api/profiles/arnaud/schedule"
    date = date(2026, 11, 23)
    week = "2026-11-23"

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.app = create_app(data_root=Path(self.temp.name))
        self.db = self.app.state.database
        self.client = TestClient(self.app, base_url="http://127.0.0.1")
        self.runtime = self.app.state.coach
        self.runtime.connection = Connected()
        self.day = self.date
        clock = patch("backend.training.schedule.local_day", side_effect=lambda: self.day)
        clock.start()
        self.addCleanup(clock.stop)
        self.addCleanup(self.temp.cleanup)
        self.addCleanup(self.db.close)
        self.goal = {"description": "Faire trois sorties chaque semaine", "milestone": "Séances terminées",
                     "target_date": None, "revision": 0}
        self.assertEqual(self.client.patch("/api/profiles/arnaud/goal", json=self.goal).status_code, 200)
        self.contexts = []

    def request(self, **fields):
        return {"week": self.week, "availability": {"weekdays": [0, 1, 2, 3, 5], "minutes": 30, "venue": "both"},
                **fields}

    def spec(self, day, venue="treadmill"):
        return {"day": day, "minutes": 20, "name": f"Endurance {day}", "purpose": "Bouger à un effort facile.",
                "success_cue": "Tu peux parler en phrases. Ralentis si tu dois les couper.",
                "outdoor_steps": [{"seconds": 1200, "cue": "Marche facile"}] if venue == "outdoor" else [],
                "effort": 4, "venue": venue, "blocks": [
                    {"kind": kind, "sec": sec, "speed": 4, "incline": 0, "movement": "walk"}
                    for kind, sec in [("warmup", 300), ("steady", 600), ("cooldown", 300)]
                ] if venue == "treadmill" else []}

    def propose(self, *items, request=None, invalid_first=False):
        async def transport(_token, payload):
            self.contexts.append(json.loads(payload["input"][-1]["content"]))
            sessions = list(items) if not invalid_first or "erreur_de_validation" in self.contexts[-1] else [
                {**items[0], "day": "2026-11-22"}
            ]
            yield completed([{"type": "function_call", "name": schedule_guidance.TOOL, "arguments": json.dumps({
                "focus": "Retrouver le rythme", "explanation": "Des séances réparties selon les créneaux.",
                "phases": [], "sessions": sessions,
            })}])
        self.runtime.transport = transport
        return self.client.post(self.url + "/suggest", json=request or self.request())

    def accept(self, draft, placements=None, profile="arnaud"):
        if placements is None:
            placements = [{"slot": index, "day": item["day"]} for index, item in enumerate(draft["data"]["sessions"])]
        return self.client.post(f"/api/profiles/{profile}/schedule/{self.week}/accept",
                                json={"id": draft["id"], "placements": placements})

    def record(self, workout, mode="reel", phase="completed", feeling=4, *,
               local_start=datetime(2026, 11, 23, 14), profile="arnaud"):
        identifier = uuid4().hex
        at = local_start.astimezone(timezone.utc).isoformat(timespec="milliseconds")
        with self.db.write() as session:
            session.add(RecordedSession(id=identifier, profile_id=profile, mode=mode, started_at=at, closed_at=at,
                profile_snapshot={"id": profile, "weight_kg": None}, workout_snapshot=workout,
                calculation_version=VERSION, checkpoint={"phase": phase, "active_s": 1200, "wall_s": 1200, "pause_s": 0},
                persisted_at=at, persisted_seq=0, lost_entries=0, feeling=feeling))
        return identifier

    def programme(self, **fields):
        async def transport(_token, payload):
            context = json.loads(payload["input"][-1]["content"])
            self.contexts.append(context)
            templates = [{k: v for k, v in self.spec(self.week, venue).items() if k != "day"}
                         for venue in ("treadmill", "outdoor")]
            phase = {"until": context["fin_de_la_periode"], "focus": "Consolider la régularité",
                     "checkpoint": "Même durée facile sur deux sorties, récupération habituelle.",
                     "cycle": [[{"weekday": 0, "template": 0}, {"weekday": 1, "template": 1}],
                               [{"weekday": 0, "template": 1}]]}
            yield completed([{"type": "function_call", "name": schedule_guidance.PROGRAMME_TOOL,
                              "arguments": json.dumps({"templates": templates, "phases": [phase],
                                  "focus": "Préparer la course", "explanation": "Alterner charge et récupération."})}])
        self.runtime.transport = transport
        response = self.client.post(self.url + "/suggest", json=self.request(scope="programme", **fields))
        self.assertEqual(response.status_code, 200, response.text)
        return response.json()

    def test_free_outing_link_is_atomic_idempotent_and_profile_scoped(self):
        plan = self.accept(self.propose(self.spec(self.week, "outdoor")).json()).json()
        entry = plan["plan"]["sessions"][0]
        identifier = uuid4().hex
        path = self.url + "/activities/" + identifier
        body = {"day": self.week, "minutes": 17, "km": 2.4, "name": "Tour du parc", "feeling": 4, "revision": 0}
        self.client.put(path, json=body).raise_for_status()
        self.assertEqual(len(self.client.put(path, json=body).json()["history"]), 1)
        self.assertEqual(self.client.put(path.replace("arnaud", "ophelie"), json=body).status_code, 409)
        self.assertEqual(self.client.put(path, json={**body, "minutes": 18}).status_code, 409)
        trend = "/api/profiles/arnaud/goal/trend"
        week = self.client.get(trend).json()["weeks"][-1]
        self.assertEqual((week["sessions"], week["observations"][0]["value"], week["planned"]), (1, 2.4, 1))
        self.assertIn(identifier, week["observations"][0]["href"])
        linked = {**body, "revision": 1, "linked_id": entry["id"]}
        for _ in range(2):
            updated = self.client.put(path, json=linked).json()
            self.assertEqual(updated["history"], [])
            self.assertEqual(updated["plan"]["sessions"][0]["manual"]["minutes"], 17)
        week = self.client.get(trend).json()["weeks"][-1]
        self.assertEqual((week["sessions"], week["observations"][0]["planned_id"]), (1, entry["id"]))
        self.assertEqual(self.client.get(trend.replace("arnaud", "ophelie")).json()["weeks"][-1]["sessions"], 0)

    def test_same_event_separate_plans_and_progress_for_two_levels(self):
        for profile, revision, level, minutes in [("arnaud", 1, "Reprise facile", 18), ("ophelie", 0, "Endurance confirmée", 30)]:
            goal_url = f"/api/profiles/{profile}/goal"
            self.url = f"/api/profiles/{profile}/schedule"
            goal = {**self.goal, "revision": revision, "description": "10 km de mars",
                    "tracking": {"metric": "active_minutes", "period": "week", "target": 60}}
            self.client.patch(goal_url, json=goal).raise_for_status()
            item = {**self.spec(self.week, "outdoor"), "minutes": minutes, "name": level,
                    "outdoor_steps": [{"seconds": minutes * 60, "cue": "Rester à une allure confortable."}]}
            draft = self.propose(item)
            draft.raise_for_status()
            plan = self.accept(draft.json(), profile=profile).json()["plan"]["sessions"][0]
            self.client.put(self.url + "/activities/" + uuid4().hex, json={"revision": 0, "name": level,
                "linked_id": plan["id"], "minutes": minutes, "day": self.week}).raise_for_status()
        for profile, level, minutes in [("arnaud", "Reprise facile", 18), ("ophelie", "Endurance confirmée", 30)]:
            prefix = f"/api/profiles/{profile}"
            progress = self.client.get(prefix + "/goal/progress").json()
            trend = self.client.get(prefix + "/goal/trend").json()["weeks"][-1]
            self.assertEqual((progress["goal"]["description"], progress["week"]["value"]), ("10 km de mars", minutes))
            self.assertEqual([(o["name"], o["active_s"]) for o in trend["observations"]], [(level, minutes * 60)])
            self.assertEqual(self.client.get(prefix + "/schedule").json()["plan"]["sessions"][0]["name"], level)

    def test_programme_spans_months_and_commits_all_weeks_together(self):
        goal = {**self.goal, "revision": 1, "target_date": "2027-03-23"}
        self.client.patch("/api/profiles/arnaud/goal", json=goal).raise_for_status()
        draft = self.programme()
        days = [item["day"] for item in draft["data"]["sessions"]]
        self.assertEqual((days[:4], days[-2:]), (["2026-11-23", "2026-11-24", "2026-11-30", "2026-12-07"],
                                                ["2027-03-16", "2027-03-22"]))
        self.assertEqual(self.client.get(self.url + "/month?month=2027-03").json()["sessions"], [])
        self.assertEqual(self.accept(draft, [{"slot": 0, "day": days[-1]}]).status_code, 409)
        self.assertEqual(self.accept(draft, profile="ophelie").status_code, 409)
        self.assertIsNone(self.client.get(self.url).json()["plan"])
        self.accept(draft).raise_for_status()
        last_week = self.client.get(self.url + "?week=2027-03-22").json()
        self.assertEqual(last_week["plan"]["programme_until"], goal["target_date"])
        self.assertEqual(last_week["plan"]["sessions"][0]["day"], days[-1])
        self.assertEqual(self.accept(draft).json()["revision"], 1)
        self.assertEqual([item["day"] for item in self.client.get(self.url + "/month?month=2027-03").json()["sessions"]],
                         [d for d in days if d.startswith("2027-03")])
        self.assertIsNone(self.client.get(self.url.replace("arnaud", "ophelie") + "?week=2027-03-22").json()["plan"])

    def test_programme_adaptation_keeps_reports_and_rejects_a_newer_week(self):
        draft = self.programme()
        self.assertEqual(draft["until"], "2026-12-20")
        initial = self.accept(draft).json()["plan"]["sessions"]
        report = self.record(initial[0]["workout"], phase="stopped", feeling=8)
        self.day = date(2026, 11, 25)
        self.assertIn("manquée", self.client.get(self.url).json()["review_reason"]["message"])
        revised = self.programme(report_id=report)
        self.assertEqual(self.contexts[-1]["bilan_choisi"]["feeling"], 8)
        self.assertEqual([i["status"] for i in self.contexts[-1]["semaine_a_adapter"][:2]], ["shortened", "missed"])
        self.week = "2026-12-07"
        other = self.propose(self.spec(self.week, "outdoor")).json()
        self.accept(other).raise_for_status()
        self.week = "2026-11-23"
        self.assertEqual(self.accept(revised).status_code, 409)
        self.assertEqual(self.client.get(self.url).json()["revision"], 1)
        fresh = self.programme(report_id=report)
        next_week_url = self.url + "?week=2026-11-30"
        next_session = self.client.get(next_week_url).json()["plan"]["sessions"][0]
        self.week = "2026-11-30"
        self.propose(self.spec(self.week, "outdoor")).raise_for_status()
        self.week = "2026-11-23"
        saved = self.accept(fresh).json()
        next_week = self.client.get(next_week_url).json()
        self.assertIsNone(next_week["proposal"])
        self.assertEqual(next_week["plan"]["sessions"][0]["workout_id"], next_session["workout_id"])
        self.assertEqual([i["id"] for i in saved["plan"]["sessions"][:2]], [i["id"] for i in initial])
        self.assertEqual(saved["plan"]["sessions"][0]["report"]["id"], report)
        self.assertIsNone(saved["review_reason"])

    def test_confirmed_week_routes_to_workouts_and_is_profile_scoped(self):
        response = self.propose(self.spec("2026-11-23"), self.spec("2026-11-24", "outdoor"), invalid_first=True)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("erreur_de_validation", self.contexts[-1])
        draft = response.json()
        self.assertIsNone(self.client.get(self.url).json()["plan"])
        self.assertEqual(self.accept(draft, profile="ophelie").status_code, 409)
        self.assertEqual(self.accept(draft, [{"slot": 0, "day": "2026-11-27"}]).status_code, 409)
        placements = [{"slot": 0, "day": "2026-11-25"}, {"slot": 1, "day": "2026-11-24"}]
        accepted = self.accept(draft, placements)
        self.assertEqual(accepted.status_code, 200, accepted.text)
        plan = accepted.json()["plan"]
        self.assertEqual([item["day"] for item in plan["sessions"]], ["2026-11-24", "2026-11-25"])
        workout = plan["sessions"][1]["workout"]
        self.assertEqual(workout["summary"]["sec"], 1200)
        self.assertEqual(self.accept(draft, placements).json()["plan"], plan)
        self.assertEqual(self.client.get("/api/profiles/arnaud/workouts").json()["workouts"], [])
        with self.db.transaction() as session:
            self.assertEqual(len(tools.profile_context(session, "arnaud", False)["training_schedule"]), 1)
            self.assertEqual(tools.profile_context(session, "ophelie", False)["training_schedule"], [])

    def test_adaptation_preserves_done_and_missed_and_reads_feedback(self):
        draft = self.propose(self.spec("2026-11-23"), self.spec("2026-11-24"),
                             self.spec("2026-11-25", "outdoor"), self.spec("2026-11-26")).json()
        initial = self.accept(draft).json()["plan"]["sessions"]
        report = self.record(initial[0]["workout"], feeling=8)
        self.record(initial[1]["workout"], mode="simulation")
        self.day = date(2026, 11, 25)
        outdoor = self.client.patch(f"{self.url}/{self.week}/outdoor/{initial[2]['id']}",
                                    json={"revision": 1, "minutes": 12, "km": 1.1, "feeling": 6})
        self.assertEqual(outdoor.status_code, 200, outdoor.text)
        self.assertEqual([item["status"] for item in outdoor.json()["plan"]["sessions"]],
                         ["done", "missed", "shortened", "planned"])
        note = "J’ai raccourci ma sortie dehors pour un rendez-vous."
        revised = self.propose(self.spec("2026-11-28", "outdoor"), request=self.request(report_id=report, note=note))
        self.assertEqual(revised.status_code, 200, revised.text)
        new = revised.json()
        self.assertEqual(self.contexts[-1]["bilan_choisi"]["feeling"], 8)
        self.assertEqual(self.contexts[-1]["semaine_a_adapter"][1]["status"], "missed")
        self.assertEqual(self.contexts[-1]["semaine_a_adapter"][2]["manual"]["feeling"], 6)
        workload = self.contexts[-1]["recent_training"]
        self.assertEqual([w["sessions"] for w in workload["weeks"]], [0, 0, 0, 0, 2])
        latest = workload["latest_sessions"][-1]
        self.assertEqual((latest["active_minutes"], latest["planned_minutes"], latest["feeling"]), (12, 20, 6))
        self.assertEqual(workload["weeks"][-1]["shortened"], 1)
        with self.db.transaction() as session:
            discussion = tools.profile_context(session, "arnaud", False)["planning_discussion"]
            self.assertEqual((discussion[-1]["note"], discussion[-1]["status"]), (note, "pending"))
            self.assertEqual(discussion[-1]["next_sessions"], new["data"]["sessions"])
            self.assertEqual(tools.profile_context(session, "arnaud", True)["planning_discussion"], [])
        self.assertEqual([item["day"] for item in new["replaces"]], ["2026-11-26"])
        saved = self.accept(new).json()["plan"]["sessions"]
        with self.db.transaction() as session:
            discussion = tools.profile_context(session, "arnaud", False)["planning_discussion"]
            self.assertEqual([(i["note"], i["status"]) for i in discussion], [(note, "accepted")])
        self.assertEqual([item["id"] for item in saved[:3]], [item["id"] for item in initial[:3]])
        self.assertEqual(saved[3]["day"], "2026-11-28")
        self.assertEqual(saved[0]["report"]["id"], report)

    def test_updated_goal_or_feedback_requires_a_fresh_proposal(self):
        initial = self.accept(self.propose(self.spec("2026-11-23")).json()).json()
        record = self.record(initial["plan"]["sessions"][0]["workout"])
        self.day = date(2026, 11, 24)
        draft = self.propose(self.spec("2026-11-26"), request=self.request(report_id=record)).json()
        changed = self.client.patch(f"/api/profiles/arnaud/recordings/{record}/feeling", json={"feeling": 9})
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(self.accept(draft).status_code, 409)
        draft = self.propose(self.spec("2026-11-26")).json()
        fresh_goal = self.client.patch("/api/profiles/arnaud/goal", json={**self.goal, "revision": 1, "description": "Récupérer"})
        self.assertEqual(fresh_goal.status_code, 200)
        self.assertEqual(self.accept(draft).status_code, 409)
        self.assertEqual(len(self.client.get(self.url).json()["plan"]["sessions"]), 1)

    def test_treadmill_budget_includes_automatic_cooldown(self):
        full = self.spec("2026-11-23")
        full["minutes"] = 30
        full["blocks"][1]["sec"] = 1200
        reply = self.propose(full)
        self.assertEqual(reply.status_code, 409)
        self.assertIn("retour au calme automatique", reply.json()["detail"])
        self.assertIsNone(self.client.get(self.url).json()["proposal"])

    def test_outdoor_intervals_require_exact_recovery_and_survive_confirmation(self):
        item = self.spec(self.week, "outdoor")
        series = {"repeat": 4, "seconds": 90, "cue": "Course soutenue et régulière",
                  "recovery_seconds": 60, "recovery_cue": "Trot facile"}
        item["outdoor_steps"] = [{"seconds": 360, "cue": "Échauffement"}, series, {"seconds": 300, "cue": "Fin facile"}]
        series["recovery_seconds"] = 80
        self.assertIn("1260", self.propose(item).json()["detail"])
        series["recovery_seconds"] = 60
        series["recovery_cue"] = None
        self.assertIn("récupération", self.propose(item).json()["detail"])
        series["recovery_cue"] = "Trot facile"
        draft = self.propose(item).json()
        plan = self.accept(draft).json()["plan"]["sessions"][0]
        self.assertEqual(plan["outdoor_steps"][1], series)
        self.assertEqual(plan["success_cue"], item["success_cue"])

    def test_existing_outdoor_draft_without_interval_details_can_still_be_accepted(self):
        draft = self.propose(self.spec(self.week, "outdoor")).json()
        legacy = dict(draft["data"]["sessions"][0])
        del legacy["outdoor_steps"], legacy["success_cue"]
        with self.db.write() as session:
            row = session.get(TrainingWeek, ("arnaud", self.week))
            old_draft = {**draft, "data": {**draft["data"], "sessions": [legacy]}}
            del old_draft["coach_input"]
            row.proposal = old_draft
        accepted = self.accept(draft).json()["plan"]["sessions"][0]
        self.assertEqual(accepted["purpose"], legacy["purpose"])
        self.assertNotIn("outdoor_steps", accepted)

    def test_month_reads_both_sides_of_a_week_only_in_the_right_month_and_profile(self):
        self.week = "2026-11-30"
        self.day = date(2026, 11, 30)
        draft = self.propose(self.spec("2026-11-30"), self.spec("2026-12-02", "outdoor")).json()
        sessions = self.accept(draft).json()["plan"]["sessions"]
        self.record(sessions[0]["workout"], feeling=6)
        self.week = "2026-12-07"
        next_draft = self.propose(self.spec("2026-12-07", "outdoor")).json()
        self.assertEqual(self.accept(next_draft).status_code, 200)
        november = self.client.get(self.url + "/month?month=2026-11").json()
        self.assertEqual([(entry["day"], entry["status"]) for entry in november["sessions"]], [("2026-11-30", "done")])
        self.assertNotIn("workout", november["sessions"][0])
        self.day = date(2026, 12, 3)
        december = self.client.get(self.url + "/month").json()
        self.assertEqual([(entry["day"], entry["status"]) for entry in december["sessions"]],
                         [("2026-12-02", "missed"), ("2026-12-07", "planned")])
        self.assertEqual(self.client.get("/api/profiles/ophelie/schedule/month").json()["sessions"], [])
        self.assertEqual(self.client.get(self.url + "/month?month=2026-13").status_code, 409)

    def test_calendar_includes_standalone_reports_and_deduplicates_planned_reports(self):
        workout = {**self.spec("2026-11-23"), "id": uuid4().hex, "version": 1, "name": "Séance libre"}
        first = self.record(workout, local_start=datetime(2026, 11, 23, 0, 15))
        second = self.record(workout, phase="stopped", local_start=datetime(2026, 11, 23, 17))
        self.record(workout, phase="cancelled")
        simulated = self.record(workout, mode="simulation")
        other = self.record(workout, profile="ophelie")
        december = self.record(workout, local_start=datetime(2026, 12, 1, 0, 15))

        month = self.url + "/month?month=2026-11"
        for url in (self.url, month):
            data = self.client.get(url).json()
            self.assertFalse(data["plan"] if url == self.url else data["sessions"])
            self.assertEqual([(item["day"], item["time"], item["id"], item["status"]) for item in data["history"]],
                             [("2026-11-23", "00:15", first, "done"), ("2026-11-23", "17:00", second, "shortened")])
            peer = self.client.get(url.replace("/arnaud/", "/ophelie/")).json()
            self.assertEqual([item["id"] for item in peer["history"]], [other])
            with patch.object(self.runtime, "simulation", True):
                self.assertEqual([item["id"] for item in self.client.get(url).json()["history"]], [simulated])

        planned = self.accept(self.propose(self.spec("2026-11-23")).json()).json()["plan"]["sessions"][0]
        linked = self.record(planned["workout"], phase="stopped")
        repeated = self.record(planned["workout"], local_start=datetime(2026, 11, 24, 9))
        for url, sessions in ((self.url, lambda data: data["plan"]["sessions"]),
                              (month, lambda data: data["sessions"])):
            body = self.client.get(url).json()
            self.assertEqual([item["id"] for item in body["history"]], [first, second, repeated])
            self.assertEqual(sessions(body)[0]["report"]["id"], linked)
        self.assertEqual([item["id"] for item in self.client.get(self.url + "/month?month=2026-12").json()["history"]],
                         [december])
        self.assertEqual(self.client.get(self.url + "/month?month=1900-01").json()["history"], [])

    def test_goal_progress_uses_local_periods_actual_sessions_and_the_confirmed_scope(self):
        self.week = "2026-11-30"
        self.day = date(2026, 11, 30)
        goal_url = "/api/profiles/arnaud/goal"
        rule = {"metric": "sessions", "period": "week", "target": 3}
        goal = self.client.patch(goal_url, json={**self.goal, "revision": 1, "tracking": rule}).json()
        plan = self.accept(self.propose(self.spec(self.week, "outdoor"), self.spec("2026-12-01")).json()).json()["plan"]
        outdoor, scheduled = plan["sessions"]
        self.client.patch(f"{self.url}/{self.week}/outdoor/{outdoor['id']}",
                          json={"revision": 1, "minutes": 12, "feeling": 8, "km": 1.2}).raise_for_status()
        linked = self.record(scheduled["workout"], local_start=datetime(2026, 12, 1, 0, 5))
        free = {**scheduled["workout"], "id": uuid4().hex}
        earlier = self.record(free, local_start=datetime(2026, 11, 29, 23, 55))
        self.record(free, local_start=datetime(2026, 11, 1, 8))
        self.record(free, phase="cancelled", local_start=datetime(2026, 11, 30, 8))
        simulated = self.record(free, mode="simulation", local_start=datetime(2026, 11, 30, 9))
        self.record(free, profile="ophelie", local_start=datetime(2026, 11, 30, 9))
        progress_url = goal_url + "/progress?on=2026-11-30"
        data = self.client.get(progress_url).json()
        self.assertEqual(data["comparison"], {"period": "week", "target": 3, "value": 2, "quality": "complete"})
        self.assertEqual((data["week"]["start"], data["week"]["end"], data["month"]["value"]),
                         ("2026-11-30", "2026-12-06", 3))
        self.assertEqual((data["week"]["active_minutes"], data["month"]["active_minutes"]), (32, 52))
        self.assertEqual([i["id"] for i in data["week"]["observations"]], [outdoor["id"], linked])
        self.assertEqual([i["href"] for i in data["week"]["observations"]],
                         ["#/planning?semaine=2026-11-30&jour=2026-11-30", f"#/bilans/{linked}"])
        self.assertEqual(self.client.get(goal_url + "/progress?on=2026-12-01").json()["month"]["value"], 1)
        with patch.object(self.runtime, "simulation", True):
            sim = self.client.get(progress_url).json()
            self.assertEqual([i["id"] for i in sim["week"]["observations"]], [simulated])
            for tool in ("get_session", "get_session_samples", "get_feedback"):
                self.assertIn("error", tools.execute(self.db, "arnaud", tool, json.dumps({"session_id": linked}),
                                                     user_text="", simulation=True))
        self.assertEqual(self.client.get(progress_url.replace("/arnaud/", "/ophelie/")).json()["week"]["sessions"], 1)

        self.assertEqual(self.propose(self.spec("2026-12-02", "outdoor")).status_code, 200)
        self.assertEqual(self.contexts[-1]["goal_progress"]["comparison"], data["comparison"])
        self.day = date(2027, 1, 4)
        context = tools.execute(self.db, "arnaud", "get_profile", "{}", user_text="")
        self.assertIn(earlier, [item["id"] for item in context["training_history"]])
        self.assertEqual(context["training_schedule"][0]["week"], self.week)
        self.assertEqual(context["active_training_goal"]["tracking"]["target"], 3)
        archived = tools.execute(self.db, "arnaud", "get_training_period", '{"day":"2026-11-30"}', user_text="")
        self.assertEqual(archived["goal_progress"]["comparison"], data["comparison"])
        updated = self.client.patch(goal_url, json={**goal, "tracking": {**rule, "period": "month",
                                    "include_shortened": False, "include_unplanned": False}}).json()
        filtered = self.client.get(progress_url).json()
        self.assertEqual((filtered["month"]["value"], filtered["week"]["value"]), (0, 1))
        # Un client antérieur à 0014 conserve la règle en modifiant seulement l'échéance.
        legacy = self.client.patch(goal_url, json={**self.goal, "revision": updated["revision"], "target_date": "2027-03-28"})
        self.assertEqual(legacy.json()["tracking"], updated["tracking"])

    def test_same_instant_across_blocks_does_not_interrupt_a_measured_run(self):
        def point(t, phase="running", speed=8):
            return {"t": t, "active_s": t, "phase": phase, "speed": speed}

        for boundary, seconds in [(point(2, "transitioning"), 4), (point(2, "paused"), 2),
                                  (point(2, speed=5), 2), (point(2, speed=None), 2)]:
            samples = [point(0), point(1), point(2), boundary, point(3), point(4)]
            value, partial = _continuous_minutes(samples, {"active_s": 4, "lost_entries": 0}, 7)
            self.assertAlmostEqual(value * 60, seconds)
            if seconds == 4:
                self.assertFalse(partial)

    def test_measured_distance_continuity_and_qualitative_observations(self):
        goal_url = "/api/profiles/arnaud/goal"
        workout = {**self.spec(self.week), "id": uuid4().hex, "version": 1}
        measured = self.record(workout, feeling=7)
        missing = self.record(workout, phase="stopped", feeling=None)
        with self.db.write() as session:
            # Deux passages mesurés, une lacune de trois secondes, puis une baisse de vitesse.
            for seq, (t, speed) in enumerate([(0, 8), (1, 8), (2, 8), (5, 8), (6, 8), (7, 4)]):
                session.add(RecordedEntry(session_id=measured, seq=seq, kind="sample", t=t, source="ftms",
                            at=self.week, data={"t": t, "active_s": t, "phase": "running", "speed": speed,
                                                "counter_m": t * 2, "target": 10}))
        revision = 1
        def read(metric, **fields):
            nonlocal revision
            response = self.client.patch(goal_url, json={**self.goal, "revision": revision,
                "tracking": {"metric": metric, "period": "week", **fields}})
            response.raise_for_status()
            revision = response.json()["revision"]
            return self.client.get(goal_url + "/progress").json()

        for metric in ("distance_km", "longest_distance_km"):
            week = read(metric, target=10)["week"]
            self.assertEqual((week["value"], week["quality"]), (.008, "partial"))
            self.assertCountEqual(week["incomplete_ids"], [measured, missing])
        continuous = read("continuous_minutes", target=30, min_speed_kmh=7)["week"]
        self.assertAlmostEqual(continuous["value"] * 60, 2, places=4)
        self.assertEqual(continuous["quality"], "partial")
        observed = {item["id"]: item["value"] for item in continuous["observations"]}
        self.assertAlmostEqual(observed[measured] * 60, 2)
        self.assertIsNone(observed[missing])
        empty = self.client.get(goal_url + "/progress?on=2020-01-01").json()["week"]
        self.assertEqual((empty["value"], empty["quality"]), (None, "unavailable"))
        self.assertEqual(read("active_minutes", target=90)["week"]["value"], 40)
        qualitative = read("observations")
        self.assertIsNone(qualitative["comparison"])
        self.assertEqual(qualitative["week"]["quality"], "observations")
        self.assertCountEqual([i["feeling"] for i in qualitative["week"]["observations"]], [7, None])
        with self.db.write() as session:
            row = session.get(RecordedSession, measured)
            row.checkpoint = {**row.checkpoint, "active_s": 0}
        self.assertEqual(read("distance_km", target=5)["week"]["quality"], "unavailable")

    def test_coach_can_read_every_page_of_a_long_archived_month(self):
        workout = {**self.spec(self.week), "id": uuid4().hex, "version": 1}
        old_ids = {self.record(workout, local_start=datetime(2026, 8, 1, 10)) for _ in range(120)}
        current = self.record(workout)
        context = tools.execute(self.db, "arnaud", "get_profile", "{}", user_text="")
        self.assertEqual([i["id"] for i in context["training_history"]], [current])
        august = next(m for m in context["training_months"] if m["month"] == "2026-08")
        self.assertEqual(august["recordings"], len(old_ids))
        found, offset = [], 0
        while offset is not None:
            page = tools.execute(self.db, "arnaud", "get_training_period",
                                 json.dumps({"day": "2026-08-01", "offset": offset}), user_text="")
            found.extend(i["id"] for i in page["training_history"])
            offset = page["next_offset"]
        self.assertCountEqual(found, old_ids)

        # Le bilan de la deuxième page ne figure ni dans les activités récentes ni dans
        # le contexte initial. Son lien doit rester ouvrable après relecture du chat.
        self.day = date(2027, 1, 4)
        async def cite_archive(_token, payload):
            output = json.loads(payload["input"][-1]["output"])
            if "training_history" not in output:
                yield completed([{"type": "function_call", "name": "get_training_period", "call_id": "archive",
                                  "arguments": '{"day":"2026-08-01","offset":24}'}])
                return
            item = output["training_history"][0]
            initial = json.loads(payload["input"][1]["content"])
            recent = initial["activities"]["recent"][0]["source"]
            yield {"type": "response.output_text.delta",
                   "delta": f"[Août]({item['href']}) et [dernier bilan]({recent['href']})."}
            yield completed()

        self.runtime.transport = capture_transport(cite_archive)
        base = "/api/profiles/arnaud/coach/conversations"
        conversation = self.client.post(base, json={}).json()["id"]
        self.client.post(f"{base}/{conversation}/messages",
                         json={"request_id": uuid4().hex, "text": "Retrouve mon bilan d’août."}).raise_for_status()
        turn = self.client.get(f"{base}/{conversation}").json()["items"][0]
        self.assertEqual(turn["status"], "completed")
        self.assertEqual([s["href"] for s in turn["sources"]], [f"#/bilans/{found[24]}", f"#/bilans/{current}"])
