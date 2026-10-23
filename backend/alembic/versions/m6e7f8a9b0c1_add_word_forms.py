"""add word_forms to vocabulary_words

Revision ID: m6e7f8a9b0c1
Revises: l5d6e7f8a9b0
Create Date: 2026-10-23
"""

from alembic import op
import sqlalchemy as sa

revision = "m6e7f8a9b0c1"
down_revision = "l5d6e7f8a9b0"
branch_labels = None
depends_on = None


def upgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [c["name"] for c in inspector.get_columns("vocabulary_words")]
    if "word_forms" not in columns:
        op.add_column("vocabulary_words", sa.Column("word_forms", sa.Text, nullable=True))


def downgrade() -> None:
    conn = op.get_bind()
    inspector = sa.inspect(conn)
    columns = [c["name"] for c in inspector.get_columns("vocabulary_words")]
    if "word_forms" in columns:
        op.drop_column("vocabulary_words", "word_forms")
