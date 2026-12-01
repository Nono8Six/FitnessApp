"""Semaines acceptées, états dérivés des bilans et rapprochement des versions de séance."""
import hashlib
import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from itertools import groupby
from typing import Annotated, Literal
from uuid import uuid4

from pydantic import AfterValidator, Field, StringConstraints, field_validator
from sqlalchemy import func, select

from ..coach import insights, memory, workout_proposals
from ..recording import service
from ..storage.models import OutdoorActivity, RecordedSession, TrainingWeek, WorkoutVersion
from . import goals, workouts
from .execution import COOLDOWN_SECONDS
from .profiles import ProfileConflict, get_profile, utc_now

ID = Annotated[str, Field(pattern=r"^[a-f0-9]{32}$")]


def iso_day(value: str) -> str:
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Date au format AAAA-MM-JJ requise.")
    return value


Day = Annotated[str, AfterValidator(iso_day)]
Weekday = Annotated[int, Field(ge=0, le=6)]
ShortText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]


class InvalidProposal(ProfileConflict):
    pass


class Availability(workouts.Input):
    weekdays: list[Weekday] = Field(min_length=1, max_length=7)
    minutes: int = Field(ge=15, le=120)
    venue: Literal["treadmill", "outdoor", "both"]
    baseline: str = Field(default="", max_length=240)

    @field_validator("weekdays")
    @classmethod
    def unique_days(cls, value):
        if len(set(value)) != len(value):
            raise ValueError("Choisissez chaque jour une seule fois.")
        return sorted(value)


class Request(workouts.Input):
    week: Day
    scope: Literal["week", "programme"] = "week"
    availability: Availability
    note: str = Field(default="", max_length=320)
    report_id: ID | None = None


class OutdoorStep(workouts.Input):
    cue: ShortText = Field(description="Action et sensation pendant le passage, en français.")
    seconds: int = Field(ge=1, le=7200)
    repeat: int = Field(default=1, ge=1, le=120)
    recovery_seconds: int = Field(default=0, ge=0, le=7200, description="Entre deux passages, jamais après le dernier.")
    recovery_cue: ShortText | None = None


class SessionTemplate(workouts.Input):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    minutes: int = Field(ge=12, le=120)
    purpose: ShortText = Field(description="Pourquoi cette séance à ce stade de l'objectif.")
    success_cue: ShortText | None = Field(default=None, description="Signe concret de réussite et adaptation si trop difficile.")
    effort: int = Field(ge=1, le=8)
    venue: Literal["treadmill", "outdoor"]
    blocks: list[workouts.Step | workouts.Repeat] = Field(max_length=12)
    outdoor_steps: list[OutdoorStep] = Field(default_factory=list, max_length=12)


class SessionSpec(SessionTemplate):
    day: Day


class Phase(workouts.Input):
    until: Day
    focus: ShortText
    checkpoint: ShortText | None = Field(default=None, description="Signe observable pour avancer ou revoir l'étape.")


class ProgrammeDetails(workouts.Input):
    focus: ShortText
    explanation: ShortText
    phases: list[Phase] = Field(max_length=5)


class Proposal(ProgrammeDetails):
    sessions: list[SessionSpec] = Field(max_length=7)


class WeekSlot(workouts.Input):
    weekday: Weekday
    template: int = Field(ge=0, description="Index à partir de zéro dans templates.")


class ProgrammePhase(Phase):
    cycle: list[Annotated[list[WeekSlot], Field(max_length=7)]] = Field(min_length=1, max_length=4,
        description="Semaines types successives, répétées pendant cette étape. Liste vide pour une semaine de repos.")


class Programme(ProgrammeDetails):
    phases: list[ProgrammePhase] = Field(min_length=1, max_length=5)
    templates: list[SessionTemplate] = Field(max_length=24)


class DatedProgramme(ProgrammeDetails):
    sessions: list[SessionSpec] = Field(max_length=364)


class Placement(workouts.Input):
    slot: int = Field(ge=0, lt=364)
    day: Day


class Accept(workouts.Input):
    id: ID
    placements: list[Placement] = Field(max_length=364)


class OutdoorValues(workouts.Input):
    minutes: int = Field(ge=1, le=720)
    km: float | None = Field(default=None, gt=0, le=200)
    feeling: int | None = Field(default=None, ge=1, le=10)


class OutdoorLog(OutdoorValues):
    revision: int = Field(ge=1)


class ActivityLog(OutdoorValues):
    day: Day
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    revision: int = Field(ge=0)
    linked_id: ID | None = None


