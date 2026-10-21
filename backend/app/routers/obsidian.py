"""Obsidian 笔记同步：插件用 API 密钥推送 Markdown，网页端按富文本展示。

两类认证：
- 插件接口（/api/obsidian/sync/*）用 X-Obsidian-Key（API 密钥，仅存哈希）
- 网页接口（/api/obsidian/notes*、settings）用网站登录会话（Bearer token）
"""

from __future__ import annotations

import hashlib
import posixpath
from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import repository, schemas
from ..database import get_db
from ..deps import get_current_user, require_admin
from ..models import ObsidianNote, ObsidianSettings, now_utc
from ..services.net import client_ip
from ..services.obsidian_sync import render_markdown
from ..services.ratelimit import rate_limiter
from ..services.security import hash_token, new_token

router = APIRouter(prefix="/api/obsidian", tags=["obsidian"])

MAX_DISTRIBUTE_TARGETS = 200


def sanitize_note_path(path: str) -> str:
    """标准化并严格校验笔记路径，防止路径遍历与恶意字符。"""
    if not path or "\x00" in path or "\0" in path:
        raise HTTPException(status_code=400, detail="路径无效或包含非法字符")
    raw = path.strip()
    if raw.startswith("/") or raw.startswith("\\") or ":" in raw:
        raise HTTPException(status_code=400, detail="不允许使用绝对路径或系统保留路径")
    p = raw.replace("\\", "/")
    norm = posixpath.normpath(p)
    if norm in (".", "..") or norm.startswith("../") or norm.startswith("/"):
        raise HTTPException(status_code=400, detail=f"路径无效: {path}")
    if not norm.lower().endswith(".md"):
        norm += ".md"
    if len(norm) > 500:
        raise HTTPException(status_code=400, detail="路径长度不能超过 500 字符")
    return norm


def _normalize_root(root: str) -> str:
    if not root:
        return ""
    if "\x00" in root or "\0" in root:
        raise HTTPException(status_code=400, detail="同步根目录包含非法字符")
    r = root.replace("\\", "/").strip().strip("/")
    norm = posixpath.normpath(r) if r else ""
    if norm in (".", "..") or norm.startswith("../") or norm.startswith("/"):
        raise HTTPException(status_code=400, detail="同步根目录无效")
    return norm


def _get_or_create_settings(db: Session, user_id: int) -> ObsidianSettings:
    row = db.scalar(select(ObsidianSettings).where(ObsidianSettings.user_id == user_id))
    if row is None:
        row = ObsidianSettings(user_id=user_id)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _user_by_api_key(db: Session, api_key: str, request: Optional[Request] = None):
    if request:
        ip = client_ip(request)
        if not rate_limiter.allow(f"obsidian:key_attempt:{ip}", limit=120, window_seconds=60):
            raise HTTPException(status_code=429, detail="请求过于频繁，请稍后再试")
    key_hash = hash_token(api_key)
    row = db.scalar(select(ObsidianSettings).where(ObsidianSettings.api_key_hash == key_hash))
    if not row:
        if request:
            ip = client_ip(request)
            if not rate_limiter.allow(f"obsidian:key_fail:{ip}", limit=20, window_seconds=300):
                raise HTTPException(status_code=429, detail="API 密钥尝试错误过多，已临时限制访问")
        raise HTTPException(status_code=401, detail="API 密钥无效")
    return row


def _validate_path(path: str, root: str) -> str:
    p = sanitize_note_path(path)
    if root and not (p == root or p.startswith(root + "/")):
        raise HTTPException(status_code=403, detail=f"路径不在同步根目录内: {path}")
    return p


def _title_of(path: str) -> str:
    name = path.rsplit("/", 1)[-1]
    return name[:-3] if name.lower().endswith(".md") else name


def _upsert_note(db: Session, user_id: int, path: str, content: str) -> str:
    """返回 updated / skipped。"""
    digest = hashlib.sha256(content.encode("utf-8")).hexdigest()
    note = db.scalar(
        select(ObsidianNote).where(ObsidianNote.user_id == user_id, ObsidianNote.path == path)
    )
    if note and note.content_hash == digest and not note.deleted:
        return "skipped"
    html = render_markdown(content)
    if note is None:
        note = ObsidianNote(user_id=user_id, path=path)
        db.add(note)
    note.title = _title_of(path)
    note.content_md = content
    note.content_html = html
    note.content_hash = digest
    note.deleted = False
    note.updated_at = now_utc()
    db.commit()
    return "updated"


# ---------------- 插件接口（API 密钥） ----------------

