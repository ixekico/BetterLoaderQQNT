#requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('Menu', 'Install', 'Check', 'Uninstall', 'Rollback')]
    [string]$Action = 'Install',
    [string]$QQPath,
    [string]$Destination,
    [string]$Profile
)
$ErrorActionPreference = 'Stop'
$utf8 = [Text.UTF8Encoding]::new($false)
$releaseHash = '@INVENTORY_SHA256@'
$entryBytes = [Convert]::FromBase64String('@HOST_ENTRY_BASE64@')
$originalMain = './application.asar/app_launcher/index.js'

function Hash-Bytes([byte[]]$Bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($Bytes)).Replace('-', '').ToLowerInvariant() }
    finally { $sha.Dispose() }
}
function Hash-File([string]$Path) { return (Hash-Bytes ([IO.File]::ReadAllBytes($Path))) }
function Assert-Plain([string]$Path) {
    for ($item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue; $item; $item = $item.Parent) {
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "请使用真实文件夹，发现链接：$($item.FullName)" }
        if ($item -is [IO.FileInfo]) { $item = $item.Directory; if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw '父目录为链接。' } }
    }
}
function Write-Atomic([string]$Path, [byte[]]$Bytes) {
    Assert-Plain $Path
    $tmp = Join-Path ([IO.Path]::GetDirectoryName($Path)) ([guid]::NewGuid().ToString('N') + '.tmp')
    try {
        [IO.File]::WriteAllBytes($tmp, $Bytes)
        if ([IO.File]::Exists($Path)) { [IO.File]::Replace($tmp, $Path, [System.Management.Automation.Language.NullString]::Value) }
        else { [IO.File]::Move($tmp, $Path) }
    } finally { if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) } }
}
function Save-Backup([byte[]]$Bytes) {
    $file = Join-Path $history (Hash-Bytes $Bytes)
    if ([IO.File]::Exists($file)) {
        if ((Hash-File $file) -ne (Hash-Bytes $Bytes)) { throw '安装备份异常。' }
    } else { Write-Atomic $file $Bytes }
    return (Hash-Bytes $Bytes)
}
function Read-Backup([string]$Hash) {
    if ($Hash -cnotmatch '^[a-f0-9]{64}$') { throw '备份标识无效。' }
    $file = Join-Path $history $Hash
    Assert-Plain $file
    $bytes = [IO.File]::ReadAllBytes($file)
    if ((Hash-Bytes $bytes) -ne $Hash) { throw '备份校验失败。' }
    return ,$bytes
}
function Read-Inventory([string]$Folder, [string]$Expected) {
    $file = Join-Path $Folder 'setup-files.json'
    Assert-Plain $file
    $bytes = [IO.File]::ReadAllBytes($file)
    if ((Hash-Bytes $bytes) -ne $Expected) { throw '发行清单校验失败，请完整解压核心 ZIP。' }
    $inventory = $utf8.GetString($bytes) | ConvertFrom-Json
    if ($inventory.format -ne 1 -or !$inventory.files.'src/main.js' -or !$inventory.files.'package.json') { throw '发行清单无效。' }
    foreach ($entry in $inventory.files.PSObject.Properties) {
        if ($entry.Name -cnotmatch '^(?:[A-Za-z0-9@_-][A-Za-z0-9@._-]*/)*[A-Za-z0-9@_-][A-Za-z0-9@._-]*$' -or
            $entry.Name -match '(^|/)(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|/|$)|\.(?:/|$)' -or $entry.Value -cnotmatch '^[a-f0-9]{64}$') { throw '发行清单路径无效。' }
    }
    return $inventory
}
function Test-Release($State) {
    if ($State.format -ne 1 -or $State.directory -cnotmatch '^[a-f0-9]{32}$' -or $State.inventory -cnotmatch '^[a-f0-9]{64}$') { throw '框架版本记录无效。' }
    $folder = Join-Path $releases $State.directory
    if ($State.framework -ne (Join-Path $folder 'src/main.js')) { throw '入口与版本目录不匹配。' }
    $inventory = Read-Inventory $folder $State.inventory
    foreach ($entry in $inventory.files.PSObject.Properties) {
        $file = Join-Path $folder $entry.Name
        Assert-Plain $file
        if ((Hash-File $file) -ne $entry.Value) { throw "框架文件校验失败：$($entry.Name)" }
    }
    return $inventory
}
function New-Asar($Package) {
    $files = [ordered]@{ 'package.json' = $utf8.GetBytes(($Package | ConvertTo-Json -Depth 50 -Compress)); 'index.cjs' = $entryBytes }
    $nodes = [ordered]@{}
    $offset = 0
    foreach ($name in $files.Keys) { $nodes[$name] = @{ size = $files[$name].Length; offset = [string]$offset }; $offset += $files[$name].Length }
    $header = $utf8.GetBytes((@{ files = $nodes } | ConvertTo-Json -Depth 10 -Compress))
    $aligned = [int]([Math]::Ceiling(($header.Length + 4) / 4.0) * 4)
    $stream = [IO.MemoryStream]::new()
    $writer = [IO.BinaryWriter]::new($stream)
    try {
        $writer.Write([uint32]4)
        $writer.Write([uint32]($aligned + 4))
        $writer.Write([uint32]$aligned)
        $writer.Write([uint32]$header.Length)
        $writer.Write($header)
        $writer.Write([byte[]]::new($aligned - 4 - $header.Length))
        foreach ($bytes in $files.Values) { $writer.Write([byte[]]$bytes) }
        return ,$stream.ToArray()
    } finally { $writer.Dispose(); $stream.Dispose() }
}
function Read-HostPackage([byte[]]$Archive) {
    if ($Archive.Length -lt 16 -or $Archive.Length -gt 1048576) { throw '已有 app.asar 不是此安装器生成的入口。' }
    $headerSize = [BitConverter]::ToUInt32($Archive, 4)
    $jsonSize = [BitConverter]::ToUInt32($Archive, 12)
    if ($headerSize -gt $Archive.Length - 8 -or $jsonSize -gt $headerSize - 8) { throw 'app.asar 头部无效。' }
    $tree = $utf8.GetString($Archive, 16, $jsonSize) | ConvertFrom-Json
    $item = $tree.files.'package.json'
    $start = 8L + $headerSize + [long]$item.offset
    if (!$item -or $item.unpacked -or $start -lt 0 -or $start + $item.size -gt $Archive.Length) { throw 'app.asar 包信息无效。' }
    $pkg = $utf8.GetString($Archive, $start, $item.size) | ConvertFrom-Json
    if ($pkg.main -ne 'index.cjs' -or $pkg.betterloaderHost.format -ne 1) { throw '目标已有其他应用的 app.asar，请核对 QQ 安装。' }
    return $pkg
}
function Assert-ASARSupported([string]$Executable) {
    $marker = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX'
    $stream = [IO.File]::OpenRead($Executable)
    $buffer = [byte[]]::new(262144)
    $tail = ''
    try {
        while (($count = $stream.Read($buffer, 0, $buffer.Length)) -gt 0) {
            $text = $tail + [Text.Encoding]::ASCII.GetString($buffer, 0, $count)
            $pos = $text.IndexOf($marker, [StringComparison]::Ordinal)
            if ($pos -ge 0 -and $text.Length - $pos -ge $marker.Length + 10) {
                $flags = $text.Substring($pos + $marker.Length)
                if ([int]$flags[0] -ne 1 -or [int]$flags[1] -lt 6) { throw 'QQ 的 Electron 入口标记版本不受支持。' }
                if ($flags[6] -ne '0') { throw '此 QQ 构建要求嵌入式 ASAR 校验，当前安装方式不适用。' }
                return
            }
            $tail = $text.Substring([Math]::Max(0, $text.Length - 64))
        }
        throw '无法识别 QQ 的 Electron 入口能力。'
    } finally { $stream.Dispose() }
}
function Run-Setup {
    if ([Environment]::OSVersion.Platform -ne 'Win32NT') { throw '此安装脚本适用于 Windows。' }
    $interactive = $Action -eq 'Menu'
    if ($Action -eq 'Menu') {
        Write-Host 'BetterLoaderQQNT'
        Write-Host '1  安装或升级（默认）    2  检查接入    3  卸载框架入口    4  回退框架版本'
        switch (Read-Host '请选择') {
            { $_ -in '', '1' } { $Action = 'Install' }
            '2' { $Action = 'Check' }
            '3' { $Action = 'Uninstall' }
            '4' { $Action = 'Rollback' }
            default { throw '请输入 1 至 4。' }
        }
    }
    if (!$QQPath) {
        $candidates = @(
            Get-Process -Name QQ -ErrorAction SilentlyContinue | ForEach-Object { if ($_.Path) { [IO.Path]::GetDirectoryName($_.Path) } }
            foreach ($reg in @('HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall/QQ', 'HKLM:/Software/Microsoft/Windows/CurrentVersion/Uninstall/QQ', 'HKLM:/Software/WOW6432Node/Microsoft/Windows/CurrentVersion/Uninstall/QQ')) {
                (Get-ItemProperty -LiteralPath $reg -ErrorAction SilentlyContinue).InstallLocation
            }
        ) | Where-Object { $_ -and [IO.File]::Exists((Join-Path $_ 'QQ.exe')) } | Select-Object -Unique
        if (@($candidates).Count -eq 1) { $QQPath = $candidates }
        else { $QQPath = (Read-Host '输入 QQ 安装目录（含 QQ.exe）').Trim().Trim('"') }
    }
    $qq = [IO.Path]::GetFullPath($QQPath).TrimEnd('\')
    if ([IO.Path]::GetFileName($qq) -ieq 'QQ.exe') { $qq = [IO.Path]::GetDirectoryName($qq) }
    Assert-Plain $qq
    if ($qq.StartsWith('\\') -or ![IO.File]::Exists((Join-Path $qq 'QQ.exe'))) { throw '未找到本地 QQ.exe。' }
    $resources = Join-Path $qq 'resources'
    $config = Join-Path $qq 'versions/config.json'
    if ([IO.File]::Exists($config)) {
        $version = ([IO.File]::ReadAllText($config) | ConvertFrom-Json).curVersion
        if ($version -notmatch '^[a-zA-Z0-9._-]+$' -or $version -in '.', '..') { throw 'QQ 当前版本记录无效。' }
        $resources = Join-Path $qq "versions/$version/resources"
    }
    Assert-Plain $resources
    $packageFile = Join-Path $resources 'app/package.json'
    Assert-Plain $packageFile
    $beforePackage = [IO.File]::ReadAllBytes($packageFile)
    $packageText = $utf8.GetString($beforePackage).TrimStart([char]0xfeff)
    $vendor = $packageText | ConvertFrom-Json
    if ($vendor.name -ne 'qq-chat' -or ![IO.File]::Exists((Join-Path $resources 'app/application.asar'))) { throw '当前 QQ 目录布局不受支持。' }
    if ($vendor.main -ne $originalMain) {
        if ($vendor.main -ne './app_launcher/LiteLoader.js') { throw 'QQ 使用其他自定义入口，请先核对安装来源。' }
        $pattern = '("main"\s*:\s*")\./app_launcher/LiteLoader\.js(")'
        $packageText = [regex]::Replace($packageText, $pattern, '$1./application.asar/app_launcher/index.js$2')
    }
    $restoredPackage = $utf8.GetBytes($packageText)
    if ($vendor.main -eq $originalMain) { $restoredPackage = $beforePackage }
    $asar = Join-Path $resources 'app.asar'
    Assert-Plain $asar
    $oldArchive = if ([IO.File]::Exists($asar)) { [IO.File]::ReadAllBytes($asar) } else { $null }
    $existing = if ($oldArchive) { Read-HostPackage $oldArchive } else { $null }
    if (!$Destination -and $existing) { $Destination = [IO.Path]::GetFullPath((Join-Path $existing.betterloaderHost.framework '../../../../..')) }
    if (!$Destination) { $Destination = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'BetterLoaderQQNT' }
    $root = [IO.Path]::GetFullPath($Destination).TrimEnd('\')
    Assert-Plain $root
    $source = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\')
    if ($root.StartsWith('\\') -or $root -eq [IO.Path]::GetPathRoot($root).TrimEnd('\') -or
        ($root + '\').StartsWith($qq + '\', [StringComparison]::OrdinalIgnoreCase) -or
        ($root + '\').StartsWith($source + '\', [StringComparison]::OrdinalIgnoreCase)) { throw '请选择 QQ 和解压目录以外的框架目录。' }
    $managed = Join-Path $root '.betterloader-install'
    $history = Join-Path $managed 'history'
    $releases = Join-Path $managed 'releases'
    if (!$Profile -and $existing) { $Profile = $existing.betterloaderHost.profile }
    if (!$Profile) { $Profile = $env:LITELOADERQQNT_PROFILE }
    if ($interactive -and !$Profile -and $Action -eq 'Install') {
        Write-Host '已有 LiteLoader 插件时，输入其 plugins 文件夹的上级目录。'
        $Profile = (Read-Host "插件目录上级路径（回车使用 $root）").Trim().Trim('"')
    }
    if (!$Profile) { $Profile = $root }
    $Profile = [IO.Path]::GetFullPath($Profile)
    if ($Action -eq 'Check') {
        if (!$existing) { throw '当前 QQ 尚未通过 app.asar 接入框架。' }
        $active = Test-Release $existing.betterloaderHost
        if ($vendor.main -ne $originalMain) { throw 'QQ 原包入口尚未恢复。' }
        Write-Host "QQ $($vendor.version) 已接入 BetterLoader v$($active.version)。插件目录：$Profile"
        return
    }
    if ($Action -eq 'Install') { Assert-ASARSupported (Join-Path $qq 'QQ.exe') }
    if (Get-Process -Name QQ -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path -ieq (Join-Path $qq 'QQ.exe') }) { throw '请正常退出 QQ 后重新运行安装。' }
    foreach ($dir in @($managed, $history, $releases)) { Assert-Plain $dir; [void][IO.Directory]::CreateDirectory($dir) }
    $lockFile = Join-Path $managed 'setup.lock'
    Assert-Plain $lockFile
    $lock = [IO.File]::Open($lockFile, 'OpenOrCreate', 'ReadWrite', 'None')
    try {
        $expected = if ($oldArchive) { Hash-Bytes $oldArchive } else { '' }
        $actual = if ([IO.File]::Exists($asar)) { Hash-File $asar } else { '' }
        if ($actual -ne $expected -or (Hash-File $packageFile) -ne (Hash-Bytes $beforePackage)) { throw 'QQ 入口已变化，请重试。' }
        [void](Save-Backup $beforePackage)
        if ($oldArchive) { [void](Save-Backup $oldArchive) }
        if ($Action -eq 'Uninstall') {
            if (!$existing) { Write-Host '当前 QQ 没有此安装器的入口。'; return }
            Write-Atomic $packageFile $restoredPackage
            [IO.File]::Delete($asar)
            Write-Host '已卸载 app.asar 入口。QQ 下次启动使用原始入口，插件和框架版本保留在独立目录。'
            return
        }
        if ($Action -eq 'Rollback') {
            if (!$existing.betterloaderHost.previous) { throw '没有上一框架版本。' }
            $nextArchive = Read-Backup $existing.betterloaderHost.previous
            $prior = Read-HostPackage $nextArchive
            [void](Test-Release $prior.betterloaderHost)
        } else {
            $inventory = Read-Inventory $source $releaseHash
            $payload = @{}
            foreach ($file in $inventory.files.PSObject.Properties) {
                $from = Join-Path $source $file.Name
                Assert-Plain $from
                $bytes = [IO.File]::ReadAllBytes($from)
                if ((Hash-Bytes $bytes) -ne $file.Value) { throw "发行文件校验失败：$($file.Name)" }
                $payload[$file.Name] = $bytes
            }
            if ($existing -and $existing.betterloaderHost.inventory -eq $releaseHash -and $existing.betterloaderHost.profile -eq $Profile) {
                [void](Test-Release $existing.betterloaderHost)
                Write-Host '当前版本已安装。正常启动 QQ 即可。'
                return
            }
            $id = [guid]::NewGuid().ToString('N')
            $folder = Join-Path $releases $id
            [void][IO.Directory]::CreateDirectory($folder)
            foreach ($name in $payload.Keys) {
                $file = Join-Path $folder $name
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($file))
                [IO.File]::WriteAllBytes($file, $payload[$name])
            }
            [IO.File]::Copy((Join-Path $source 'setup-files.json'), (Join-Path $folder 'setup-files.json'), $false)
            $state = [pscustomobject]@{ format = 1; directory = $id; inventory = $releaseHash; framework = (Join-Path $folder 'src/main.js'); profile = $Profile; previous = $expected }
            [void](Test-Release $state)
            $vendor.main = 'index.cjs'
            $vendor | Add-Member -NotePropertyName betterloaderHost -NotePropertyValue $state -Force
            $nextArchive = New-Asar $vendor
        }
        # The two-file boundary is restored if either replace fails.
        try {
            Write-Atomic $asar $nextArchive
            Write-Atomic $packageFile $restoredPackage
        } catch {
            Write-Atomic $packageFile $beforePackage
            if ($oldArchive) { Write-Atomic $asar $oldArchive } elseif ([IO.File]::Exists($asar)) { [IO.File]::Delete($asar) }
            throw
        }
        Write-Host "已为 QQ $($vendor.version) 配置 app.asar 入口。正常启动 QQ，在设置中打开 BetterLoaderQQNT。"
    } finally { $lock.Dispose() }
}
try { Run-Setup }
catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }
