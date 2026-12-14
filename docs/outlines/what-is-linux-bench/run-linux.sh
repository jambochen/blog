#!/usr/bin/env bash
# Linux half of experiments A–F. Windows half: run-windows.ps1.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
res="$here/results/linux"
mkdir -p "$res"

{
  uname -a; cat /etc/os-release | head -2; lscpu | grep -E 'Model name|^CPU\(s\)'
  findmnt -no SOURCE,FSTYPE,OPTIONS /; findmnt -no SOURCE,FSTYPE /dev/shm
  Rscript --version 2>&1 | head -1; tar --version | head -1
} > "$res/system.txt"

# BLAS: Ubuntu's OpenBLAS (default here) vs the reference BLAS that also ships
# with Debian/Ubuntu — the same kind of BLAS CRAN's Windows build uses.
# libR links libblas and OpenBLAS's LAPACK directly, so LD_LIBRARY_PATH is
# ignored; preloading both reference libraries interposes every BLAS/LAPACK call.
Rscript "$here/r-bench.R" "$res/r.csv" linux-openblas 3
LD_PRELOAD="/usr/lib/x86_64-linux-gnu/blas/libblas.so.3 /usr/lib/x86_64-linux-gnu/lapack/liblapack.so.3" \
  Rscript "$here/r-bench.R" "$res/r.csv" linux-refblas 3

# Small files on ext4 (the system SSD) and tmpfs (RAM): if they are close,
# the SSD model is not what sets the time.
for target in "$HOME/.cache/what-is-linux-io:linux-ext4" "/dev/shm/what-is-linux-io:linux-tmpfs"; do
  dir=${target%%:*}; label=${target##*:}
  mkdir -p "$dir"
  Rscript "$here/files-bench.R" "$dir" "$res/files.csv" "$label" 50000 4096 3
  # tar extraction of the same 50k files
  Rscript -e 'p <- file.path(commandArgs(TRUE)[1], "tarsrc"); dir.create(p, FALSE)
    x <- as.raw(sample(0:255, 4096, TRUE))
    for (i in 1:50000) { d <- file.path(p, sprintf("d%03d", i %% 100)); dir.create(d, FALSE); writeBin(x, file.path(d, sprintf("f%06d.bin", i))) }' "$dir"
  tar -cf "$dir/files.tar" -C "$dir/tarsrc" .
  rm -rf "$dir/tarsrc"
  for r in 1 2 3; do
    rm -rf "$dir/untar"; mkdir "$dir/untar"; sync
    s=$(date +%s.%N); tar -xf "$dir/files.tar" -C "$dir/untar"; e=$(date +%s.%N)
    echo "$label,untar,50000,4096,$r,$(echo "$e - $s" | bc)" >> "$res/files.csv"
    echo "$label untar rep $r $(echo "$e - $s" | bc) s"
  done
  rm -rf "$dir"
done
