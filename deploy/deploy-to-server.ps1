<#
.SYNOPSIS
    本地直接部署到生产服务器（tar + ssh，不依赖 GitHub Actions、不需要本机 rsync）。

.DESCRIPTION
    1. 先枚举要部署的文件清单（跳过依赖目录、构建产物、密钥、本机运行产物），
       再用 tar --files-from 打包。这样即使仓库里存在无权访问的目录也不会整包失败。
    2. 备份服务器上现有的源码目录到 /root/backups/。
    3. scp 上传后解包到 /opt/everlong（不删除服务器上的 .env / node_modules / watchapp/sign）。
    4. 默认继续执行服务器上的 deploy.sh（pnpm 安装+前端构建+uv sync+迁移+重启服务）。

    服务器上的 backend/.env、apps/frontend/.env、watchapp/sign/、node_modules/ 不会被覆盖，
    它们是生产环境独有的资产。

    与 CI（.github/workflows/deploy.yml）的差异：CI 用 rsync --delete，本地同步不删远端文件。
    因此重命名/删除过的源码文件会残留在服务器上（不影响运行，除非同名冲突）。

.PARAMETER DryRun
    只打包并校验，不上传、不改服务器。

.PARAMETER SyncOnly
    只同步代码，不执行 deploy.sh。

.EXAMPLE
    pwsh -File deploy/deploy-to-server.ps1 -DryRun
    pwsh -File deploy/deploy-to-server.ps1
    pwsh -File deploy/deploy-to-server.ps1 -SyncOnly
#>
[CmdletBinding()]
param(
    [string]$ServerHost = '8.130.29.119',
    [string]$RemoteUser = 'root',
    [string]$RemoteDir  = '/opt/everlong',
    [string]$KeyPath    = (Join-Path $HOME '.ssh\ev_deploy2'),
    [switch]$DryRun,
    [switch]$SyncOnly
)

$ErrorActionPreference = 'Stop'

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $RepoRoot 'deploy.sh'))) {
    throw "找不到仓库根目录（期望存在 deploy.sh）：$RepoRoot"
}
if (-not (Test-Path $KeyPath)) {
    throw "找不到 SSH 私钥：$KeyPath"
}

# 任意层级出现即整棵跳过的目录名（依赖、缓存、构建产物、版本库）
$SkipDirNames = @(
    'node_modules', '.venv', 'dist', '.git', '__pycache__', '.build', '.github',
    '.run', '.pnpm-store', '.pytest_cache', '.mypy_cache', '.uv-cache',
    '.temp_watchapp'
)
# 需要按仓库相对路径前缀跳过的目录
$SkipDirPrefixes = @(
    'backend/data',
    'backend/pytest-of-',
    'watchapp/sign'
)
# 需要跳过的文件名模式
$SkipFileNames = @('.env', '.sync-token.json')
$SkipFilePatterns = @('*.log', '*.db', '*.sqlite', '*.tsbuildinfo', '日程导入示例*.xlsx')

function Test-SkippedPath {
    param([string]$RelPath)

    $segments = $RelPath -split '/'
    $leaf = $segments[-1]

    foreach ($s in $segments) {
        if ($SkipDirNames -contains $s) { return $true }
        if ($s -like 'pytest-of-*') { return $true }
    }
    foreach ($p in $SkipDirPrefixes) {
        if ($RelPath.StartsWith($p)) { return $true }
    }
    foreach ($n in $SkipFileNames) {
        if ($leaf -eq $n) { return $true }
    }
    foreach ($pat in $SkipFilePatterns) {
        if ($leaf -like $pat) { return $true }
    }
    # 前端目录下多余的 lock 文件（见 .gitignore）
    if ($RelPath -eq 'apps/frontend/pnpm-lock.yaml') { return $true }
    return $false
}