@router.post("/sync/note", response_model=schemas.ObsidianSyncResult)
def sync_note(
    data: schemas.ObsidianNoteUpsertIn,
    request: Request,
    db: Session = Depends(get_db),
    x_obsidian_key: Optional[str] = Header(default=None),
):
    if not x_obsidian_key:
        raise HTTPException(status_code=401, detail="缺少 API 密钥")
    settings = _user_by_api_key(db, x_obsidian_key, request=request)
    path = _validate_path(data.path, settings.sync_root)
    status = _upsert_note(db, settings.user_id, path, data.content)
    return schemas.ObsidianSyncResult(ok=True, updated=1 if status == "updated" else 0, skipped=1 if status == "skipped" else 0)


@router.post("/sync/batch", response_model=schemas.ObsidianSyncResult)
def sync_batch(
    data: schemas.ObsidianNoteBatchIn,
    request: Request,
    db: Session = Depends(get_db),
    x_obsidian_key: Optional[str] = Header(default=None),
):
    if not x_obsidian_key:
        raise HTTPException(status_code=401, detail="缺少 API 密钥")
    settings = _user_by_api_key(db, x_obsidian_key, request=request)
    updated = skipped = 0
    errors: list[str] = []
    for item in data.notes:
        try:
            path = _validate_path(item.path, settings.sync_root)
            if _upsert_note(db, settings.user_id, path, item.content) == "updated":
                updated += 1
            else:
                skipped += 1
        except HTTPException as exc:
            errors.append(f"{item.path}: {exc.detail}")
    return schemas.ObsidianSyncResult(ok=not errors, updated=updated, skipped=skipped, errors=errors)


@router.post("/sync/delete", response_model=schemas.ObsidianSyncResult)
def sync_delete(
    data: schemas.ObsidianNoteDeleteIn,
    request: Request,
    db: Session = Depends(get_db),
    x_obsidian_key: Optional[str] = Header(default=None),
):
    if not x_obsidian_key:
        raise HTTPException(status_code=401, detail="缺少 API 密钥")
    settings = _user_by_api_key(db, x_obsidian_key, request=request)
    path = sanitize_note_path(data.path)
    db.query(ObsidianNote).filter(
        ObsidianNote.user_id == settings.user_id, ObsidianNote.path == path
    ).update({"deleted": True, "updated_at": now_utc()})
    db.commit()
    return schemas.ObsidianSyncResult(ok=True)


@router.post("/sync/rename", response_model=schemas.ObsidianSyncResult)
def sync_rename(
    data: schemas.ObsidianNoteRenameIn,
    request: Request,
    db: Session = Depends(get_db),
    x_obsidian_key: Optional[str] = Header(default=None),
):
    if not x_obsidian_key:
        raise HTTPException(status_code=401, detail="缺少 API 密钥")
    settings = _user_by_api_key(db, x_obsidian_key, request=request)
    old_path = sanitize_note_path(data.old_path)
    new_path = _validate_path(data.new_path, settings.sync_root)
    note = db.scalar(
        select(ObsidianNote).where(
            ObsidianNote.user_id == settings.user_id, ObsidianNote.path == old_path
        )
    )
    if note:
        note.path = new_path
        note.title = _title_of(new_path)
        if data.content is not None:
            note.content_md = data.content
            note.content_html = render_markdown(data.content)
            note.content_hash = hashlib.sha256(data.content.encode("utf-8")).hexdigest()
        note.deleted = False
        note.updated_at = now_utc()
        db.commit()
    elif data.content is not None:
        _upsert_note(db, settings.user_id, new_path, data.content)
    return schemas.ObsidianSyncResult(ok=True)


@router.get("/sync/check", response_model=schemas.ObsidianSyncResult)
def sync_check(
    request: Request,
    db: Session = Depends(get_db),
    x_obsidian_key: Optional[str] = Header(default=None),
):
    """插件自检：密钥是否有效。"""
    if not x_obsidian_key:
        raise HTTPException(status_code=401, detail="缺少 API 密钥")
    _user_by_api_key(db, x_obsidian_key, request=request)
    return schemas.ObsidianSyncResult(ok=True)


# ---------------- 网页接口（登录会话） ----------------

