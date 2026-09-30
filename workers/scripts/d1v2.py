"""
d1v2.py — Shared helpers for the v2 D1 schema (src/db/schema-v2.sql).

- Page ids are date-ordered: (days since 1800-01-01) * 4096 + slot.
  Keep page_id() in sync with src/lib/ocr-text.ts and scripts/rebuild/build.py.
- OCR text is not stored in D1; ocr_search is a contentless FTS5 index,
  written explicitly alongside pages.has_text (there are no triggers).
"""
import datetime as dt

EPOCH = dt.date(1800, 1, 1)
SLOTS_PER_DAY = 4096


def escape_sql(value):
    if value is None:
        return "NULL"
    if isinstance(value, (int, float)):
        return str(value)
    return "'" + str(value).replace("'", "''") + "'"


def day_base(date: str) -> int:
    return (dt.date.fromisoformat(date) - EPOCH).days * SLOTS_PER_DAY


def page_id(date: str, slot: int) -> int:
    if not 0 <= slot < SLOTS_PER_DAY:
        raise ValueError(f"slot {slot} out of range for {date}")
    return day_base(date) + slot


def facets(paper_slug: str, year: int) -> str:
    return f"p{paper_slug.replace('-', '')} y{year}"


def ocr_text_from_data(data: dict | None) -> str:
    """Page text exactly as the Worker indexes it (extractText in src/lib/ocr-text.ts)."""
    if not data or "regions" not in data:
        return ""
    return "\n".join(
        r["text"].strip()
        for r in data.get("regions", [])
        if r.get("status") == "ok" and (r.get("text") or "").strip()
    )


def set_page_text_sql(pid: int, paper_slug: str, year: int, text: str) -> list[str]:
    return [
        f"DELETE FROM ocr_search WHERE rowid = {pid};",
        f"INSERT INTO ocr_search(rowid, ocr_text, facets) VALUES ({pid}, {escape_sql(text)}, {escape_sql(facets(paper_slug, year))});",
        f"UPDATE pages SET has_text = 1 WHERE id = {pid};",
    ]


def mark_duplicate_sql(pid: int) -> list[str]:
    return [
        f"DELETE FROM ocr_search WHERE rowid = {pid};",
        f"UPDATE pages SET is_duplicate = 1, has_text = 0 WHERE id = {pid};",
    ]
