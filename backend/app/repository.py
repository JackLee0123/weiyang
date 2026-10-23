from __future__ import annotations

from datetime import date, timedelta
import json
from typing import Optional

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from . import models, schemas
from .models import now_utc
from .services.lemmatizer import lemmatize_word
from .services.timetable import resolve_weeks


def today_iso() -> str:
    """返回服务器本地日期的 ISO 格式（yyyy-mm-dd），用于判断“今天”。"""
    return date.today().isoformat()


def get_user_by_email(db: Session, email: str) -> Optional[models.User]:
    return db.scalar(select(models.User).where(models.User.email == email))


def create_user(db: Session, name: str, email: str, password_hash: str) -> models.User:
    user = models.User(name=name, email=email, password_hash=password_hash)
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def create_auth_token(
    db: Session,
    user_id: int,
    token_hash: str,
    expires_at,
    device_kind: str = "web",
    device_label: Optional[str] = None,
) -> models.AuthToken:
    token = models.AuthToken(
        user_id=user_id,
        token_hash=token_hash,
        expires_at=expires_at,
        device_kind=device_kind,
        device_label=device_label,
    )
    db.add(token)
    db.commit()
    db.refresh(token)
    return token


def get_user_by_token(db: Session, token_hash: str) -> Optional[models.User]:
    return db.scalar(
        select(models.User)
        .join(models.AuthToken, models.AuthToken.user_id == models.User.id)
        .where(models.AuthToken.token_hash == token_hash, models.AuthToken.expires_at > now_utc())
    )


def revoke_token(db: Session, token_hash: str) -> None:
    token = db.scalar(select(models.AuthToken).where(models.AuthToken.token_hash == token_hash))
    if token:
        db.delete(token)
        db.commit()


def revoke_all_user_tokens(db: Session, user_id: int) -> None:
    tokens = db.scalars(select(models.AuthToken).where(models.AuthToken.user_id == user_id)).all()
    for token in tokens:
        db.delete(token)
    db.commit()


def _plan_filters(
    stmt,
    start: Optional[str],
    end: Optional[str],
    status: Optional[str],
    category: Optional[str],
    q: Optional[str],
):
    if start:
        stmt = stmt.where(models.Plan.date >= start)
    if end:
        stmt = stmt.where(models.Plan.date <= end)
    if status:
        stmt = stmt.where(models.Plan.status == status)
    if category:
        stmt = stmt.where(models.Plan.category == category)
    if q:
        stmt = stmt.where(or_(models.Plan.title.ilike(f"%{q}%"), models.Plan.description.ilike(f"%{q}%")))
    return stmt


def list_plans(
    db: Session,
    user_id: int,
    start: Optional[str] = None,
    end: Optional[str] = None,
    status: Optional[str] = None,
    category: Optional[str] = None,
    q: Optional[str] = None,
) -> list[models.Plan]:
    stmt = select(models.Plan).where(models.Plan.user_id == user_id)
    stmt = _plan_filters(stmt, start, end, status, category, q)
    stmt = stmt.order_by(
        models.Plan.date.asc(),
        func.coalesce(models.Plan.start_time, "99:99").asc(),
        models.Plan.id.asc(),
    )
    return list(db.scalars(stmt).all())


def list_unfinished_plans(db: Session, user_id: int) -> list[models.Plan]:
    """返回用户的「未央」计划：今天及以前仍未完成（待办/进行中）的计划。"""
    stmt = (
        select(models.Plan)
        .where(
            models.Plan.user_id == user_id,
            models.Plan.status.in_(["pending", "in_progress"]),
            models.Plan.date <= today_iso(),
        )
        .order_by(
            models.Plan.date.asc(),
            func.coalesce(models.Plan.start_time, "99:99").asc(),
            models.Plan.id.asc(),
        )
    )
    return list(db.scalars(stmt).all())


def get_plan(db: Session, user_id: int, plan_id: int) -> Optional[models.Plan]:
    return db.scalar(select(models.Plan).where(models.Plan.id == plan_id, models.Plan.user_id == user_id))


def create_plan(db: Session, user_id: int, data: schemas.PlanCreate) -> models.Plan:
    plan = models.Plan(user_id=user_id, **data.model_dump())
    db.add(plan)
    db.commit()
    db.refresh(plan)
    sync_plan_record(db, plan)
    return plan


def update_plan(db: Session, plan: models.Plan, data: schemas.PlanUpdate) -> models.Plan:
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(plan, key, value)
    db.commit()
    db.refresh(plan)
    sync_plan_record(db, plan)
    return plan


def delete_plan(db: Session, plan: models.Plan) -> None:
    # 计划删除时，连带它自动生成的记录一起删；手写的记录只解除关联（外键 SET NULL）
    for record in db.scalars(
        select(models.Record).where(
            models.Record.linked_plan_id == plan.id,
            models.Record.source == PLAN_RECORD_SOURCE,
        )
    ).all():
        db.delete(record)
    db.delete(plan)
    db.commit()


def delete_plans(db: Session, user_id: int, plan_ids: list[int]) -> tuple[int, list[int]]:
    """批量删除计划，仅删除属于当前用户且未封存的计划。

    与单条删除保持一致：过去日期已封存，无法删除；其余状态均可删除。
    返回 (实际删除数量, 因不存在/已封存而跳过的 id 列表)。
    """
    if not plan_ids:
        return 0, []
    today = today_iso()
    plans = list(
        db.scalars(
            select(models.Plan).where(
                models.Plan.id.in_(plan_ids),
                models.Plan.user_id == user_id,
            )
        ).all()
    )
    found_ids = {plan.id for plan in plans}
    skipped = [pid for pid in plan_ids if pid not in found_ids]
    deletable = [plan for plan in plans if plan.date >= today]
    skipped.extend(plan.id for plan in plans if plan.date < today)
    skipped = list(dict.fromkeys(skipped))

    for plan in deletable:
        for record in db.scalars(
            select(models.Record).where(
                models.Record.linked_plan_id == plan.id,
                models.Record.source == PLAN_RECORD_SOURCE,
            )
        ).all():
            db.delete(record)
        db.delete(plan)
    if deletable:
        db.commit()
    return len(deletable), skipped


# 记录来源标记：plan 表示这条记录由「计划勾选完成」自动生成，并跟随计划变化。
PLAN_RECORD_SOURCE = "plan"
MANUAL_RECORD_SOURCE = "manual"


def is_plan_record(record: models.Record) -> bool:
    return getattr(record, "source", MANUAL_RECORD_SOURCE) == PLAN_RECORD_SOURCE


