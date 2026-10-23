from __future__ import annotations

import io
import json
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from typing import Optional

from .lemmatizer import extract_base_from_dict_trs, lemmatize_word

WORD_XML_NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


def clean_word_and_note(raw_text: str) -> tuple[str, str]:
    """从标黄文本中提取纯英文单词/词组与用户备注的中文翻译。

    例如：
    - 'ubiquitous' -> ('ubiquitous', '')
    - 'ubiquitous (无处不在)' -> ('ubiquitous', '无处不在')
    - 'resilience 韧性' -> ('resilience', '韧性')
    - 'give up (放弃)' -> ('give up', '放弃')
    """
    text = raw_text.strip()
    note = ""

    # 1. 提取括号里的备注
    bracket_match = re.search(r"[\(\[\（\【]([^\)\]\）\】]+)[\)\]\）\】]", text)
    if bracket_match:
        note = bracket_match.group(1).strip()
        text = text[: bracket_match.start()] + text[bracket_match.end() :]
        text = text.strip()

    # 2. 提取文本末尾附带的中文字符
    zh_match = re.search(r"[\u4e00-\u9fa5]+.*", text)
    if zh_match and not note:
        note = zh_match.group(0).strip()
        text = text[: zh_match.start()].strip()

    # 3. 清洗出英文单词/词组
    word = re.sub(r"^[^\w]+|[^\w]+$", "", text).strip()
    word = re.sub(r"[^a-zA-Z\s\-\']", "", word).strip()
    # 消除连续空格
    word = re.sub(r"\s+", " ", word)

    return word, note


def is_run_highlighted(r_elem: ET.Element) -> bool:
    """检查 Word 文档中的 run 元素是否带有高亮或黄色背景底纹。"""
    # 1. 检查 w:highlight
    highlight = r_elem.find("w:rPr/w:highlight", WORD_XML_NS)
    if highlight is not None:
        val = highlight.attrib.get(f"{{{WORD_XML_NS['w']}}}val", highlight.attrib.get("val", "")).lower()
        # 优先黄色，但容忍常见阅读高亮色（yellow, lightYellow, cyan, green等）
        if val:
            return True

    # 2. 检查 w:shd (文本底纹颜色)
    shd = r_elem.find("w:rPr/w:shd", WORD_XML_NS)
    if shd is not None:
        fill = shd.attrib.get(f"{{{WORD_XML_NS['w']}}}fill", shd.attrib.get("fill", "")).lower()
        if fill in ("ffff00", "yellow", "e6b800", "ffe066", "fff200", "ffd700", "ffeb3b"):
            return True

    return False


def parse_docx_bytes(file_bytes: bytes) -> list[dict]:
    """解析 .docx 文件，提取所有黄色文本突出显示的单词与文章原句上下文。"""
    import zipfile

    results: list[dict] = []
    try:
        with zipfile.ZipFile(io.BytesIO(file_bytes), "r") as zf:
            if "word/document.xml" not in zf.namelist():
                return results
            content = zf.read("word/document.xml")
    except Exception:
        return results

    try:
        root = ET.fromstring(content)
    except Exception:
        return results

    for p in root.findall(".//w:p", WORD_XML_NS):
        # 段落全文
        p_text = "".join(p.itertext()).strip()
        p_text = re.sub(r"\s+", " ", p_text)

        runs = p.findall("w:r", WORD_XML_NS)
        current_highlight_tokens: list[str] = []

        for r in runs:
            if is_run_highlighted(r):
                r_text = "".join(r.itertext())
                current_highlight_tokens.append(r_text)
            else:
                if current_highlight_tokens:
                    full_highlighted = "".join(current_highlight_tokens).strip()
                    if full_highlighted:
                        w, note = clean_word_and_note(full_highlighted)
                        if w and len(w) >= 2:
                            results.append({"word": w, "user_note": note, "context": p_text})
                    current_highlight_tokens = []

        if current_highlight_tokens:
            full_highlighted = "".join(current_highlight_tokens).strip()
            if full_highlighted:
                w, note = clean_word_and_note(full_highlighted)
                if w and len(w) >= 2:
                    results.append({"word": w, "user_note": note, "context": p_text})

    return results


