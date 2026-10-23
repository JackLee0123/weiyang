from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def now_utc() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


class User(Base):
    __tablename__ = "users"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    tokens: Mapped[list["AuthToken"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    push_subscriptions: Mapped[list["PushSubscription"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    push_schedule: Mapped[Optional["PushSchedule"]] = relationship(
        back_populates="user", cascade="all, delete-orphan", uselist=False
    )
    vocabulary_words: Mapped[list["VocabularyWord"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class AuthToken(Base):
    __tablename__ = "auth_tokens"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    # 令牌来源：web（浏览器登录）/ watch（手环扫码连接）。用于「已连接设备」列表。
    device_kind: Mapped[str] = mapped_column(String(16), default="web", server_default="web", nullable=False)
    device_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)

    user: Mapped[User] = relationship(back_populates="tokens")


class PushSubscription(Base):
    """用户的 Web Push 订阅端点。一个用户可拥有多台设备，故 user_id 对应多条记录。"""

    __tablename__ = "push_subscriptions"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    endpoint: Mapped[str] = mapped_column(Text, nullable=False)
    p256dh: Mapped[str] = mapped_column(String(255), nullable=False)
    auth: Mapped[str] = mapped_column(String(128), nullable=False)
    user_agent: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    user: Mapped[User] = relationship(back_populates="push_subscriptions")


class PushSchedule(Base):
    """用户自定义的任务提醒规则。

    一个用户一条规则（user_id 唯一），通过 times（多个时间点）与重复方式
    （每天 / 每周 / 每月 / 每年）决定推送时机；batch_days 用于“批量查看几天”。
    """

    __tablename__ = "push_schedules"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    recurrence: Mapped[str] = mapped_column(String(12), default="daily", nullable=False)
    times: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    days_of_week: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    day_of_month: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    # 每年提醒：月 + 日
    month: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    day: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    # 批量天数：为 0 时仅提醒今天；>0 时把今天起未来 N 天一并写进通知内容。
    batch_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_fired_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    user: Mapped[User] = relationship(back_populates="push_schedule")


class DeviceHandshake(Base):
    """手环/手表「设备发起」的连接握手。

    手环端（未登录）生成一次性短码并展示成二维码，已登录的手机端扫码后把设备
    绑定到当前账号；手环凭 poll_token 轮询领取访问令牌。整个过程无需在手表上打字。

    status：pending（等待手机确认）→ approved（已确认，令牌待领取）→ claimed（已发放）。
    """

    __tablename__ = "device_handshakes"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(6), unique=True, index=True, nullable=False)
    poll_token_hash: Mapped[str] = mapped_column(String(64), unique=True, index=True, nullable=False)
    device_label: Mapped[str] = mapped_column(String(80), default="", server_default="", nullable=False)
    status: Mapped[str] = mapped_column(String(12), default="pending", server_default="pending", nullable=False)
    user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    approved_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    claimed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)


class Plan(Base):
    __tablename__ = "plans"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    date: Mapped[str] = mapped_column(String(10), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    start_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    end_time: Mapped[Optional[str]] = mapped_column(String(5), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="pending", nullable=False)
    priority: Mapped[str] = mapped_column(String(10), default="medium", nullable=False)
    category: Mapped[str] = mapped_column(String(50), default="默认", nullable=False)
    source: Mapped[str] = mapped_column(String(20), default="manual", nullable=False)
    images: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    records: Mapped[list["Record"]] = relationship(back_populates="linked_plan")


class ScheduleImportBatch(Base):
    """管理员批量导入日程的批次记录：一次导入对应一条，逐用户逐日程明细在 Item 里。"""

    __tablename__ = "schedule_import_batches"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    admin_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    # 写入的日程日期范围（便于列表里一眼看出这次导的是哪段时间）
    date_start: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    date_end: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    rows_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_past: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_duplicate: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)

    items: Mapped[list["ScheduleImportItem"]] = relationship(back_populates="batch", cascade="all, delete-orphan")


class ScheduleImportItem(Base):
    """批次里某个用户的导入明细；撤销整批或撤销某用户时据此找到 plan_ids。"""

    __tablename__ = "schedule_import_items"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    batch_id: Mapped[int] = mapped_column(
        ForeignKey("schedule_import_batches.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    user_name: Mapped[str] = mapped_column(String(80), default="", nullable=False)
    plan_ids: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    created: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_past: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_duplicate: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    cancelled_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    batch: Mapped[ScheduleImportBatch] = relationship(back_populates="items")


class Record(Base):
    __tablename__ = "records"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    date: Mapped[str] = mapped_column(String(10), index=True, nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    content: Mapped[str] = mapped_column(Text, default="")
    duration_minutes: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    is_completed: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    done_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    category: Mapped[str] = mapped_column(String(50), default="默认", nullable=False)
    linked_plan_id: Mapped[Optional[int]] = mapped_column(ForeignKey("plans.id", ondelete="SET NULL"), nullable=True)
    # 记录来源：manual（自己记的）/ plan（计划勾选完成后自动生成并跟随计划）
    source: Mapped[str] = mapped_column(String(20), default="manual", server_default="manual", nullable=False)
    images: Mapped[Optional[list]] = mapped_column(JSON, default=list, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)

    linked_plan: Mapped[Optional[Plan]] = relationship(back_populates="records")


class Course(Base):
    __tablename__ = "courses"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    term: Mapped[str] = mapped_column(String(20), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    code: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    teacher: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    location: Mapped[Optional[str]] = mapped_column(String(120), nullable=True)
    day_of_week: Mapped[int] = mapped_column(Integer, nullable=False)
    start_period: Mapped[int] = mapped_column(Integer, nullable=False)
    end_period: Mapped[int] = mapped_column(Integer, nullable=False)
    week_mask: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    week_label: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    credit: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    course_type: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)


class TimetableSettings(Base):
    __tablename__ = "timetable_settings"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False)
    active_term: Mapped[str] = mapped_column(String(20), default="", nullable=False)
    week1_date: Mapped[Optional[str]] = mapped_column(String(10), nullable=True)
    period_times: Mapped[Optional[dict]] = mapped_column(JSON, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)


class Announcement(Base):
    """管理员广播的公告。

    管理员写一条，所有用户在下次打开网站时弹窗看到一次；
    每个用户各自记一条已读（AnnouncementRead），互不影响。
    """

    __tablename__ = "announcements"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    title: Mapped[str] = mapped_column(String(120), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="", nullable=False)
    # info：普通通知；important：需要留意（弹窗用强调色边框）
    level: Mapped[str] = mapped_column(String(12), default="info", server_default="info", nullable=False)
    created_by: Mapped[Optional[int]] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)

    reads: Mapped[list["AnnouncementRead"]] = relationship(
        back_populates="announcement", cascade="all, delete-orphan"
    )


class AnnouncementRead(Base):
    """某个用户已经看过某条公告。"""

    __tablename__ = "announcement_reads"
    __table_args__ = (
        UniqueConstraint("announcement_id", "user_id", name="uq_announcement_read"),
        {"mysql_charset": "utf8mb4"},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    announcement_id: Mapped[int] = mapped_column(
        ForeignKey("announcements.id", ondelete="CASCADE"), index=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    read_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)

    announcement: Mapped[Announcement] = relationship(back_populates="reads")


class ObsidianNote(Base):
    """从 Obsidian 插件同步过来的笔记。

    路径以用户的「同步根目录」为根（root 为空时表示整个库）。
    Markdown 原文在上传时渲染为 HTML（content_html），网页端按富文本直接展示。
    软删除（deleted=1）表示库中已删除，但记录保留以便列表一致。
    """

    __tablename__ = "obsidian_notes"
    __table_args__ = (
        UniqueConstraint("user_id", "path", name="uq_obsidian_note_user_path"),
        {"mysql_charset": "utf8mb4"},
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    # 相对路径（posix 风格，含 .md 后缀）
    path: Mapped[str] = mapped_column(String(512), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    content_md: Mapped[str] = mapped_column(Text, nullable=False)
    content_html: Mapped[str] = mapped_column(Text, nullable=False)
    # 内容哈希：相同内容直接跳过，避免重复上传/更新
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    user: Mapped[User] = relationship()


class ObsidianSettings(Base):
    """每个用户的 Obsidian 同步设置：API 密钥（仅存哈希）与同步根目录。"""

    __tablename__ = "obsidian_settings"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), unique=True, index=True, nullable=False
    )
    # 仅存 SHA-256 哈希，明文只在生成时返回一次
    api_key_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    api_key_created_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    sync_root: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    user: Mapped[User] = relationship()


class VocabularyWord(Base):
    """用户背单词生词本。支持自定义生词、勾选掌握状态与艾宾浩斯复习曲线。"""

    __tablename__ = "vocabulary_words"
    __table_args__ = {"mysql_charset": "utf8mb4"}

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    word: Mapped[str] = mapped_column(String(100), index=True, nullable=False)
    phonetic: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    translation: Mapped[str] = mapped_column(Text, nullable=False)
    definition_en: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    word_forms: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    category: Mapped[str] = mapped_column(String(50), default="默认", server_default="默认", nullable=False)
    example_en: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    example_zh: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mnemonic: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    mastered: Mapped[bool] = mapped_column(Boolean, default=False, server_default="0", nullable=False)
    mastery_level: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    review_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    mistake_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0", nullable=False)
    last_reviewed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    next_review_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=now_utc, onupdate=now_utc, nullable=False)

    user: Mapped[User] = relationship(back_populates="vocabulary_words")
