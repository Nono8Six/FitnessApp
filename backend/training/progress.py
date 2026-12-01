"""Progression du profil sur les semaines et mois civils du Planning."""
from collections import Counter
from datetime import date, datetime, timedelta
from itertools import groupby, pairwise
import json

from sqlalchemy import select

from ..recording.metrics import Distance
from ..storage.models import RecordedEntry, RecordedSession
from . import goals, schedule


def _history(session, profile, mode, weeks):
    planned = {}
    history = schedule.free_activities(session, profile, mode)
    for week in weeks:
        for entry in week["sessions"]:
            if entry["report"]:
                planned[entry["report"]["id"]] = entry["id"]
            if manual := entry.get("manual"):
                history.append({"id": entry["id"], "venue": "outdoor", "day": entry["day"],
                                "href": f"#/planning?semaine={week['week']}&jour={entry['day']}",
                                "name": entry["name"], "status": entry["status"], "planned_id": entry["id"],
                                "active_s": manual["minutes"] * 60, "distance_km": manual.get("km"),
                                "feeling": manual.get("feeling")})
    # Une ligne par bilan. Les blocs du programme et les mesures brutes restent accessibles
    # au détail ; ne pas les charger pour compter les séances d'un historique entier.
    snapshot = RecordedSession.workout_snapshot
    rows = session.execute(select(
        RecordedSession.id, RecordedSession.started_at, RecordedSession.closed_at, RecordedSession.checkpoint,
        RecordedSession.feeling, RecordedSession.lost_entries, snapshot["name"].as_string().label("name"),
        snapshot["id"].as_string().label("workout_id"), snapshot["version"].as_integer().label("version"),
    ).where(
        RecordedSession.profile_id == profile, RecordedSession.mode == mode).order_by(RecordedSession.started_at, RecordedSession.id))
    for row in rows:
        outcome = schedule.record_status(row)
        local = datetime.fromisoformat(row.started_at).astimezone()
        history.append({"id": row.id, "venue": "treadmill", "day": local.date().isoformat(), "href": f"#/bilans/{row.id}",
                        "started_at": row.started_at, "name": row.name, "phase": row.checkpoint["phase"],
                        "workout_id": row.workout_id, "version": row.version,
                        "planned_id": planned.get(row.id), "status": outcome[0] if outcome else row.checkpoint["phase"],
                        "active_s": row.checkpoint["active_s"], "feeling": row.feeling, "lost_entries": row.lost_entries})
    return sorted(history, key=lambda item: (item["day"], item.get("started_at", ""), item["id"]))


def _observed_measure(points, item, rule):
    distance = Distance()
    longest = streak = observed = 0.
    for a, b in pairwise(points):
        if rule.metric != "continuous_minutes":
            distance.add(a, b)
            continue
        dt = b["t"] - a["t"]
        active = b["active_s"] - a["active_s"]
        # La phase running décrit le tapis. Le repère porte sur la vitesse mesurée
        # pendant du temps actif, jamais sur une foulée déduite du programme.
        if (not 0 < dt <= 2 or active <= 0 or abs(active - dt) > .03
                or a["phase"] not in {"running", "adjusting", "transitioning"}
                or b["phase"] not in {"running", "adjusting", "transitioning"}
                or a.get("speed") is None or b.get("speed") is None):
            streak = 0.
            continue
        observed += active
        if min(a["speed"], b["speed"]) >= rule.min_speed_kmh:
            streak += active
            longest = max(longest, streak)
        else:
            streak = 0.
    if rule.metric == "continuous_minutes":
        return (longest / 60 if observed else None,
                item["lost_entries"] > 0 or observed + .03 < item["active_s"])
    result = distance.result()
    partial = (result["distance_quality"] != "complete" or item["lost_entries"] > 0
               or distance.valid_s + .03 < item["active_s"])
    meters = result["distance_m"]
    return (meters / 1000 if meters is not None else None, partial)


def _period(start, end, items, measures, rule):
    selected = [item for item in items if start.isoformat() <= item["day"] < end.isoformat()]
    result = {"start": start.isoformat(), "end": (end - timedelta(days=1)).isoformat(),
              "sessions": len(selected), "active_minutes": round(sum(i["active_s"] for i in selected) / 60, 3),
              "observations": [{k: i[k] for k in ("id", "day", "name", "venue", "href", "planned_id",
                                                  "status", "active_s", "feeling")} for i in selected]}
    if not rule or rule.metric == "observations":
        return {**result, "value": None, "quality": "observations" if rule else "unconfigured"}
    if rule.metric == "sessions":
        return {**result, "value": len(selected), "quality": "complete"}
    if rule.metric == "active_minutes":
        return {**result, "value": result["active_minutes"], "quality": "complete"}
    readings = [measures[item["id"]] for item in selected]
    for observation, (value, _) in zip(result["observations"], readings):
        observation["value"] = value
    known = [v for v, _ in readings if v is not None]
    missing = [i["id"] for i, (value, partial) in zip(selected, readings) if partial or value is None]
    value = sum(known) if rule.metric == "distance_km" else max(known, default=0.)
    unavailable = not known and (bool(readings) or rule.metric in {"continuous_minutes", "longest_distance_km"})
    note = None
    if missing:
        note = ("Un passage continu exige des vitesses mesurées sans interruption. Une sortie déclarée ne contient pas cette série."
                if rule.metric == "continuous_minutes" else
                "Une distance déclarée manque ou le compteur du tapis ne couvre pas toute la séance.")
    return {**result, "value": None if unavailable else round(value, 6),
            "quality": "unavailable" if unavailable else "partial" if missing else "complete",
            "incomplete_ids": missing, "quality_note": note}


