# Link this checkout to the agent selected by the Hermes CLI.
[CmdletBinding()]
param(
    [switch]$Preview,
    [switch]$Interactive,
    [switch]$Remove,
    [ValidateSet('hermes-canary.exe', 'hermes.exe')]
    [string]$HermesCommand = 'hermes-canary.exe'
)

$ErrorActionPreference = 'Stop'
$root = (Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$cli = (Get-Command $HermesCommand -CommandType Application -ErrorAction Stop).Source

function Invoke-HermesCli {
    & $cli @args
    if ($LASTEXITCODE -ne 0) {
        throw "Hermes failed ($LASTEXITCODE). Review its output above and retry."
    }
}

function Assert-CheckoutJunction {
    $item = Get-Item -LiteralPath $link -Force
    if ($item.LinkType -ne 'Junction' -or [string]$item.Target -ne $root) {
        throw "A different installation occupies $link. Leave it intact and check your Hermes profile."
    }
}

$previousLazy = $env:HERMES_DISABLE_LAZY_INSTALLS
try {
    # Keep Hermes from installing unrelated default plugins in a fresh profile.
    $env:HERMES_DISABLE_LAZY_INSTALLS = '1'
    $config = Invoke-HermesCli config path
    if ($config -isnot [string] -or $config -notmatch '^(?:[A-Za-z]:\\|\\\\).+\\config\.yaml$') {
        throw 'Hermes did not report one absolute config.yaml path. Check your CLI selection.'
    }
    $plugins = Join-Path (Split-Path -LiteralPath $config) 'plugins'
    $link = Join-Path $plugins 'microsoft365'
    Write-Host "Hermes     $cli"
    Write-Host "Checkout   $root"
    Write-Host "Junction   $link"
    $exists = Test-Path -LiteralPath $link
    if ($exists) { Assert-CheckoutJunction }

    if ($Remove) {
        if (-not $exists) { throw 'No checkout junction found in this profile.' }
        Write-Host 'Disable microsoft365 and remove only its junction. Keep the checkout and account settings.'
        if ($Preview) { return }
        Invoke-HermesCli plugins disable microsoft365
        Assert-CheckoutJunction
        [IO.Directory]::Delete($link, $false)
        Write-Host 'Removed. Restart Hermes Desktop.'
        return
    }

    & node -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
    if ($LASTEXITCODE -ne 0) { throw 'Install Node.js 24 or newer before you continue.' }
    $deps = Join-Path $root 'node_modules'
    if ($Interactive -and -not $Preview) {
        Add-Type -AssemblyName System.Windows.Forms
        $caption = 'Microsoft 365 for Hermes Canary'
        $message = "Install Microsoft 365 for this profile?`r`n`r`n$config`r`n`r`nHermes will run code from this folder. Keep it in place.`r`n$root"
        if ($exists) {
            $message = "Reload Microsoft 365 for this profile?`r`n`r`n$config`r`n`r`nHermes will disable and re-enable the plugin from this folder. Finish pending requests first.`r`n$root"
        }
        if (-not (Test-Path -LiteralPath $deps)) {
            $message += "`r`n`r`nDownload the locked npm dependencies without running install scripts."
        }
        if ([Windows.Forms.MessageBox]::Show($message, $caption, 'OKCancel', 'Question', 'Button2') -ne 'OK') { return }
        if (-not (Test-Path -LiteralPath $deps)) {
            Push-Location -LiteralPath $root
            try {
                & npm.cmd ci --ignore-scripts --omit=optional --no-audit --no-fund
                if ($LASTEXITCODE -ne 0) { throw 'Could not install Node dependencies.' }
            } finally { Pop-Location }
        }
    }
    if (-not (Test-Path -LiteralPath (Join-Path $deps '@softeria\ms-365-mcp-server\package.json'))) {
        throw 'Run npm.cmd ci --ignore-scripts --omit=optional from the checkout first.'
    }
    $servers = (Invoke-HermesCli mcp list --json) | ConvertFrom-Json
    if ($servers.name -contains 'm365') {
        throw 'An mcp_servers entry named m365 takes precedence. Resolve the name conflict in Hermes first.'
    }
    Write-Host 'Validate, link and enable microsoft365. This profile will run code from the checkout.'
    Invoke-HermesCli plugins validate $root
    if ($Preview) { return }

    if (-not $exists) {
        [IO.Directory]::CreateDirectory($plugins) | Out-Null
        New-Item -ItemType Junction -Path $link -Target $root | Out-Null
        Assert-CheckoutJunction
    }
    if ($Interactive -and $exists) {
        try { Invoke-HermesCli plugins disable microsoft365 }
        finally { Invoke-HermesCli plugins enable microsoft365 }
    } else {
        Invoke-HermesCli plugins enable microsoft365
    }
    $active = (Invoke-HermesCli plugins list --enabled --user --json) | ConvertFrom-Json
    if ($active.name -notcontains 'microsoft365') {
        throw 'Hermes did not report microsoft365 as enabled. Run the installer again or use -Remove.'
    }
    Write-Host 'Enabled. Open a new chat and select m365-setup. Keep this checkout in place.'
    if ($Interactive) {
        [void][Windows.Forms.MessageBox]::Show('Open a new Hermes chat. Type /m365 and select m365-setup.', $caption, 'OK', 'Information')
    }
}
finally {
    $env:HERMES_DISABLE_LAZY_INSTALLS = $previousLazy
}