@dataclass(frozen=True)
class Preparation:
    row: TrainingWeek | None
    weeks: dict
    until: date
    goal: goals.Goal
    weight: float | None
    rhythm: int
    limits: dict
    locked: list[dict]
    allowed: list[str]
    source: dict | None
    previous: list[dict]
    entries: list[dict]
    fingerprint: str


def local_day():
    # Même date locale que le Coach sur le PC qui héberge l'application.
    return date.today()


def monday(day):
    return day - timedelta(days=day.weekday())


def week_date(value, today):
    try:
        week = date.fromisoformat(value) if value else monday(today)
    except ValueError:
        raise ProfileConflict("Choisissez une date de semaine valide.") from None
    if not date(1900, 1, 1) < week < date(9999, 1, 1) or week.weekday() != 0:
        raise ProfileConflict("Choisissez le lundi de la semaine à consulter.")
    return week


def _row(session, profile, week):
    return session.get(TrainingWeek, (profile, week.isoformat()))


def record_status(row):
    if row.closed_at is None:
        return "in_progress", 3
    if row.checkpoint["active_s"] <= 0 or row.checkpoint.get("phase") == "cancelled":
        return None
    if row.checkpoint.get("phase") == "completed":
        return "done", 2
    return "shortened", 1


def _reports(session, profile, scheduled_days, simulation):
    if not scheduled_days:
        return {}
    mode = "simulation" if simulation else "reel"
    rows = session.scalars(select(RecordedSession).where(
        RecordedSession.profile_id == profile, RecordedSession.mode == mode,
        RecordedSession.workout_snapshot["id"].as_string().in_(scheduled_days.keys()),
        RecordedSession.workout_snapshot["version"].as_integer() == 1,
    ).order_by(RecordedSession.started_at.desc(), RecordedSession.id.desc()))
    best = {}
    for row in rows:
        key = row.workout_snapshot["id"]
        outcome = record_status(row)
        if outcome is None:
            continue
        status, rank = outcome
        local_day = datetime.fromisoformat(row.started_at).astimezone().date().isoformat()
        priority = (status == "in_progress", local_day == scheduled_days[key], rank)
        if key not in best or best[key][0] < priority:
            best[key] = (priority, status, {**service.brief(row), "source": insights.link(row)})
    return best


def _calendar_history(session, profile, start, end, simulation, entries):
    # Les jours UTC voisins couvrent tout décalage local. Convertir uniquement les heures enregistrées
    # évite les limites de conversion de Windows pour un calendrier ancien ou lointain.
    lower = (start - timedelta(days=1)).isoformat()
    upper = (end + timedelta(days=1)).isoformat()
    linked = {(entry["day"], entry["report"]["id"]) for entry in entries
              if entry["report"] and entry["status"] != "in_progress"}
    rows = session.scalars(select(RecordedSession).where(
        RecordedSession.profile_id == profile, RecordedSession.mode == ("simulation" if simulation else "reel"),
        RecordedSession.started_at >= lower, RecordedSession.started_at < upper, RecordedSession.closed_at.is_not(None),
    ).order_by(RecordedSession.started_at, RecordedSession.id))
    history = []
    for row in rows:
        outcome = record_status(row)
        if outcome is None:
            continue
        local = datetime.fromisoformat(row.started_at).astimezone()
        if not start <= local.date() < end:
            continue
        day = local.date().isoformat()
        if (day, row.id) not in linked:
            history.append({"id": row.id, "day": day, "time": local.strftime("%H:%M"),
                            "name": row.workout_snapshot["name"], "status": outcome[0],
                            "active_s": row.checkpoint["active_s"], "feeling": row.feeling})
    history.extend(free_activities(session, profile, "simulation" if simulation else "reel", start, end))
    return sorted(history, key=lambda item: (item["day"], item["time"], item["id"]))


def _sessions(session, profile, row, today, simulation, active=None, *, detailed=False, reports=None):
    if row is None or row.plan is None:
        return []
    entries = row.plan["sessions"]
    if reports is None:
        scheduled_days = {item["workout_id"]: item["day"] for item in entries if item["workout_id"]}
        reports = _reports(session, profile, scheduled_days, simulation)
    results = []
    mode = "simulation" if simulation else "reel"
    for item in entries:
        workout_id, recorded = item["workout_id"], reports.get(item["workout_id"])
        manual = item.get("manual")
        # Les anciens bilans dehors appartiennent à la base du mode dans laquelle ils ont été saisis.
        if manual and manual.get("mode", mode) != mode:
            item = {k: v for k, v in item.items() if k != "manual"}
            manual = None
        status = "missed" if item["day"] < today.isoformat() else "planned"
        if manual is not None:
            status = "done" if manual["minutes"] >= item["minutes"] else "shortened"
        if recorded:
            status = recorded[1]
        if workout_id and workout_id == active:
            status = "in_progress"
        result = {**item, "status": status, "report": recorded[2] if recorded else None}
        if detailed:
            result["workout"] = None
            if workout_id and status == "planned":
                try:
                    result["workout"] = next((w for w in workouts.versions(session, profile, workout_id) if w["version"] == 1), None)
                except workouts.WorkoutNotFound:
                    pass  # Un programme supprimé reste identifiable dans le planning.
        results.append(result)
    return results