def _progress(session, day, history, rule):
    week = schedule.monday(day)
    month = day.replace(day=1)
    next_week = week + timedelta(days=7)
    next_month = (month + timedelta(days=32)).replace(day=1)
    lower, upper = min(week, month).isoformat(), max(next_month, next_week).isoformat()
    items = [i for i in history if lower <= i["day"] < upper and i["active_s"] > 0
             and (i["status"] == "done" or i["status"] == "shortened" and (not rule or rule.include_shortened))
             and (not rule or rule.include_unplanned or i["planned_id"])]
    measures = {}
    if rule and rule.metric in {"distance_km", "longest_distance_km", "continuous_minutes"}:
        treadmill = {}
        for item in items:
            value = item.get("distance_km") if rule.metric != "continuous_minutes" else None
            measures[item["id"]] = (value, value is None)
            if item["venue"] == "treadmill":
                treadmill[item["id"]] = item
        if treadmill:
            samples = session.execute(select(RecordedEntry.session_id, RecordedEntry.data).where(
                RecordedEntry.kind == "sample", RecordedEntry.session_id.in_(treadmill.keys())
            ).order_by(RecordedEntry.session_id, RecordedEntry.seq))
            for identifier, group in groupby(samples, key=lambda row: row.session_id):
                measures[identifier] = _observed_measure((row.data for row in group), treadmill[identifier], rule)
    periods = {"week": _period(week, next_week, items, measures, rule),
               "month": _period(month, next_month, items, measures, rule)}
    comparison = None
    if rule and rule.target is not None:
        period = periods[rule.period]
        comparison = {"period": rule.period, "value": period["value"], "target": rule.target, "quality": period["quality"]}
    return {**periods, "comparison": comparison}


def recent_training(history, weeks, today):
    """Quatre semaines civiles terminées et la semaine en cours, indépendamment du repère choisi."""
    start = schedule.monday(today) - timedelta(weeks=4)
    buckets = {}
    for offset in range(5):
        week = start + timedelta(weeks=offset)
        buckets[week.isoformat()] = {"week": week.isoformat(), "through": min(week + timedelta(days=6), today).isoformat(),
                                      "sessions": 0, "active_minutes": 0., "longest_minutes": None, "shortened": 0}
    entries = {item["id"]: item for week in weeks for item in week["sessions"]}
    recent = []
    for item in history:
        if not start.isoformat() <= item["day"] <= today.isoformat() or item["status"] not in {"done", "shortened"}:
            continue
        minutes = item["active_s"] / 60
        if minutes <= 0:
            continue
        bucket = buckets[schedule.monday(date.fromisoformat(item["day"])).isoformat()]
        bucket["sessions"] += 1
        bucket["active_minutes"] += minutes
        bucket["longest_minutes"] = max(bucket["longest_minutes"] or 0, round(minutes, 2))
        bucket["shortened"] += item["status"] == "shortened"
        planned = entries.get(item["planned_id"])
        recent.append({"id": item["id"], "day": item["day"], "name": item["name"], "venue": item["venue"], "href": item["href"],
                       "status": item["status"], "active_minutes": round(minutes, 2), "feeling": item["feeling"],
                       "planned_minutes": planned["minutes"] if planned else None,
                       "planned_effort": planned["effort"] if planned else None})
    for bucket in buckets.values():
        bucket["active_minutes"] = round(bucket["active_minutes"], 2)
    return {"weeks": list(buckets.values()), "latest_sessions": recent[-5:]}


