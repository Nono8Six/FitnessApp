import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from zipfile import ZipFile

from backend.app import create_app
from backend.backups import backup, restore
from backend.storage import StorageError


class BackupTests(unittest.TestCase):
    def test_round_trip_lock_previous_copy_and_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            db = create_app(data_root=root).state.database
            directory = root / "reel"
            archive = backup(directory, root)
            try:
                with self.assertRaises(StorageError):
                    restore(directory, archive, lambda _: True)
            finally:
                db.close()
            with closing(sqlite3.connect(db.path)) as conn:
                conn.execute("UPDATE profiles SET name='Avant restauration' WHERE id='arnaud'")
                conn.commit()
            self.assertIsNone(restore(directory, archive, lambda _: False))
            previous = restore(directory, archive, lambda info: info["profiles"] == 2)
            self.assertTrue(previous.is_file())
            with closing(sqlite3.connect(db.path)) as conn:
                self.assertEqual(conn.execute("SELECT name FROM profiles WHERE id='arnaud'").fetchone()[0], "Arnaud")
            simulation = root / "simulation"
            simulation.mkdir()
            with self.assertRaises(ValueError):
                restore(simulation, archive, lambda _: True)
            broken = root / "invalide.fitness"
            with ZipFile(archive) as source, ZipFile(broken, "w") as target:
                target.writestr("manifest.json", source.read("manifest.json"))
                target.writestr("fitness.db", b"invalide")
            with self.assertRaises(ValueError):
                restore(directory, broken, lambda _: True)
            restore(directory, previous, lambda _: True)
            with closing(sqlite3.connect(db.path)) as conn:
                self.assertEqual(conn.execute("SELECT name FROM profiles WHERE id='arnaud'").fetchone()[0], "Avant restauration")
