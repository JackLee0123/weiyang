"""Obsidian 同步：密钥生成/校验、笔记 upsert、富文本渲染、根目录约束。"""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.database import Base, engine

client = TestClient(app)


@pytest.fixture(autouse=True)
def fresh_db():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)
    yield


def _register_user() -> str:
    """走内部仓储直接建用户，返回登录 token。"""
    from app.database import SessionLocal
    from app import repository
    from app.services.security import hash_password

    db = SessionLocal()
    try:
        repository.create_user(db, "测试", "obs@example.com", hash_password("passw0rd!"))
    finally:
        db.close()
    # 登录接口需要验证码拼图，直接调内部逻辑签发 token 更稳定
    from datetime import timedelta
    from app.models import now_utc
    from app.services.security import new_token, hash_token

    db = SessionLocal()
    try:
        user = repository.get_user_by_email(db, "obs@example.com")
        token = new_token()
        repository.create_auth_token(
            db, user_id=user.id, token_hash=hash_token(token),
            expires_at=now_utc() + timedelta(hours=1),
        )
        return token
    finally:
        db.close()


def _auth(token: str) -> dict:
    return {"Authorization": f"Bearer {token}"}


def test_api_key_flow_and_sync():
    token = _register_user()

    # 生成密钥
    res = client.post("/api/obsidian/settings/api-key", headers=_auth(token))
    assert res.status_code == 200
    api_key = res.json()["api_key"]
    assert api_key.startswith("obsk_")

    # 设置同步根目录
    res = client.put("/api/obsidian/settings/root", headers=_auth(token), json={"sync_root": "日记"})
    assert res.status_code == 200

    # 目录外路径被拒绝
    res = client.post(
        "/api/obsidian/sync/note",
        headers={"X-Obsidian-Key": api_key},
        json={"path": "其他/a.md", "content": "# x"},
    )
    assert res.status_code == 403

    # 目录内路径同步成功，并渲染富文本
    res = client.post(
        "/api/obsidian/sync/note",
        headers={"X-Obsidian-Key": api_key},
        json={"path": "日记/2026-10-08.md", "content": "# 标题\n\n**加粗** <script>alert(1)</script>"},
    )
    assert res.status_code == 200
    assert res.json()["updated"] == 1

    # 重复内容跳过
    res = client.post(
        "/api/obsidian/sync/note",
        headers={"X-Obsidian-Key": api_key},
        json={"path": "日记/2026-10-08.md", "content": "# 标题\n\n**加粗** <script>alert(1)</script>"},
    )
    assert res.json()["skipped"] == 1

    # 网页端列表 + 富文本内容
    res = client.get("/api/obsidian/notes", headers=_auth(token))
    assert res.status_code == 200
    assert [n["path"] for n in res.json()] == ["日记/2026-10-08.md"]

    res = client.get("/api/obsidian/notes/content?path=日记/2026-10-08.md", headers=_auth(token))
    assert res.status_code == 200
    html = res.json()["content_html"]
    assert "<h1>" in html and "<strong>加粗</strong>" in html
    assert "<script>" not in html  # XSS 被消毒

    # 删除同步 → 列表消失
    res = client.post(
        "/api/obsidian/sync/delete",
        headers={"X-Obsidian-Key": api_key},
        json={"path": "日记/2026-10-08.md"},
    )
    assert res.status_code == 200
    res = client.get("/api/obsidian/notes", headers=_auth(token))
    assert res.json() == []

    # 错误密钥被拒绝
    res = client.get("/api/obsidian/sync/check", headers={"X-Obsidian-Key": "obsk_bad"})
    assert res.status_code == 401


def _create_user(name: str, email: str, is_admin: bool = False) -> tuple[int, str]:
    from datetime import timedelta
    from app.database import SessionLocal
    from app import repository
    from app.models import now_utc
    from app.services.security import hash_password, new_token, hash_token

    db = SessionLocal()
    try:
        user = repository.create_user(db, name, email, hash_password("passw0rd!"))
        if is_admin:
            user.is_admin = True
            db.commit()
            db.refresh(user)
        token = new_token()
        repository.create_auth_token(
            db, user_id=user.id, token_hash=hash_token(token),
            expires_at=now_utc() + timedelta(hours=1),
        )
        return user.id, token
    finally:
        db.close()