def _plan_duration_minutes(start: Optional[str], end: Optional[str]) -> Optional[int]:
    """按计划的开始 / 结束时间算出用时（分钟）；缺时间或算不出就不填。"""
    if not start or not end:
        return None
    try:
        start_h, start_m = (int(part) for part in start.split(":"))
        end_h, end_m = (int(part) for part in end.split(":"))
    except (ValueError, AttributeError):
        return None
    minutes = (end_h * 60 + end_m) - (start_h * 60 + start_m)
    return minutes if minutes > 0 else None


def sync_plan_record(db: Session, plan: models.Plan) -> Optional[models.Record]:
    """计划勾选完成后，在「记录」里同步一条；取消完成则移除这条自动记录。

    只会增删改 source=plan 的记录，手写（manual）的记录完全不受影响。
    """
    record = db.scalar(
        select(models.Record).where(
            models.Record.linked_plan_id == plan.id,
            models.Record.source == PLAN_RECORD_SOURCE,
        )
    )
    if plan.status != "done":
        if record is not None:
            db.delete(record)
            db.commit()
        return None

    computed_minutes = _plan_duration_minutes(plan.start_time, plan.end_time)
    fields = {
        "date": plan.date,
        "title": plan.title,
        "content": plan.description or "",
        "duration_minutes": computed_minutes,
        "is_completed": True,
        "category": plan.category,
        "linked_plan_id": plan.id,
        "source": PLAN_RECORD_SOURCE,
    }
    if record is None:
        record = models.Record(user_id=plan.user_id, done_at=now_utc(), **fields)
        db.add(record)
    else:
        # 计划自己没有可算的时间时，保留用户在这条记录里手填的用时
        if computed_minutes is None:
            fields["duration_minutes"] = record.duration_minutes
        for key, value in fields.items():
            setattr(record, key, value)
        record.done_at = record.done_at or now_utc()
    db.commit()
    db.refresh(record)
    return record


# 管理员批量导入的日程来源标记：便于按批次撤销。
ADMIN_IMPORT_SOURCE = "admin_import"


def bulk_create_plans(
    db: Session,
    user_ids: list[int],
    rows: list[dict],
    *,
    skip_duplicates: bool = True,
    admin_id: Optional[int] = None,
) -> dict:
    """把同一批日程复制给多个用户。跳过过去日期，并按 (日期, 标题, 开始时间) 去重。

    rows 里每项是已校验的 Plan 字段（date/title/description/start_time/...）。
    返回总计与逐用户明细，便于前端展示导入结果。
    """
    today = today_iso()
    targets: list[int] = []
    for user_id in user_ids:
        if user_id not in targets:
            targets.append(user_id)
    if not targets or not rows:
        return {"created": 0, "skipped_past": 0, "skipped_duplicate": 0, "targets": [], "plan_ids": [], "batch_id": None}

    names = {
        user.id: user.name
        for user in db.scalars(select(models.User).where(models.User.id.in_(targets))).all()
    }

    existing: set[tuple[int, str, str, str]] = set()
    if skip_duplicates:
        stmt = select(models.Plan.user_id, models.Plan.date, models.Plan.title, models.Plan.start_time).where(
            models.Plan.user_id.in_(targets)
        )
        for user_id, plan_date, title, start_time in db.execute(stmt):
            existing.add((user_id, plan_date, title, start_time or ""))

    created_plans: list[models.Plan] = []
    details: list[dict] = []
    total_past = total_duplicate = 0
    plan_ids_by_user: dict[int, list[int]] = {}

    for user_id in targets:
        detail = {"user_id": user_id, "name": names.get(user_id, ""), "created": 0, "skipped_past": 0, "skipped_duplicate": 0}
        for row in rows:
            plan_date = row["date"]
            if plan_date < today:
                detail["skipped_past"] += 1
                total_past += 1
                continue
            key = (user_id, plan_date, row["title"], row.get("start_time") or "")
            if skip_duplicates and key in existing:
                detail["skipped_duplicate"] += 1
                total_duplicate += 1
                continue
            existing.add(key)
            plan = models.Plan(
                user_id=user_id,
                date=plan_date,
                title=row["title"],
                description=row.get("description") or "",
                start_time=row.get("start_time"),
                end_time=row.get("end_time"),
                status=row.get("status") or "pending",
                priority=row.get("priority") or "medium",
                category=row.get("category") or "日程",
                source=ADMIN_IMPORT_SOURCE,
            )
            db.add(plan)
            created_plans.append(plan)
            detail["created"] += 1
        details.append(detail)

    db.commit()
    for plan in created_plans:
        db.refresh(plan)
    for plan in created_plans:
        plan_ids_by_user.setdefault(plan.user_id, []).append(plan.id)

    batch: Optional[models.ScheduleImportBatch] = None
    if created_plans or details:
        dates = sorted(plan.date for plan in created_plans)
        batch = models.ScheduleImportBatch(
            admin_id=admin_id,
            date_start=dates[0] if dates else None,
            date_end=dates[-1] if dates else None,
            rows_count=len(rows),
            created_count=sum(item["created"] for item in details),
            skipped_past=total_past,
            skipped_duplicate=total_duplicate,
        )
        db.add(batch)
        db.flush()
        for item in details:
            db.add(
                models.ScheduleImportItem(
                    batch_id=batch.id,
                    user_id=item["user_id"],
                    user_name=item["name"],
                    plan_ids=plan_ids_by_user.get(item["user_id"], []),
                    created=item["created"],
                    skipped_past=item["skipped_past"],
                    skipped_duplicate=item["skipped_duplicate"],
                )
            )
        db.commit()
        db.refresh(batch)

    return {
        "created": sum(item["created"] for item in details),
        "skipped_past": total_past,
        "skipped_duplicate": total_duplicate,
        "targets": details,
        "plan_ids": [plan.id for plan in created_plans],
        "batch_id": batch.id if batch else None,
    }


def delete_imported_plans(db: Session, plan_ids: list[int]) -> int:
    """撤销某次批量导入：只删除来源为 admin_import 的计划。"""
    if not plan_ids:
        return 0
    deleted = (
        db.query(models.Plan)
        .filter(models.Plan.id.in_(plan_ids), models.Plan.source == ADMIN_IMPORT_SOURCE)
        .delete(synchronize_session=False)
    )
    db.commit()
    return int(deleted or 0)


def list_import_batches(db: Session, limit: int = 50) -> list[models.ScheduleImportBatch]:
    stmt = (
        select(models.ScheduleImportBatch)
        .order_by(models.ScheduleImportBatch.id.desc())
        .limit(limit)
    )
    return list(db.scalars(stmt).all())


def count_batch_remaining_plans(db: Session, batch: models.ScheduleImportBatch) -> int:
    ids: list[int] = []
    for item in batch.items:
        if item.cancelled_at is None:
            ids.extend(item.plan_ids or [])
    if not ids:
        return 0
    return int(
        db.scalar(
            select(func.count(models.Plan.id)).where(
                models.Plan.id.in_(ids), models.Plan.source == ADMIN_IMPORT_SOURCE
            )
        )
        or 0
    )


