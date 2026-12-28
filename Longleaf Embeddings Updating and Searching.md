# Longleaf Embeddings: Updating and Searching

Updated Oct 11, 2026 · @Neal Caren

## Overview

The search index is a single dense-vector matrix plus a metadata table, built from the OCR page JSONs. A second, finer layer of "brief items" sits beside it (see below). Everything lives under `/work/users/n/c/ncaren/newspaper-ocr/` on Longleaf. Updating the main index is three SLURM jobs in sequence: list, embed, index. The brief layer is a fourth step that runs after the index.

| Path (under `newspaper-ocr/`) | What it is |
| --- | --- |
| `ocr-results/<paper>/<year>/<date>/page_NN.json` | OCR output, one JSON per page (the source of truth) |
| `embeddings/articles_current.parquet` | Every current article chunk with its text, rebuilt by each list step |
| `embeddings/to_embed_shards/part_NNNNN.parquet` | Only the chunks that still need vectors, about 6,000 per shard |
| `embeddings/vectors/shard_<job>_<task>.parquet` | All vectors ever embedded (append-only, 2560-dim float16; 23 GB) |
| `embeddings/index/vectors.f16.npy` | The search matrix: N × 1024, MRL-truncated, L2-normed (13 GB with meta) |
| `embeddings/index/meta.parquet` | chunk\_id, paper, year, date, page, page\_path, article\_idx, sub\_idx, headline, text |
| `embeddings/briefs/years/<year>.{parquet,f16.npy,done}` | Brief-item spans, vectors and completion signature, one set per year (28 GB) |

The model is Qwen3-Embedding-4B. Documents are embedded with no prompt, and queries use the model's `query` prompt. Each chunk's `chunk_id` is `sha1(normalized text)[:16]`. Because the ID is a content hash, the update is incremental:

- An unchanged article keeps its hash and is skipped.
- A re-OCR'd article gets a new hash. It is re-embedded, and its old vector is dropped at index time.
- Pages from new papers produce new hashes, so only those pages are embedded.
- Identical text from duplicate scans is embedded once. As a result, `meta.parquet` holds one row per unique text, not one per printing.

**Use `chunk_id`, never `row`.** Row positions in `meta.parquet` change with every rebuild, so any saved `row` from before a rebuild points at a different chunk afterwards. Chunk IDs are stable as long as the text is unchanged.

## Current state (2026-10-11)

| | |
| --- | --- |
| Papers | 125 with OCR text in the index |
| Pages | 259,822 (254,495 in 1900–1930) |
| Words | 918,960,468 in status-ok regions (896,883,216 in 1900–1930) |
| Main index | 4,782,284 chunks × 1024 (July build: 4,108,347) |
| Brief layer | 14,110,850 items, 42 years |
| Search server | `dp_search` job 4529273, 200 GB, started 2026-10-10 evening |

## Updating embeddings after new OCR

Run these from `/work/users/n/c/ncaren/newspaper-ocr` on a Longleaf login node. The whole pass takes about an hour of wall time once GPUs free up. All scripts are idempotent, so re-running them after a partial failure is safe.

1. **Wait for OCR to finish, or accept a partial pass.** Check progress with `tail -3 ocr_new_<jobid>_0.out` (look for "pages remaining") and `squeue -u ncaren`. The `run_newpapers.sl` array resubmits itself until it logs "Nothing to do".
2. **Build the to-embed list (CPU, about 5 minutes).** Run `B=$(sbatch --parsable run_build.sl)`. It re-segments every page JSON, writes `articles_current.parquet`, shards only the unembedded chunks into `to_embed_shards/`, and deletes the old `.embed_complete_*` markers itself. The log `ocr_build_list_<jobid>.out` ends with the exact array line, for example `sbatch --array=0-128%20 run_embed.sl`, or with "Nothing to embed".
3. **Chain everything else.** Once the build job finishes, run `bash chain_briefs.sh $B`. It reads the shard count from the build log and submits:
   - the embed array (`run_embed.sl`, L40S, `%20`);
   - the index rebuild (`run_index.sl`, `afterok` the embed array; about 30 minutes, 64 GB). It runs `search_articles.py build --dim 1024 --no-bm25`, keeps only current chunk\_ids, and overwrites `index/vectors.f16.npy` and `index/meta.parquet`;
   - the brief-layer array (`run_briefs.sl`, one task per year, `%25`, `afterok` the index);
   - a server restart (`afterany` the brief array): `scancel -n dp_search`, then `sbatch run_server.sl`.

   If the build log says "Nothing to embed", the chain skips straight to the briefs and the restart. To run the steps by hand, use `afterok`, not `afterany`, so a failed embed array cannot feed an index build.
