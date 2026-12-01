"""Sorties déclarées indépendamment d'un programme."""
from alembic import op
import sqlalchemy as sa

revision = "0016"
down_revision = "0015"
branch_labels = depends_on = None


def upgrade():
    op.create_table("outdoor_activities",
        sa.Column("id", sa.String(32), primary_key=True),
        sa.Column("profile_id", sa.String(32), sa.ForeignKey("profiles.id", ondelete="CASCADE"), nullable=False),
        sa.Column("mode", sa.String(12), nullable=False), sa.Column("day", sa.String(10), nullable=False),
        sa.Column("name", sa.String(80), nullable=False), sa.Column("minutes", sa.Integer(), nullable=False),
        sa.Column("km", sa.Float()), sa.Column("feeling", sa.Integer()), sa.Column("linked_id", sa.String(32)),
        sa.Column("revision", sa.Integer(), nullable=False), sa.Column("updated_at", sa.String(40), nullable=False))
    op.create_index("ix_outdoor_profile_mode_day", "outdoor_activities", ["profile_id", "mode", "day"])


def downgrade():
    op.drop_table("outdoor_activities")
