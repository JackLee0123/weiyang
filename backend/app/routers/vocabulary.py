from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import BaseModel
from sqlalchemy.orm import Session

from .. import repository, schemas
from ..database import get_db
from ..deps import get_current_user, require_admin
from ..models import User
from ..services.ratelimit import rate_limiter
from ..services.word_docx import (
    parse_docx_bytes,
    parse_html_or_text,
    process_word_import_items,
    query_online_dictionary,
)

router = APIRouter(prefix="/api/vocabulary", tags=["vocabulary"])


class ToggleMasteredIn(BaseModel):
    mastered: bool


@router.get("", response_model=list[schemas.VocabularyWordOut])
def list_words(
    category: Optional[str] = None,
    mastered: Optional[bool] = None,
    due_today: bool = False,
    mistakes_only: bool = False,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """获取用户的单词列表，支持分类、掌握状态、今日待复习、错词与关键词筛选。"""
    return repository.list_vocabulary_words(
        db,
        current_user.id,
        category=category,
        mastered=mastered,
        due_today=due_today,
        mistakes_only=mistakes_only,
        q=q,
    )


@router.get("/stats", response_model=schemas.VocabularyStatsOut)
def get_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """获取词汇本统计数据（总词汇、已掌握、学习中、今日待复习、错词数、分类）。"""
    return repository.get_vocabulary_stats(db, current_user.id)


@router.get("/analytics", response_model=schemas.VocabularyAnalyticsOut)
def get_analytics(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """获取背单词坚持天数、学习量趋势、艾宾浩斯智能记忆曲线与未来复习预测可视化数据。"""
    return repository.get_vocabulary_analytics(db, current_user.id)


@router.get("/dict-lookup")
def dict_lookup(
    word: str = Query(..., min_length=1),
    current_user: User = Depends(get_current_user),
):
    """在线字典实时查询单词音标、带词性的高频释义、英英释义与双语例句。"""
    return query_online_dictionary(word)


@router.post("/batch-auto-enrich")
def batch_auto_enrich(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """为当前用户词库中缺少英英释义、双语例句或常见词性转化的所有生词，一键自动联网补全。"""
    words = repository.list_vocabulary_words(db, current_user.id)
    updated_count = 0
    for w in words:
        if w.definition_en and w.example_zh and w.word_forms:
            continue
        dict_info = query_online_dictionary(w.word)
        update_data = schemas.VocabularyWordUpdate(
            phonetic=w.phonetic or dict_info.get("phonetic"),
            definition_en=dict_info.get("definition_en") or w.definition_en,
            example_en=dict_info.get("example_en") or w.example_en,
            example_zh=dict_info.get("example_zh") or w.example_zh,
            word_forms=dict_info.get("word_forms") or w.word_forms,
        )
        if w.mnemonic and w.mnemonic.startswith("Word 笔记:"):
            update_data.mnemonic = None
        repository.update_vocabulary_word(db, w, update_data)
        updated_count += 1
    return {"updated": updated_count}


@router.post("/distribute", response_model=schemas.VocabularyDistributeOut)
def distribute_words(
    data: schemas.VocabularyDistributeIn,
    db: Session = Depends(get_db),
    admin: User = Depends(require_admin),
):
    """管理员将单词词库（选定生词或整个分类词库）分发给其他指定用户。"""
    if not rate_limiter.allow(f"vocabulary:distribute:{admin.id}", limit=30, window_seconds=60):
        raise HTTPException(status_code=429, detail="分发操作过于频繁，请稍后再试")

    target_ids = list(dict.fromkeys(data.user_ids))
    if not target_ids:
        raise HTTPException(status_code=400, detail="请至少指定一个分发目标用户")

    if len(target_ids) > 200:
        raise HTTPException(status_code=400, detail="单次最多分发给 200 个用户，请分批进行")

    try:
        return repository.distribute_vocabulary_words(
            db,
            admin_user_id=admin.id,
            target_user_ids=target_ids,
            word_ids=data.word_ids,
            date_filter=data.date_filter,
            date_filters=data.date_filters,
            category_filter=data.category_filter,
            target_category=data.target_category,
            overwrite_existing=data.overwrite_existing,
        )
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))



@router.post("/{word_id}/auto-enrich", response_model=schemas.VocabularyWordOut)
def auto_enrich_word(
    word_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """为指定单词自动联网查询并补全英英释义、例句与常见词性转化。"""
    word = repository.get_vocabulary_word(db, current_user.id, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    dict_info = query_online_dictionary(word.word)
    update_data = schemas.VocabularyWordUpdate(
        phonetic=word.phonetic or dict_info.get("phonetic"),
        definition_en=dict_info.get("definition_en") or word.definition_en,
        example_en=dict_info.get("example_en") or word.example_en,
        example_zh=dict_info.get("example_zh") or word.example_zh,
        word_forms=dict_info.get("word_forms") or word.word_forms,
    )
    if word.mnemonic and word.mnemonic.startswith("Word 笔记:"):
        update_data.mnemonic = None
    return repository.update_vocabulary_word(db, word, update_data)


@router.get("/{word_id}", response_model=schemas.VocabularyWordOut)
def get_word(
    word_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    word = repository.get_vocabulary_word(db, current_user.id, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    return word


@router.post("", response_model=schemas.VocabularyWordOut, status_code=201)
def create_word(
    data: schemas.VocabularyWordCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """添加单个生词。"""
    return repository.create_vocabulary_word(db, current_user.id, data)


@router.post("/batch", response_model=list[schemas.VocabularyWordOut], status_code=201)
def create_words_batch(
    data: schemas.VocabularyWordBatchCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """批量添加/导入生词。"""
    return repository.create_vocabulary_words_batch(db, current_user.id, data.words)


@router.patch("/{word_id}", response_model=schemas.VocabularyWordOut)
def update_word(
    word_id: int,
    data: schemas.VocabularyWordUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """更新单词详情。"""
    word = repository.get_vocabulary_word(db, current_user.id, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    return repository.update_vocabulary_word(db, word, data)


@router.patch("/{word_id}/mastered", response_model=schemas.VocabularyWordOut)
def toggle_word_mastered(
    word_id: int,
    data: ToggleMasteredIn,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """快速切换单条单词的已掌握状态。"""
    word = repository.get_vocabulary_word(db, current_user.id, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    update_data = schemas.VocabularyWordUpdate(
        mastered=data.mastered,
        mastery_level=5 if data.mastered else min(word.mastery_level, 4),
    )
    return repository.update_vocabulary_word(db, word, update_data)


@router.delete("/{word_id}", status_code=204)
def delete_word(
    word_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """删除单词。"""
    word = repository.get_vocabulary_word(db, current_user.id, word_id)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    repository.delete_vocabulary_word(db, word)
    return None


@router.post("/batch-delete")
def batch_delete_words(
    data: schemas.VocabularyBatchDelete,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """批量删除勾选的单词。"""
    count = repository.batch_delete_vocabulary_words(db, current_user.id, data.word_ids)
    return {"deleted": count}


@router.post("/batch-mastered")
def batch_set_mastered(
    data: schemas.VocabularyBatchMastered,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """批量更新勾选单词的掌握状态。"""
    count = repository.batch_set_vocabulary_mastered(db, current_user.id, data.word_ids, data.mastered)
    return {"updated": count, "mastered": data.mastered}


@router.post("/review", response_model=schemas.VocabularyWordOut)
def submit_review(
    data: schemas.VocabularyReviewSubmit,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """提交背单词/自测检测结果，自动依据艾宾浩斯记忆遗忘曲线调度下一次复习时间。"""
    word = repository.record_vocabulary_review(db, current_user.id, data.word_id, data.result)
    if not word:
        raise HTTPException(status_code=404, detail="单词不存在")
    return word


@router.post("/parse-word-doc")
async def parse_word_doc(
    file: Optional[UploadFile] = File(default=None),
    text: Optional[str] = Form(default=None),
    category: str = Form(default="阅读积累"),
    current_user: User = Depends(get_current_user),
):
    """解析 Word (.docx) 阅读文档中黄色高亮突出的生词或粘贴的富文本，并自动查询带词性的释义。"""
    raw_items = []
    if file and file.filename:
        content = await file.read()
        raw_items = parse_docx_bytes(content)
    elif text:
        raw_items = parse_html_or_text(text)

    if not raw_items:
        raise HTTPException(status_code=400, detail="未在文档或文本中识别到黄色高亮标注的生词")

    words = process_word_import_items(raw_items, default_category=category.strip() or "阅读积累")
    return {"count": len(words), "words": words}

