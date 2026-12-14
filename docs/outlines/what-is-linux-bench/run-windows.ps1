<#
Windows half of experiments A-F for the "what is Linux" post.
Linux half: run-linux.sh. Both run r-bench.R and files-bench.R unchanged.

Run in an elevated Windows PowerShell (Run as administrator):
  powershell -ExecutionPolicy Bypass -File .\run-windows.ps1

Without admin, the Defender-exclusion and Dev Drive runs are skipped.
Results go to .\results\windows\ ; copy that folder back to Linux.

The first PSOCK run may raise a Windows Firewall prompt for Rscript;
allowing private networks is enough (workers only talk over localhost).
#>
param(
  [int]$Reps = 3,
  [int]$NFiles = 50000,
  [int]$Bytes = 4096,
  # Plain NTFS folder; kept out of the user profile so OneDrive is not involved.
  [string]$NtfsDir = "C:\wil-io",
  # Letter of an existing Dev Drive; if empty, a temporary VHDX Dev Drive is made.
  [string]$DevDriveLetter = "",
  [int]$DevDriveSizeGB = 20,
  [switch]$SkipR,
  # Skip the reference-BLAS R run (e.g. to redo only the OpenBLAS run).
  [switch]$SkipRefBlas,
  [switch]$SkipFiles,
  [switch]$SkipExplorer
)

$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$res = Join-Path $here "results\windows"
New-Item -ItemType Directory -Force $res | Out-Null
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
           ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

function Log($msg) { Write-Host ("[{0:HH:mm:ss}] {1}" -f (Get-Date), $msg) -ForegroundColor Cyan }
# A failed Rscript only prints to the console; stop so later steps don't run on missing input.
function Assert-R($what) { if ($LASTEXITCODE -ne 0) { throw "Rscript failed ($what), exit code $LASTEXITCODE" } }
# Rows a label left in a CSV, to catch a run that exited early but wrote nothing.
function Get-Rows($csv, $label) {
  if (-not (Test-Path $csv)) { return 0 }
  return @(Import-Csv $csv | Where-Object label -eq $label).Count
}

foreach ($f in "r-bench.R", "files-bench.R", "make-tree.R", "blas-check.R") {
  if (-not (Test-Path (Join-Path $here $f))) { throw "$f must sit next to run-windows.ps1 (copy the whole folder)" }
}
Start-Transcript -Path (Join-Path $res "run.log") -Append | Out-Null

# ---------------------------------------------------------------- R location
$rRoot = Get-ChildItem "C:\Program Files\R" -Directory -Filter "R-4.6.1" -ErrorAction SilentlyContinue |
         Select-Object -First 1
if (-not $rRoot) {
  $rRoot = Get-ChildItem "C:\Program Files\R" -Directory -Filter "R-*" | Sort-Object Name | Select-Object -Last 1
  Write-Warning "R 4.6.1 not found; using $($rRoot.Name). Linux runs R 4.6.1."
}
$rscript = Join-Path $rRoot.FullName "bin\x64\Rscript.exe"

