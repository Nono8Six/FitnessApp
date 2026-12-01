"""Objectif du profil, confirmé dans l'éditeur ou dans la conversation."""
from datetime import date
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

from ..storage.models import TrainingGoal
from .profiles import ProfileConflict, get_profile

Description = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240)]
Milestone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160)]


class Draft(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    description: Description
    target_date: str | None = Field(default=None, pattern=r"^[0-9]{4}-[0-9]{2}-[0-9]{2}$")

    @field_validator("target_date")
    @classmethod
    def calendar_date(cls, value):
        if value is not None:
            date.fromisoformat(value)
        return value


class Tracking(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)

    metric: Literal["sessions", "active_minutes", "distance_km", "longest_distance_km", "continuous_minutes", "observations"]
    period: Literal["week", "month"]
    target: float | None = Field(default=None, gt=0)
    min_speed_kmh: float | None = Field(default=None, gt=0, le=16)
    include_shortened: bool = True
    include_unplanned: bool = True

    @model_validator(mode="after")
    def check_metric(self):
        if (self.metric == "observations") != (self.target is None):
            raise ValueError("Confirmez une cible pour un repère chiffré uniquement.")
        if self.metric == "sessions" and not self.target.is_integer():
            raise ValueError("Le nombre de séances doit être entier.")
        if (self.metric == "continuous_minutes") != (self.min_speed_kmh is not None):
            raise ValueError("Confirmez la vitesse minimale du passage continu.")
        return self


class Save(Draft):
    milestone: Milestone
    tracking: Tracking | None = None
    revision: int = Field(ge=0)


class Proposal(Draft):
    milestone: Milestone
    tracking: Tracking


class Goal(Save):
    model_config = ConfigDict(from_attributes=True)


def read(session, profile_id: str) -> Goal | None:
    get_profile(session, profile_id)
    row = session.get(TrainingGoal, profile_id)
    return Goal.model_validate(row) if row else None


def save(session, profile_id: str, payload: Save) -> Goal:
    """Sous le verrou d'écriture, une ancienne feuille ne remplace pas une modification récente."""
    get_profile(session, profile_id)
    row = session.get(TrainingGoal, profile_id)
    values = payload.model_dump(exclude={"revision"})
    # Un ancien client peut modifier l'échéance sans connaître la règle. Si le repère
    # change, il faut en revanche confirmer à nouveau la façon de le mesurer.
    if row and "tracking" not in payload.model_fields_set and row.milestone == payload.milestone:
        values["tracking"] = row.tracking
    if row and all(getattr(row, key) == value for key, value in values.items()):
        return Goal.model_validate(row)  # Réessai après un accusé de réception perdu.
    revision = row.revision if row else 0
    if revision != payload.revision:
        raise ProfileConflict("L’objectif a changé sur un autre écran. Rechargez-le avant de modifier.")
    if row is None:
        row = TrainingGoal(profile_id=profile_id)
        session.add(row)
    for field, value in values.items():
        setattr(row, field, value)
    row.revision = revision + 1
    return Goal.model_validate(row)