def cancel_import_batch(db: Session, batch: models.ScheduleImportBatch, user_id: Optional[int] = None) -> int:
    """撤销某次导入：不传 user_id 时整批撤销，传入时只撤销该用户在那次导入中写入的日程。"""
    now = now_utc()
    ids: list[int] = []
    touched = False
    for item in batch.items:
        if item.cancelled_at is not None:
            continue
        if user_id is not None and item.user_id != user_id:
            continue
        ids.extend(item.plan_ids or [])
        item.cancelled_at = now
        touched = True
    deleted = 0
    if ids:
        deleted = (
            db.query(models.Plan)
            .filter(models.Plan.id.in_(ids), models.Plan.source == ADMIN_IMPORT_SOURCE)
            .delete(synchronize_session=False)
        )
        deleted = int(deleted or 0)
    if touched or ids:
        db.commit()
    return deleted


def get_import_batch(db: Session, batch_id: int) -> Optional[models.ScheduleImportBatch]:
    return db.scalar(select(models.ScheduleImportBatch).where(models.ScheduleImportBatch.id == batch_id))


def list_courses(db: Session, user_id: int, term: Optional[str] = None) -> list[models.Course]:
    stmt = select(models.Course).where(models.Course.user_id == user_id)
    if term:
        stmt = stmt.where(models.Course.term == term)
    stmt = stmt.order_by(models.Course.day_of_week.asc(), models.Course.start_period.asc(), models.Course.id.asc())
    return list(db.scalars(stmt).all())


def get_course(db: Session, user_id: int, course_id: int) -> Optional[models.Course]:
    return db.scalar(select(models.Course).where(models.Course.id == course_id, models.Course.user_id == user_id))


def replace_courses(db: Session, user_id: int, term: str, courses: list[schemas.CourseDraft]) -> int:
    db.query(models.Course).filter(models.Course.user_id == user_id, models.Course.term == term).delete()
    db.flush()
    for draft in courses:
        db.add(models.Course(user_id=user_id, **draft.model_dump()))
    db.commit()
    return len(courses)


def delete_course(db: Session, course: models.Course) -> None:
    db.delete(course)
    db.commit()


def get_timetable_settings(db: Session, user_id: int) -> Optional[models.TimetableSettings]:
    return db.scalar(select(models.TimetableSettings).where(models.TimetableSettings.user_id == user_id))


def upsert_timetable_settings(
    db: Session,
    user_id: int,
    active_term: str,
    week1_date: Optional[str],
    period_times: Optional[list[dict]],
) -> models.TimetableSettings:
    settings = get_timetable_settings(db, user_id)
    if settings is None:
        settings = models.TimetableSettings(user_id=user_id)
        db.add(settings)
    settings.active_term = active_term
    settings.week1_date = week1_date
    settings.period_times = period_times
    db.commit()
    db.refresh(settings)
    return settings


def generate_timetable_plans(
    db: Session,
    user_id: int,
    term: str,
    week_start: str,
) -> dict[str, int]:
    """把某周的课表生成到计划，按 (date,title,start_time,source) 去重，跳过过去日期。"""
    from .models import Plan

    today = today_iso()
    week_start_date = date.fromisoformat(week_start)
    settings = get_timetable_settings(db, user_id)
    week1_text = settings.week1_date if settings else None
    period_times = (settings.period_times if settings else None) or []
    if not week1_text:
        raise ValueError("请先设置开学第 1 周周一的日期")
    week1 = date.fromisoformat(week1_text)
    week_index = (week_start_date - week1).days // 7 + 1
    if week_index < 1:
        raise ValueError("所选周早于第 1 周")

    created = skipped_past = skipped_duplicate = 0
    courses = list_courses(db, user_id, term)
    for course in courses:
        weeks = resolve_weeks(course.week_mask, course.week_label)
        if weeks and week_index not in weeks:
            continue
        plan_date = (week_start_date + timedelta(days=course.day_of_week - 1)).isoformat()
        if plan_date < today:
            skipped_past += 1
            continue
        start_time = _period_start(period_times, course.start_period)
        end_time = _period_end(period_times, course.end_period)
        duplicate = db.scalar(
            select(Plan.id).where(
                Plan.user_id == user_id,
                Plan.date == plan_date,
                Plan.title == course.name,
                Plan.start_time == start_time,
                Plan.source == TIMETABLE_SOURCE,
            )
        )
        if duplicate:
            skipped_duplicate += 1
            continue
        parts = [p for p in (course.teacher, course.location, course.week_label) if p]
        db.add(
            Plan(
                user_id=user_id,
                date=plan_date,
                title=course.name,
                description=" · ".join(parts),
                start_time=start_time,
                end_time=end_time,
                status="pending",
                priority="medium",
                category="课程",
                source=TIMETABLE_SOURCE,
            )
        )
        created += 1
    db.commit()
    return {"created": created, "skipped_past": skipped_past, "skipped_duplicate": skipped_duplicate}


def _period_start(period_times: list[dict], period: int) -> Optional[str]:
    if 0 < period <= len(period_times):
        return period_times[period - 1].get("start")
    return None


def _period_end(period_times: list[dict], period: int) -> Optional[str]:
    if 0 < period <= len(period_times):
        return period_times[period - 1].get("end")
    return None


def _record_filters(stmt, start: Optional[str], end: Optional[str], category: Optional[str], q: Optional[str]):
    if start:
        stmt = stmt.where(models.Record.date >= start)
    if end:
        stmt = stmt.where(models.Record.date <= end)
    if category:
        stmt = stmt.where(models.Record.category == category)
    if q:
        stmt = stmt.where(or_(models.Record.title.ilike(f"%{q}%"), models.Record.content.ilike(f"%{q}%")))
    return stmt


def list_records(
    db: Session,
    user_id: int,
    start: Optional[str] = None,
    end: Optional[str] = None,
    category: Optional[str] = None,
    q: Optional[str] = None,
) -> list[models.Record]:
    stmt = select(models.Record).where(models.Record.user_id == user_id)
    stmt = _record_filters(stmt, start, end, category, q)
    stmt = stmt.order_by(models.Record.date.desc(), models.Record.id.desc())
    return list(db.scalars(stmt).all())


def get_record(db: Session, user_id: int, record_id: int) -> Optional[models.Record]:
    return db.scalar(select(models.Record).where(models.Record.id == record_id, models.Record.user_id == user_id))


def create_record(db: Session, user_id: int, data: schemas.RecordCreate) -> models.Record:
    payload = data.model_dump()
    if data.is_completed:
        payload["done_at"] = now_utc()
    record = models.Record(user_id=user_id, **payload)
    db.add(record)
    db.commit()
    db.refresh(record)
    return record