def view(session, profile, requested=None, simulation=False, active=None):
    today = local_day()
    week = week_date(requested, today)
    goal = goals.read(session, profile)
    row = _row(session, profile, week)
    prior = session.scalars(select(TrainingWeek).where(
        TrainingWeek.profile_id == profile, TrainingWeek.week <= week.isoformat(),
        TrainingWeek.revision > 0).order_by(TrainingWeek.week.desc()).limit(1)).first()
    plan = row.plan if row else None
    result = _sessions(session, profile, row, today, simulation, active, detailed=True)
    return {"today": today.isoformat(), "week": week.isoformat(), "revision": row.revision if row else 0,
            "goal": goal.model_dump() if goal else None, "available": prior.plan["availability"] if prior else None,
            "plan": {**plan, "sessions": result} if plan else None, "proposal": row.proposal if row else None,
            "review_reason": review_reason(session, profile, plan, today, simulation)
                if plan and plan.get("programme_until", "") >= today.isoformat() and week >= monday(today) else None,
            "history": _calendar_history(session, profile, week, week + timedelta(days=7), simulation, result)}


def review_reason(session, profile, plan, today, simulation):
    """Un nouveau bilan ou un créneau manqué invite à la relecture, sans déclencher d'inférence."""
    since = plan["reviewed_at"]
    mode = "simulation" if simulation else "reel"
    latest = func.max(RecordedSession.closed_at, func.coalesce(RecordedSession.feeling_updated_at, ""))
    report = session.scalar(select(RecordedSession).where(RecordedSession.profile_id == profile,
        RecordedSession.mode == mode, latest > since, RecordedSession.checkpoint["active_s"].as_float() > 0,
        RecordedSession.checkpoint["phase"].as_string() != "cancelled").order_by(latest.desc()).limit(1))
    latest_free = session.scalar(select(OutdoorActivity).where(OutdoorActivity.profile_id == profile,
        OutdoorActivity.mode == mode, OutdoorActivity.linked_id.is_(None), OutdoorActivity.updated_at > since)
        .order_by(OutdoorActivity.updated_at.desc()).limit(1))
    if latest_free:
        return {"message": f"Sortie dehors à prendre en compte · {latest_free.name}", "report_id": None}
    if report:
        return {"message": f"Nouveau bilan à prendre en compte · {report.workout_snapshot['name']}", "report_id": report.id}
    weeks = session.scalars(select(TrainingWeek).where(TrainingWeek.profile_id == profile,
        TrainingWeek.revision > 0, TrainingWeek.week.between(monday(date.fromisoformat(plan["reviewed_on"])).isoformat(),
        monday(today).isoformat())).order_by(TrainingWeek.week.desc()))
    for row in weeks:
        for item in reversed(_sessions(session, profile, row, today, simulation)):
            if item.get("manual", {}).get("updated_at", "") > since:
                return {"message": f"Bilan de sortie à prendre en compte · {item['name']}", "report_id": None}
            if item["status"] == "missed" and item["day"] >= plan["reviewed_on"]:
                return {"message": f"Séance manquée · {item['name']}", "report_id": None}
    return None


def month_view(session, profile, requested=None, simulation=False, active=None):
    today = local_day()
    get_profile(session, profile)
    try:
        start = date.fromisoformat(requested + "-01") if requested else today.replace(day=1)
    except ValueError:
        raise ProfileConflict("Choisissez un mois valide.") from None
    if start.year < 1900 or start.year >= 9999:
        raise ProfileConflict("Choisissez un mois valide.")
    end = (start + timedelta(days=32)).replace(day=1)
    first_day, next_month = start.isoformat(), end.isoformat()
    weeks = session.scalars(select(TrainingWeek).where(
        TrainingWeek.profile_id == profile, TrainingWeek.revision > 0,
        TrainingWeek.week >= monday(start).isoformat(), TrainingWeek.week < next_month,
    ).order_by(TrainingWeek.week))
    entries = [entry for row in weeks for entry in _sessions(session, profile, row, today, simulation, active)
               if first_day <= entry["day"] < next_month]
    return {"today": today.isoformat(), "month": first_day[:7], "sessions": entries,
            "history": _calendar_history(session, profile, start, end, simulation, entries)}