# ---------------------------------------------------------------- system info
Log "Recording system info"
$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$info = @()
$info += "Windows: $($cv.ProductName) $($cv.DisplayVersion) build $($cv.CurrentBuild).$($cv.UBR)"
$info += "CPU: " + (Get-CimInstance Win32_Processor | Select-Object -First 1).Name
$info += "RAM GB: " + [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
$info += "Disks: " + ((Get-PhysicalDisk | ForEach-Object { "$($_.FriendlyName) ($($_.MediaType))" }) -join "; ")
$info += "C: file system: " + (Get-Volume -DriveLetter C).FileSystem
$info += "Power scheme: " + (powercfg /getactivescheme)
$info += "R: $rscript"
$info += "Admin: $isAdmin"
try {
  $mp = Get-MpComputerStatus
  $info += "Defender real-time: $($mp.RealTimeProtectionEnabled); AM running mode: $($mp.AMRunningMode)"
} catch { $info += "Defender status unavailable: $_" }
$info += "tar: " + ((& tar.exe --version) | Select-Object -First 1)
$info | Set-Content -Encoding UTF8 (Join-Path $res "system.txt")
# Minifilters attached to the file system: the layer every file open passes through.
if ($isAdmin) { fltmc filters | Set-Content -Encoding UTF8 (Join-Path $res "fltmc-filters.txt")
                fltmc instances | Set-Content -Encoding UTF8 (Join-Path $res "fltmc-instances.txt") }
fsutil devdrv query 2>&1 | Set-Content -Encoding UTF8 (Join-Path $res "devdrv-query.txt")

# ---------------------------------------------------------------- R: experiments A-C
function Get-OpenBlasR {
  # Copy the R tree and swap in OpenBLAS there, so the installed R is untouched.
  $dst = Join-Path $env:TEMP "R-openblas"
  $ver = Join-Path $dst "openblas-version.txt"
  # A copy left by an earlier run is reused; carry its version note into these results.
  if ((Test-Path (Join-Path $dst "bin\x64\Rscript.exe")) -and (Test-Path $ver)) {
    Copy-Item $ver $res -Force
    return $dst
  }
  Remove-Item $dst -Recurse -Force -ErrorAction SilentlyContinue
  Log "Copying R to $dst"
  Copy-Item $rRoot.FullName $dst -Recurse -Force

  Log "Downloading OpenBLAS (latest GitHub release, x64 LP64 build)"
  $rel = Invoke-RestMethod "https://api.github.com/repos/OpenMathLib/OpenBLAS/releases/latest" `
           -Headers @{ "User-Agent" = "bench-script" }
  # The _x64_64 asset uses 64-bit integers, which R's BLAS interface does not.
  $asset = $rel.assets | Where-Object { $_.name -match '[-_]x64\.zip$' } | Select-Object -First 1
  if (-not $asset) { throw "No x64 OpenBLAS zip in release $($rel.tag_name)" }
  $zip = Join-Path $env:TEMP $asset.name
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip
  $ex = Join-Path $env:TEMP "openblas-x64"
  Remove-Item $ex -Recurse -Force -ErrorAction SilentlyContinue
  Expand-Archive $zip $ex
  $dll = Get-ChildItem $ex -Recurse -Filter "libopenblas.dll" | Select-Object -First 1
  $bin = Join-Path $dst "bin\x64"
  # Runtime DLLs next to libopenblas.dll (if any) must sit beside Rblas.dll too.
  Get-ChildItem $dll.DirectoryName -Filter *.dll | Where-Object Name -ne "libopenblas.dll" |
    Copy-Item -Destination $bin -Force
  Copy-Item $dll.FullName (Join-Path $bin "Rblas.dll") -Force
  Copy-Item $dll.FullName (Join-Path $bin "Rlapack.dll") -Force
  "OpenBLAS $($rel.tag_name) ($($asset.name)) as Rblas.dll and Rlapack.dll" |
    Set-Content -Encoding UTF8 $ver
  Copy-Item $ver $res -Force
  return $dst
}

function Test-RBlas($rs) {
  $out = & $rs (Join-Path $here "blas-check.R")
  Assert-R "blas-check.R"
  return $out
}

if (-not $SkipR) {
  Log "R benchmark: CRAN build with its own reference Rblas.dll"
  if (-not $SkipRefBlas) {
    & $rscript (Join-Path $here "r-bench.R") (Join-Path $res "r.csv") "win-refblas" $Reps
    Assert-R "r-bench.R win-refblas"
    Log ("win-refblas rows in r.csv: {0}" -f (Get-Rows (Join-Path $res "r.csv") "win-refblas"))
  }

  $ok = $false
  try {
    $rOb = Get-OpenBlasR
    $rsOb = Join-Path $rOb "bin\x64\Rscript.exe"
    $a = (Test-RBlas $rscript) -split ' '
    $b = (Test-RBlas $rsOb) -split ' '
    "ref: $a`nopenblas: $b" | Set-Content -Encoding UTF8 (Join-Path $res "blas-check.txt")
    $same = ([math]::Abs([double]$a[0] - [double]$b[0]) -lt 1e-3 * [math]::Abs([double]$a[0])) -and
            ([math]::Abs([double]$a[1] - [double]$b[1]) -lt 1e-3 * [math]::Abs([double]$a[1]) + 1e-6)
    $faster = [double]$b[2] -lt 0.5 * [double]$a[2]
    if ($same -and $faster) { $ok = $true } else {
      Write-Warning "OpenBLAS check failed (same=$same faster=$faster); see blas-check.txt" }
  } catch { Write-Warning "OpenBLAS setup failed: $_" }
  if ($ok) {
    Log "R benchmark: same R with OpenBLAS"
    & $rsOb (Join-Path $here "r-bench.R") (Join-Path $res "r.csv") "win-openblas" $Reps
    Assert-R "r-bench.R win-openblas"
    Log ("win-openblas rows in r.csv: {0}" -f (Get-Rows (Join-Path $res "r.csv") "win-openblas"))
  }
}

# ---------------------------------------------------------------- files: experiments D-F
function Invoke-Untar($dir, $label) {
  # Build the archive with the same layout as on Linux, then time tar.exe extraction.
  $src = Join-Path $dir "tarsrc"
  & $rscript (Join-Path $here "make-tree.R") $src $NFiles $Bytes
  Assert-R "make-tree.R"
  $tarFile = Join-Path $dir "files.tar"
  & tar.exe -cf $tarFile -C $src .
  Remove-Item $src -Recurse -Force
  for ($r = 1; $r -le $Reps; $r++) {
    $out = Join-Path $dir "untar"
    Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue
    New-Item -ItemType Directory $out | Out-Null
    $t = Measure-Command { & tar.exe -xf $tarFile -C $out }
    "$label,untar,$NFiles,$Bytes,$r,$($t.TotalSeconds)" | Add-Content (Join-Path $res "files.csv")
    Log ("{0} untar rep {1} {2:N3} s" -f $label, $r, $t.TotalSeconds)
  }
  Remove-Item $out, $tarFile -Recurse -Force
}

