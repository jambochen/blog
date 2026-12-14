# Builds the same 100-folder tree as files-bench.R, as input for the tar and
# Explorer-copy steps. A file instead of `Rscript -e` so no shell quoting is involved.
# Usage: Rscript make-tree.R <dir> <nfiles> <bytes>
args <- commandArgs(trailingOnly = TRUE)
p <- args[1]
n <- as.integer(args[2])
x <- as.raw(sample(0:255, as.integer(args[3]), TRUE))
dir.create(p, FALSE, recursive = TRUE)
for (d in sprintf("d%03d", 0:99)) dir.create(file.path(p, d), FALSE)
for (i in seq_len(n)) writeBin(x, file.path(p, sprintf("d%03d", i %% 100), sprintf("f%06d.bin", i)))
