#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["numpy", "pandas", "pyarrow", "openai"]
# ///
"""
Topic guides, step 1b: semantic recall from the front-page article embeddings.

The dangerouspress-frontpages repo holds ~457K article-segmented FRONT pages with
OpenAI text-embedding-3-small vectors. They were built from an older OCR run, so we
use them only to find (paper, date) front pages; candidates.py later re-reads the
current OCR from R2. This catches articles that never say "Brownsville" (or where OCR
mangled it) but are clearly about the topic.

Usage:
    cd workers
    uv run scripts/guides/embed_harvest.py guides/brownsville [--top-k 150]
Requires OPENAI_API_KEY. Output: guides/<slug>/work/embed_hits.jsonl
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd
from openai import OpenAI

FRONTPAGES = Path.home() / "GitHub" / "dangerouspress-frontpages" / "data"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("topic_dir", type=Path)
    ap.add_argument("--top-k", type=int, default=150)
    args = ap.parse_args()
    topic = json.loads((args.topic_dir / "topic.json").read_text())

    corpus = pd.read_parquet(FRONTPAGES / "corpus_articles.parquet")
    emb = np.load(FRONTPAGES / "embeddings_articles_s42_1.0.npy", mmap_mode="r")
    assert len(corpus) == emb.shape[0], "embeddings not aligned with corpus_articles"
    in_range = ((corpus["date"] >= topic["date_from"]) & (corpus["date"] <= topic["date_to"])).to_numpy()
    idx = np.flatnonzero(in_range)
    sub = np.asarray(emb[idx], dtype=np.float32)
    sub /= np.linalg.norm(sub, axis=1, keepdims=True) + 1e-8
    print(f"{len(idx)} front-page articles in range")

    client = OpenAI()
    qs = topic["embed_queries"]
    qv = np.array([d.embedding for d in client.embeddings.create(model="text-embedding-3-small", input=qs).data],
                  dtype=np.float32)
    qv /= np.linalg.norm(qv, axis=1, keepdims=True)
    sims = sub @ qv.T  # (n_articles, n_queries)

    hits: dict[int, dict] = {}
    for j, q in enumerate(qs):
        for i in np.argsort(-sims[:, j])[: args.top_k]:
            row = corpus.iloc[idx[i]]
            rec = hits.setdefault(int(idx[i]), {
                "paper": row["paper"], "date": row["date"], "page": 1,
                "old_headline": row["headline"], "old_text": row["text"][:3000],
                "embed_queries": [], "embed_score": 0.0,
            })
            rec["embed_queries"].append(q)
            rec["embed_score"] = max(rec["embed_score"], round(float(sims[i, j]), 4))

    out = args.topic_dir / "work" / "embed_hits.jsonl"
    out.parent.mkdir(parents=True, exist_ok=True)
    with out.open("w") as f:
        for rec in sorted(hits.values(), key=lambda r: (r["date"], r["paper"])):
            f.write(json.dumps(rec) + "\n")
    print(f"{len(hits)} unique articles -> {out}")


if __name__ == "__main__":
    main()
