"""Lecture et ressenti toujours limités au profil demandé côté serveur."""
from collections import OrderedDict
from threading import Lock
from weakref import WeakKeyDictionary

from sqlalchemy import func, select, tuple_

from ..storage.models import RecordedEntry, RecordedSession
from ..training.profiles import get_profile, utc_now
from .metrics import calculate_version


class RecordingNotFound(LookupError):
    pass


def owned(session, profile_id, session_id):
    get_profile(session, profile_id)
    row = session.scalar(select(RecordedSession).where(RecordedSession.id == session_id,
                                                     RecordedSession.profile_id == profile_id))
    if row is None:
        raise RecordingNotFound(session_id)
    return row


def brief(row):
    return {"id": row.id, "name": row.workout_snapshot["name"], "started_at": row.started_at,
            "mode": row.mode, "phase": row.checkpoint["phase"], "active_s": row.checkpoint["active_s"],
            "feeling": row.feeling, "closed": row.closed_at is not None}


def list_recordings(session, profile_id, after=None, workout_id=None):
    get_profile(session, profile_id)
    query = select(RecordedSession).where(RecordedSession.profile_id == profile_id)
    if workout_id:
        query = query.where(RecordedSession.workout_snapshot["id"].as_string() == workout_id)
    if after:
        cursor = owned(session, profile_id, after)
        query = query.where(tuple_(RecordedSession.started_at, RecordedSession.id) < (cursor.started_at, cursor.id))
    rows = list(session.scalars(query.order_by(RecordedSession.started_at.desc(), RecordedSession.id.desc()).limit(26)))
    return {"items": [brief(r) for r in rows[:25]], "next": rows[24].id if len(rows) > 25 else None}


# La série compacte conserve chaque instant et chaque coupure. Seul l'encodage change.
CHART_KEYS = ("t", "seq", "active_s", "phase", "block_index", "speed", "incline",
              "target", "target_incline", "applied_speed", "applied_incline")
_cache = WeakKeyDictionary()
_cache_lock = Lock()


def event_query(identifier):
    return select(RecordedEntry.t, RecordedEntry.at, RecordedEntry.kind, RecordedEntry.data).where(
        RecordedEntry.session_id == identifier, RecordedEntry.kind.not_in(["sample", "measurement"]))


def event_page(session, row, offset=0, limit=50, latest=False):
    sort = RecordedEntry.seq.desc() if latest else RecordedEntry.seq
    rows = session.execute(event_query(row.id).order_by(sort).offset(offset).limit(limit + 1)).mappings().all()
    page = [dict(r) for r in rows[:limit]]
    return {"items": list(reversed(page)) if latest else page,
            "next": offset + limit if len(rows) > limit else None}


def metadata(row):
    return {**brief(row), "profile": row.profile_snapshot, "workout": row.workout_snapshot,
            "checkpoint": row.checkpoint, "calculation_version": row.calculation_version,
            "persisted_at": row.persisted_at, "persisted_seq": row.persisted_seq, "lost_entries": row.lost_entries,
            "feeling_updated_at": row.feeling_updated_at}


def samples_for(session, row):
    return list(session.scalars(select(RecordedEntry.data).where(RecordedEntry.session_id == row.id,
                RecordedEntry.kind == "sample").order_by(RecordedEntry.seq)))


def analysis(session, row, samples=None):
    key = (row.id, row.calculation_version, row.persisted_seq, row.closed_at, row.persisted_at)
    engine = session.get_bind()
    if row.closed_at:
        with _cache_lock:
            cache = _cache.setdefault(engine, OrderedDict())
            if key in cache:
                cache.move_to_end(key)
                return cache[key]
    if samples is None:
        samples = samples_for(session, row)
    counts = dict(session.execute(select(RecordedEntry.kind, func.count()).where(
        RecordedEntry.session_id == row.id).group_by(RecordedEntry.kind)).all())
    result = {"raw_count": counts.get("measurement", 0),
              "event_count": sum(n for kind, n in counts.items() if kind not in {"sample", "measurement"}),
              "metrics": calculate_version(row.calculation_version, samples, row.checkpoint,
                                           row.profile_snapshot["weight_kg"], row.workout_snapshot["blocks"]),
              "points": [tuple(sample.get(k) for k in CHART_KEYS) for sample in samples]}
    if row.closed_at:
        with _cache_lock:
            cache[key] = result
            if len(cache) > 8:
                cache.popitem(last=False)
    return result


def chart_points(points, width):
    """Garder les extrêmes, les transitions et les deux bords de chaque coupure."""
    gaps = set()
    keep = {0, len(points) - 1} if points else set()
    time, _, _, phase, block, speed, incline, _, _, applied_speed, applied_incline = range(len(CHART_KEYS))
    for i in range(1, len(points)):
        a, b = points[i - 1], points[i]
        if b[time] - a[time] > 2:
            gaps.add(b[1])
            keep.update((i - 1, i))
        if (a[phase:block+1] != b[phase:block+1] or a[applied_speed:applied_incline+1] != b[applied_speed:applied_incline+1]
                or any((a[k] is None) != (b[k] is None) for k in (speed, incline))):
            keep.update((i - 1, i))
    if not width or len(points) <= width:
        return points, sorted(gaps)
    bucket = max(2, (len(points) * 4 + width - 1) // width)
    for start in range(0, len(points), bucket):
        for k in (speed, incline):
            valid = [i for i in range(start, min(len(points), start + bucket)) if points[i][k] is not None]
            if valid:
                keep.add(min(valid, key=lambda i: points[i][k]))
                keep.add(max(valid, key=lambda i: points[i][k]))
    return [points[i] for i in sorted(keep)], sorted(gaps)


def read(session, profile_id, session_id, *, compact=False, width=0):
    row = owned(session, profile_id, session_id)
    samples = None if compact else samples_for(session, row)
    result = analysis(session, row, samples)
    query = event_query(row.id)
    if compact:
        query = query.where(RecordedEntry.kind.in_(["phase", "adjustment", "interruption", "recovery"]))
    events = [dict(r) for r in session.execute(query.order_by(RecordedEntry.seq)).mappings()]
    data = {**metadata(row), "raw_count": result["raw_count"], "events": events, "metrics": result["metrics"]}
    if compact:
        from ..training import goals, schedule
        from ..storage.models import TrainingWeek
        goal = goals.read(session, profile_id)
        has_plan = goal and session.scalar(select(TrainingWeek.week).where(TrainingWeek.profile_id == profile_id,
            TrainingWeek.revision > 0, TrainingWeek.week >= schedule.monday(schedule.local_day()).isoformat(),
            TrainingWeek.plan["goal_revision"].as_integer() == goal.revision).limit(1))
        points, gaps = chart_points(result["points"], width)
        return {**data, "event_count": result["event_count"], "columns": CHART_KEYS, "points": points,
                "sample_count": len(result["points"]), "gap_sequences": gaps,
                "has_plan": bool(has_plan)}
    return {**data, "samples": samples}


def set_feeling(session, profile_id, session_id, value):
    row = owned(session, profile_id, session_id)
    if row.closed_at is None:
        raise ValueError("Le ressenti sera disponible après la clôture de la séance.")
    row.feeling = value
    row.feeling_updated_at = utc_now()
    return {"feeling": row.feeling, "updated_at": row.feeling_updated_at}