def update_record(db: Session, record: models.Record, data: schemas.RecordUpdate) -> models.Record:
    for key, value in data.model_dump(exclude_unset=True).items():
        setattr(record, key, value)
    if "is_completed" in data.model_fields_set and record.is_completed:
        record.done_at = now_utc()
    db.commit()
    db.refresh(record)
    return record


def delete_record(db: Session, record: models.Record) -> None:
    db.delete(record)
    db.commit()


# 单条计划允许的最大“跨午夜”跨度：再长就基本是把开始与结束填反了。
MAX_CROSS_MIDNIGHT_MINUTES = 12 * 60

# 课表生成的课程计划来源标记：这些只是提醒上课，不计入「计划用时」。
TIMETABLE_SOURCE = "timetable"


def _plan_interval(start: Optional[str], end: Optional[str]) -> Optional[tuple[int, int]]:
    """把一条计划的时间段转成当日分钟区间 [开始, 结束)。

    返回 None 表示这段时间不计入用时：缺少时间、格式无法解析、
    开始与结束相同，或结束早于开始且跨度长得不像跨午夜（视为填反了）。
    """
    if not start or not end:
        return None
    try:
        sh, sm = map(int, start.split(":"))
        eh, em = map(int, end.split(":"))
    except ValueError:
        return None
    start_min = sh * 60 + sm
    end_min = eh * 60 + em
    if end_min == start_min:
        return None
    if end_min < start_min:
        end_min += 24 * 60
    if end_min - start_min > MAX_CROSS_MIDNIGHT_MINUTES:
        return None
    return start_min, end_min


def _planned_minutes_by_day(plans: list[models.Plan]) -> dict[str, int]:
    """逐日汇总计划用时：只算自己新建的计划，改道的不算，重叠的部分只算一次。

    课表生成的课程只是提醒上课，不代表"计划要投入的时间"，因此不计入。
    计划用时衡量的是「这段时间被自己排的计划占住」，所以同一天里重叠的计划
    不做累加（例如两条计划撞在同一时段），否则总时长会凭空变多。
    """
    intervals_by_day: dict[str, list[tuple[int, int]]] = {}
    for plan in plans:
        if plan.status == "cancelled" or plan.source == TIMETABLE_SOURCE:
            continue
        interval = _plan_interval(plan.start_time, plan.end_time)
        if interval is None:
            continue
        intervals_by_day.setdefault(plan.date, []).append(interval)

    minutes_by_day: dict[str, int] = {}
    for day, intervals in intervals_by_day.items():
        intervals.sort()
        total = 0
        current_start, current_end = intervals[0]
        for start, end in intervals[1:]:
            if start <= current_end:  # 与上一段重叠或相接：合并
                current_end = max(current_end, end)
            else:
                total += current_end - current_start
                current_start, current_end = start, end
        minutes_by_day[day] = total + (current_end - current_start)
    return minutes_by_day


def _streak(days: set[str], anchor: date) -> int:
    """从锚点日往前数连续有记录的天数（锚点当天没有记录时从昨天起算）。"""
    cursor = anchor
    if cursor.isoformat() not in days:
        cursor -= timedelta(days=1)
    streak = 0
    while cursor.isoformat() in days:
        streak += 1
        cursor -= timedelta(days=1)
    return streak


def _empty_day() -> dict[str, int]:
    return {"total": 0, "done": 0, "planned": 0, "records": 0, "recorded": 0}


def _range_stats(plans: list[models.Plan], records: list[models.Record], start: str, end: str) -> schemas.StatsOverview:
    """把一期数据聚合为统计总览；统计总览与回忆报告共用这一份实现，避免重复计算。"""
    total_plans = len(plans)
    done_plans = sum(1 for p in plans if p.status == "done")
    cancelled_plans = sum(1 for p in plans if p.status == "cancelled")
    # 完成率只看「自己新建的计划」与「记一笔」：课表课程只是提醒上课，不参与
    own_plans = [p for p in plans if p.source != TIMETABLE_SOURCE]
    self_plans = sum(1 for p in own_plans if p.status != "cancelled")
    self_done_plans = sum(1 for p in own_plans if p.status == "done")
    records_count = len(records)
    done_records = sum(1 for r in records if r.is_completed)
    # 计划完成会自动生成一条对应记录，这条已经在计划里算过，不能重复计入完成率
    counted_records = [r for r in records if not is_plan_record(r)]
    counted_done_records = sum(1 for r in counted_records if r.is_completed)
    # 改道（取消）的计划既不算完成也不算失败，因此不进分母
    counted_total = self_plans + len(counted_records)
    completion_rate = round((self_done_plans + counted_done_records) / counted_total, 4) if counted_total else 0.0
    planned_by_day = _planned_minutes_by_day(plans)
    planned_minutes = sum(planned_by_day.values())
    recorded_minutes = sum(r.duration_minutes or 0 for r in records)

    by_category: dict[str, int] = {}
    for r in records:
        by_category[r.category] = by_category.get(r.category, 0) + 1

    # 逐日聚合
    day_map: dict[str, dict] = {}
    for p in plans:
        entry = day_map.setdefault(p.date, _empty_day())
        entry["total"] += 1
        if p.status == "done":
            entry["done"] += 1
    for d, minutes in planned_by_day.items():
        entry = day_map.setdefault(d, _empty_day())
        entry["planned"] = minutes
    for r in records:
        entry = day_map.setdefault(r.date, _empty_day())
        entry["records"] += 1
        entry["recorded"] += r.duration_minutes or 0

    days = [
        schemas.StatsDay(
            date=d,
            total_plans=v["total"],
            done_plans=v["done"],
            planned_minutes=v["planned"],
            records_count=v["records"],
            recorded_minutes=v["recorded"],
        )
        for d, v in sorted(day_map.items())
    ]

    return schemas.StatsOverview(
        start=start,
        end=end,
        total_plans=total_plans,
        done_plans=done_plans,
        cancelled_plans=cancelled_plans,
        self_plans=self_plans,
        self_done_plans=self_done_plans,
        records_count=records_count,
        done_records=done_records,
        completion_rate=completion_rate,
        planned_minutes=planned_minutes,
        recorded_minutes=recorded_minutes,
        by_category=by_category,
        days=days,
        consecutive_recording_days=_streak({r.date for r in records}, date.today()),
    )


def stats_overview(db: Session, user_id: int, start: str, end: str) -> schemas.StatsOverview:
    plans = list_plans(db, user_id, start=start, end=end)
    records = list_records(db, user_id, start=start, end=end)
    return _range_stats(plans, records, start, end)


