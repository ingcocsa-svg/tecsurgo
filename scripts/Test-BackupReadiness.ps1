param([string]$PgBinPath='')
# Local-only inventory. No connection, credentials, installation or scheduled task.
$ErrorActionPreference='Stop'
$result=[ordered]@{checkedAt=[DateTimeOffset]::UtcNow.ToString('o'); remoteContacted=$false; tools=@(); readyForDump=$false}
foreach($tool in @('pg_dump','pg_restore','psql')){
 $command=if($PgBinPath){Join-Path $PgBinPath ($tool+'.exe')}else{(Get-Command $tool -ErrorAction SilentlyContinue).Source}
 if($command -and (Test-Path -LiteralPath $command -PathType Leaf)){
  $version=& $command --version
  if($LASTEXITCODE -ne 0){throw "No se pudo verificar $tool"}
  $result.tools+=@{name=$tool;available=$true;version=($version -join ' ')}
 }else{$result.tools+=@{name=$tool;available=$false;version=$null}}
}
$result.readyForDump=($result.tools | Where-Object {-not $_.available}).Count -eq 0
$result | ConvertTo-Json -Depth 4
# Tool availability alone does not certify credentials, encryption, target or restore.
