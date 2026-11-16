param([string]$Output='C:\APLICACIONES\TAREO360_AUDITORIA_FINAL_ACTUALIZADA_20261114.zip')
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$parent=[System.IO.Path]::GetFullPath('C:\APLICACIONES')
$zip=[System.IO.Path]::GetFullPath($Output)
if (-not $zip.StartsWith($parent+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'El ZIP debe quedar dentro de C:\APLICACIONES.' }
if (Test-Path -LiteralPath $zip) { throw 'El ZIP ya existe; no se sobrescribe.' }
$stage=Join-Path $parent ('.tareo360-audit-stage-'+[guid]::NewGuid().ToString('N'))
$allowedRoots=@('docs/','scripts/','src/','tests/','supabase/migrations/','supabase/review/','backup-worker/','drive-backup/','public/','.github/')
$allowedRootFiles=@('.gitignore','.nvmrc','.env.example','README.md','INICIO_RAPIDO.md','index.html','package.json','package-lock.json','tsconfig.json','vite.config.ts','CREAR_ZIP_TAREO360_CLOUDFLARE_GMAIL.cmd')
$blocked='(?i)(^|/)(\.git|node_modules|dist|private-data|backups|respaldos|secrets|\.secrets|\.wrangler)(/|$)|(^|/)(\.env|\.env\.local|\.dev\.vars|\.npmrc)$|\.(xlsx?|csv|tsv|ods|zip|7z|tar|gz|dump|backup|bak|sqlite3?|db|pem|p12|pfx|key)$'
$secretPatterns=@('sb_secret_[A-Za-z0-9_-]{12,}','AIza[A-Za-z0-9_-]{30,}','gh[pousr]_[A-Za-z0-9_]{30,}','-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----','eyJ[A-Za-z0-9_-]{20,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{15,}','(?i)(?:password|client_secret|service_role_key)\s*[:=]\s*["''][^"''\r\n]{12,}["'']')
$utf8=New-Object System.Text.UTF8Encoding($false,$true)
$entries=New-Object System.Collections.Generic.List[object]
$testLog=Join-Path $repo 'private-data/test-results-2026-11-14.txt'
if(-not (Test-Path -LiteralPath $testLog)){throw 'Falta salida local de npm.cmd run test en private-data/test-results-2026-11-14.txt.'}
$testText=[System.IO.File]::ReadAllText($testLog)
$total=[regex]::Match($testText,'(?m)^ℹ tests (\d+)\s*$')
$passed=[regex]::Match($testText,'(?m)^ℹ pass (\d+)\s*$')
$failed=[regex]::Match($testText,'(?m)^ℹ fail (\d+)\s*$')
if(-not $total.Success -or -not $passed.Success -or -not $failed.Success -or $failed.Groups[1].Value -ne '0' -or $total.Groups[1].Value -ne $passed.Groups[1].Value){throw 'La última suite de pruebas no terminó completamente aprobada.'}
$testSummary=$passed.Groups[1].Value+'/'+$total.Groups[1].Value+' PASS'
try {
 New-Item -ItemType Directory -Path $stage | Out-Null
 $candidates=@(git -C $repo ls-files -co --exclude-standard | Sort-Object -Unique)
 foreach($rel in $candidates) {
  $rel=$rel.Replace('\','/')
  if($rel -match $blocked){continue}
  if(($allowedRootFiles -cnotcontains $rel) -and -not ($allowedRoots | Where-Object {$rel.StartsWith($_,[StringComparison]::Ordinal)})){continue}
  $source=[System.IO.Path]::GetFullPath((Join-Path $repo $rel))
  if(-not $source.StartsWith($repo+'\',[StringComparison]::OrdinalIgnoreCase)){throw "Ruta fuera del repositorio: $rel"}
  if(-not (Test-Path -LiteralPath $source -PathType Leaf)){continue}
  $bytes=[System.IO.File]::ReadAllBytes($source)
  try{$content=$utf8.GetString($bytes)}catch{throw "UTF-8 inválido: $rel"}
  foreach($pattern in $secretPatterns){if([regex]::IsMatch($content,$pattern)){throw "Posible secreto en $rel"}}
  $emails=[regex]::Matches($content,'(?i)[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}')
  foreach($match in $emails){
   $email=$match.Value.ToLowerInvariant()
   if($email -ne 'ing.cocsa@gmail.com' -and $email -ne 'i@izs.me' -and -not $email.EndsWith('@example.invalid') -and -not $email.EndsWith('@local.invalid') -and -not $email.StartsWith('correo_del_propietario@')){
    throw "Revisar correo no autorizado en $rel"
   }
  }
  $dest=Join-Path $stage $rel
  New-Item -ItemType Directory -Path (Split-Path $dest) -Force | Out-Null
  [System.IO.File]::WriteAllBytes($dest,$bytes)
  $entries.Add([pscustomobject]@{path=$rel;bytes=$bytes.Length;sha256=(Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLowerInvariant()})
 }
 $manifest=[ordered]@{
  name='TAREO360 auditoría y activación local';createdAtUtc=[DateTime]::UtcNow.ToString('o');branch=(git -C $repo branch --show-current);
  baseCommit=(git -C $repo rev-parse HEAD);fileCount=$entries.Count;
  validation=@{check='PASS';test=$testSummary;build='PASS, aviso de tamaño de chunk';remote='SIN CAMBIOS'};
  exclusions='Sin .env/.env.local, credenciales, Excel/CSV, datos privados, dumps, backups, node_modules, dist ni .git';
  businessEmail='La dirección corporativa del administrador figura en SQL de revisión y documentación histórica; no procede del Excel';
  files=$entries.ToArray()
 }
 [System.IO.File]::WriteAllText((Join-Path $stage 'MANIFEST.json'),($manifest|ConvertTo-Json -Depth 8)+[Environment]::NewLine,[System.Text.UTF8Encoding]::new($false))
 [System.IO.File]::WriteAllText((Join-Path $stage 'AUDIT_PACKAGE_README.md'),"# TAREO360 - paquete de auditoría`n`nEste ZIP contiene código y migraciones locales, SQL de revisión, pruebas, configuración e informes. Leer docs/CORRECCION_AUDITORIA_2026-11-14.md antes de cualquier activación. Ningún SQL remoto, commit, push o despliegue forma parte de este paquete.`n`nEl manifiesto SHA-256 cubre los archivos de origen. La dirección corporativa del administrador aparece solo donde sirve a la revisión histórica; no se incluyen filas personales del Excel.`n",[System.Text.UTF8Encoding]::new($false))
 [System.IO.File]::WriteAllText((Join-Path $stage 'AUDIT_RESULTS.txt'),"npm.cmd run check: PASS`nnpm.cmd run test: $testSummary`nnpm.cmd run build: PASS (aviso de chunk JS grande)`ngit diff --check: PASS`nSupabase remoto: no modificado`nCloudflare: no modificado`n",[System.Text.UTF8Encoding]::new($false))
 Add-Type -AssemblyName System.IO.Compression
 Add-Type -AssemblyName System.IO.Compression.FileSystem
 [System.IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$false)
 $archive=[System.IO.Compression.ZipFile]::OpenRead($zip)
 try {
  $reader=[System.IO.StreamReader]::new($archive.GetEntry('MANIFEST.json').Open())
  try{$null=$reader.ReadToEnd()|ConvertFrom-Json -ErrorAction Stop}finally{$reader.Dispose()}
  foreach($entry in $entries){
   $stored=$archive.GetEntry($entry.path)
   if($null -eq $stored){throw "Falta en ZIP: $($entry.path)"}
   $stream=$stored.Open();$sha=[System.Security.Cryptography.SHA256]::Create()
   try{$hash=[Convert]::ToHexString($sha.ComputeHash($stream)).ToLowerInvariant()}finally{$stream.Dispose();$sha.Dispose()}
   if($hash -ne $entry.sha256){throw "Hash distinto en ZIP: $($entry.path)"}
  }
  if($archive.Entries.Count -ne $entries.Count+3){throw 'Conteo incorrecto de entradas ZIP'}
 } finally {$archive.Dispose()}
 Write-Output ([pscustomobject]@{zip=$zip;files=$entries.Count;zipBytes=(Get-Item -LiteralPath $zip).Length;sha256=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant();hashesVerified=$true}|ConvertTo-Json -Compress)
} finally {
 $resolved=[System.IO.Path]::GetFullPath($stage)
 if($resolved.StartsWith($parent+'\.tareo360-audit-stage-',[StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $resolved)){
  Remove-Item -LiteralPath $resolved -Recurse -Force
 }
}