def memory_report(db: Session, user_id: int, start: str, end: str) -> schemas.MemoryReport:
    """聚合一段时间的「回忆」：计划与记录的概览、类别分布、未央清单等。"""
    plans = list_plans(db, user_id, start=start, end=end)
    records = list_records(db, user_id, start=start, end=end)

    # 概览数字复用统计总览的聚合，只有「回忆」特有的字段在这里单独算
    stats = _range_stats(plans, records, start, end)

    unfinished_plans = sum(1 for p in plans if p.status in ("pending", "in_progress"))
    cancelled_plans = stats.cancelled_plans
    top_categories = [name for name, _ in sorted(stats.by_category.items(), key=lambda kv: kv[1], reverse=True)[:3]]
    active_days = len({r.date for r in records})
    busiest = [day for day in stats.days if day.records_count]
    busiest_day = max(busiest, key=lambda day: day.records_count).date if busiest else None
    period_days = (date.fromisoformat(end) - date.fromisoformat(start)).days + 1
    unfinished = [schemas.PlanOut.model_validate(p) for p in plans if p.status in ("pending", "in_progress")]

    return schemas.MemoryReport(
        start=start,
        end=end,
        period_days=period_days,
        records_count=stats.records_count,
        recorded_minutes=stats.recorded_minutes,
        active_days=active_days,
        # 回忆里的连续天数以这段时光的末尾为锚，与「今天」口径不同
        consecutive_recording_days=_streak({r.date for r in records}, date.fromisoformat(end)),
        total_plans=stats.total_plans,
        done_plans=stats.done_plans,
        unfinished_plans=unfinished_plans,
        cancelled_plans=cancelled_plans,
        self_plans=stats.self_plans,
        self_done_plans=stats.self_done_plans,
        done_records=stats.done_records,
        completion_rate=stats.completion_rate,
        by_category=stats.by_category,
        top_categories=top_categories,
        busiest_day=busiest_day,
        unfinished=unfinished,
    )


def list_users(db: Session) -> list[models.User]:
    return list(db.scalars(select(models.User).order_by(models.User.id.asc())).all())


def get_user(db: Session, user_id: int) -> Optional[models.User]:
    return db.scalar(select(models.User).where(models.User.id == user_id))


def update_user(db: Session, user: models.User, fields: dict) -> models.User:
    for key, value in fields.items():
        if value is not None:
            setattr(user, key, value)
    db.commit()
    db.refresh(user)
    return user


def delete_user(db: Session, user: models.User) -> None:
    db.delete(user)
    db.commit()


# ---- Web Push subscriptions ----


def list_subscriptions(db: Session, user_id: int) -> list[models.PushSubscription]:
    stmt = select(models.PushSubscription).where(models.PushSubscription.user_id == user_id).order_by(models.PushSubscription.id)
    return list(db.scalars(stmt).all())


def get_subscription_by_endpoint(db: Session, user_id: int, endpoint: str) -> Optional[models.PushSubscription]:
    return db.scalar(
        select(models.PushSubscription).where(
            models.PushSubscription.user_id == user_id,
            models.PushSubscription.endpoint == endpoint,
        )
    )


def upsert_subscription(
    db: Session,
    user_id: int,
    endpoint: str,
    p256dh: str,
    auth: str,
    user_agent: Optional[str] = None,
) -> models.PushSubscription:
    sub = get_subscription_by_endpoint(db, user_id, endpoint)
    if sub is None:
        sub = models.PushSubscription(user_id=user_id, endpoint=endpoint, p256dh=p256dh, auth=auth, user_agent=user_agent)
        db.add(sub)
    else:
        sub.p256dh = p256dh
        sub.auth = auth
        if user_agent is not None:
            sub.user_agent = user_agent
    db.commit()
    db.refresh(sub)
    return sub


def delete_subscription_by_endpoint(db: Session, user_id: int, endpoint: str) -> None:
    sub = get_subscription_by_endpoint(db, user_id, endpoint)
    if sub:
        db.delete(sub)
        db.commit()


def delete_subscriptions(db: Session, subs: list[models.PushSubscription]) -> None:
    for sub in subs:
        db.delete(sub)
    db.commit()


def get_push_schedule(db: Session, user_id: int) -> Optional[models.PushSchedule]:
    return db.scalar(select(models.PushSchedule).where(models.PushSchedule.user_id == user_id))


def list_enabled_push_schedules(db: Session) -> list[models.PushSchedule]:
    return list(db.scalars(select(models.PushSchedule).where(models.PushSchedule.enabled.is_(True))).all())


def upsert_push_schedule(db: Session, user_id: int, data: schemas.PushScheduleIn) -> models.PushSchedule:
    schedule = get_push_schedule(db, user_id)
    if schedule is None:
        schedule = models.PushSchedule(user_id=user_id, **data.model_dump())
        db.add(schedule)
    else:
        for key, value in data.model_dump().items():
            setattr(schedule, key, value)
        # 变更配置后，允许下一个到期时间点立即触发一次。
        schedule.last_fired_at = None
    db.commit()
    db.refresh(schedule)
    return schedule


# ── 公告（管理员广播） ───────────────────────────────────────────────


def create_announcement(
    db: Session,
    *,
    title: str,
    body: str,
    level: str,
    created_by: int,
) -> models.Announcement:
    announcement = models.Announcement(title=title, body=body, level=level, created_by=created_by)
    db.add(announcement)
    db.commit()
    db.refresh(announcement)
    return announcement


def get_announcement(db: Session, announcement_id: int) -> Optional[models.Announcement]:
    return db.get(models.Announcement, announcement_id)


def list_announcements(db: Session, limit: int = 50) -> list[models.Announcement]:
    return list(
        db.scalars(
            select(models.Announcement).order_by(models.Announcement.created_at.desc()).limit(limit)
        ).all()
    )


def delete_announcement(db: Session, announcement: models.Announcement) -> None:
    db.delete(announcement)
    db.commit()


def latest_unread_announcement(db: Session, user_id: int) -> Optional[models.Announcement]:
    """最新一条还没被这个用户确认过的公告；没有就返回 None。"""

    read_ids = select(models.AnnouncementRead.announcement_id).where(
        models.AnnouncementRead.user_id == user_id
    )
    return db.scalar(
        select(models.Announcement)
        .where(models.Announcement.id.not_in(read_ids))
        .order_by(models.Announcement.created_at.desc(), models.Announcement.id.desc())
        .limit(1)
    )


def mark_announcement_read(db: Session, announcement_id: int, user_id: int) -> None:
    existing = db.scalar(
        select(models.AnnouncementRead).where(
            models.AnnouncementRead.announcement_id == announcement_id,
            models.AnnouncementRead.user_id == user_id,
        )
    )
    if existing:
        return
    db.add(models.AnnouncementRead(announcement_id=announcement_id, user_id=user_id))
    db.commit()


def announcement_read_count(db: Session, announcement_id: int) -> int:
    return int(
        db.scalar(
            select(func.count())
            .select_from(models.AnnouncementRead)
            .where(models.AnnouncementRead.announcement_id == announcement_id)
        )
        or 0
    )


