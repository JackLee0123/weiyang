"""add definition_en to vocabulary_words

Revision ID: l5d6e7f8a9b0
Revises: k4c5d6e7f8a9
Create Date: 2026-10-23
"""

from alembic import op
import sqlalchemy as sa

revision = "l5d6e7f8a9b0"
down_revision = "k4c5d6e7f8a9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [c["name"] for c in inspector.get_columns("vocabulary_words")]
    if "definition_en" not in columns:
        op.add_column("vocabulary_words", sa.Column("definition_en", sa.Text, nullable=True))


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [c["name"] for c in inspector.get_columns("vocabulary_words")]
    if "definition_en" in columns:
        op.drop_column("vocabulary_words", "definition_en")
