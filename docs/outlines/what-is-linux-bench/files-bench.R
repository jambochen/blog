# Small-file IO with the same R loop on both systems, so per-file cost
# differences come from the OS and file system, not the tool.
# Usage: Rscript files-bench.R <workdir> <out.csv> <label> [nfiles] [bytes] [reps]
args <- commandArgs(trailingOnly = TRUE)
root <- args[1]
out <- args[2]
label <- args[3]
nfiles <- if (length(args) >= 4) as.integer(args[4]) else 50000L
bytes <- if (length(args) >= 5) as.integer(args[5]) else 4096L
reps <- if (length(args) >= 6) as.integer(args[6]) else 3L

time_it <- function(expr) unname(system.time(expr)["elapsed"])
payload <- as.raw(sample(0:255, bytes, TRUE))
# 100 subfolders, like a dataset or a node_modules tree
names_rel <- file.path(sprintf("d%03d", seq_len(nfiles) %% 100),
                       sprintf("f%06d.bin", seq_len(nfiles)))

rows <- list()
add <- function(step, r, t) {
  rows[[length(rows) + 1]] <<- data.frame(label = label, step = step,
    nfiles = nfiles, bytes = bytes, rep = r, seconds = t)
  cat(sprintf("%-14s %-8s rep %d  %8.3f s\n", label, step, r, t))
}

for (r in seq_len(reps)) {
  src <- file.path(root, sprintf("src%d", r))
  dst <- file.path(root, sprintf("dst%d", r))
  unlink(c(src, dst), recursive = TRUE)
  paths <- file.path(src, names_rel)

  add("create", r, time_it({
    for (d in unique(dirname(paths))) dir.create(d, recursive = TRUE)
    for (p in paths) writeBin(payload, p)
  }))
  add("stat", r, time_it(file.info(list.files(src, recursive = TRUE,
                                              full.names = TRUE))))
  add("read", r, time_it(for (p in paths) readBin(p, "raw", bytes)))
  add("copy", r, time_it({
    dir.create(dst)
    file.copy(file.path(src, sprintf("d%03d", 0:99)), dst, recursive = TRUE)
  }))
  add("delete", r, time_it(unlink(c(src, dst), recursive = TRUE)))
}

res <- do.call(rbind, rows)
write.table(res, out, sep = ",", row.names = FALSE,
  col.names = !file.exists(out), append = file.exists(out))
