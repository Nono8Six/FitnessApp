"""Conserver la proposition d'objectif avec l'échange qui l'a produite."""
from alembic import op
import sqlalchemy as sa

revision = "0015"
down_revision = "0014"
branch_labels = depends_on = None


def upgrade():
    op.add_column("coach_turns", sa.Column("goal_proposal", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("coach_turns", "goal_proposal")