def parse_html_or_text(text: str) -> list[dict]:
    """从复制粘贴的 HTML 富文本或带有高亮标记的纯文本中提取单词。"""
    results: list[dict] = []

    # 1. 尝试匹配 HTML 标签中黄色背景 / mso-highlight:yellow / <mark> 标签
    pattern_html = re.compile(
        r"<(?:span|mark)[^>]*(?:mso-highlight:\s*yellow|background(?:-color)?:\s*(?:yellow|#ffff00|#ff0|rgb\(255,\s*255,\s*0\)))[^>]*>(.*?)<\/(?:span|mark)>",
        re.IGNORECASE | re.DOTALL,
    )

    matches = pattern_html.findall(text)
    if matches:
        for m in matches:
            clean_content = re.sub(r"<[^>]+>", "", m).strip()
            w, note = clean_word_and_note(clean_content)
            if w and len(w) >= 2:
                results.append({"word": w, "user_note": note, "context": ""})
        return results

    # 2. 如果是带有 ==word== 或 【word】 标记的文本
    markdown_highlight = re.findall(r"==([^=]+)==", text)
    if markdown_highlight:
        for m in markdown_highlight:
            w, note = clean_word_and_note(m)
            if w and len(w) >= 2:
                results.append({"word": w, "user_note": note, "context": ""})
        return results

    # 3. 兜底：直接按换行或逗号将每项视为单词
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    for line in lines:
        w, note = clean_word_and_note(line)
        if w and len(w) >= 2:
            results.append({"word": w, "user_note": note, "context": ""})

    return results