function Get-DeployFileList {
    param([string]$Root)

    $rootFull = (Resolve-Path -LiteralPath $Root).Path.TrimEnd('\')
    $files = New-Object System.Collections.Generic.List[string]
    $stack = New-Object System.Collections.Stack
    $stack.Push($rootFull)

    while ($stack.Count -gt 0) {
        $dir = [string]$stack.Pop()
        $entries = $null
        try {
            $entries = [System.IO.Directory]::EnumerateFileSystemEntries($dir)
        } catch {
            Write-Warning "跳过无权访问的目录：$dir"
            continue
        }
        foreach ($entry in $entries) {
            $rel = $entry.Substring($rootFull.Length + 1).Replace('\', '/')
            if (Test-SkippedPath -RelPath $rel) { continue }
            try {
                if ([System.IO.Directory]::Exists($entry)) { $stack.Push($entry) }
                else { $files.Add($rel) }
            } catch {
                Write-Warning "跳过无权访问的条目：$entry"
            }
        }
    }
    return $files
}

$RunDir = Join-Path $RepoRoot '.run'
if (-not (Test-Path $RunDir)) { New-Item -ItemType Directory -Path $RunDir | Out-Null }

$Stamp    = Get-Date -Format 'yyyyMMdd-HHmmss'
$Archive  = Join-Path $RunDir "everlong-deploy-$Stamp.tar.gz"
$ListFile = Join-Path $RunDir "everlong-deploy-$Stamp.files.txt"

Write-Host "[deploy] 枚举文件清单…"
$files = Get-DeployFileList -Root $RepoRoot
if ($files.Count -eq 0) { throw '文件清单为空，拒绝打包' }

# bsdtar(Windows) 按当前 ANSI 代码页（中文系统 = GBK/936）解读 --files-from 清单：
# 用 UTF-8 写含中文名的清单会报 `tar.exe: Can't convert a path to a wchar_t string`。
# 所以清单统一用 GBK 写；GBK 也表达不了的字符（如 emoji）只能跳过并告警。
$ListEncoding = $null
try {
    [System.Text.Encoding]::RegisterProvider([System.Text.CodePagesEncodingProvider]::Instance)
    $ListEncoding = [System.Text.Encoding]::GetEncoding(936)
} catch {
    Write-Warning "无法取得 GBK(936) 编码：$($_.Exception.Message)；将只打包纯 ASCII 路径"
}

if ($ListEncoding) {
    $encodable = New-Object System.Collections.Generic.List[string]
    foreach ($f in $files) {
        $roundTrip = $ListEncoding.GetString($ListEncoding.GetBytes($f))
        if ($roundTrip -eq $f) { $encodable.Add($f) }
        else { Write-Warning "文件名含 GBK 无法表示的字符，已跳过：$f" }
    }
    $files = $encodable
} else {
    $asciiOnly = New-Object System.Collections.Generic.List[string]
    foreach ($f in $files) {
        if ($f -match '^[\x00-\x7F]+$') { $asciiOnly.Add($f) }
        else { Write-Warning "编码不可用，已跳过非 ASCII 路径：$f" }
    }
    $files = $asciiOnly
}
if ($files.Count -eq 0) { throw '过滤后文件清单为空，拒绝打包' }

if ($ListEncoding) {
    [System.IO.File]::WriteAllLines($ListFile, $files, $ListEncoding)
} else {
    [System.IO.File]::WriteAllLines($ListFile, $files, (New-Object System.Text.UTF8Encoding($false)))
}

Write-Host ("[deploy] 清单：{0} 个文件 -> {1}" -f $files.Count, $ListFile)

Write-Host "[deploy] 打包中：$Archive"
& tar -czf $Archive -C $RepoRoot --files-from $ListFile
if ($LASTEXITCODE -ne 0) { throw "tar 打包失败（exit $LASTEXITCODE）" }

$sizeMB = [math]::Round((Get-Item $Archive).Length / 1MB, 2)
Write-Host "[deploy] 包大小：$sizeMB MB"

# 校验：敏感文件和依赖目录不能进包
$listing = & tar -tzf $Archive
$forbidden = $listing | Where-Object {
    $_ -match '(^|/)\.env$' -or
    $_ -match 'node_modules/' -or
    $_ -match '(^|/)\.git/' -or
    $_ -match '\.venv/' -or
    $_ -match 'watchapp/sign/' -or
    $_ -match '\.db$'
}
if ($forbidden) {
    Write-Host '[deploy] 校验失败，以下内容不该打进去：' -ForegroundColor Red
    $forbidden | Select-Object -First 20 | ForEach-Object { Write-Host "  $_" }
    throw '打包内容校验未通过'
}

Write-Host '[deploy] 校验通过：无 .env / node_modules / .git / sign / *.db'
Write-Host '[deploy] 顶层目录：'
$files | ForEach-Object { ($_ -split '/')[0] } | Sort-Object -Unique |
    ForEach-Object { Write-Host "  $_/" }

if ($DryRun) {
    Write-Host '[deploy] DryRun：只打包校验，未上传。' -ForegroundColor Yellow
    return
}

$sshOpts = @(
    '-i', $KeyPath
    '-o', 'BatchMode=yes'
    '-o', 'StrictHostKeyChecking=accept-new'
    '-o', 'ConnectTimeout=15'
)
$target = "$RemoteUser@$ServerHost"
$RemoteTar = '/tmp/everlong-deploy.tar.gz'

Write-Host "[deploy] 上传到 ${target}:$RemoteTar"
& scp @sshOpts $Archive "${target}:$RemoteTar"
if ($LASTEXITCODE -ne 0) { throw "scp 上传失败（exit $LASTEXITCODE）" }

$runDeploy = if ($SyncOnly) { '0' } else { '1' }
$remoteScript = @'
set -euo pipefail
TS=$(date +%Y%m%d-%H%M%S)
mkdir -p /root/backups
tar -czf "/root/backups/everlong-src-$TS.tar.gz" \
    --exclude=node_modules --exclude=.venv --exclude=.build --exclude=dist \
    --exclude=watchapp/sign -C __REMOTE_DIR__ .
echo "[remote] 已备份源码：/root/backups/everlong-src-$TS.tar.gz"

# 前端产物也备份一份：deploy.sh 里 vite build 会先清空 dist，
# 万一本机构建失败/中断，可以直接还原旧产物，站点不至于白屏。
if [ -d __REMOTE_DIR__/apps/frontend/dist ]; then
    tar -czf "/root/backups/everlong-dist-$TS.tar.gz" -C __REMOTE_DIR__/apps/frontend dist
    echo "[remote] 已备份前端产物：/root/backups/everlong-dist-$TS.tar.gz"
fi

find __REMOTE_DIR__/backend/app __REMOTE_DIR__/backend/alembic \
    -name __pycache__ -type d -prune -exec rm -rf {} + 2>/dev/null || true

tar -xzf __REMOTE_TAR__ -C __REMOTE_DIR__
rm -f __REMOTE_TAR__
echo "[remote] 解包完成：__REMOTE_DIR__"

if [ "__RUN_DEPLOY__" = "1" ]; then
    echo "[remote] 执行 deploy.sh"
    bash __REMOTE_DIR__/deploy.sh
else
    echo "[remote] SyncOnly：跳过 deploy.sh（服务未重启）"
fi
'@
$remoteScript = $remoteScript.Replace('__REMOTE_DIR__', $RemoteDir).
    Replace('__REMOTE_TAR__', $RemoteTar).
    Replace('__RUN_DEPLOY__', $runDeploy)

Write-Host '[deploy] 在服务器上解包并部署…'
# 远端脚本用 base64 传：直接 `$script | ssh 'bash -s'` 时 PowerShell 会给最后一行
# 补一个 CR，于是 `fi` 变成 `fi\r` 不是关键字，bash 只会报
# `syntax error: unexpected end of file`（踩过一次）。
$scriptLf = ($remoteScript -replace "`r`n", "`n").TrimEnd("`n")
$scriptB64 = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($scriptLf))
$remoteCmd = "echo $scriptB64 | base64 -d > /tmp/everlong-remote.sh && bash /tmp/everlong-remote.sh"
& ssh @sshOpts $target $remoteCmd
if ($LASTEXITCODE -ne 0) { throw "服务器端执行失败（exit $LASTEXITCODE）" }

Write-Host '[deploy] 完成。' -ForegroundColor Green
Write-Host "[deploy] 本地产物：$Archive"
