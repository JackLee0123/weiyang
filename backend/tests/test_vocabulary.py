import pytest


def test_create_and_get_word(client, auth_headers):
    payload = {
        "word": "ubiquitous",
        "phonetic": "/juːˈbɪkwɪtəs/",
        "translation": "adj. 无处不在的，普遍存在的",
        "category": "CET-6",
        "example_en": "Smartphones have become ubiquitous in modern life.",
        "example_zh": "智能手机在现代生活中已经无处不在。",
        "mnemonic": "ubi(到处) + quit(走) + ous -> 到处走的 -> 无处不在的",
        "mastered": False,
    }
    res = client.post("/api/vocabulary", json=payload, headers=auth_headers)
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["word"] == "ubiquitous"
    assert data["category"] == "CET-6"
    assert data["mastered"] is False
    assert data["mastery_level"] == 0
    word_id = data["id"]

    # Get single word
    get_res = client.get(f"/api/vocabulary/{word_id}", headers=auth_headers)
    assert get_res.status_code == 200
    assert get_res.json()["id"] == word_id


def test_batch_create_and_list_words(client, auth_headers):
    batch = {
        "words": [
            {
                "word": "ephemeral",
                "phonetic": "/ɪˈfemərəl/",
                "translation": "adj. 短暂的，瞬息的",
                "category": "考研",
            },
            {
                "word": "serendipity",
                "phonetic": "/ˌserənˈdɪpəti/",
                "translation": "n. 意外发现珍奇事物的本领，机缘巧合",
                "category": "生活",
            },
        ]
    }
    res = client.post("/api/vocabulary/batch", json=batch, headers=auth_headers)
    assert res.status_code == 201
    assert len(res.json()) == 2

    # List all
    list_res = client.get("/api/vocabulary", headers=auth_headers)
    assert list_res.status_code == 200
    words = list_res.json()
    assert len(words) >= 2

    # Filter by category
    cat_res = client.get("/api/vocabulary?category=考研", headers=auth_headers)
    assert cat_res.status_code == 200
    assert all(w["category"] == "考研" for w in cat_res.json())

    # Search keyword
    q_res = client.get("/api/vocabulary?q=ephem", headers=auth_headers)
    assert q_res.status_code == 200
    assert any(w["word"] == "ephemeral" for w in q_res.json())


