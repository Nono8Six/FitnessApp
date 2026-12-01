from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path
from typing import Iterator
import sqlite3

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.exc import DBAPIError
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session, sessionmaker

from ..config import StartupError

DATABASE_FILE = "fitness.db"
MIGRATIONS = Path(__file__).resolve().parent


class StorageError(StartupError):
    pass


def maintenance_lock(directory: Path, *, exclusive=False):
    """Les serveurs partagent le verrou. La restauration exige d'en être seule propriétaire."""
    lock = sqlite3.connect(directory / "maintenance.lock.db", isolation_level=None, timeout=1, check_same_thread=False)
    try:
        lock.execute("BEGIN EXCLUSIVE" if exclusive else "BEGIN")
        lock.execute("SELECT count(*) FROM sqlite_schema").fetchone()
        return lock
    except sqlite3.Error as exc:
        lock.close()
        raise StorageError("La base est utilisée. Fermez FitnessApp avant de restaurer une sauvegarde.") from exc


@dataclass(frozen=True)
class Database:
    path: Path
    engine: Engine
    schema: str
    _sessions: sessionmaker[Session]
    _maintenance: sqlite3.Connection

    @contextmanager
    def transaction(self) -> Iterator[Session]:
        """Une transaction de lecture : validée à la sortie, annulée sur exception."""
        with self._sessions() as session, session.begin():
            yield session

    @contextmanager
    def write(self) -> Iterator[Session]:
        """Une transaction d'écriture : le verrou est pris dès le début (BEGIN IMMEDIATE),
        donc ce qui est lu pour vérifier une règle ne peut pas changer avant l'écriture."""
        with self._sessions() as session, session.begin():
            session.connection(execution_options={"immediate": True})
            yield session

    def close(self) -> None:
        self.engine.dispose()
        self._maintenance.close()


def create_db_engine(path: Path) -> Engine:
    engine = create_engine(URL.create("sqlite", database=str(path)), connect_args={"timeout": 5})

    @event.listens_for(engine, "connect")
    def configure(dbapi_connection, _record):
        # sqlite3 ne gère plus les BEGIN : les PRAGMA s'exécutent hors transaction
        # et le DDL des migrations devient transactionnel (recette SQLAlchemy).
        dbapi_connection.isolation_level = None
        cursor = dbapi_connection.cursor()
        try:
            cursor.execute("PRAGMA foreign_keys = ON")
            mode = cursor.execute("PRAGMA journal_mode = WAL").fetchone()[0]
            if str(mode).lower() != "wal":
                raise RuntimeError(f"mode WAL refusé ({mode})")
        finally:
            cursor.close()

    @event.listens_for(engine, "begin")
    def begin(connection):
        connection.exec_driver_sql("BEGIN IMMEDIATE" if connection.get_execution_options().get("immediate") else "BEGIN")

    return engine


def alembic_config(migrations: Path = MIGRATIONS) -> Config:
    """Configuration sans alembic.ini : le chemin de la base vient toujours de l'application."""
    config = Config()
    config.set_main_option("script_location", str(migrations))
    return config


def migrate(engine: Engine, migrations: Path = MIGRATIONS) -> str:
    """Amène la base à la dernière révision, en une transaction, et renvoie cette révision."""
    config = alembic_config(migrations)
    with engine.begin() as connection:
        config.attributes["connection"] = connection
        command.upgrade(config, "head")
        revision = MigrationContext.configure(connection).get_current_revision()
    if revision is None:
        raise RuntimeError("aucune révision enregistrée après la migration")
    return revision


def open_database(data_dir: Path, migrations: Path = MIGRATIONS) -> Database:
    """Ouvre la base du mode et applique les migrations ; un échec empêche le démarrage."""
    path = data_dir / DATABASE_FILE
    lock = maintenance_lock(data_dir)
    engine = create_db_engine(path)
    try:
        schema = migrate(engine, migrations)
    except Exception as exc:
        engine.dispose()
        lock.close()
        cause = exc.orig if isinstance(exc, DBAPIError) and exc.orig is not None else exc
        raise StorageError(
            f"Base de données {path} : mise à jour du schéma impossible ({type(cause).__name__} : {cause}). "
            "Le serveur ne démarre pas ; la base n'a pas été modifiée par cette tentative."
        ) from exc
    return Database(path=path, engine=engine, schema=schema,
                    _sessions=sessionmaker(engine, expire_on_commit=False), _maintenance=lock)
