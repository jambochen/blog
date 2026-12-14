# Prints checksums from both BLAS builds and a matmul time, to confirm the
# swapped Rblas.dll is loaded and gives the same numbers. A file rather than
# `Rscript -e`, because Windows PowerShell 5.1 strips the quotes in -e code.
set.seed(1)
m <- matrix(rnorm(4e6), 2000)
t <- system.time(x <- m %*% m)[3]
cat(sprintf("%.6f %.6f %.3f\n", sum(x), sum(solve(m[1:500, 1:500])), t))