def test_toggle_mastered_and_batch_actions(client, auth_headers):
    # Create 2 words
    w1 = client.post(
        "/api/vocabulary",
        json={"word": "lucid", "translation": "adj. 清晰的，头脑清醒的"},
        headers=auth_headers,
    ).json()
    w2 = client.post(
        "/api/vocabulary",
        json={"word": "candid", "translation": "adj. 坦白的，直率的"},
        headers=auth_headers,
    ).json()

    # Toggle mastered for w1
    patch_res = client.patch(
        f"/api/vocabulary/{w1['id']}/mastered",
        json={"mastered": True},
        headers=auth_headers,
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["mastered"] is True
    assert patch_res.json()["mastery_level"] == 5

    # Batch mastered for w2
    batch_m = client.post(
        "/api/vocabulary/batch-mastered",
        json={"word_ids": [w2["id"]], "mastered": True},
        headers=auth_headers,
    )
    assert batch_m.status_code == 200
    assert batch_m.json()["updated"] == 1

    # Check stats
    stats_res = client.get("/api/vocabulary/stats", headers=auth_headers)
    assert stats_res.status_code == 200
    stats = stats_res.json()
    assert stats["mastered_count"] >= 2

    # Batch delete
    del_res = client.post(
        "/api/vocabulary/batch-delete",
        json={"word_ids": [w1["id"], w2["id"]]},
        headers=auth_headers,
    )
    assert del_res.status_code == 200
    assert del_res.json()["deleted"] == 2


def test_review_submission_ebbinghaus(client, auth_headers):
    w = client.post(
        "/api/vocabulary",
        json={"word": "resilience", "translation": "n. 韧性，弹力，恢复力"},
        headers=auth_headers,
    ).json()
    word_id = w["id"]

    # Submit correct review
    r1 = client.post(
        "/api/vocabulary/review",
        json={"word_id": word_id, "result": "correct"},
        headers=auth_headers,
    )
    assert r1.status_code == 200
    data = r1.json()
    assert data["review_count"] == 1
    assert data["mastery_level"] == 1
    assert data["next_review_at"] is not None

    # Submit wrong review
    r2 = client.post(
        "/api/vocabulary/review",
        json={"word_id": word_id, "result": "wrong"},
        headers=auth_headers,
    )
    assert r2.status_code == 200
    data2 = r2.json()
    assert data2["review_count"] == 2
    assert data2["mistake_count"] == 1
    assert data2["mastery_level"] == 0
    assert data2["mastered"] is False


def test_user_isolation(client, auth_headers, register_user):
    user2_headers = register_user("other@example.com")
    w = client.post(
        "/api/vocabulary",
        json={"word": "private_word", "translation": "私有词汇"},
        headers=auth_headers,
    ).json()

    # User 2 shouldn't see user 1's word
    res = client.get(f"/api/vocabulary/{w['id']}", headers=user2_headers)
    assert res.status_code == 404

    # User 2 list should not contain it
    list2 = client.get("/api/vocabulary", headers=user2_headers).json()
    assert all(item["id"] != w["id"] for item in list2)


def test_dict_lookup_and_parse_word_doc(client, auth_headers):
    # Test dictionary lookup
    lookup_res = client.get("/api/vocabulary/dict-lookup?word=fun", headers=auth_headers)
    assert lookup_res.status_code == 200
    data = lookup_res.json()
    assert data["word"] == "fun"
    assert data.get("word_forms") is not None
    assert any(wf["word"] == "funny" for wf in data["word_forms"])

    # Test parse rich text with yellow highlight
    html = '<p>The modern world is <span style="background-color: yellow">ubiquitous (无处不在)</span> in technology.</p>'
    parse_res = client.post(
        "/api/vocabulary/parse-word-doc",
        data={"text": html, "category": "考研阅读"},
        headers=auth_headers,
    )
    assert parse_res.status_code == 200
    parse_data = parse_res.json()
    assert parse_data["count"] >= 1
    item = parse_data["words"][0]
    assert item["word"] == "ubiquitous"
    assert item["category"] == "考研阅读"
    assert "普遍存在" in item["translation"] or "无处不在" in item["translation"]


def test_vocabulary_analytics(client, auth_headers):
    # Add a word
    client.post(
        "/api/vocabulary",
        json={"word": "resilient", "translation": "adj. 有弹性的，适应力强的"},
        headers=auth_headers,
    )
    res = client.get("/api/vocabulary/analytics", headers=auth_headers)
    assert res.status_code == 200, res.text
    data = res.json()
    assert "streak_days" in data
    assert "total_words" in data
    assert data["total_words"] >= 1
    assert "ebbinghaus_stages" in data
    assert len(data["ebbinghaus_stages"]) == 7
    assert "daily_trends" in data
    assert len(data["daily_trends"]) == 14
    assert "upcoming_reviews" in data
    assert len(data["upcoming_reviews"]) == 7
    assert "activity_heatmap" in data
    assert len(data["activity_heatmap"]) == 60


def test_distribute_vocabulary_words(client, auth_headers, admin_headers, register_user):
    # 1. 普通用户无权分发
    forbidden_res = client.post(
        "/api/vocabulary/distribute",
        json={"user_ids": [1]},
        headers=auth_headers,
    )
    assert forbidden_res.status_code == 403

    # 2. 目标用户注册
    target_headers = register_user("student1@example.com")
    target_me = client.get("/api/auth/me", headers=target_headers).json()
    target_id = target_me["id"]

    # 3. 管理员创建待分发单词
    batch_res = client.post(
        "/api/vocabulary/batch",
        json={
            "words": [
                {
                    "word": "catalyst",
                    "phonetic": "/ˈkætəlɪst/",
                    "translation": "n. 催化剂，促进因素",
                    "category": "考研高频",
                    "example_en": "The event acted as a catalyst for change.",
                    "example_zh": "该事件充当了变革的催化剂。",
                },
                {
                    "word": "paradigm",
                    "phonetic": "/ˈpærədaɪm/",
                    "translation": "n. 范式，典范",
                    "category": "考研高频",
                },
            ]
        },
        headers=admin_headers,
    )
    assert batch_res.status_code == 201

    # 4. 管理员分发给学生
    dist_res = client.post(
        "/api/vocabulary/distribute",
        json={
            "user_ids": [target_id],
            "category_filter": "考研高频",
            "target_category": "名师分发-考研",
            "overwrite_existing": False,
        },
        headers=admin_headers,
    )
    assert dist_res.status_code == 200, dist_res.text
    dist_data = dist_res.json()
    assert dist_data["ok"] is True
    assert dist_data["targets_count"] == 1
    assert dist_data["total_created"] == 2
    assert dist_data["total_skipped"] == 0

    # 5. 学生查看到接收到的单词
    student_words = client.get("/api/vocabulary", headers=target_headers).json()
    words_map = {w["word"]: w for w in student_words}
    assert "catalyst" in words_map
    assert "paradigm" in words_map
    assert words_map["catalyst"]["category"] == "名师分发-考研"
    assert words_map["catalyst"]["translation"] == "n. 催化剂，促进因素"

    # 6. 再次分发，不覆盖已有单词
    dist_again = client.post(
        "/api/vocabulary/distribute",
        json={
            "user_ids": [target_id],
            "category_filter": "考研高频",
            "overwrite_existing": False,
        },
        headers=admin_headers,
    )
    assert dist_again.status_code == 200
    assert dist_again.json()["total_created"] == 0
    assert dist_again.json()["total_skipped"] == 2


def test_distribute_vocabulary_by_date(client, admin_headers, register_user):
    from datetime import datetime, timezone
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    target_headers = register_user("student_date@example.com")
    target_me = client.get("/api/auth/me", headers=target_headers).json()
    target_id = target_me["id"]

    # 1. 管理员添加一个单词
    client.post(
        "/api/vocabulary",
        json={
            "word": "chronicle",
            "phonetic": "/ˈkrɒnɪkl/",
            "translation": "n. 编年史 vt. 载入编年史",
            "category": "历史词汇",
        },
        headers=admin_headers,
    )

    # 2. 按今天日期分发
    dist_res = client.post(
        "/api/vocabulary/distribute",
        json={
            "user_ids": [target_id],
            "date_filter": today_str,
            "target_category": "每日精选",
        },
        headers=admin_headers,
    )
    assert dist_res.status_code == 200, dist_res.text
    dist_data = dist_res.json()
    assert dist_data["ok"] is True
    assert dist_data["total_created"] >= 1

    # 3. 验证学生已收到该词
    student_words = client.get("/api/vocabulary", headers=target_headers).json()
    words_map = {w["word"]: w for w in student_words}
    assert "chronicle" in words_map
    assert words_map["chronicle"]["category"] == "每日精选"

    # 4. 按一个不存在的过去日期分发，应该返回400 "未找到任何要分发的生词"
    dist_res_empty = client.post(
        "/api/vocabulary/distribute",
        json={
            "user_ids": [target_id],
            "date_filter": "1999-01-01",
        },
        headers=admin_headers,
    )
    assert dist_res_empty.status_code == 400
    assert "未找到任何要分发的生词" in dist_res_empty.json()["detail"]


def test_lemmatization_on_upload(client, auth_headers):
    """测试批量上传和单词录入时，自动将第三人称单数、过去式、过去分词、进行时还原为动词原形。"""
    batch_payload = {
        "words": [
            {"word": "collaborating", "translation": "v. 合作"},
            {"word": "studies", "translation": "v. 学习"},
            {"word": "went", "translation": "v. 去"},
            {"word": "abandoned", "translation": "v. 放弃"},
            {"word": "taken", "translation": "v. 拿，取"},
        ]
    }
    res = client.post("/api/vocabulary/batch", json=batch_payload, headers=auth_headers)
    assert res.status_code == 201
    created_words = [w["word"] for w in res.json()]
    assert "collaborate" in created_words
    assert "study" in created_words
    assert "go" in created_words
    assert "abandon" in created_words
    assert "take" in created_words

    # 单词添加时同样自动还原原形
    single_res = client.post(
        "/api/vocabulary",
        json={"word": "crying", "translation": "v. 哭泣"},
        headers=auth_headers,
    )
    assert single_res.status_code == 201
    assert single_res.json()["word"] == "cry"