def coach_context(session, profile, simulation=False):
    today = local_day()
    weeks = session.scalars(select(TrainingWeek).where(
        TrainingWeek.profile_id == profile, TrainingWeek.revision > 0).order_by(TrainingWeek.week)).all()
    days = {item["workout_id"]: item["day"] for row in weeks for item in row.plan["sessions"] if item["workout_id"]}
    reports = _reports(session, profile, days, simulation)
    return [{"week": row.week, "goal_revision": row.plan.get("goal_revision"), "focus": row.plan["focus"], "phases": row.plan["phases"],
             "availability": row.plan["availability"], "explanation": row.plan["explanation"],
             "sessions": _sessions(session, profile, row, today, simulation, reports=reports)} for row in weeks]


def planning_discussion(session, profile, goal, simulation, on):
    """Dernière demande acceptée et dernière proposition en attente pour cet objectif et ce mode."""
    if goal is None:
        return []
    messages = []
    for column, status in ((TrainingWeek.plan, "accepted"), (TrainingWeek.proposal, "pending")):
        context = column["coach_input"]
        details = column["data"] if status == "pending" else column
        fields = [context, details["explanation"]]
        if status == "pending":
            fields.append(details["sessions"])
        row = session.execute(select(*fields)
            .where(TrainingWeek.profile_id == profile, context["goal_revision"].as_integer() == goal.revision,
                   context["mode"].as_string() == ("simulation" if simulation else "reel"))
            .order_by(context["submitted_at"].as_string().desc(), TrainingWeek.week.desc()).limit(1)).first()
        if row:
            message = {**row[0], "status": status, "coach_explanation": row[1]}
            if status == "pending":
                upcoming = sorted((item for item in row[2] if item["day"] >= on.isoformat()), key=lambda item: item["day"])
                message["next_sessions"] = upcoming[:3]
                message["more_sessions"] = len(upcoming) > 3
            messages.append(message)
    return messages


def _inputs(session, profile, request, simulation, active):
    now = local_day()
    week = week_date(request.week, now)
    goal = goals.read(session, profile)
    if goal is None:
        raise ProfileConflict("Définissez d’abord votre objectif dans Aujourd’hui.")
    row = _row(session, profile, week)
    if week < monday(now) or (not goal.target_date and week > monday(now) + timedelta(days=7) and not (row and row.plan)):
        raise ProfileConflict("Choisissez une semaine à venir de votre programme.")
    until = week + timedelta(days=6)
    if request.scope == "programme":
        # Une confirmation transporte au maximum 52 semaines de placements dans le corps HTTP.
        until = week + timedelta(weeks=52 if goal.target_date else 4) - timedelta(days=1)
    if goal.target_date:
        until = min(until, date.fromisoformat(goal.target_date))
    if until < max(week, now):
        raise ProfileConflict("L’échéance de cet objectif est dépassée pour la période choisie.")
    current = get_profile(session, profile)
    limits = workout_proposals.request_limits(session, profile)
    if limits["restrictions_to_confirm"]:
        raise ProfileConflict("Confirmez la restriction déclarée dans Coach › Mémoire avant de préparer la semaine.")
    slot_seconds = request.availability.minutes * 60
    limits["max_duration_sec"] = min(slot_seconds, limits.get("max_duration_sec") or slot_seconds)
    weeks = {item.week: item for item in session.scalars(select(TrainingWeek).where(
        TrainingWeek.profile_id == profile, TrainingWeek.week.between(week.isoformat(), until.isoformat())
    ).order_by(TrainingWeek.week))}
    previous = _row(session, profile, week - timedelta(days=7))
    scheduled_days = {item["workout_id"]: item["day"] for w in weeks.values() if w.plan
                      for item in w.plan["sessions"] if item["workout_id"]}
    reports = _reports(session, profile, scheduled_days, simulation)
    current_entries = [item for w in weeks.values() for item in _sessions(session, profile, w, now, simulation, active, reports=reports)]
    previous_entries = _sessions(session, profile, previous, now, simulation, active)
    locked = [entry for entry in current_entries if entry["status"] != "planned" or entry["day"] > until.isoformat()]
    locked_days = {entry["day"] for entry in locked}
    allowed = []
    for offset in range((until - week).days + 1):
        day = week + timedelta(days=offset)
        if day >= now and day.weekday() in request.availability.weekdays and day.isoformat() not in locked_days:
            allowed.append(day.isoformat())
    if not allowed:
        raise ProfileConflict("Aucun créneau disponible sur cette période. Modifiez les jours choisis ou vérifiez l’échéance.")
    report = service.owned(session, profile, request.report_id) if request.report_id else None
    mode = "simulation" if simulation else "reel"
    if report and (report.mode != mode or not report.closed_at):
        raise ProfileConflict("Ce bilan ne peut pas servir à adapter ce planning.")
    recent = insights.listing(session, profile, mode=mode, limit=5)["items"]
    source = {**service.brief(report), "source": insights.link(report)} if report else None
    programme_state = {}
    if request.scope == "programme":
        revisions = session.execute(select(TrainingWeek.week, TrainingWeek.revision).where(
            TrainingWeek.profile_id == profile, TrainingWeek.revision > 0, TrainingWeek.week <= until.isoformat()))
        feedback = session.execute(select(func.count(RecordedSession.id), func.max(RecordedSession.closed_at),
            func.max(RecordedSession.feeling_updated_at)).where(RecordedSession.profile_id == profile,
            RecordedSession.mode == mode, RecordedSession.closed_at.is_not(None))).one()
        programme_state = {"versions": dict(revisions.all()), "feedback": tuple(feedback),
                           "rhythm": current.weekly_goal, "until": until.isoformat()}
    last_outdoor = session.scalar(select(func.max(OutdoorActivity.updated_at)).where(
        OutdoorActivity.profile_id == profile, OutdoorActivity.mode == mode))
    if last_outdoor:
        programme_state["outdoor_update"] = last_outdoor
    fingerprint = hashlib.sha256(json.dumps({
        "date": now.isoformat(), "goal": goal.model_dump(mode="json", exclude={"tracking"} if goal.tracking is None else set()),
        "weight": current.weight_kg,
        "limits": limits, "current": current_entries, "previous": previous_entries,
        "version": row.revision if row else 0, "recent": recent, "report": source,
        **programme_state,
    }, ensure_ascii=False, sort_keys=True).encode()).hexdigest()
    return Preparation(row, weeks, until, goal, current.weight_kg, current.weekly_goal, limits, locked, allowed, source,
                       previous_entries, current_entries, fingerprint)