def count_users(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(models.User)) or 0)


# ── 背单词（Vocabulary） ──────────────────────────────────────────────

EBBINGHAUS_INTERVALS_DAYS = [1, 2, 4, 7, 15, 30]


def list_vocabulary_words(
    db: Session,
    user_id: int,
    *,
    category: Optional[str] = None,
    mastered: Optional[bool] = None,
    due_today: bool = False,
    mistakes_only: bool = False,
    q: Optional[str] = None,
) -> list[models.VocabularyWord]:
    stmt = select(models.VocabularyWord).where(models.VocabularyWord.user_id == user_id)
    if category:
        stmt = stmt.where(models.VocabularyWord.category == category)
    if mastered is not None:
        stmt = stmt.where(models.VocabularyWord.mastered == mastered)
    if mistakes_only:
        stmt = stmt.where(models.VocabularyWord.mistake_count > 0)
    if due_today:
        now = now_utc()
        stmt = stmt.where(
            models.VocabularyWord.mastered.is_(False),
            or_(models.VocabularyWord.next_review_at.is_(None), models.VocabularyWord.next_review_at <= now),
        )
    if q:
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                models.VocabularyWord.word.ilike(pattern),
                models.VocabularyWord.translation.ilike(pattern),
                models.VocabularyWord.example_en.ilike(pattern),
                models.VocabularyWord.example_zh.ilike(pattern),
            )
        )
    stmt = stmt.order_by(models.VocabularyWord.created_at.desc(), models.VocabularyWord.id.desc())
    return list(db.scalars(stmt).all())


def get_vocabulary_word(db: Session, user_id: int, word_id: int) -> Optional[models.VocabularyWord]:
    return db.scalar(
        select(models.VocabularyWord).where(
            models.VocabularyWord.user_id == user_id, models.VocabularyWord.id == word_id
        )
    )


def _serialize_vocab_payload(d: dict) -> dict:
    if "word_forms" in d and d["word_forms"] is not None and not isinstance(d["word_forms"], str):
        items = [item.model_dump() if hasattr(item, "model_dump") else item for item in d["word_forms"]]
        d["word_forms"] = json.dumps(items, ensure_ascii=False)
    return d


def create_vocabulary_word(db: Session, user_id: int, data: schemas.VocabularyWordCreate) -> models.VocabularyWord:
    dump = data.model_dump()
    if dump.get("word"):
        dump["word"] = lemmatize_word(dump["word"])
    payload = _serialize_vocab_payload(dump)
    item = models.VocabularyWord(user_id=user_id, **payload)
    db.add(item)
    db.commit()
    db.refresh(item)
    return item


def create_vocabulary_words_batch(
    db: Session, user_id: int, words_data: list[schemas.VocabularyWordCreate]
) -> list[models.VocabularyWord]:
    created = []
    for d in words_data:
        dump = d.model_dump()
        if dump.get("word"):
            dump["word"] = lemmatize_word(dump["word"])
        payload = _serialize_vocab_payload(dump)
        item = models.VocabularyWord(user_id=user_id, **payload)
        db.add(item)
        created.append(item)
    db.commit()
    for item in created:
        db.refresh(item)
    return created


def update_vocabulary_word(
    db: Session, word: models.VocabularyWord, data: schemas.VocabularyWordUpdate
) -> models.VocabularyWord:
    payload = _serialize_vocab_payload(data.model_dump(exclude_unset=True))
    for key, value in payload.items():
        setattr(word, key, value)
    word.updated_at = now_utc()
    db.commit()
    db.refresh(word)
    return word


def delete_vocabulary_word(db: Session, word: models.VocabularyWord) -> None:
    db.delete(word)
    db.commit()


def batch_delete_vocabulary_words(db: Session, user_id: int, word_ids: list[int]) -> int:
    if not word_ids:
        return 0
    stmt = select(models.VocabularyWord).where(
        models.VocabularyWord.user_id == user_id, models.VocabularyWord.id.in_(word_ids)
    )
    items = list(db.scalars(stmt).all())
    count = len(items)
    for item in items:
        db.delete(item)
    db.commit()
    return count


def batch_set_vocabulary_mastered(db: Session, user_id: int, word_ids: list[int], mastered: bool) -> int:
    if not word_ids:
        return 0
    stmt = select(models.VocabularyWord).where(
        models.VocabularyWord.user_id == user_id, models.VocabularyWord.id.in_(word_ids)
    )
    items = list(db.scalars(stmt).all())
    count = len(items)
    now = now_utc()
    for item in items:
        item.mastered = mastered
        if mastered:
            item.mastery_level = max(item.mastery_level, 5)
        else:
            if item.mastery_level >= 5:
                item.mastery_level = 4
        item.updated_at = now
    db.commit()
    return count


def record_vocabulary_review(
    db: Session, user_id: int, word_id: int, result: str
) -> Optional[models.VocabularyWord]:
    word = get_vocabulary_word(db, user_id, word_id)
    if not word:
        return None

    now = now_utc()
    word.review_count += 1
    word.last_reviewed_at = now

    if result in ("correct", "remembered"):
        if word.mastery_level >= 5:
            word.mastered = True
            interval_days = EBBINGHAUS_INTERVALS_DAYS[-1]  # 30 天
        else:
            word.mastery_level += 1
            if word.mastery_level >= 5:
                # 进入阶段 5 (15天深度强化)，待下一次复习正确后再置为永久掌握
                interval_days = EBBINGHAUS_INTERVALS_DAYS[4]  # 15 天
            else:
                interval_idx = min(max(0, word.mastery_level - 1), len(EBBINGHAUS_INTERVALS_DAYS) - 1)
                interval_days = EBBINGHAUS_INTERVALS_DAYS[interval_idx]
        word.next_review_at = now + timedelta(days=interval_days)
    elif result == "fuzzy":
        word.next_review_at = now + timedelta(days=1)
    else:  # wrong / forgotten
        word.mastery_level = max(0, word.mastery_level - 1)
        word.mistake_count += 1
        word.mastered = False
        word.next_review_at = now + timedelta(days=1)

    word.updated_at = now
    db.commit()
    db.refresh(word)
    return word


def get_vocabulary_stats(db: Session, user_id: int) -> schemas.VocabularyStatsOut:
    stmt = select(models.VocabularyWord).where(models.VocabularyWord.user_id == user_id)
    all_words = list(db.scalars(stmt).all())
    now = now_utc()

    total_count = len(all_words)
    mastered_count = sum(1 for w in all_words if w.mastered)
    learning_count = total_count - mastered_count
    due_today_count = sum(
        1 for w in all_words if not w.mastered and (w.next_review_at is None or w.next_review_at <= now)
    )
    mistake_count = sum(1 for w in all_words if w.mistake_count > 0)

    categories = sorted(list({w.category for w in all_words if w.category}))
    if not categories:
        categories = ["默认"]

    return schemas.VocabularyStatsOut(
        total_count=total_count,
        mastered_count=mastered_count,
        learning_count=learning_count,
        due_today_count=due_today_count,
        mistake_count=mistake_count,
        categories=categories,
    )


