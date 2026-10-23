"""add vocabulary words

Revision ID: k4c5d6e7f8a9
Revises: j3b4c5d6e7f8
Create Date: 2026-10-23
"""

from alembic import op
import sqlalchemy as sa

revision = "k4c5d6e7f8a9"
down_revision = "j3b4c5d6e7f8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "vocabulary_words",
        sa.Column("id", sa.Integer, primary_key=True, autoincrement=True),
        sa.Column("user_id", sa.Integer, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("word", sa.String(100), nullable=False, index=True),
        sa.Column("phonetic", sa.String(100), nullable=True),
        sa.Column("translation", sa.Text, nullable=False),
        sa.Column("category", sa.String(50), nullable=False, server_default="默认"),
        sa.Column("example_en", sa.Text, nullable=True),
        sa.Column("example_zh", sa.Text, nullable=True),
        sa.Column("mnemonic", sa.Text, nullable=True),
        sa.Column("mastered", sa.Boolean, nullable=False, server_default="0"),
        sa.Column("mastery_level", sa.Integer, nullable=False, server_default="0"),
        sa.Column("review_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("mistake_count", sa.Integer, nullable=False, server_default="0"),
        sa.Column("last_reviewed_at", sa.DateTime, nullable=True),
        sa.Column("next_review_at", sa.DateTime, nullable=True),
        sa.Column("created_at", sa.DateTime, nullable=False),
        sa.Column("updated_at", sa.DateTime, nullable=False),
        mysql_charset="utf8mb4",
    )


def downgrade() -> None:
    op.drop_table("vocabulary_words")
