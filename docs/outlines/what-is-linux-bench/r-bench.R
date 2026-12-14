# Same script on Linux and Windows so the R code under test is identical;
# only the OS, BLAS and parallel backend differ.
# Usage: Rscript r-bench.R <out.csv> <label> [reps]
args <- commandArgs(trailingOnly = TRUE)
out <- args[1]
label <- args[2]
reps <- if (length(args) >= 3) as.integer(args[3]) else 3L

time_it <- function(expr) unname(system.time(expr)["elapsed"])

set.seed(1)
n <- 2000L
A <- matrix(rnorm(n * n), n)
B <- matrix(rnorm(n * n), n)
S <- crossprod(matrix(rnorm(n * n), n)) + diag(n)
M1 <- matrix(rnorm(1000 * 1000), 1000)
df <- data.frame(g = sample(1e4, 2e6, TRUE), x = rnorm(2e6))
words <- sprintf("id_%07d", sample(1e7, 1e6))

tasks <- list(
  matmul   = list(kind = "matrix", f = function() A %*% B),
  solve    = list(kind = "matrix", f = function() solve(S)),
  svd      = list(kind = "matrix", f = function() svd(M1)),
  loop     = list(kind = "plain", f = function() {
    s <- 0
    for (i in 1:2e7) s <- s + i %% 7
    s
  }),
  sapply   = list(kind = "plain", f = function() sapply(1:1e6, function(i) i * 2 + 1)),
  groupby  = list(kind = "plain", f = function() {
    tapply(df$x, df$g, mean)
    df[order(df$g, df$x), ]
  }),
  strings  = list(kind = "plain", f = function() gsub("_0+", "-", paste0(words, "x"))),
  lm_small = list(kind = "plain", f = function() {
    for (i in 1:2000) lm(x ~ g, data = df[1:500, ])
  })
)

rows <- list()
for (name in names(tasks)) {
  for (r in seq_len(reps)) {
    t <- time_it(tasks[[name]]$f())
    rows[[length(rows) + 1]] <- data.frame(label = label, task = name,
      kind = tasks[[name]]$kind, rep = r, seconds = t)
    cat(sprintf("%-10s %-8s rep %d  %8.3f s\n", label, name, r, t))
  }
}

# Parallel: the same 400 bootstrap fits over a ~160 MB object.
# fork workers inherit `big`; PSOCK workers must receive it over a socket.
library(parallel)
big <- data.frame(y = rnorm(1e7), x = rnorm(1e7))
boot <- function(i) {
  idx <- sample.int(nrow(big), 1e4)
  coef(lm(y ~ x, data = big[idx, ]))
}
workers <- 8L
par_tasks <- list(
  psock = function() {
    cl <- makeCluster(workers, type = "PSOCK")
    on.exit(stopCluster(cl))
    clusterExport(cl, "big", envir = environment())
    parLapply(cl, 1:400, boot)
  }
)
if (.Platform$OS.type == "unix") {
  par_tasks$fork <- function() mclapply(1:400, boot, mc.cores = workers)
}
for (name in names(par_tasks)) {
  for (r in seq_len(reps)) {
    t <- time_it(par_tasks[[name]]())
    rows[[length(rows) + 1]] <- data.frame(label = label, task = name,
      kind = "parallel", rep = r, seconds = t)
    cat(sprintf("%-10s %-8s rep %d  %8.3f s\n", label, name, r, t))
  }
}

res <- do.call(rbind, rows)
write.table(res, out, sep = ",", row.names = FALSE,
  col.names = !file.exists(out), append = file.exists(out))

info <- sub("\\.csv$", "-session.txt", out)
sink(info, append = TRUE)
cat("==== ", label, "\n")
print(sessionInfo())
print(extSoftVersion())
print(La_library())
sink()