def build_context(session, profile, request, simulation=False, active=None):
    prepared = _inputs(session, profile, request, simulation, active)
    activity = insights.context(session, profile, simulation)
    relevant = [fact for fact in memory.context(session, profile)["facts"]
                if fact["status"] == "active" and not fact["expired"]]
    recent_details = [{
        "name": item["name"], "date": item["started_at"], "mode": item["mode"], "phase": item["phase"],
        "feeling": item["feeling"], "active_s": item["metrics"]["active_s"], "speed_avg": item["metrics"]["speed_avg"],
        "distance_m": item["metrics"]["distance_m"], "distance_quality": item["metrics"]["distance_quality"],
    } for item in activity["recent"]]
    return prepared.fingerprint, {
        "objectif": prepared.goal.model_dump(exclude={"revision"}), "rythme_reglages": prepared.rhythm,
        "semaine": request.week, "dates_autorisees": prepared.allowed, "limites": prepared.limits,
        "fin_de_la_periode": prepared.until.isoformat(),
        "disponibilites": request.availability.model_dump(),
        "minutes_programme_tapis_max": (prepared.limits["max_duration_sec"] - COOLDOWN_SECONDS) // 60,
        "message_de_la_semaine": request.note,
        "bilans_recents": recent_details, "bilan_choisi": prepared.source, "mode": "simulation" if simulation else "reel",
        "semaine_precedente": prepared.previous, "semaine_a_adapter": prepared.entries,
        "observations_verifiees": activity["observations"], "faits_declares": relevant,
    }


def expand_programme(programme, prepared, request):
    start = date.fromisoformat(request.week)
    phases = []
    dated = []
    allowed = set(prepared.allowed)
    for phase in programme.phases:
        end = date.fromisoformat(phase.until)
        if end < max(start, local_day()) or end > prepared.until:
            raise InvalidProposal("Les étapes doivent couvrir la période dans l’ordre.")
        cycle = []
        for week in phase.cycle:
            slots = {slot.weekday: slot.template for slot in week}
            if (len(slots) != len(week) or not slots.keys() <= set(request.availability.weekdays)
                    or any(index >= len(programme.templates) for index in slots.values())):
                raise InvalidProposal("Vérifiez les jours disponibles et les indices de séances de chaque semaine type.")
            cycle.append(slots)
        for offset in range((end - start).days + 1):
            day = start + timedelta(days=offset)
            week_index = (monday(day) - monday(start)).days // 7
            index = cycle[week_index % len(cycle)].get(day.weekday())
            if index is not None and day.isoformat() in allowed:
                dated.append(SessionSpec(day=day.isoformat(), **programme.templates[index].model_dump()))
        phases.append(Phase(until=phase.until, focus=phase.focus, checkpoint=phase.checkpoint))
        start = end + timedelta(days=1)
    if programme.phases[-1].until != prepared.until.isoformat():
        raise InvalidProposal("La dernière étape doit se terminer à fin_de_la_periode.")
    return DatedProgramme(focus=programme.focus, explanation=programme.explanation, phases=phases, sessions=dated)


