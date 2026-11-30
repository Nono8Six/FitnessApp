"""Règle du repère, confirmée dans l'éditeur d'objectif."""
from alembic import op
import sqlalchemy as sa

revision = "0014"
down_revision = "0013"
branch_labels = depends_on = None


def upgrade():
    op.add_column("training_goals", sa.Column("tracking", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("training_goals", "tracking")
