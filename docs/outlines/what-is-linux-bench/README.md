# 〈什麼是 Linux〉的實驗腳本

兩邊跑同一份 `r-bench.R` 與 `files-bench.R`（R 4.6.1），同一台 i7-12700K。
Ubuntu 在 WD SN750（ext4），Windows 在 Crucial P3 Plus（NTFS），硬碟不同；
Linux 另外在 tmpfs 上跑一次，看硬碟的影響有多大。

| 實驗 | Linux（`run-linux.sh`，已跑） | Windows（`run-windows.ps1`） |
|---|---|---|
| A/B R 與 BLAS | `linux-openblas`、`linux-refblas`（LD_PRELOAD 參考 BLAS/LAPACK） | `win-refblas`（CRAN 內附 Rblas.dll）、`win-openblas`（複製一份 R，換成 OpenBLAS） |
| C 矩陣／非矩陣 | `kind` 欄：matrix、plain、parallel | 同左；Windows 只有 PSOCK |
| D/F 小檔案、命令列 | `linux-ext4`、`linux-tmpfs` | `win-ntfs` |
| E Defender | — | `win-ntfs-excluded`（排除清單）、`win-devdrive`（暫時建一個 VHDX Dev Drive） |
| 檔案總管 | — | 每個條件的 `explorer-copy`（Shell.Application.CopyHere） |

## 在 Windows 上執行

1. 把整個 `what-is-linux-bench` 資料夾複製到 Windows（例如 `C:\what-is-linux-bench`）。
2. 以系統管理員身分開 Windows PowerShell，`cd` 到該資料夾：

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\run-windows.ps1
   ```

   第一次跑 PSOCK 時防火牆可能跳出 Rscript 的提示，允許私人網路即可。
   要分開跑可加 `-SkipR`、`-SkipFiles`、`-SkipExplorer`；已有 Dev Drive 時加 `-DevDriveLetter D`。
3. 跑完把 `results\windows\` 帶回 Linux，放到本資料夾的 `results/windows/`。

腳本會：下載最新的 OpenBLAS x64 版到 `%TEMP%`（不改動已安裝的 R）、暫時把 `C:\wil-io` 加進 Defender 排除清單（跑完移除）、
建立再刪除 `C:\wil-devdrive.vhdx`，並把 `fltmc filters` 的輸出存下來（可作為圖 2 的真實資料）。
