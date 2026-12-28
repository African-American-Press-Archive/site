# Paper Descriptions

Historical descriptions for newspapers in the Dangerous Press Archive. These are displayed on each paper's detail page on the website.

## File Format

Each file is a `.md` file with YAML frontmatter. The `slug` field must match the paper's slug in D1 (the filename does not need to match).

```markdown
---
slug: chicago-whip
---

One paragraph of prose. Link the first mention of the paper title to the source of the description text, e.g. the [*Chicago Whip*](https://example.com). Use *italics* for newspaper names mentioned after the first linked reference.
```

### Frontmatter fields

| Field | Required | Description |
|---|---|---|
| `slug` | Yes | Must match the paper's slug in D1 |

### Writing conventions

- Keep each description to a single paragraph.
- Link the first *italicized* mention of the paper title to the source URL for the description text (e.g., LOC page, IDNC collection page). This serves as the citation.
- Use `*italics*` for all newspaper names.
- Use `--` for em dashes (converted automatically).
- Use `[text](url)` for links (converted to `<a>` tags).
- Write original prose. Do not copy from source descriptions.

## Uploading to the site

From the `workers/` directory, run:

```bash
python3 scripts/upload-descriptions.py --remote
```

This reads all `.md` files in this folder, converts the Markdown body to HTML, and updates the `papers` table in D1. Papers without a description file are not affected.

### Options

```bash
# Preview what would be uploaded (dry run)
python3 scripts/upload-descriptions.py --remote --dry-run

# Upload a single paper
python3 scripts/upload-descriptions.py --remote --slug chicago-whip

# Upload to local dev database
python3 scripts/upload-descriptions.py --local
```

## Adding a new paper description

1. Create a `.md` file in this folder (any name works)
2. Add frontmatter with `slug`. Image credits are set separately, in `workers/scripts/set-sources.py`
3. Write one paragraph with the first title mention linked to the source
4. Run `python3 scripts/upload-descriptions.py --remote`