4. **Verify with the markers, not the job state.** SLURM can mark a task COMPLETED even when Python crashed at import (this happened on 2026-10-10). Check:
   - `ls embeddings/.embed_complete_* | wc -l` equals the number of embed tasks;
   - `grep -l Traceback ocr_embed_<jobid>_*.err` lists nothing;
   - `grep -E "Vectors selected|Wrote index" ocr_index_<jobid>.out` shows a row count equal to the "unique by content hash" figure from the build log;
   - `ls embeddings/briefs/years/*.done | wc -l` equals `wc -l < embeddings/briefs/years.txt` (42).
5. **Fill any gaps.** Missing embed tasks: resubmit the array line from the build log, then the index. Missing brief years: `sbatch --array=0-41%25 run_briefs.sl` (finished years skip). Then restart the server.
6. **Check the server.** From the Mac, `python scripts/dp_search.py health` should report the new `n` and `n_briefs`.

## The brief layer

Many index chunks are news-brief columns that pack several unrelated items into one chunk, so a single short report (for example, "Five negroes are reported as having been shot to death in Smith county…") is drowned out by its neighbours. The brief layer splits those chunks into items and embeds each one.

- **Build:** `build_briefs.py` (splitter version `v1-2026-10-10`). It splits multi-item chunks at em-dash items, datelines, ALL-CAPS heads and paragraph breaks. Items under 12 words merge forward; items over 150 words are windowed with a 20-word overlap. It stores character spans into the parent chunk text (`parent_chunk_id`, `item_idx`, `char_start`, `char_end`) rather than copying the text, and embeds with the same model and normalization as the index (batch 32, max_seq 512).
- **Jobs:** `run_briefs.sl` runs one array task per year listed in `embeddings/briefs/years.txt`. Each year writes a `.done` signature (splitter version plus a hash of the parent chunk IDs), so a rerun skips a year unless its chunks changed. It sets `set -euo pipefail` and `PYTORCH_CUDA_ALLOC_CONF=expandable_segments:True`.
- **Server:** `/dense` is unchanged by default. With `briefs=1` it returns `{"results": <the same top-k chunk rows>, "briefs": <up to k item hits whose parent chunk is not already in results>}`, so turning briefs on can never remove a chunk hit. The layer is held as f16 and scored in 2M-row blocks. Env `BRIEFS=0` in `run_server.sl` disables it; `BRIEF_YEARS=1910-1919` loads only those years if memory is short.
- **Client:** `dp_search.py dense` asks for briefs by default and prints the chunk hits first, unchanged, then a `# --- brief items ---` block. Pass `--no-briefs` for chunk results only. `run_spec.py` does not request briefs.
- **Why it's worth it:** in the 1903 test at k=40 per query, chunk search plus brief items found 29 vs 23 of 42 pilot conflicts, 67 vs 58 of 127 v2 conflicts, and 3 vs 0 of 4 Smith County reports (details in `rounds/brief_test_1903/`).

## Searching on Longleaf

Use the search server for interactive work and agent runs. Use a spec file when you have dozens of queries at once. Use `search_articles.py query` for a quick check after a rebuild. The search scripts live in `/work/users/n/c/ncaren/klansmen/`, copied from `dangerouspress-klansmen/scripts/`.

| Way | Start-up | Best for | Output |
| --- | --- | --- | --- |
| Search server + `dp_search.py` | About 5 minutes to load, then seconds per query | Interactive work, agents, audit trail | Compact lines or full JSON rows |
| `run_spec.py` through the server | None once the server is up | Many regex patterns and dense queries, logged | JSONL file of hits, resumable |
| `ll_search.py` batch spec | One SLURM job per spec | The same, when the server is down | JSONL file of hits |
| `search_articles.py query` | 1–2 minutes per call | Smoke tests | Top-k printed to stdout |

### SSH access

The Mac's `~/.ssh/id_ed25519.pub` is installed on Longleaf, so non-interactive `ssh longleaf` (and therefore `dp_search.py`) works without a Duo prompt and survives WiFi drops. If it ever starts asking for Duo again, open a control master with `! ssh -fN longleaf` and retry.

### Search server (recommended)

Start it on a compute node with `cd /work/users/n/c/ncaren/klansmen && sbatch run_server.sl`. It needs 16 CPUs and 200 GB for 12 hours; the chunk index alone needed 140 GB, and the brief layer's 14M f16 vectors add about 29 GB plus scoring buffers. When the log `server_<jobid>.out` prints `ready`, the node and port are in `server_address.txt`. From the Mac, query it through the `longleaf` SSH alias. Options go after the mode and its argument:

```
python scripts/dp_search.py health
python scripts/dp_search.py dense "mass meeting to protest The Birth of a Nation" --k 20 --date-min 1905-01-01 --date-max 1930-12-31 --caller manual
python scripts/dp_search.py dense "streetcar boycott" --k 20 --no-briefs --caller manual
python scripts/dp_search.py regex "birth\s+of\s+a\s+nat[il1]on" --limit 100 --paper chicago-defender --caller manual
python scripts/dp_search.py context <chunk_id> --radius 1
python scripts/dp_search.py chunks <id1>,<id2>
```