def _validate(proposal, request, prepared, *, new=False):
    days = [item.day for item in proposal.sessions]
    if len(set(days)) != len(days) or not set(days) <= set(prepared.allowed):
        raise InvalidProposal("Chaque séance doit occuper un jour disponible, une seule fois.")
    dates = [phase.until for phase in proposal.phases]
    end = prepared.until.isoformat() if request.scope == "programme" else prepared.goal.target_date
    if dates != sorted(set(dates)) or any(day < local_day().isoformat() or not end or day > end for day in dates):
        raise InvalidProposal("Les étapes doivent avancer dans l’ordre jusqu’à l’échéance de l’objectif.")
    if end and (not dates or dates[-1] != end):
        raise InvalidProposal("La dernière étape doit se terminer à la date de l’objectif.")
    if new and any(not phase.checkpoint for phase in proposal.phases):
        raise InvalidProposal("Donnez un critère observable de progression dans chaque checkpoint.")
    compiled = []
    for item in proposal.sessions:
        if new and not item.success_cue:
            raise InvalidProposal(f"Précisez le repère d'effort et d'adaptation dans success_cue pour « {item.name} ».")
        if item.minutes * 60 > prepared.limits["max_duration_sec"]:
            raise InvalidProposal("Une séance dépasse le temps disponible.")
        if request.availability.venue != "both" and item.venue != request.availability.venue:
            raise InvalidProposal("Une séance utilise un lieu différent de celui choisi.")
        if item.venue == "outdoor":
            if item.blocks:
                raise InvalidProposal("Une séance dehors se décrit sans consignes du tapis.")
            if new and not item.outdoor_steps:
                raise InvalidProposal(f"Détaillez le déroulé de « {item.name} » dans outdoor_steps.")
            if item.outdoor_steps:
                seconds = 0
                for step in item.outdoor_steps:
                    if ((step.repeat > 1) != bool(step.recovery_seconds)
                            or bool(step.recovery_seconds) != bool(step.recovery_cue)):
                        raise InvalidProposal("Une série répétée exige la durée et la consigne de récupération entre passages.")
                    seconds += step.seconds * step.repeat + step.recovery_seconds * (step.repeat - 1)
                if seconds != item.minutes * 60:
                    raise InvalidProposal(f"« {item.name} » totalise {seconds} s dehors pour {item.minutes * 60} s annoncées. "
                                          "Comptez une récupération entre deux passages.")
            compiled.append(None)
            continue
        if item.outdoor_steps:
            raise InvalidProposal("Sur tapis, utilisez les blocs programmables et laissez outdoor_steps vide.")
        if item.minutes * 60 + COOLDOWN_SECONDS > prepared.limits["max_duration_sec"]:
            raise InvalidProposal("Réservez la minute de retour au calme automatique dans le temps disponible sur tapis.")
        if not item.blocks:
            raise InvalidProposal("Il manque les blocs de la séance sur tapis.")
        try:
            programme = workouts.WorkoutInput(
                name=item.name, items=item.blocks, goal="endurance",
                level="easy" if item.effort <= 4 else "intermediate" if item.effort <= 6 else "hard",
            )
            checked = workout_proposals.ProposalInput(workout=programme, duration_sec=item.minutes * 60,
                                                      explanation=item.purpose)
        except ValueError as exc:
            issue = exc.errors()[0]["msg"].removeprefix("Value error, ") if hasattr(exc, "errors") else str(exc)
            raise InvalidProposal(issue) from None
        preview = workout_proposals.validated_preview(checked, prepared.weight, prepared.limits)
        if not preview["valid"]:
            raise InvalidProposal(preview["error"])
        compiled.append(programme)
    return compiled