@router.get("/settings", response_model=schemas.ObsidianSettingsOut)
def get_settings(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    row = _get_or_create_settings(db, current_user.id)
    count = db.scalar(
        select(func.count(ObsidianNote.id)).where(
            ObsidianNote.user_id == current_user.id, ObsidianNote.deleted.is_(False)
        )
    ) or 0
    return schemas.ObsidianSettingsOut(
        has_api_key=bool(row.api_key_hash),
        api_key_created_at=row.api_key_created_at,
        sync_root=row.sync_root,
        note_count=count,
    )


@router.post("/settings/api-key", response_model=schemas.ObsidianApiKeyOut)
def regenerate_api_key(
    request: Request,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    if not rate_limiter.allow(f"obsidian:keygen:{current_user.id}", limit=10, window_seconds=600):
        raise HTTPException(status_code=429, detail="生成密钥过于频繁，请稍后再试")
    row = _get_or_create_settings(db, current_user.id)
    key = f"obsk_{new_token()}"
    row.api_key_hash = hash_token(key)
    row.api_key_created_at = now_utc()
    db.commit()
    return schemas.ObsidianApiKeyOut(api_key=key, created_at=row.api_key_created_at)


@router.put("/settings/root", response_model=schemas.ObsidianSettingsOut)
def set_sync_root(
    data: schemas.ObsidianSyncRootIn,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    row = _get_or_create_settings(db, current_user.id)
    row.sync_root = _normalize_root(data.sync_root)
    db.commit()
    return get_settings(db=db, current_user=current_user)


@router.get("/notes", response_model=list[schemas.ObsidianNoteListItem])
def list_notes(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    rows = db.scalars(
        select(ObsidianNote)
        .where(ObsidianNote.user_id == current_user.id, ObsidianNote.deleted.is_(False))
        .order_by(ObsidianNote.path)
    ).all()
    return rows


@router.get("/notes/content", response_model=schemas.ObsidianNoteOut)
def get_note(
    path: str,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    p = sanitize_note_path(path)
    note = db.scalar(
        select(ObsidianNote).where(
            ObsidianNote.user_id == current_user.id,
            ObsidianNote.path == p,
            ObsidianNote.deleted.is_(False),
        )
    )
    if not note:
        raise HTTPException(status_code=404, detail="笔记不存在或尚未同步")
    return note


@router.post("/notes/distribute", response_model=schemas.ObsidianDistributeOut)
def distribute_note(
    data: schemas.ObsidianDistributeIn,
    request: Request,
    db: Session = Depends(get_db),
    admin=Depends(require_admin),
):
    """管理员将自己的某篇笔记分发给指定用户（单个或多个用户）。"""
    if not rate_limiter.allow(f"obsidian:distribute:{admin.id}", limit=30, window_seconds=60):
        raise HTTPException(status_code=429, detail="分发操作过于频繁，请稍后再试")

    p = sanitize_note_path(data.path)
    admin_note = db.scalar(
        select(ObsidianNote).where(
            ObsidianNote.user_id == admin.id,
            ObsidianNote.path == p,
            ObsidianNote.deleted.is_(False),
        )
    )
    if not admin_note:
        raise HTTPException(status_code=404, detail="笔记不存在或尚未同步")

    target_ids: list[int] = []
    if data.user_id is not None:
        target_ids.append(data.user_id)
    for uid in data.user_ids:
        if uid not in target_ids:
            target_ids.append(uid)

    if not target_ids:
        raise HTTPException(status_code=400, detail="请至少指定一个分发目标用户")

    if len(target_ids) > MAX_DISTRIBUTE_TARGETS:
        raise HTTPException(status_code=400, detail=f"单次最多分发给 {MAX_DISTRIBUTE_TARGETS} 个用户，请分批进行")

    dest_path = sanitize_note_path(data.target_path) if data.target_path else admin_note.path

    if data.target_path and _title_of(dest_path) != _title_of(admin_note.path):
        note_title = _title_of(dest_path)
    else:
        note_title = admin_note.title or _title_of(dest_path)

    # 重新经过 bleach 消毒保障富文本 HTML 安全
    safe_html = render_markdown(admin_note.content_md)

    targets_out: list[schemas.ObsidianDistributeTargetOut] = []

    for uid in target_ids:
        user = repository.get_user(db, uid)
        if not user or not user.is_active:
            continue

        existing = db.scalar(
            select(ObsidianNote).where(
                ObsidianNote.user_id == user.id,
                ObsidianNote.path == dest_path,
            )
        )
        if existing is None:
            existing = ObsidianNote(user_id=user.id, path=dest_path)
            db.add(existing)
            status = "created"
        else:
            status = "updated"

        existing.title = note_title
        existing.content_md = admin_note.content_md
        existing.content_html = safe_html
        existing.content_hash = admin_note.content_hash
        existing.deleted = False
        existing.updated_at = now_utc()

        targets_out.append(
            schemas.ObsidianDistributeTargetOut(
                user_id=user.id,
                name=user.name,
                email=user.email,
                status=status,
            )
        )

    db.commit()

    if not targets_out:
        raise HTTPException(status_code=400, detail="未找到有效的分发目标用户（用户可能不存在或已停用）")

    user_names = "、".join([t.name for t in targets_out])
    return schemas.ObsidianDistributeOut(
        ok=True,
        count=len(targets_out),
        path=admin_note.path,
        dest_path=dest_path,
        targets=targets_out,
        message=f"已成功将笔记分发给 {user_names}",
    )
