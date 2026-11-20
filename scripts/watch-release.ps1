<#
  Live progress of a RoadWorks release run: each finished step, then a bar with the current step and an ETA.
  The ETA uses how long each step took in the last successful release. GitHub doesn't report progress inside a step,
  so a step that runs long holds at its share until it ends.
  Usage: pwsh -NoProfile -File scripts/watch-release.ps1 [-Run <run id>]   (default: the newest release run)
#>
param([long]$Run = 0, [string]$Repo = 'TheRealCongo/RoadWorks', [int]$Every = 5)

function View([long]$id) { gh run view $id --repo $Repo --json status,conclusion,url,displayTitle,jobs | ConvertFrom-Json }
# GitHub's times are UTC; PowerShell may hand them back as local or UTC times, so compare against the matching clock.
function Since($t) { ((($t.Kind -eq 'Local') ? [datetime]::Now : [datetime]::UtcNow) - $t).TotalSeconds }
# Rewrite the current line: clear it first (no padding, so a narrow terminal doesn't wrap) and keep it to one row.
function Line([string]$text, [switch]$Keep, [string]$Color = 'Gray') {
  $max = [math]::Max(20, [Console]::WindowWidth - 1)
  if ($text.Length -gt $max) { $text = $text.Substring(0, $max) }
  Write-Host -NoNewline:(-not $Keep) "`e[2K`r$text" -ForegroundColor $Color
}
function Dur([double]$s) { $s = [math]::Max(0, [math]::Round($s)); if ($s -ge 60) { '{0}m{1:00}s' -f [math]::Floor($s / 60), ($s % 60) } else { "${s}s" } }

if (-not $Run) { $Run = (gh run list --repo $Repo --workflow release.yml --limit 1 --json databaseId | ConvertFrom-Json)[0].databaseId }
$expect = @{}
$prev = gh run list --repo $Repo --workflow release.yml --status success --limit 5 --json databaseId | ConvertFrom-Json | Where-Object { $_.databaseId -ne $Run } | Select-Object -First 1
if ($prev) {
  foreach ($s in (View $prev.databaseId).jobs[0].steps) { $expect[$s.name] = [math]::Max(1, ($s.completedAt - $s.startedAt).TotalSeconds) }
}

$r = View $Run
Write-Host "Release run $Run - $($r.displayTitle)" -ForegroundColor Cyan
Write-Host $r.url -ForegroundColor DarkGray
$shown = @{}
$width = 30
while ($true) {
  $r = View $Run
  $steps = @($r.jobs | Select-Object -First 1 | ForEach-Object { $_.steps })
  $total = 0.0; $done = 0.0; $current = $null
  foreach ($s in $steps) {
    $e = $expect[$s.name] ?? 5
    $total += $e
    if ($s.status -eq 'completed') {
      $done += $e
      if (-not $shown[$s.name]) {
        $shown[$s.name] = $true
        $ok = $s.conclusion -in 'success', 'skipped'
        Line ('  {0} {1} ({2})' -f ($ok ? '+' : 'x'), $s.name, (Dur ($s.completedAt - $s.startedAt).TotalSeconds)) -Keep -Color ($ok ? 'Green' : 'Red')
      }
    } elseif ($s.status -eq 'in_progress') {
      $current = $s
      $done += [math]::Min($e * 0.95, (Since $s.startedAt))
    }
  }
  if ($r.status -eq 'completed') { break }
  $share = ($total -gt 0) ? $done / $total : 0
  $fill = [math]::Round($share * $width)
  $left = $total - $done
  $eta = ($current -and (Since $current.startedAt) -gt ($expect[$current.name] ?? 5)) ? 'any moment' : "ETA $(Dur $left)"
  $name = $current ? $current.name : 'starting'
  Line ('  [{0}{1}] {2,3}%  {3}  {4}' -f ('#' * $fill), ('.' * ($width - $fill)), [math]::Round($share * 100), $name, $eta) -Color Cyan
  Start-Sleep -Seconds $Every
}
Line '' -Keep
if ($r.conclusion -eq 'success') { Write-Host "Release finished: published." -ForegroundColor Green }
else { Write-Host "Release finished: $($r.conclusion). See $($r.url)" -ForegroundColor Red }