def get_vocabulary_analytics(db: Session, user_id: int) -> schemas.VocabularyAnalyticsOut:
    """计算背单词量、坚持打卡天数、艾宾浩斯遗忘阶段与抗遗忘记忆曲线分析数据。"""
    stmt = select(models.VocabularyWord).where(models.VocabularyWord.user_id == user_id)
    all_words = list(db.scalars(stmt).all())
    now = now_utc()
    today = (now + timedelta(hours=8)).date()

    total_words = len(all_words)
    mastered_words = sum(1 for w in all_words if w.mastered)
    learning_words = total_words - mastered_words
    due_today_words = sum(
        1 for w in all_words if not w.mastered and (w.next_review_at is None or w.next_review_at <= now)
    )

    # 1. 活跃天数与连续坚持打卡天数计算 (Streak)
    active_days_map: dict[str, int] = {}
    for w in all_words:
        if w.created_at:
            c_date = (w.created_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            active_days_map[c_date] = active_days_map.get(c_date, 0) + 1
        if w.last_reviewed_at:
            r_date = (w.last_reviewed_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            active_days_map[r_date] = active_days_map.get(r_date, 0) + 1

    # 补充通用计划记录足迹
    rec_dates = db.scalars(select(models.Record.date).where(models.Record.user_id == user_id)).all()
    for rd in rec_dates:
        if rd:
            active_days_map[rd] = active_days_map.get(rd, 0) + 1

    today_str = today.strftime("%Y-%m-%d")
    today_learned_count = active_days_map.get(today_str, 0)

    # 连续打卡天数
    streak_days = 0
    check_day = today
    if today_str not in active_days_map:
        check_day = today - timedelta(days=1)
    while check_day.strftime("%Y-%m-%d") in active_days_map:
        streak_days += 1
        check_day -= timedelta(days=1)

    total_active_days = max(len(active_days_map), 1 if total_words > 0 else 0)
    if streak_days == 0 and total_words > 0:
        streak_days = 1

    # 2. 艾宾浩斯 7 阶段分布与记忆留存率 (6 个复习节点 + 1 个永久记忆)
    stage_defs = [
        (0, "阶段 0 · 初记新学", "刚收录，遗忘风险最高（建议20分钟~当天首轮复习）", 35.0),
        (1, "阶段 1 · 24h首轮稳固", "第1天节点，阻断66%艾宾浩斯急剧遗忘", 58.0),
        (2, "阶段 2 · 48h深化巩固", "第2天节点，神经突触强化，由浅层入中层", 72.0),
        (3, "阶段 3 · 4天周期稳固", "第4天节点，抗干扰度大幅提升", 82.0),
        (4, "阶段 4 · 7天中期长效", "第7天节点，进入一周中期稳固记忆区", 89.0),
        (5, "阶段 5 · 15天深度强化", "第15天节点，接近深度半永久记忆", 95.0),
        (6, "阶段 6 · 30天+ 永久牢固", "长期长效牢固记忆，已熟练掌握", 99.0),
    ]

    stage_buckets: dict[int, list[str]] = {i: [] for i in range(7)}
    for w in all_words:
        if w.mastered:
            lvl = 6
        else:
            lvl = min(max(w.mastery_level, 0), 5)
        stage_buckets[lvl].append(w.word)

    ebbinghaus_stages: list[schemas.EbbinghausStageItem] = []
    weighted_retention_sum = 0.0
    for s_idx, s_name, s_desc, s_ret in stage_defs:
        s_words = stage_buckets[s_idx]
        s_count = len(s_words)
        s_pct = round((s_count / total_words * 100), 1) if total_words > 0 else 0.0
        weighted_retention_sum += s_ret * s_count
        ebbinghaus_stages.append(
            schemas.EbbinghausStageItem(
                stage=s_idx,
                name=s_name,
                interval_desc=s_desc,
                count=s_count,
                percentage=s_pct,
                retention_estimate=s_ret,
                sample_words=s_words[:6],
            )
        )

    retention_rate_avg = round(weighted_retention_sum / total_words, 1) if total_words > 0 else 100.0

    # 记忆健康度评分 (0-100)
    overdue_penalty = min(25, due_today_words * 2)
    streak_bonus = min(10, streak_days * 2)
    memory_health_score = int(max(10, min(100, retention_rate_avg - overdue_penalty + streak_bonus)))

    # 3. 过去 14 天背词与复习趋势图
    daily_trends: list[schemas.DailyTrendItem] = []
    new_by_date: dict[str, int] = {}
    rev_by_date: dict[str, int] = {}
    for w in all_words:
        if w.created_at:
            c_d = (w.created_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            new_by_date[c_d] = new_by_date.get(c_d, 0) + 1
        if w.last_reviewed_at:
            r_d = (w.last_reviewed_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            rev_by_date[r_d] = rev_by_date.get(r_d, 0) + 1

    running_cum = 0
    start_14 = today - timedelta(days=13)
    start_14_str = start_14.strftime("%Y-%m-%d")
    for w in all_words:
        if w.created_at:
            c_d = (w.created_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            if c_d < start_14_str:
                running_cum += 1

    weekday_names = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
    for i in range(14):
        curr_d = start_14 + timedelta(days=i)
        curr_d_str = curr_d.strftime("%Y-%m-%d")
        n_count = new_by_date.get(curr_d_str, 0)
        r_count = rev_by_date.get(curr_d_str, 0)
        running_cum += n_count
        label = f"{curr_d.month}/{curr_d.day}"
        daily_trends.append(
            schemas.DailyTrendItem(
                date=curr_d_str,
                day_label=label,
                new_words=n_count,
                reviewed_words=r_count,
                cumulative_words=running_cum,
            )
        )

    # 4. 未来 7 天艾宾浩斯复习预测 (Upcoming Reviews)
    upcoming_reviews: list[schemas.UpcomingReviewItem] = []
    due_forecast_map: dict[str, int] = {}
    for w in all_words:
        if w.mastered:
            continue
        if w.next_review_at is None or w.next_review_at <= now:
            due_forecast_map[today_str] = due_forecast_map.get(today_str, 0) + 1
        else:
            nr_date = (w.next_review_at + timedelta(hours=8)).strftime("%Y-%m-%d")
            due_forecast_map[nr_date] = due_forecast_map.get(nr_date, 0) + 1

    day_name_labels = ["今天", "明天", "后天"]
    for i in range(7):
        target_d = today + timedelta(days=i)
        target_d_str = target_d.strftime("%Y-%m-%d")
        if i < len(day_name_labels):
            name_lbl = day_name_labels[i]
        else:
            name_lbl = weekday_names[target_d.weekday()]
        upcoming_reviews.append(
            schemas.UpcomingReviewItem(
                date=target_d_str,
                day_name=f"{name_lbl} ({target_d.month}/{target_d.day})",
                count=due_today_words if i == 0 else due_forecast_map.get(target_d_str, 0),
                is_today=(i == 0),
            )
        )

    # 5. 过去 60 天打卡热力图数据 (Activity Heatmap)
    activity_heatmap: list[schemas.ActivityHeatmapDay] = []
    start_60 = today - timedelta(days=59)
    for i in range(60):
        h_d = start_60 + timedelta(days=i)
        h_d_str = h_d.strftime("%Y-%m-%d")
        act_count = active_days_map.get(h_d_str, 0)
        if act_count == 0:
            lvl = 0
        elif act_count <= 2:
            lvl = 1
        elif act_count <= 5:
            lvl = 2
        elif act_count <= 10:
            lvl = 3
        else:
            lvl = 4
        activity_heatmap.append(
            schemas.ActivityHeatmapDay(
                date=h_d_str,
                count=act_count,
                level=lvl,
            )
        )

    return schemas.VocabularyAnalyticsOut(
        streak_days=streak_days,
        total_active_days=total_active_days,
        total_words=total_words,
        mastered_words=mastered_words,
        learning_words=learning_words,
        due_today_words=due_today_words,
        today_learned_count=today_learned_count,
        memory_health_score=memory_health_score,
        retention_rate_avg=retention_rate_avg,
        daily_trends=daily_trends,
        ebbinghaus_stages=ebbinghaus_stages,
        upcoming_reviews=upcoming_reviews,
        activity_heatmap=activity_heatmap,
    )


def distribute_vocabulary_words(
    db: Session,
    admin_user_id: int,
    target_user_ids: list[int],
    word_ids: Optional[list[int]] = None,
    date_filter: Optional[str] = None,
    date_filters: Optional[list[str]] = None,
    category_filter: Optional[str] = None,
    target_category: Optional[str] = None,
    overwrite_existing: bool = False,
) -> schemas.VocabularyDistributeOut:
    """管理员将单词词库（按指定词、按录入日期或按分类词库）批量分发给其他指定用户。"""
    query = db.query(models.VocabularyWord).filter(models.VocabularyWord.user_id == admin_user_id)
    if word_ids:
        query = query.filter(models.VocabularyWord.id.in_(word_ids))
    else:
        if date_filter and date_filter.strip():
            d_str = date_filter.strip()
            try:
                d_obj = datetime.strptime(d_str, "%Y-%m-%d")
                start_utc = d_obj - timedelta(hours=8)
                end_utc = start_utc + timedelta(days=1) - timedelta(microseconds=1)
                query = query.filter(
                    or_(
                        models.VocabularyWord.created_at.between(start_utc, end_utc),
                        func.date(models.VocabularyWord.created_at) == d_str,
                    )
                )
            except Exception:
                query = query.filter(func.date(models.VocabularyWord.created_at) == d_str)
        elif date_filters:
            cleaned_dates = [d.strip() for d in date_filters if d and d.strip()]
            if cleaned_dates:
                query = query.filter(func.date(models.VocabularyWord.created_at).in_(cleaned_dates))
        if category_filter and category_filter != "all":
            query = query.filter(models.VocabularyWord.category == category_filter)

    source_words = query.order_by(models.VocabularyWord.id.asc()).all()
    if not source_words:
        raise ValueError("未找到任何要分发的生词，请检查选择的单词、日期或分类")

    targets_out: list[schemas.VocabularyDistributeTargetOut] = []
    total_created = 0
    total_updated = 0
    total_skipped = 0
    now = now_utc()

    for uid in target_user_ids:
        user = get_user(db, uid)
        if not user or not user.is_active:
            continue

        # 查询目标用户现有所有单词（不区分大小写与空白字符匹配）
        existing_words = (
            db.query(models.VocabularyWord)
            .filter(models.VocabularyWord.user_id == user.id)
            .all()
        )
        existing_map: dict[str, models.VocabularyWord] = {
            w.word.strip().lower(): w for w in existing_words
        }

        user_created = 0
        user_updated = 0
        user_skipped = 0

        for sw in source_words:
            norm_word = sw.word.strip().lower()
            dest_cat = target_category.strip() if target_category and target_category.strip() else sw.category

            if norm_word in existing_map:
                if overwrite_existing:
                    ew = existing_map[norm_word]
                    ew.phonetic = sw.phonetic or ew.phonetic
                    ew.translation = sw.translation or ew.translation
                    ew.definition_en = sw.definition_en or ew.definition_en
                    ew.example_en = sw.example_en or ew.example_en
                    ew.example_zh = sw.example_zh or ew.example_zh
                    ew.word_forms = sw.word_forms if sw.word_forms is not None else ew.word_forms
                    ew.mnemonic = sw.mnemonic or ew.mnemonic
                    ew.category = dest_cat
                    ew.updated_at = now
                    user_updated += 1
                else:
                    user_skipped += 1
            else:
                new_word = models.VocabularyWord(
                    user_id=user.id,
                    word=sw.word.strip(),
                    phonetic=sw.phonetic,
                    translation=sw.translation,
                    definition_en=sw.definition_en,
                    example_en=sw.example_en,
                    example_zh=sw.example_zh,
                    word_forms=sw.word_forms,
                    category=dest_cat,
                    mnemonic=sw.mnemonic,
                    mastered=False,
                    mastery_level=0,
                    review_count=0,
                    mistake_count=0,
                    next_review_at=now,
                    created_at=now,
                    updated_at=now,
                )
                db.add(new_word)
                existing_map[norm_word] = new_word
                user_created += 1

        total_created += user_created
        total_updated += user_updated
        total_skipped += user_skipped

        targets_out.append(
            schemas.VocabularyDistributeTargetOut(
                user_id=user.id,
                name=user.name,
                email=user.email,
                created_count=user_created,
                updated_count=user_updated,
                skipped_count=user_skipped,
            )
        )

    db.commit()

    if not targets_out:
        raise ValueError("未找到有效的分发目标用户（可能目标用户不存在或已被停用）")

    target_names = "、".join([t.name for t in targets_out])
    msg = (
        f"成功将 {len(source_words)} 个单词分发给 {len(targets_out)} 位用户（{target_names}）："
        f"新增 {total_created} 词，更新 {total_updated} 词，跳过已有 {total_skipped} 词"
    )

    return schemas.VocabularyDistributeOut(
        ok=True,
        source_words_count=len(source_words),
        targets_count=len(targets_out),
        total_created=total_created,
        total_updated=total_updated,
        total_skipped=total_skipped,
        targets=targets_out,
        message=msg,
    )