def query_online_dictionary(word: str) -> dict:
    """查询单词的标准音标、带词性的高频中文释义、英英释义与权威双语例句。

    返回结构字典：
    {
        "word": str,
        "phonetic": Optional[str],
        "translation": str,
        "definition_en": Optional[str],
        "example_en": Optional[str],
        "example_zh": Optional[str],
    }
    """
    clean = word.strip().lower()
    if not clean:
        return {
            "word": word,
            "phonetic": None,
            "translation": "暂无释义",
            "definition_en": None,
            "example_en": None,
            "example_zh": None,
        }

    lemma = lemmatize_word(clean)

    # 如果有多个词（例如把整句或长短语高亮了），候选包括全短语、首词、前两词
    candidates = [clean]
    tokens = clean.split()
    if len(tokens) > 1:
        first_token = tokens[0].strip(",.:;!?\"'")
        if len(first_token) >= 2:
            candidates.append(first_token)
        if len(tokens) >= 2:
            two_tokens = f"{tokens[0]} {tokens[1]}".strip(",.:;!?\"'")
            candidates.append(two_tokens)
    elif lemma != clean and lemma not in candidates:
        candidates.append(lemma)

    data = None
    target_word = lemma if lemma != clean else clean
    for cand in candidates:
        try:
            url_json = f"https://dict.youdao.com/jsonapi?q={urllib.parse.quote(cand)}"
            req = urllib.request.Request(url_json, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=4) as resp:
                cand_data = json.loads(resp.read().decode("utf-8"))
                if cand_data.get("simple") or cand_data.get("ec") or cand_data.get("ee"):
                    data = cand_data
                    target_word = cand
                    break
        except Exception:
            pass

    # 进一步从词典释义中提取权威原形（如：study 的第三人称单数形式，collaborate 的过去式和过去分词）
    if data:
        ec = data.get("ec", {}).get("word", [])
        if ec:
            trs = ec[0].get("trs", [])
            raw_explains = []
            for tr in trs:
                items = tr.get("tr", [{}])[0].get("l", {}).get("i", [])
                for it in items:
                    if it:
                        raw_explains.append(it)
            dict_lemma = extract_base_from_dict_trs(raw_explains)
            if dict_lemma and dict_lemma != target_word.lower():
                try:
                    url_lemma = f"https://dict.youdao.com/jsonapi?q={urllib.parse.quote(dict_lemma)}"
                    req_lemma = urllib.request.Request(url_lemma, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req_lemma, timeout=4) as resp:
                        lemma_data = json.loads(resp.read().decode("utf-8"))
                        if lemma_data.get("simple") or lemma_data.get("ec") or lemma_data.get("ee"):
                            data = lemma_data
                            target_word = dict_lemma
                except Exception:
                    target_word = dict_lemma
    elif lemma != clean:
        target_word = lemma

    phonetic = None
    explain = None
    definition_en = None
    example_en = None
    example_zh = None

    if data:
        # 1. 音标
        simple = data.get("simple", {}).get("word", [])
        if simple:
            w_obj = simple[0]
            usphone = w_obj.get("usphone") or w_obj.get("ukphone") or w_obj.get("phone")
            if usphone:
                phonetic = f"/{usphone}/"

        # 2. 带词性的中文释义
        ec = data.get("ec", {}).get("word", [])
        if ec:
            trs = ec[0].get("trs", [])
            explains = []
            for tr in trs:
                items = tr.get("tr", [{}])[0].get("l", {}).get("i", [])
                for it in items:
                    if it:
                        explains.append(it)
            if explains:
                explain = "；".join(explains)

        # 3. 英英释义 (WordNet / Collins)
        ee = data.get("ee")
        if ee:
            trs = ee.get("word", {}).get("trs", [])
            for tr_entry in trs:
                pos = tr_entry.get("pos", "")
                tr_list = tr_entry.get("tr", [])
                if tr_list:
                    def_text = tr_list[0].get("l", {}).get("i", "")
                    if def_text:
                        definition_en = f"({pos}) {def_text}" if pos else def_text
                        break
        if not definition_en:
            collins = data.get("collins")
            if collins:
                for ce in collins.get("collins_entries", []):
                    for entry in ce.get("entries", {}).get("entry", []):
                        for tran in entry.get("tran_entry", []):
                            pos = tran.get("pos_entry", {}).get("pos", "")
                            tran_text = tran.get("tran", "")
                            if tran_text:
                                clean_tran = re.sub(r"<[^>]+>", "", tran_text).strip()
                                definition_en = f"({pos}) {clean_tran}" if pos else clean_tran
                                break
                        if definition_en:
                            break
                    if definition_en:
                        break

        # 4. 权威双语例句（英文例句 + 中文翻译）
        blng = data.get("blng_sents_part")
        if blng:
            pairs = blng.get("sentence-pair", [])
            for pair in pairs:
                s_en = pair.get("sentence", "").strip()
                s_zh = pair.get("sentence-translation", "").strip()
                if s_en and s_zh:
                    example_en = s_en
                    example_zh = s_zh
                    break

        # 5. 常见的词性转化与中文标注 (rel_word / 同根派生词)
        word_forms = []
        rel = data.get("rel_word")
        if not rel:
            trs = data.get("ec", {}).get("word", [{}])[0].get("trs", [])
            stem = None
            for t in trs:
                text = t.get("tr", [{}])[0].get("l", {}).get("i", [""])[0]
                m = re.search(r"（([a-zA-Z\-]+)\s*的", text)
                if m:
                    stem = m.group(1).lower()
                    break
            if not stem and len(target_word) > 4:
                for suffix in ["s", "es", "ed", "ing", "ly"]:
                    if target_word.endswith(suffix):
                        stem = target_word[:-len(suffix)]
                        break
            if stem and stem != target_word:
                try:
                    url_stem = f"https://dict.youdao.com/jsonapi?q={urllib.parse.quote(stem)}"
                    req = urllib.request.Request(url_stem, headers={"User-Agent": "Mozilla/5.0"})
                    with urllib.request.urlopen(req, timeout=3) as resp:
                        res_stem = json.loads(resp.read().decode("utf-8"))
                        rel = res_stem.get("rel_word")
                except Exception:
                    pass

        if rel:
            seen_w = set()
            for r in rel.get("rels", []):
                pos = r.get("rel", {}).get("pos", "").strip()
                words_list = r.get("rel", {}).get("words", [])
                pos_count = 0
                for w_item in words_list:
                    w_text = w_item.get("word", "").strip()
                    w_tran = w_item.get("tran", "").strip()
                    w_tran = re.sub(r"^[；;，,\s]+|[；;，,\s]+$", "", w_tran)
                    short_tran = w_tran.split("；")[0].split("，")[0].strip() if w_tran else ""
                    if w_text and w_text.lower() != target_word.lower() and w_text.lower() not in seen_w:
                        seen_w.add(w_text.lower())
                        word_forms.append({
                            "pos": pos,
                            "word": w_text,
                            "tran": short_tran or w_tran,
                        })
                        pos_count += 1
                        if pos_count >= 2:
                            break
                if len(word_forms) >= 6:
                    break
    else:
        word_forms = []

    # 兜底 suggest 接口补全中文释义
    if not explain:
        try:
            url_suggest = f"https://dict.youdao.com/suggest?q={urllib.parse.quote(target_word)}&num=1&doctype=json"
            req = urllib.request.Request(url_suggest, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=3) as resp:
                sug_data = json.loads(resp.read().decode("utf-8"))
                entries = sug_data.get("data", {}).get("entries", [])
                for entry in entries:
                    if entry.get("entry", "").lower() == target_word:
                        explain = entry.get("explain", "")
                        break
                if not explain and entries:
                    explain = entries[0].get("explain", "")
        except Exception:
            pass

    return {
        "word": target_word,
        "phonetic": phonetic,
        "translation": explain or "暂无释义",
        "definition_en": definition_en,
        "example_en": example_en,
        "example_zh": example_zh,
        "word_forms": word_forms or None,
    }