def test_distribute_note_flow():
    admin_id, admin_token = _create_user("管理员", "admin@example.com", is_admin=True)
    user1_id, user1_token = _create_user("张三", "zhangsan@example.com", is_admin=False)
    user2_id, user2_token = _create_user("李四", "lisi@example.com", is_admin=False)

    # 管理员生成密钥并同步一篇笔记
    res = client.post("/api/obsidian/settings/api-key", headers=_auth(admin_token))
    admin_key = res.json()["api_key"]
    res = client.post(
        "/api/obsidian/sync/note",
        headers={"X-Obsidian-Key": admin_key},
        json={"path": "研发/项目计划.md", "content": "# 项目计划\n\n重点推进"},
    )
    assert res.status_code == 200

    # 1. 普通用户无权调用分发接口
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(user1_token),
        json={"path": "研发/项目计划.md", "user_id": user2_id},
    )
    assert res.status_code == 403

    # 2. 未登录请求
    res = client.post(
        "/api/obsidian/notes/distribute",
        json={"path": "研发/项目计划.md", "user_id": user1_id},
    )
    assert res.status_code == 401

    # 3. 分发不存在的笔记 -> 404
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={"path": "不存在.md", "user_id": user1_id},
    )
    assert res.status_code == 404

    # 4. 未指定用户 -> 400
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={"path": "研发/项目计划.md"},
    )
    assert res.status_code == 400

    # 5. 管理员指定某个用户分发（张三）
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={"path": "研发/项目计划.md", "user_id": user1_id},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["count"] == 1
    assert data["targets"][0]["user_id"] == user1_id
    assert data["targets"][0]["status"] == "created"
    assert "张三" in data["message"]

    # 张三在自己的笔记列表查看
    res = client.get("/api/obsidian/notes", headers=_auth(user1_token))
    assert res.status_code == 200
    notes = res.json()
    assert len(notes) == 1
    assert notes[0]["path"] == "研发/项目计划.md"

    # 张三查看笔记富文本内容
    res = client.get("/api/obsidian/notes/content?path=研发/项目计划.md", headers=_auth(user1_token))
    assert res.status_code == 200
    assert "<h1>项目计划</h1>" in res.json()["content_html"]

    # 6. 管理员分发给李四，并指定自定义目标路径
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={
            "path": "研发/项目计划.md",
            "user_ids": [user2_id],
            "target_path": "通知/2026计划.md",
        },
    )
    assert res.status_code == 200
    assert res.json()["dest_path"] == "通知/2026计划.md"

    # 李四查看自己的笔记
    res = client.get("/api/obsidian/notes", headers=_auth(user2_token))
    assert res.status_code == 200
    notes = res.json()
    assert len(notes) == 1
    assert notes[0]["path"] == "通知/2026计划.md"

    # 7. 再次分发更新已有的笔记
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={"path": "研发/项目计划.md", "user_id": user1_id},
    )
    assert res.status_code == 200
    assert res.json()["targets"][0]["status"] == "updated"

def test_distribute_security_traversal_and_limits():
    admin_id, admin_token = _create_user("安全管理员", "secadmin@example.com", is_admin=True)
    user_id, user_token = _create_user("受测人", "victim@example.com", is_admin=False)

    # 同步合法笔记
    res = client.post("/api/obsidian/settings/api-key", headers=_auth(admin_token))
    admin_key = res.json()["api_key"]
    client.post(
        "/api/obsidian/sync/note",
        headers={"X-Obsidian-Key": admin_key},
        json={"path": "公开/安全测试.md", "content": "# 安全测试"},
    )

    # 1. 路径遍历被拦截
    for bad_path in ["../etc/passwd.md", "a/../../etc/shadow.md", "/root/pass.md"]:
        res = client.post(
            "/api/obsidian/notes/distribute",
            headers=_auth(admin_token),
            json={"path": "公开/安全测试.md", "user_id": user_id, "target_path": bad_path},
        )
        assert res.status_code == 400

    # 2. 超过目标人数上限（>200人）
    res = client.post(
        "/api/obsidian/notes/distribute",
        headers=_auth(admin_token),
        json={"path": "公开/安全测试.md", "user_ids": list(range(1, 205))},
    )
    assert res.status_code in (400, 422)