function Invoke-ExplorerCopy($dir, $label) {
  # Shell.Application.CopyHere goes through Explorer's own copy engine,
  # the same path as drag-and-drop; it returns at once, so poll the count.
  $src = Join-Path $dir "excopy-src"
  & $rscript (Join-Path $here "make-tree.R") $src $NFiles $Bytes
  Assert-R "make-tree.R"
  $shell = New-Object -ComObject Shell.Application
  for ($r = 1; $r -le $Reps; $r++) {
    $dst = Join-Path $dir "excopy-dst$r"
    New-Item -ItemType Directory $dst -Force | Out-Null
    $sw = [Diagnostics.Stopwatch]::StartNew()
    # 4 = no progress dialog, 16 = yes to all, 1024 = no error UI
    $shell.NameSpace($dst).CopyHere($src, 4 + 16 + 1024)
    $target = Join-Path $dst "excopy-src"
    do {
      Start-Sleep -Milliseconds 200
      $n = 0
      if (Test-Path $target) { $n = [IO.Directory]::EnumerateFiles($target, "*", "AllDirectories") | Measure-Object | Select-Object -ExpandProperty Count }
    } while ($n -lt $NFiles -and $sw.Elapsed.TotalMinutes -lt 30)
    $sw.Stop()
    "$label,explorer-copy,$NFiles,$Bytes,$r,$($sw.Elapsed.TotalSeconds)" | Add-Content (Join-Path $res "files.csv")
    Log ("{0} explorer-copy rep {1} {2:N3} s" -f $label, $r, $sw.Elapsed.TotalSeconds)
    Remove-Item $dst -Recurse -Force
  }
  Remove-Item $src -Recurse -Force
}

function Invoke-FilesBench($dir, $label) {
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
  New-Item -ItemType Directory $dir -Force | Out-Null
  Log "Small files: $label in $dir"
  & $rscript (Join-Path $here "files-bench.R") $dir (Join-Path $res "files.csv") $label $NFiles $Bytes $Reps
  Assert-R "files-bench.R $label"
  Invoke-Untar $dir $label
  if (-not $SkipExplorer) { Invoke-ExplorerCopy $dir $label }
  Remove-Item $dir -Recurse -Force -ErrorAction SilentlyContinue
}

if (-not $SkipFiles) {
  # D/F: plain NTFS with Defender real-time scanning as shipped.
  Invoke-FilesBench $NtfsDir "win-ntfs"

  if ($isAdmin) {
    # E: the same folder excluded from Defender real-time scanning,
    # so only the scan differs from the run above. Removed again afterwards.
    Add-MpPreference -ExclusionPath $NtfsDir
    try { Invoke-FilesBench $NtfsDir "win-ntfs-excluded" }
    finally { Remove-MpPreference -ExclusionPath $NtfsDir }

    # E: Dev Drive (ReFS + Defender performance mode).
    $madeVhd = $null
    try {
      if (-not $DevDriveLetter) {
        $madeVhd = "C:\wil-devdrive.vhdx"
        Log "Creating a temporary $DevDriveSizeGB GB Dev Drive at $madeVhd"
        $dp = @"
create vdisk file="$madeVhd" maximum=$($DevDriveSizeGB * 1024) type=expandable
select vdisk file="$madeVhd"
attach vdisk
convert gpt
create partition primary
"@
        $dpFile = Join-Path $env:TEMP "wil-devdrive.txt"
        $dp | Set-Content -Encoding ASCII $dpFile
        diskpart /s $dpFile | Out-Null
        $disk = Get-DiskImage -ImagePath $madeVhd | Get-Disk
        $part = Get-Partition -DiskNumber $disk.Number | Where-Object Type -eq "Basic" | Select-Object -First 1
        $part | Add-PartitionAccessPath -AssignDriveLetter
        $DevDriveLetter = (Get-Partition -DiskNumber $disk.Number -PartitionNumber $part.PartitionNumber).DriveLetter
        Format-Volume -DriveLetter $DevDriveLetter -DevDrive -NewFileSystemLabel "wil-dev" -Confirm:$false | Out-Null
      }
      fsutil devdrv query "${DevDriveLetter}:" 2>&1 |
        Set-Content -Encoding UTF8 (Join-Path $res "devdrv-query-volume.txt")
      Invoke-FilesBench "${DevDriveLetter}:\wil-io" "win-devdrive"
    } catch { Write-Warning "Dev Drive run failed: $_" }
    finally {
      if ($madeVhd -and (Test-Path $madeVhd)) {
        Dismount-DiskImage -ImagePath $madeVhd | Out-Null
        Remove-Item $madeVhd -Force
      }
    }
  } else {
    Write-Warning "Not elevated: skipping Defender exclusion and Dev Drive runs."
  }
}

Log "Done. Copy $res back to the Linux side."
Stop-Transcript | Out-Null
