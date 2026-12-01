"""Sauvegarde locale de la base du mode, avec restauration exclusive sur le PC."""
import hashlib
import json
import os
import shutil
import sqlite3
import tempfile
import zipfile
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from sqlalchemy import inspect

from .config import data_dir
from .storage.database import DATABASE_FILE, create_db_engine, maintenance_lock, migrate
from .storage.models import Base


def readonly(path):
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)


def check(connection):
    if connection.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or connection.execute("PRAGMA foreign_key_check").fetchone():
        raise ValueError("La vérification de la base a échoué.")
    return {"schema": connection.execute("SELECT version_num FROM alembic_version").fetchone()[0],
            "profiles": connection.execute("SELECT count(*) FROM profiles").fetchone()[0],
            "recordings": connection.execute("SELECT count(*) FROM recorded_sessions").fetchone()[0]}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def backup(directory, destination):
    mode = directory.name
    if mode not in {"reel", "simulation"}:
        raise ValueError("Mode de données inconnu.")
    destination.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    name = f"Fitness-{mode}-{now.astimezone():%Y-%m-%d_%H-%M-%S}-{uuid4().hex[:8]}.fitness"
    with tempfile.TemporaryDirectory(dir=destination) as tmp:
        snapshot = Path(tmp) / DATABASE_FILE
        with closing(readonly(directory / DATABASE_FILE)) as source, closing(sqlite3.connect(snapshot)) as target:
            source.backup(target)
            info = check(target)
        manifest = {"format": 1, "mode": mode, "created_at": now.isoformat(), "sha256": digest(snapshot), **info}
        archive = Path(tmp) / name
        with zipfile.ZipFile(archive, "x", zipfile.ZIP_DEFLATED, compresslevel=1) as output:
            output.write(snapshot, DATABASE_FILE)
            output.writestr("manifest.json", json.dumps(manifest))
        os.replace(archive, destination / name)
    return destination / name


@contextmanager
def verified(archive, directory):
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        snapshot = Path(tmp) / DATABASE_FILE
        with zipfile.ZipFile(archive) as source:
            if sorted(source.namelist()) != sorted(["manifest.json", DATABASE_FILE]) or source.getinfo("manifest.json").file_size > 8192:
                raise ValueError("Archive FitnessApp invalide.")
            meta = json.loads(source.read("manifest.json"))
            if not isinstance(meta, dict) or meta.get("format") != 1 or meta.get("mode") != directory.name:
                raise ValueError("Cette sauvegarde correspond à un autre mode ou format.")
            with source.open(DATABASE_FILE) as stream, snapshot.open("xb") as target:
                shutil.copyfileobj(stream, target)
        if digest(snapshot) != meta.get("sha256"):
            raise ValueError("Le contenu de la sauvegarde a changé.")
        with closing(readonly(snapshot)) as db:
            if any(meta.get(k) != v for k, v in check(db).items()):
                raise ValueError("Le contenu et la description de la sauvegarde diffèrent.")
        # Valider la compatibilité des migrations sur la copie avant de toucher la destination.
        engine = create_db_engine(snapshot)
        try:
            migrate(engine)
            schema = inspect(engine)
            for table in Base.metadata.sorted_tables:
                actual = {column["name"] for column in schema.get_columns(table.name)}
                if not set(table.columns.keys()).issubset(actual):
                    raise ValueError("Une table de la sauvegarde est incomplète.")
        finally:
            engine.dispose()
        with closing(readonly(snapshot)) as db:
            check(db)
        yield meta, snapshot


def restore(directory, archive, confirm):
    with closing(maintenance_lock(directory, exclusive=True)), verified(archive, directory) as (info, snapshot):
        if not confirm(info):
            return None
        current = directory / DATABASE_FILE
        safety = backup(directory, directory.parent / "sauvegardes") if current.exists() else None
        with closing(readonly(snapshot)) as source, closing(sqlite3.connect(current)) as target:
            source.backup(target)
        return safety


def console():
    import tkinter as tk
    from tkinter import filedialog, messagebox, ttk

    window = tk.Tk()
    window.title("FitnessApp · Sauvegardes locales")
    frame = ttk.Frame(window, padding=22)
    frame.grid(sticky="nsew")
    mode = tk.StringVar(value="Réel")
    ttk.Label(frame, text="Sauvegardes FitnessApp", font=("Segoe UI", 16, "bold")).pack(anchor="w")
    ttk.Label(frame, text="Profils, entraînements, objectifs et bilans du mode choisi.").pack(anchor="w", pady=6)
    ttk.Combobox(frame, textvariable=mode, values=["Réel", "Simulation"], state="readonly").pack(anchor="w", pady=6)

    def perform(restoring):
        try:
            directory = data_dir(simulation=mode.get() == "Simulation")
            if restoring:
                chosen = filedialog.askopenfilename(title="Choisir la sauvegarde", filetypes=[("Sauvegarde FitnessApp", "*.fitness")])
                if not chosen:
                    return
                approved = False

                def confirm(info):
                    nonlocal approved
                    when = datetime.fromisoformat(info["created_at"]).astimezone().strftime("%d/%m/%Y à %H:%M")
                    approved = messagebox.askyesno("Restaurer ce mode ?", f"{mode.get()} · {when}\n{info['profiles']} profils · {info['recordings']} bilans\n\nRemplacer les données de ce mode ? Une copie des données actuelles sera conservée.", default="no")
                    return approved

                previous = restore(directory, Path(chosen), confirm)
                if approved:
                    messagebox.showinfo("Restauration terminée", "Les données sont restaurées." + (f"\nCopie précédente : {previous}" if previous else ""))
            else:
                folder = filedialog.askdirectory(title="Dossier où conserver la sauvegarde")
                if folder:
                    output = backup(directory, Path(folder))
                    messagebox.showinfo("Sauvegarde créée", str(output))
        except Exception as exc:
            messagebox.showerror("Opération impossible", str(exc))

    ttk.Button(frame, text="Créer une sauvegarde…", command=lambda: perform(False)).pack(fill="x", pady=5)
    ttk.Button(frame, text="Restaurer une sauvegarde…", command=lambda: perform(True)).pack(fill="x", pady=5)
    ttk.Label(frame, text="Fermez le serveur FitnessApp avant la restauration.").pack(anchor="w", pady=5)
    window.mainloop()


if __name__ == "__main__":
    console()