def process_word_import_items(
    raw_items: list[dict],
    default_category: str = "阅读积累",
) -> list[dict]:
    """对提取出的单词列表进行去重、词形还原、字典查询与整合，生成最终可预览/入库的结构。"""
    seen: dict[str, dict] = {}

    for item in raw_items:
        word = item["word"].strip()
        lower_word = word.lower()
        if not lower_word or len(lower_word) < 2:
            continue

        # 尽可能转化为没有第三人称单数、过去式、过去分词、进行时的原形
        base_word = lemmatize_word(word)
        lower_base = base_word.lower()

        if lower_base not in seen:
            seen[lower_base] = {
                "word": base_word,
                "user_note": item.get("user_note", ""),
                "context": item.get("context", ""),
            }
        else:
            # 整合备注和上下文
            existing = seen[lower_base]
            if not existing["user_note"] and item.get("user_note"):
                existing["user_note"] = item["user_note"]
            if not existing["context"] and item.get("context"):
                existing["context"] = item["context"]

    # 批量查询单词释义与音标
    output_words = []
    for lower_word, info in seen.items():
        original_word = info["word"]
        user_note = info["user_note"]
        context = info["context"]

        dict_info = query_online_dictionary(original_word)
        resolved_word = dict_info["word"]
        phonetic = dict_info["phonetic"]
        dict_explain = dict_info["translation"]
        definition_en = dict_info["definition_en"]
        example_en = dict_info["example_en"] or context
        example_zh = dict_info["example_zh"]
        word_forms = dict_info.get("word_forms")

        # 组合中文释义：优先标明词性，并融合用户手写备注
        if dict_explain and user_note:
            if user_note in dict_explain:
                translation = dict_explain
            else:
                translation = f"{dict_explain} (我的标注: {user_note})"
        elif dict_explain:
            translation = dict_explain
        elif user_note:
            translation = user_note
        else:
            translation = "待补充释义"

        output_words.append(
            {
                "word": resolved_word,
                "phonetic": phonetic or None,
                "translation": translation,
                "definition_en": definition_en or None,
                "example_en": example_en or None,
                "example_zh": example_zh or None,
                "word_forms": word_forms or None,
                "reading_context": context or None,
                "category": default_category,
                "user_note": user_note or None,
                "selected": True,
            }
        )

    return output_words