def five_weeks(session, profile, simulation):
    today = schedule.local_day()
    start = schedule.monday(today) - timedelta(weeks=4)
    goal = goals.read(session, profile)
    weeks = schedule.coach_context(session, profile, simulation)
    history = _history(session, profile, "simulation" if simulation else "reel", weeks)
    buckets = {w["week"]: {**w, "planned": 0, "observations": []} for w in recent_training(history, weeks, today)["weeks"]}
    phase = None
    for week in weeks:
        if week["week"] in buckets:
            buckets[week["week"]]["planned"] = len(week["sessions"])
        if goal and week["goal_revision"] == goal.revision and week["week"] == schedule.monday(today).isoformat():
            phase = next((p for p in week["phases"] if p["until"] >= today.isoformat()), None)
    selected = [i for i in history if start.isoformat() <= i["day"] <= today.isoformat()
                and i["status"] in {"done", "shortened"} and i["active_s"] > 0]
    treadmill = {i["id"]: i for i in selected if i["venue"] == "treadmill"}
    if treadmill:
        rows = session.execute(select(RecordedEntry.session_id, RecordedEntry.data).where(
            RecordedEntry.kind == "sample", RecordedEntry.session_id.in_(treadmill)).order_by(
            RecordedEntry.session_id, RecordedEntry.seq))
        for identifier, points in groupby(rows, key=lambda row: row.session_id):
            distance = Distance()
            for a, b in pairwise(row.data for row in points):
                distance.add(a, b)
            result = distance.result()
            item = treadmill[identifier]
            if result["distance_m"] is not None:
                item["distance_km"] = result["distance_m"] / 1000
                item["partial"] = result["distance_quality"] != "complete" or bool(item["lost_entries"]) or distance.valid_s + .03 < item["active_s"]
    for item in selected:
        bucket = buckets[schedule.monday(date.fromisoformat(item["day"])).isoformat()]
        bucket["observations"].append({k: item[k] for k in ("id", "day", "name", "href", "status", "planned_id",
            "active_s", "feeling", "venue")} | {"value": item.get("distance_km"), "partial": item.get("partial", False)})
    return {"weeks": list(buckets.values()), "phase": phase}


def context(session, profile, simulation, on: date | None = None):
    goal = goals.read(session, profile)
    mode = "simulation" if simulation else "reel"
    weeks = schedule.coach_context(session, profile, simulation)
    history = _history(session, profile, mode, weeks)
    today = on or schedule.local_day()
    progress = _progress(session, today, history, goal.tracking if goal else None)
    return {"active_training_goal": goal.model_dump() if goal else None,
            "training_schedule": weeks, "training_history": history,
            "goal_progress": {"mode": mode, **progress}, "recent_training": recent_training(history, weeks, today),
            "planning_discussion": schedule.planning_discussion(session, profile, goal, simulation, today)}


def month_context(data, day, offset=0, limit=24):
    month = day.isoformat()[:7]
    history = [i for i in reversed(data["training_history"]) if i["day"].startswith(month)]
    summary = dict(data["goal_progress"])
    for period in ("week", "month"):
        total = summary[period]
        observations = total["observations"]
        summary[period] = {**total, "observations": observations[-limit:],
                           "observations_partial": len(observations) > limit}
        if "incomplete_ids" in total:
            summary[period]["incomplete_ids"] = total["incomplete_ids"][-limit:]
            summary[period]["incomplete_total"] = len(total["incomplete_ids"])
    return {"goal_progress": summary, "active_training_goal": data["active_training_goal"], "planning_discussion": data["planning_discussion"],
            "training_history": history[offset:offset + limit], "history_total": len(history),
            "next_offset": offset + limit if offset + limit < len(history) else None,
            "training_schedule": [{**week, "sessions": sessions} for week in data["training_schedule"]
                                  if (sessions := [i for i in week["sessions"] if i["day"].startswith(month)])]}


def chat_context(session, profile, simulation):
    today = schedule.local_day()
    data = context(session, profile, simulation, today)
    if len(json.dumps(data, ensure_ascii=False)) <= 35_000:
        return data
    # L'entrée du chat est bornée. Garder l'inventaire de tous les mois, avec un outil
    # de lecture pour chaque période, y compris les sorties déclarées et les semaines éloignées.
    trained = Counter(i["day"][:7] for i in data["training_history"])
    planned = Counter(i["day"][:7] for w in data["training_schedule"] for i in w["sessions"])
    current = month_context(data, today)
    current["recent_training"] = data["recent_training"]
    # Garder aussi les prochains entraînements si la semaine chevauche deux mois.
    next_week = (schedule.monday(today) + timedelta(days=7)).isoformat()
    adjacent = [w for w in data["training_schedule"] if w["week"] in {schedule.monday(today).isoformat(), next_week}]
    by_week = {w["week"]: w for w in [*current["training_schedule"], *adjacent]}
    current["training_schedule"] = [by_week[key] for key in sorted(by_week)]
    current["training_months"] = [{"month": m, "recordings": trained[m], "scheduled": planned[m]}
                                  for m in sorted(trained.keys() | planned.keys())]
    current["history_access"] = "Inventaire de tous les mois. Lire les bilans par mois avec get_training_period et next_offset."
    return current
