#!/bin/bash
#SBATCH -J dp_bursts
#SBATCH -p general
#SBATCH -n 1
#SBATCH -c 16
#SBATCH --mem=120g
#SBATCH -t 03:00:00
#SBATCH -o bursts_%j.out
# Copy bursts.py and this file to /work/users/n/c/ncaren/topic-guides/ and sbatch from there.
# About 10 minutes. Reads embeddings/articles_current.parquet; safe during an index rebuild.
module purge
module load anaconda/2024.02
eval "$(conda shell.bash hook)"
conda activate /work/users/n/c/ncaren/envs/topicmodels-embed
export PYTHONNOUSERSITE=1
cd /work/users/n/c/ncaren/topic-guides
python bursts.py
