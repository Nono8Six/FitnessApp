"""Une horloge PC et un seul propriétaire ; journal durable indépendant du Direct."""

import asyncio
import contextlib
import copy
import logging
import math
import time
from collections import deque
from datetime import datetime, timezone
from uuid import uuid4

from ..device.controller import ControllerError, LEASE_SECONDS, STALE_SECONDS, STOP_SETTLE_SECONDS
from ..device import ftms
from . import workouts
from .profiles import get_profile
from ..recording.store import Recorder
from ..recording.metrics import Distance, Totals

LOGGER = logging.getLogger(__name__)
TERMINAL = {"completed", "stopped", "cancelled"}
ACTIVE = {"countdown", "starting", "running", "transitioning", "adjusting", "pausing", "paused", "stopping", "unknown"}
MAX_PAUSE_SECONDS = 900
STOP_CONFIRM_TIMEOUT = 15
COOLDOWN_SECONDS = 60
COOLDOWN_MAX_SPEED = 5.0


class Execution:
    def __init__(self, device, database):
        self.device = device
        self.controller = device.controller
        self.database = database
        self.phase = "idle"
        self.id = None
        self.owner = None
        self.owner_seen = 0.0
        self.workout = None
        self.targets = []
        self.applied_targets = {"speed": None, "incline": None}
        self.offsets = {"speed": 0.0, "incline": 0.0}
        self.adjustment_revision = 0
        self.adjustment_note = None
        self.profile = None
        self.block = 0
        self.cooldown_index = None
        self.elapsed = 0.0
        self.active_since = None
        self.paused = 0.0
        self.pause_since = None
        self.deadline = 0.0
        self.countdown_until = 0.0
        self.began = 0.0
        self.ended = None
        self.started_at = None
        self.requested = None
        self.reason = None
        self.error = None
        self.stop_confirmed = False
        self.task = None
        self.ticker = None
        self.samples = deque(maxlen=9000)
        self.markers = deque(maxlen=256)
        self.sample_seq = 0
        self.last_sample = -1
        self.distance = Distance()
        self.recovered = False
        self.recorder = Recorder(self)
        self.totals = Totals(None)
        self.controller.recording_listener = self.recorder.device_event
        self.controller.target_listener = self._console_target
        self.controller.halt_listener = self._console_halt

    @property
    def limits(self):
        # Réel et simulation utilisent les mêmes bornes de séance, restreintes
        # aux capacités lues. Une plage absente bloque toujours la validation.
        return {action: min(maximum, (self.controller.capabilities.get(f"{action}_range") or {}).get("max", maximum))
                for action, maximum in (("speed", workouts.MAX_SPEED), ("incline", workouts.MAX_INCLINE))}

    def _load(self, profile_id, workout_id, version):
        with self.database.transaction() as session:
            profile = get_profile(session, profile_id)
            rows = workouts.versions(session, profile_id, workout_id)
            workout = next((w for w in rows if w["version"] == version), None)
            if workout is None:
                raise ControllerError("Cette version de séance n'existe plus. Choisissez une séance disponible.")
            return copy.deepcopy(workout), profile.model_dump()

    def _compatible(self, workout):
        c = self.controller
        if c.phase != "connected":
            raise ControllerError("Connectez le tapis dans Réglages > Tapis, puis revenez à cette séance.")
        if not all(c.capabilities.get(key) for key in ("control_point", "speed_target", "incline_target", "treadmill_data")):
            raise ControllerError("Les capacités nécessaires ne sont pas disponibles. Reconnectez le tapis.")
        for b in workout["blocks"]:
            for action, value in (("speed", b["speed"]), ("incline", b["incline"])):
                try:
                    ftms.validate_target(value, c.capabilities.get(f"{action}_range"), self.limits[action],
                                         scale=100 if action == "speed" else 10)
                except ValueError as exc:
                    unit = "km/h" if action == "speed" else "%"
                    noun = "vitesse" if action == "speed" else "pente"
                    r = c.capabilities.get(f"{action}_range")
                    detail = (f"Plage {max(0, r['min']):g}–{self.limits[action]:g} {unit}, pas {r['step']:g}."
                              if r else "Plage du tapis inconnue. Reconnectez le tapis.")
                    raise ControllerError(f"Bloc {b['index'] + 1} : {noun} {value:g} {unit} incompatible. {detail}") from exc

    def _ready_at_rest(self, workout):
        if self.device.operation_lock.locked():
            raise ControllerError("Attendez la fin de l’opération du tapis avant de démarrer.")
        self._compatible(workout)
        c = self.controller
        if c.desynchronized or c.audit_error:
            raise ControllerError("Utilisez le STOP physique, puis déconnectez et reconnectez le tapis.")
        self._fresh()
        c._ensure_restart_ready()
        if c.telemetry["speed_kmh"] != 0:
            raise ControllerError("La bande doit être arrêtée avant de démarrer. Utilisez la console du tapis.")
        if not 0 <= c.telemetry["incline_pct"] <= self.limits["incline"]:
            raise ControllerError("Ramenez la pente dans le périmètre autorisé avec la console du tapis.")

    def _fresh(self):
        c = self.controller
        if c.phase != "connected":
            raise ControllerError("Tapis déconnecté. État de la bande inconnu : utilisez le STOP physique.")
        now = time.monotonic()
        for key in ("speed_kmh", "incline_pct"):
            if c.telemetry.get(key) is None or now - c.received_at.get(key, 0) > STALE_SECONDS:
                raise ControllerError("Mesures anciennes ou absentes. Attendez de nouvelles mesures du tapis.")

    def _cooldown_target(self, last_target, measured_speed=COOLDOWN_MAX_SPEED):
        speed_range = self.controller.capabilities["speed_range"]
        cap = min(COOLDOWN_MAX_SPEED, last_target["speed"], measured_speed, self.limits["speed"])
        step, minimum = speed_range["step"], speed_range["min"]
        # Arrondir vers le bas au pas du tapis, y compris quand 5 km/h est incompatible.
        speed = round(minimum + math.floor((cap - minimum) / step + 1e-7) * step, 2)
        if speed < max(1, minimum):
            return None
        ftms.validate_target(speed, speed_range, self.limits["speed"], scale=100)
        return {"speed": speed, "incline": last_target["incline"]}

    def _refresh_cooldown_target(self):
        if self.cooldown_index is not None and self.block < self.cooldown_index:
            self.targets[self.cooldown_index] = self._cooldown_target(self.targets[self.cooldown_index - 1])

    def prepare(self, profile_id, workout_id, version):
        workout, profile = self._load(profile_id, workout_id, version)
        issue = None
        try:
            if self.phase in ACTIVE:
                raise ControllerError("Une séance est déjà en cours. Retrouvez-la dans Direct.")
            self._ready_at_rest(workout)
        except ControllerError as exc:
            issue = str(exc)
        cooldown_s = COOLDOWN_SECONDS if issue is None and self._cooldown_target(workout["blocks"][-1]) else 0
        return {"workout": workout, "profile": profile, "ready": issue is None, "cooldown_s": cooldown_s,
                "issue": issue, "mode": "simulation" if self.controller.simulation else "reel", "limits": self.limits}

    async def start(self, viewer, profile_id, workout_id, version):
        if self.phase in ACTIVE or (self.task and not self.task.done()):
            raise ControllerError("Une séance est déjà en cours. Retrouvez-la dans Direct.")
        self.recorder.update()
        await self.recorder.flush()
        if self.phase in ACTIVE or (self.task and not self.task.done()):
            raise ControllerError("Une séance est déjà en cours. Retrouvez-la dans Direct.")
        if self.recorder.session_id and not self.recorder.finalized:
            raise ControllerError("L'enregistrement précédent est encore en attente. Vérifiez le stockage dans Direct.")
        workout, profile = self._load(profile_id, workout_id, version)
        self._ready_at_rest(workout)
        self.cooldown_index = None
        if target := self._cooldown_target(workout["blocks"][-1]):
            self.cooldown_index = len(workout["blocks"])
            start = workout["summary"]["sec"]
            step = {"kind": "cooldown", "sec": COOLDOWN_SECONDS, **target}
            workout["items"].append(step)
            workout["blocks"].append({**step, "index": self.cooldown_index, "label": "Retour au calme final",
                                      "start": start, "end": start + COOLDOWN_SECONDS})
            workout["summary"] = workouts.summarize_blocks(workout["blocks"], profile["weight_kg"])
        now = time.monotonic()
        self.id = uuid4().hex
        self.owner = viewer
        self.owner_seen = now
        self.workout, self.profile = workout, profile
        self.totals = Totals(profile["weight_kg"])
        self.targets = [{"speed": b["speed"], "incline": b["incline"]} for b in workout["blocks"]]
        self.applied_targets = {"speed": None, "incline": None}
        self.offsets = {"speed": 0.0, "incline": 0.0}
        self.adjustment_revision = 0
        self.adjustment_note = None
        self.block = 0
        self.elapsed = self.paused = 0.0
        self.distance = Distance()
        self.active_since = self.pause_since = None
        self.requested = self.reason = self.error = None
        self.stop_confirmed = False
        self.samples.clear()
        self.markers.clear()
        self.sample_seq = 0
        self.last_sample = -1
        self.recovered = False
        self.began = now
        self.ended = None
        self.started_at = datetime.now(timezone.utc).isoformat()
        # Durée du programme + transitions bornées + 15 min de pause cumulée.
        # Deadline absolue : ni une lecture ni un heartbeat ne la prolongent.
        self.deadline = now + workout["summary"]["sec"] + 30 * len(workout["blocks"]) + MAX_PAUSE_SECONDS + 15
        self.countdown_until = now + 3
        self.phase = "countdown"
        try:
            await self.recorder.begin()
        except Exception as exc:
            self.phase = "idle"
            self.id = None
            LOGGER.exception("Enregistrement impossible avant départ")
            raise ControllerError("Enregistrement indisponible. Aucun départ envoyé ; vérifiez le stockage du PC.") from exc
        self.task = asyncio.create_task(self._run())

    def heartbeat(self, viewer):
        if viewer == self.owner and self.phase in ACTIVE:
            self.owner_seen = time.monotonic()
            if self.controller.owner == viewer:
                self.controller.owner_heartbeat = self.owner_seen

    def release(self, viewer):
        if viewer != self.owner:
            raise ControllerError("Cet écran ne possède pas les commandes de la séance.")
        self.owner_seen = 0.0
        self.recorder.add("screen", {"label": "Écran quitté · séance poursuivie sur le PC"})

    def can_claim(self, viewer):
        return bool(viewer and viewer != self.owner and self.phase in {"running", "paused"}
                    and time.monotonic() - self.owner_seen > LEASE_SECONDS)

    def claim(self, viewer):
        if not self.can_claim(viewer):
            raise ControllerError("Les commandes sont encore utilisées par un autre écran. Attendez son retour ou 12 s sans contact.")
        self._fresh()
        previous = self.owner
        self.owner = viewer
        self.owner_seen = time.monotonic()
        if self.controller.owner == previous:
            self.controller.owner = viewer
            self.controller.owner_heartbeat = self.owner_seen
        self.recorder.add("screen", {"label": "Commandes récupérées sur un nouvel écran · aucun mouvement envoyé"})

    def active_time(self):
        limit = self.workout["summary"]["sec"] if self.workout else 0
        if self.cooldown_index is not None and self.block < self.cooldown_index:
            limit = self.workout["blocks"][self.cooldown_index]["start"]
        return min(limit,
                   self.elapsed + (time.monotonic() - self.active_since if self.active_since is not None else 0))

    def pause_time(self):
        return self.paused + (time.monotonic() - self.pause_since if self.pause_since is not None else 0)

    def _freeze(self):
        self.elapsed = self.active_time()
        self.active_since = None

    def request_halt(self, reason="Arrêt demandé", *, pause=False):
        self._request_halt(reason, "pause" if pause else "stop")

    def _console_halt(self, reason, *, pause):
        if self.phase not in ACTIVE or self.phase == "unknown":
            return
        if pause and not self.controller.command_lock.locked():
            self._request_halt(reason, "console_pause")
        else:
            # Une commande en vol peut encore agir après le signal du tapis.
            self.request_halt(reason, pause=pause)

    def _request_halt(self, reason, action):
        if self.phase == "idle" or self.phase in TERMINAL:
            return
        if self.phase == "unknown":
            raise ControllerError("État de la bande inconnu. Utilisez le STOP physique, puis reconnectez le tapis.")
        pause = action != "stop"
        if self.phase == "stopping" or (self.phase in {"pausing", "paused"} and pause):
            return
        self.recorder.add("request", {"label": "Pause demandée" if action == "pause" else reason, "pause": pause})
        if self.phase == "countdown":
            self.requested = "cancel"
            self.phase = "cancelled"
            self.ended = time.monotonic()
            self.reason = "Démarrage annulé · aucune commande de mouvement envoyée"
            return
        self._freeze()
        self.requested = action
        self.reason = reason
        self.phase = "pausing" if pause else "stopping"
        # Bloque immédiatement les étapes moteur suivantes ; l'échange envoyé
        # garde son attente de réponse. Aucune annulation de tâche Bluetooth.
        self.controller.armed_until = 0

    async def resume(self, viewer):
        if self.phase != "paused":
            raise ControllerError("Attendez la confirmation de la pause avant de reprendre.")
        if viewer != self.owner and time.monotonic() - self.owner_seen <= LEASE_SECONDS:
            raise ControllerError("La reprise doit être confirmée sur l'écran qui a démarré la séance.")
        self._ready_at_rest(self.workout)
        if time.monotonic() >= self.deadline or self.pause_time() >= MAX_PAUSE_SECONDS:
            raise ControllerError("Autorisation de séance expirée. Arrêtez cette séance avant d'en commencer une nouvelle.")
        if self.block == self.cooldown_index:
            target = self._cooldown_target(self.targets[self.block])
            if target is None:
                raise ControllerError("Aucune vitesse compatible pour reprendre le retour au calme. Terminez la séance.")
            self.targets[self.block] = target
        self.owner = viewer
        self.owner_seen = time.monotonic()
        self.requested = "resume"
        self.stop_confirmed = False
        self.phase = "starting"
        self.recorder.add("request", {"label": "Reprise confirmée"})

    def adjustment_bounds(self):
        if not self.workout or self.controller.phase != "connected" or self.block == self.cooldown_index:
            return None
        bounds = {}
        remaining = self.targets[self.block:self.cooldown_index]
        for action in ("speed", "incline"):
            r = self.controller.capabilities.get(f"{action}_range")
            if not r:
                return None
            floor = max(1 if action == "speed" else 0, r["min"])
            ceiling = min(self.limits[action], r["max"])
            # Le pas des boutons est distinct de la résolution Bluetooth.
            step = round(max(1, math.ceil(.5 / r["step"] - 1e-6)) * r["step"], 6)
            bounds[action] = {"min": round(self.offsets[action] + max(floor - b[action] for b in remaining), 6),
                              "max": round(self.offsets[action] + min(ceiling - b[action] for b in remaining), 6), "step": step}
            if bounds[action]["min"] > bounds[action]["max"]:
                return None
        return bounds

    def adjust(self, viewer, speed_offset, incline_offset):
        if viewer != self.owner:
            raise ControllerError("Ajustez sur l’écran qui a démarré la séance.")
        if self.phase not in ("running", "adjusting") or self.requested:
            raise ControllerError("Attendez que la séance soit en cours avant d’ajuster les consignes.")
        if self.block == self.cooldown_index:
            raise ControllerError("Les réglages de l’application sont désactivés pendant le retour au calme final.")
        self._alive()
        offsets = {"speed": speed_offset, "incline": incline_offset}
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in offsets.values()):
            raise ControllerError("Les ajustements doivent être des nombres valides.")
        # Tout vérifier avant de changer quoi que ce soit : pas d'écrêtage des
        # récupérations ni d'un bloc futur. Le programme enregistré reste figé.
        targets = [{action: round(b[action] + offsets[action] - self.offsets[action], 6) for action in offsets}
                   for b in self.targets[self.block:self.cooldown_index]]
        candidate = {"blocks": [{**b, **target} for b, target in zip(self.workout["blocks"][self.block:self.cooldown_index], targets)]}
        self._compatible(candidate)
        bounds = self.adjustment_bounds()
        if bounds is None:
            raise ControllerError("Les blocs restants ne partagent aucune plage compatible avec le tapis.")
        for action, offset in offsets.items():
            if not bounds[action]["min"] <= offset <= bounds[action]["max"]:
                raise ControllerError("Ce réglage dépasserait les limites d’un bloc restant.")
        actions = tuple(action for action in ("incline", "speed") if offsets[action] != self.offsets[action])
        if not actions:
            return
        self.targets[self.block:self.cooldown_index] = targets
        self._refresh_cooldown_target()
        self.offsets = offsets
        self.adjustment_revision += 1
        self.adjustment_note = None
        self.phase = "adjusting"
        self.recorder.add("adjustment", {"label": "Ajustement demandé", "offsets": offsets,
                                       "block_index": self.block, "targets": self.targets})

    def _console_target(self, action, value):
        if self.phase not in ("running", "adjusting", "transitioning") or self.requested:
            return
        command = self.controller.last_command
        # Une notification de notre échange ne doit pas écraser des clics plus récents.
        if command and command["action"] == action and command["value"] == value and command["status"] in ("sent", "accepted"):
            return
        delta = round(value - self.targets[self.block][action], 6)
        if not delta:
            return
        r = self.controller.capabilities.get(f"{action}_range")
        try:
            ftms.validate_target(value, r, self.limits[action], scale=100 if action == "speed" else 10)
            if action == "speed" and value < 1:
                return  # Le zéro est traité par le moteur d'arrêt, jamais comme une consigne d'effort.
        except ValueError as exc:
            self.controller.log("warning", "Consigne du tapis hors des limites de séance", action=action, value=value, detail=str(exc))
            return
        end = self.cooldown_index if self.block != self.cooldown_index else None
        targets = [{**b, action: round(b[action] + delta, 6)} for b in self.targets[self.block:end]]
        try:
            self._compatible({"blocks": [{**b, **t} for b, t in zip(self.workout["blocks"][self.block:end], targets)]})
        except ControllerError:
            # Le tapis a déjà changé : refléter ce bloc sans écrêter les suivants.
            self.targets[self.block] = {**self.targets[self.block], action: value}
            self.adjustment_note = "Réglage du tapis repris pour ce bloc ; limites des blocs suivants conservées."
        else:
            self.targets[self.block:end] = targets
            if self.block != self.cooldown_index:
                self.offsets = {**self.offsets, action: round(self.offsets[action] + delta, 6)}
            self.adjustment_note = "Réglage du tapis repris pour ce bloc." if self.block == self.cooldown_index else "Réglage du tapis repris pour les blocs restants."
        self._refresh_cooldown_target()
        self.applied_targets[action] = value
        self.adjustment_revision += 1
        self.recorder.add("adjustment", {"label": "Réglage sur le tapis", "action": action, "value": value,
                                       "offsets": self.offsets, "targets": self.targets, "block_index": self.block})
        self.markers.append({"t": round(time.monotonic() - self.began, 2), "label": "Réglage tapis"})

    def _alive(self, *, rest=False):
        now = time.monotonic()
        if now >= self.deadline or self.pause_time() >= MAX_PAUSE_SECONDS:
            raise ControllerError("Autorisation de séance expirée : arrêt demandé.")
        self._fresh()
        if self.controller.desynchronized:
            raise ControllerError("Résultat de commande inconnu. Utilisez le STOP physique, puis reconnectez.")
        if not rest:
            if not self.controller.control_acquired:
                raise ControllerError("Le tapis a retiré le contrôle. État de la bande à vérifier sur la console.")
            if self.controller.armed_until == 0:
                raise ControllerError("Le tapis a signalé un arrêt. Aucune reprise automatique.")
        if not rest:
            self.controller._ensure_ready(self.owner)

    async def _exchange(self, action, value=None):
        if self.requested:
            return False
        self._alive()
        await self.controller._exchange(action, value)
        if action in ("speed", "incline"):
            self.controller.targets["speed_kmh" if action == "speed" else "incline_pct"] = value
            self.applied_targets[action] = value
        return not self.requested

    async def _observe(self, since, predicate, timeout=15, revision=None):
        end = time.monotonic() + timeout
        while not self.requested:
            self._alive()
            if revision is not None and revision != self.adjustment_revision:
                return False
            c = self.controller
            if c.received_at.get("speed_kmh", 0) > since and c.received_at.get("incline_pct", 0) > since and predicate():
                if c.last_command:
                    c.last_command["status"] = "observed"
                return True
            if time.monotonic() >= end:
                raise ControllerError("L'effet de la commande n'a pas été observé. Arrêt demandé.")
            await asyncio.sleep(.1)
        return False

    async def _target(self, actions=("incline", "speed")):
        b = dict(self.targets[self.block])
        revision = self.adjustment_revision
        since = time.monotonic()
        for action in actions:
            if revision != self.adjustment_revision:
                return False
            if not await self._exchange(action, b[action]):
                return False
        c = self.controller
        return await self._observe(since, lambda: abs(c.telemetry["speed_kmh"] - b["speed"]) <= .05
                                   and abs(c.telemetry["incline_pct"] - b["incline"]) <= .1, revision=revision)

    def _running(self):
        if self.active_since is None:
            self.active_since = time.monotonic()
        self.phase = "running"

    async def _next_block(self):
        self._sample(final=True)
        actions = ("incline", "speed")
        if self.block + 1 == self.cooldown_index:
            target = self._cooldown_target(self.targets[self.block], self.controller.telemetry["speed_kmh"])
            if target is None:
                self.request_halt("Vitesse trop basse pour le retour au calme · arrêt demandé")
                return
            self._freeze()
            self.targets[self.cooldown_index] = target
            self.adjustment_note = "Réglages de l’application désactivés pendant le retour au calme final."
            actions = tuple(action for action in actions if self.applied_targets[action] != target[action])
        self.block += 1
        self.phase = "transitioning"
        self._sample(final=True)
        if await self._target(actions):
            self._running()

    async def _launch(self):
        self._alive(rest=True)
        self._ready_at_rest(self.workout)
        await self.controller.prepare_session_control(self.limits)
        if self.requested:
            return
        await self.controller.arm_session(self.owner, self.deadline)
        if self.requested:
            return
        minimum = self.controller.capabilities["speed_range"]["min"]
        if not await self._exchange("speed", minimum):
            return
        since = time.monotonic()
        if not await self._exchange("start"):
            return
        if not await self._observe(since, lambda: self.controller.telemetry["speed_kmh"] > 0, timeout=5):
            return
        if await self._target():
            if self.pause_since is not None:
                self.paused = self.pause_time()
                self.pause_since = None
            self._running()
            self.error = None
            self._sample(final=True)

    async def _halt(self, pause):
        self._freeze()
        self.phase = "pausing" if pause else "stopping"
        self.stop_confirmed = False
        try:
            c = self.controller
            if c.phase != "connected" or not c.control_acquired or c.desynchronized:
                raise ControllerError("Arrêt non confirmé. Utilisez le STOP physique, puis reconnectez le tapis.")
            since = time.monotonic()
            console_paused = pause and self.requested == "console_pause"
            if console_paused:
                c.owner = None  # Le tapis a déjà signalé sa pause, observer la bande.
            else:
                await c.halt(self.reason or "Arrêt demandé", pause=pause)
            self.applied_targets["speed"] = 0
            # Après le signal matériel ou l'acquittement, attendre un nouveau
            # zéro après la fenêtre de stabilisation du dernier signal.
            deadline = time.monotonic() + STOP_CONFIRM_TIMEOUT
            while True:
                if pause and self.requested == "stop":
                    await self._halt(False)
                    return
                self._fresh()
                if c.desynchronized:
                    raise ControllerError("Résultat de l'arrêt inconnu. Utilisez le STOP physique.")
                quiet = max(since + STOP_SETTLE_SECONDS, c.restart_after)
                if time.monotonic() >= quiet and c.telemetry.get("speed_kmh") == 0 and c.received_at.get("speed_kmh", 0) > quiet:
                    break
                if time.monotonic() >= deadline:
                    if console_paused and c.telemetry["speed_kmh"] > 0:
                        self.request_halt("La bande roule encore après la pause du tapis.")
                        await self._halt(False)
                        return
                    raise ControllerError("L'arrêt de la bande n'a pas été confirmé. Utilisez le STOP physique.")
                await asyncio.sleep(.1)
            if not console_paused:
                c.last_command["status"] = "observed"
            self.stop_confirmed = True
            self.markers.append({"t": round(time.monotonic() - self.began, 2), "label": "Pause" if pause else "Arrêt"})
            if pause and self.requested != "stop":
                self.phase = "paused"
                if self.pause_since is None:
                    self.pause_since = time.monotonic()
                self.requested = None
            else:
                self.paused = self.pause_time()
                self.pause_since = None
                self.phase = "completed" if self.elapsed >= self.workout["summary"]["sec"] else "stopped"
                self.ended = time.monotonic()
                self._sample(final=True)
                self.requested = None
                self.owner = None
        except Exception as exc:
            self._unknown(str(exc))

    def _unknown(self, message):
        self._freeze()
        self.phase = "unknown"
        self.paused = self.pause_time()
        self.pause_since = None
        self.ended = time.monotonic()
        self._sample(final=True)
        self.stop_confirmed = False
        self.error = message
        self.requested = None
        self.controller.armed_until = 0
        self.controller.owner = None
        LOGGER.warning("Séance %s, état inconnu : %s", self.id, message)

    async def _run(self):
        try:
            while time.monotonic() < self.countdown_until and not self.requested:
                self._alive(rest=True)
                await asyncio.sleep(.1)
            if self.requested == "cancel":
                return
            self.phase = "starting"
            while self.phase not in TERMINAL and self.phase != "unknown":
                if self.requested in ("stop", "pause", "console_pause"):
                    await self._halt(self.requested != "stop")
                elif self.phase == "starting":
                    self.requested = None
                    await self._launch()
                elif self.phase == "paused":
                    self._alive(rest=True)
                elif self.phase in ("running", "transitioning", "adjusting"):
                    self._alive()
                    if self.controller.telemetry["speed_kmh"] <= 0:
                        raise ControllerError("Le tapis s'est arrêté. Aucune reprise automatique.")
                    active = self.active_time()
                    if active >= self.workout["summary"]["sec"]:
                        self.request_halt("Retour au calme terminé · arrêt demandé" if self.block == self.cooldown_index
                                          else "Programme terminé · arrêt demandé")
                    elif active >= self.workout["blocks"][self.block]["end"]:
                        await self._next_block()
                    elif self.phase in ("adjusting", "transitioning"):
                        actions = tuple(a for a in ("incline", "speed") if self.applied_targets[a] != self.targets[self.block][a])
                        if await self._target(actions):
                            self.markers.append({"t": round(time.monotonic() - self.began, 2), "label": "Ajustement"})
                            self._running()
                await asyncio.sleep(.1)
        except asyncio.CancelledError:
            # Uniquement à la fermeture du serveur, après le STOP borné.
            raise
        except Exception as exc:
            self.error = str(exc) if isinstance(exc, ControllerError) else "Erreur de séance. Arrêt demandé."
            if not isinstance(exc, ControllerError):
                LOGGER.exception("Moteur de séance %s", self.id)
            if self.phase == "countdown":
                self.phase = "cancelled"
                self.ended = time.monotonic()
                self.reason = self.error
            else:
                self.reason = self.error
                await self._halt(False)
        finally:
            self.controller.armed_until = 0
            self.controller.owner = None

    def snapshot(self, viewer="", *, include_recording=True):
        active = self.active_time()
        c = self.controller
        sampled_active = self.samples[-1]["active_s"] if self.samples else 0
        distance = self.distance.result(sampled_active)
        return copy.deepcopy({
            "id": self.id, "phase": self.phase, "mode": "simulation" if c.simulation else "reel",
            "owned_by_me": bool(self.owner and viewer == self.owner),
            "can_resume": self.phase == "paused" and bool(viewer) and (
                viewer == self.owner or time.monotonic() - self.owner_seen > LEASE_SECONDS),
            "can_claim": self.can_claim(viewer),
            "profile": self.profile, "workout": self.workout,
            "targets": self.targets, "offsets": self.offsets, "adjustment_bounds": self.adjustment_bounds(),
            "adjustment_note": self.adjustment_note,
            "block_index": self.block, "active_s": round(active, 2), "pause_s": round(self.pause_time(), 2),
            "wall_s": round((self.ended or time.monotonic()) - self.began, 2) if self.id else 0,
            "started_at": self.started_at,
            "countdown": max(0, math.ceil(self.countdown_until - time.monotonic())) if self.phase == "countdown" else None,
            "reason": self.reason, "error": self.error, "stop_confirmed": self.stop_confirmed,
            "restart_delay_s": max(0, math.ceil(c.restart_after - time.monotonic())),
            "authorization_remaining_s": max(0, round(self.deadline - time.monotonic())) if self.id else 0,
            "limits": self.limits, "command": c.last_command,
            "distance_m": distance["distance_m"],
            "distance_quality": "fresh" if distance["distance_quality"] == "complete" else distance["distance_quality"],
            "totals": self.totals.result(sampled_active),
            **({"recording": self.recorder.status()} if include_recording else {}),
        })

    def _sample(self, *, final=False):
        if not self.id or (not final and (self.phase in TERMINAL or self.phase == "unknown")):
            return
        now = time.monotonic()
        t = round(now - self.began, 2)
        if not final and int(t) == self.last_sample:
            return
        self.last_sample = int(t)
        c = self.controller
        fresh = lambda key: c.telemetry.get(key) if c.phase == "connected" and now - c.received_at.get(key, 0) <= STALE_SECONDS else None
        speed, incline, distance = fresh("speed_kmh"), fresh("incline_pct"), fresh("distance_m")
        b = self.targets[self.block]
        planned = self.workout['blocks'][self.block]
        movement = planned.get('movement') or ('run' if planned.get('kind') == 'run' else None)
        if b['speed'] != planned.get('speed', b['speed']):
            movement = None  # Un ajustement de vitesse peut changer le déplacement envisagé.
        self.sample_seq += 1
        sample = {"seq": self.sample_seq, "t": t, "active_s": round(self.active_time(), 2),
                             "speed": speed, "incline": incline, "target": b["speed"],
                             "target_incline": b["incline"], "phase": self.phase,
                             "counter_m": distance, "block_index": self.block,
                             "movement": movement,
                             "applied_speed": self.applied_targets["speed"], "applied_incline": self.applied_targets["incline"],
                             "at": datetime.now(timezone.utc).isoformat(),
                             "measurements": self.device.snapshot()["measurements"]}
        if self.samples:
            self.totals.add(self.samples[-1], sample)
            self.distance.add(self.samples[-1], sample)
        self.recorder.add("sample", sample, source="simulation" if c.simulation else "ftms", at=sample["at"])
        self.samples.append(sample)

    async def start_runtime(self):
        await self.recorder.start()
        async def tick():
            while True:
                self._sample()
                self.recorder.update()
                await asyncio.sleep(.25)
        self.ticker = asyncio.create_task(tick())

    async def recover(self):
        if self.phase != "unknown":
            raise ControllerError("Aucune récupération nécessaire.")
        c = self.controller
        # La reconnexion réinitialise le canal. La récupération ferme l'ancienne
        # séance, sans réarmer, reprendre ni envoyer une commande.
        if c.desynchronized or not c.read_only:
            raise ControllerError("Utilisez le STOP physique, puis déconnectez et reconnectez le tapis.")
        self._fresh()
        c._ensure_restart_ready()
        if c.telemetry["speed_kmh"] != 0:
            raise ControllerError("Attendez des mesures fraîches de bande arrêtée avant de clore la séance.")
        self.phase = "stopped"
        self.recovered = True
        self.recorder.add("recovery", {"label": "Clôture après reconnexion passive", "stop_confirmed": False})
        self.owner = None
        self.reason = "Séance interrompue · tapis reconnecté à l'arrêt"
        self.error = None
        self.stop_confirmed = False

    async def close(self):
        if self.phase in ACTIVE and self.phase != "unknown":
            self.request_halt("Fermeture du serveur · arrêt demandé")
        if self.task and not self.task.done():
            try:
                await asyncio.wait_for(asyncio.shield(self.task), 25)
            except TimeoutError:
                self.task.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await self.task
        if self.ticker:
            self.ticker.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.ticker
        await self.recorder.close()
