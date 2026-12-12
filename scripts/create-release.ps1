param(
    [string]$Installer = "dist-electron/POS-Pro-Setup-x64.exe",
    [string]$Repository = "Alejandroperezitsur/Punto-de-Venta"
)

$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true

$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$tag = "v$version"
$sha = (git rev-parse HEAD).Trim()
$remoteSha = (git ls-remote origin refs/heads/main).Split([char]9)[0]
if ($sha -ne $remoteSha -or (git status --porcelain)) {
    throw "Publica primero un main limpio con el código que se usó para compilar."
}
$file = Get-Item -LiteralPath $Installer
if ($file.Name -ne "POS-Pro-Setup-x64.exe" -or $file.VersionInfo.ProductVersion -ne $version) {
    throw "El instalador debe coincidir con el nombre y la versión de esta entrega."
}
$checksum = Join-Path $file.DirectoryName "SHA256SUMS"
$hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
Set-Content -LiteralPath $checksum -Encoding ascii -Value "$hash  $($file.Name)"

$notes = @"
## POS Pro $tag para Windows x64

Descarga el instalador, ejecútalo y crea tu administrador al abrir la aplicación por primera vez. La versión del navegador ofrece un cajero de prueba.

La edición de junio (v1.0.0) usa IndexedDB. Si guardaste datos en esa edición, conserva tu instalación hasta poder migrarlos a SQLite.

El instalador carece de firma de editor. Windows puede mostrar «Editor desconocido». SHA256SUMS contiene la suma del archivo publicado.

Compilado desde $sha.
"@
gh release create $tag $file.FullName $checksum --repo $Repository --target $sha --title "POS Pro $tag" --notes $notes --latest
