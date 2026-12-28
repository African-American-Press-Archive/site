# Archived scripts

These wrote OCR text into `pages.ocr_text` in the v1 schema (`dangerouspress-db`).
Schema v2 has no `ocr_text` column (the text stays in R2), so they no longer work
and are kept only for reference. Archived 2026-09-30.

To index OCR now, use either:

- `scripts/ingest.py add-ocr --paper SLUG [--remote]`, or
- `scripts/ocr-webhook-batch.py`, which posts R2 keys to the Worker's `/admin/ocr-index`.

- `ocr-index.py`: indexed front pages (or all pages) that were missing `ocr_text`.
- `ocr-bulk-index.py`: re-indexed from a list of completed OCR files.
- `ocr-from-list.py`: matched a list of R2 OCR paths to pages by `image_url`.