def stage(session, profile, request, proposal, original, simulation=False, active=None):
    prepared = _inputs(session, profile, request, simulation, active)
    if original != prepared.fingerprint:
        raise ProfileConflict("Le planning ou les bilans ont changé. Demandez une nouvelle proposition.")
    if isinstance(proposal, Programme):
        proposal = expand_programme(proposal, prepared, request)
    _validate(proposal, request, prepared, new=True)
    row = prepared.row
    if row is None:
        row = TrainingWeek(profile_id=profile, week=request.week, revision=0)
        session.add(row)
    replaces = [dict(item) for item in prepared.entries if item["status"] == "planned" and item["day"] <= prepared.until.isoformat()]
    workout_ids = {item["workout_id"] for item in replaces if item["workout_id"]}
    if workout_ids:
        versions = dict(session.execute(select(WorkoutVersion.workout_id, WorkoutVersion.items).where(
            WorkoutVersion.workout_id.in_(workout_ids), WorkoutVersion.version == 1)).all())
        for item in replaces:
            if item["workout_id"] in versions:
                item["blocks"] = versions[item["workout_id"]]
    row.proposal = {"id": uuid4().hex, "fingerprint": prepared.fingerprint, "request": request.model_dump(),
                    "coach_input": {"week": request.week, "until": prepared.until.isoformat(), "submitted_at": utc_now(),
                                    "mode": "simulation" if simulation else "reel", "goal_revision": prepared.goal.revision,
                                    "baseline": request.availability.baseline, "note": request.note, "report_id": request.report_id},
                    "allowed": prepared.allowed, "data": proposal.model_dump(),
                    "until": prepared.until.isoformat(),
                    "replaces": replaces}
    return row.proposal


def accept(session, profile, week, payload, simulation=False, active=None):
    row = _row(session, profile, week_date(week, local_day()))
    if row and row.plan and row.plan.get("receipt") == payload.id:
        return view(session, profile, week, simulation, active)
    if row is None or row.proposal is None or row.proposal["id"] != payload.id:
        raise ProfileConflict("Cette proposition a expiré. Rechargez la semaine.")
    draft = row.proposal
    request = Request.model_validate(draft["request"])
    prepared = _inputs(session, profile, request, simulation, active)
    if prepared.fingerprint != draft["fingerprint"]:
        raise ProfileConflict("Le planning ou les bilans ont changé. Demandez une nouvelle proposition.")
    multiweek = request.scope == "programme"
    proposal = (DatedProgramme if multiweek else Proposal).model_validate(draft["data"])
    slots = [placement.slot for placement in payload.placements]
    if len(set(slots)) != len(slots) or any(slot >= len(proposal.sessions) for slot in slots):
        raise ProfileConflict("La sélection ne correspond plus à la proposition.")
    if multiweek and any(monday(date.fromisoformat(p.day)) != monday(date.fromisoformat(proposal.sessions[p.slot].day))
                         for p in payload.placements):
        raise ProfileConflict("Déplacez la séance dans sa semaine de préparation.")
    chosen = [proposal.sessions[p.slot].model_copy(update={"day": p.day}) for p in payload.placements]
    proposal = proposal.model_copy(update={"sessions": chosen})
    programmes = _validate(proposal, request, prepared)
    entries = [{k: value for k, value in item.items() if k not in {"status", "report"}} for item in prepared.locked]
    existing = {entry["day"]: entry for entry in prepared.entries if entry["status"] == "planned"}
    for item, programme in zip(chosen, programmes):
        fields = item.model_dump(exclude={"blocks"})
        if not fields["outdoor_steps"]:
            del fields["outdoor_steps"]
        if fields["success_cue"] is None:
            del fields["success_cue"]
        old = existing.get(item.day)
        if old and all(old.get(key) == value for key, value in fields.items()):
            version = session.get(WorkoutVersion, (old["workout_id"], 1)) if old["workout_id"] else None
            if (not programme and not version) or (programme and version and version.items == programme.model_dump()["items"]):
                entries.append({**fields, "id": old["id"], "workout_id": old["workout_id"]})
                continue
        identifier = uuid4().hex
        workout_id = None
        if programme:
            workout_id = workouts.create_workout(session, profile, programme, author="chatgpt",
                                                 origin={"kind": "schedule", "entry_id": identifier})["id"]
        entries.append({**fields, "id": identifier, "workout_id": workout_id})
    by_week = {key: list(group) for key, group in groupby(sorted(entries, key=lambda item: item["day"]),
               key=lambda item: monday(date.fromisoformat(item["day"])).isoformat())}
    start = date.fromisoformat(week)
    review_stamp = {"reviewed_on": local_day().isoformat(), "reviewed_at": utc_now()}
    for offset in range(0, (prepared.until - start).days + 1, 7):
        week_key = (start + timedelta(days=offset)).isoformat()
        target = prepared.weeks.get(week_key)
        if target is None:
            target = TrainingWeek(profile_id=profile, week=week_key, revision=0)
            session.add(target)
        prior = target.plan or {}
        horizon = prepared.until.isoformat() if multiweek else (
            prior.get("programme_until") if prior.get("goal_revision") == prepared.goal.revision else None)
        target.revision += 1
        target.plan = {"receipt": payload.id, "goal_revision": prepared.goal.revision,
                       "availability": request.availability.model_dump(), **proposal.model_dump(exclude={"sessions"}),
                       **({"coach_input": draft["coach_input"]} if week_key == week and "coach_input" in draft else {}),
                       **({"programme_until": horizon, **review_stamp} if horizon else {}),
                       "sessions": by_week.get(week_key, [])}
        target.proposal = None
    session.flush()
    return view(session, profile, week, simulation, active)