Add `--full` for full JSON rows, which you need when quoting or citing a chunk. Add `--save hits.jsonl` to append rows to a file. Every dense and regex call is logged to `klansmen/search_log.jsonl` with its `--caller` tag (in `params.caller`) and, for dense calls, the brief items' parent chunk IDs (`brief_chunk_ids`). Always pass a meaningful caller. That log is the audit trail for the methods section; copy it into `logs/` from time to time (the latest copy is `logs/search_log_2026-10-11.jsonl`).

### Spec files with `run_spec.py`

Write a JSON spec and run it locally against the server:

```
python scripts/run_spec.py rounds/disc1/spec.json rounds/disc1/disc1_hits.jsonl --caller disc1-sweep
```

The spec format is shared with `ll_search.py`:

```
{"date_min": "1905-01-01", "date_max": "1930-12-31",
 "regex": {"klan": "k+u+\s*k+l+u+x"},
 "queries": ["Klan parade in the city", "protest against the Klan"], "top_k": 50,
 "context_ids": [], "radius": 1}
```

Each output row carries `found_by` (`regex:<name>`, `dense:<i>`, or `context`), plus `score` and `rank` for dense hits. `run_spec.py` is resumable: it skips any regex name or query index already in the output file. If the server is down, copy the spec to `klansmen/` and run `sbatch run_ll_job.sl spec.json hits.jsonl` instead (this route is not logged).

### Interactive one-offs

For ad hoc work in a shell, run `srun -p general --mem=110g -c 16 --pty bash`. Then activate the environment:

```
module load anaconda/2024.02 && eval "$(conda shell.bash hook)"
conda activate /work/users/n/c/ncaren/envs/topicmodels-embed
export PYTHONNOUSERSITE=1 HF_HOME=/work/users/n/c/ncaren/hf_cache HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1
python /work/users/n/c/ncaren/newspaper-ocr/search_articles.py query "streetcar boycott" --k 10
```

## Troubleshooting and gotchas

| Symptom | Cause | Fix |
| --- | --- | --- |
| Embed tasks show COMPLETED but no vectors or markers appear | Python crashed at import, and the script has no `set -e` | Check `.embed_complete_*` markers and `grep -l Traceback`, not `sacct` |
| `transformers` import fails with boto3 or urllib3 errors | Packages in `~/.local` shadow the conda env | `export PYTHONNOUSERSITE=1` (now set in `run_embed.sl`, `run_index.sl` and `run_briefs.sl`) |
| Embed tasks finish in seconds and log "already complete" | Old `.embed_complete_N` markers survived (the build step normally deletes them) | `rm -f embeddings/.embed_complete_*`, then resubmit the array |
| Brief task fails with CUDA out of memory | Very long items (tables, legal notices) at a large batch size | Keep batch 32 and max_seq 512 in `build_briefs.py`; rerun the array, since finished years skip |
| Model download hangs or fails on a compute node | Compute nodes cannot reach Hugging Face | Keep `HF_HUB_OFFLINE=1` and `TRANSFORMERS_OFFLINE=1`. Download the model once on a login node with `HF_HOME=$WORK/hf_cache`. |
| Search returns old results after a rebuild | The server loaded the old matrix into RAM | `scancel` the `dp_search` job and resubmit `run_server.sl` |
| Saved hits point at the wrong text after a rebuild | They were stored by `row` | Re-look them up by `chunk_id` |
| Server dies while loading, or never prints `ready` | Not enough memory for chunks plus briefs | Check `server_<jobid>.out`; keep `--mem=200g` or set `BRIEF_YEARS` to a narrower range |
| A search job crashes with a bus error during a rebuild | `np.save` overwrote `vectors.f16.npy` while `ll_search.py` had it memory-mapped | Do not run searches while `ocr_index` is running |
| `dp_search.py` reports "server unreachable" | No server running, or a stale `server_address.txt` | `squeue -u ncaren -n dp_search`. If nothing is listed, start the server. |
| `ssh longleaf` asks for Duo or hangs | The key login failed | `! ssh -fN longleaf` |
| Regex call times out (300 s) | The pattern is too broad over the full corpus | Narrow it with `--date-min`/`--date-max` or `--paper` |
| Index row count is lower than "unique by content hash" | Some embed tasks failed or hit the wall-time limit | Resubmit the missing embed tasks, then the index. Only the missing chunks get re-sharded. |

Two smaller things are worth knowing. `vectors/` grows with every pass and is never pruned. Superseded vectors stay on disk but are dropped from the index. BM25 is off (`--no-bm25`) because its scoring loop is O(N) per query, so the `--hybrid` flag will fail on this index.