def outdoor(session, profile, week, identifier, payload, simulation=False, active=None):
    today = local_day()
    goals.read(session, profile)
    row = _row(session, profile, week_date(week, today))
    if row is None or row.plan is None:
        raise ProfileConflict("Cette séance a quitté le planning.")
    item = next((item for item in row.plan["sessions"] if item["id"] == identifier), None)
    if not item or item["venue"] != "outdoor" or item["day"] > today.isoformat():
        raise ProfileConflict("Cette séance dehors ne peut pas recevoir de bilan pour le moment.")
    values = {**payload.model_dump(exclude={"revision"}), "mode": "simulation" if simulation else "reel"}
    previous = item.get("manual")
    if not previous or any(previous.get(k, values["mode"] if k == "mode" else None) != v for k, v in values.items()):
        if row.revision != payload.revision:
            raise ProfileConflict("La semaine a changé. Rechargez-la avant de modifier ce bilan.")
        row.plan = {**row.plan, "sessions": [{**entry, "manual": {**values, "updated_at": utc_now()}} if entry["id"] == identifier else entry
                                            for entry in row.plan["sessions"]]}
        row.revision += 1
    return view(session, profile, week, simulation, active)


def free_activities(session, profile, mode, start=None, end=None):
    query = select(OutdoorActivity).where(OutdoorActivity.profile_id == profile, OutdoorActivity.mode == mode,
                                          OutdoorActivity.linked_id.is_(None))
    if start is not None:
        query = query.where(OutdoorActivity.day >= start.isoformat(), OutdoorActivity.day < end.isoformat())
    return [{"id": a.id, "day": a.day, "name": a.name, "venue": "outdoor", "time": "", "status": "done",
             "active_s": a.minutes * 60, "distance_km": a.km, "feeling": a.feeling, "revision": a.revision,
             "planned_id": None, "href": f"#/planning?semaine={monday(date.fromisoformat(a.day))}&jour={a.day}&sortie={a.id}"}
            for a in session.scalars(query.order_by(OutdoorActivity.day, OutdoorActivity.id))]


def save_activity(session, profile, identifier, payload, simulation=False, active=None):
    get_profile(session, profile)
    day = date.fromisoformat(payload.day)
    week = monday(day)
    if week <= date(1900, 1, 1) or day > local_day():
        raise ProfileConflict("Choisissez une date passée ou la date du jour.")
    mode = "simulation" if simulation else "reel"
    row = session.get(OutdoorActivity, identifier)
    values = payload.model_dump(exclude={"revision"})
    if row:
        if row.profile_id != profile or row.mode != mode:
            raise ProfileConflict("Cette sortie ne peut pas être modifiée dans ce profil.")
        if all(getattr(row, k) == v for k, v in values.items()):
            return view(session, profile, week.isoformat(), simulation, active)
        if row.revision != payload.revision or row.linked_id:
            raise ProfileConflict("La sortie a changé. Rechargez le planning.")
    elif payload.revision:
        raise ProfileConflict("Cette sortie ne figure plus dans le planning.")
    else:
        row = OutdoorActivity(id=identifier, profile_id=profile, mode=mode, revision=0)
        session.add(row)
    for key, value in values.items():
        setattr(row, key, value)
    row.revision += 1
    row.updated_at = utc_now()
    if payload.linked_id:
        planned = _row(session, profile, week)
        entry = next((i for i in planned.plan["sessions"] if i["id"] == payload.linked_id), None) if planned and planned.plan else None
        if not entry or entry["day"] != payload.day or entry["venue"] != "outdoor" or entry.get("manual"):
            raise ProfileConflict("Ce créneau est indisponible ou possède déjà un bilan.")
        return outdoor(session, profile, week.isoformat(), entry["id"], OutdoorLog(revision=planned.revision,
                       minutes=payload.minutes, km=payload.km, feeling=payload.feeling), simulation, active)
    session.flush()
    return view(session, profile, week.isoformat(), simulation, active)
