# configurar-geap.ps1 — grava a senha do portal GEAP NESTE computador
#
# Uso normal: rodar o configurar-geap.bat e digitar a senha.
#
# O codigo do robo GEAP chega em todos os PCs pelo git pull, mas so entra no
# portal onde a senha foi gravada. O codigo de acesso (20055633) e fixo no robo.
# Existe para ninguem editar o .env no Bloco de Notas: o BOM invisivel e a
# senha cortada no "#" (falta de aspas) ja causaram incidentes.
# A senha nunca vai para o GitHub: fica so no .env deste PC.

param(
    [string]$Senha = "",
    [string]$Raiz = ""
)

$ErrorActionPreference = "Stop"

# Este script fica em ferramentas\; a raiz do robo e a pasta de cima.
if (-not $Raiz) { $Raiz = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path) }
$Raiz = (Resolve-Path -LiteralPath $Raiz).Path

function Gravar-Env {
    param([string]$Caminho, [string]$Senha)

    if (-not (Test-Path $Caminho)) { return "ausente" }
    $linhas = @(Get-Content -LiteralPath $Caminho)

    # ASPAS OBRIGATORIAS: a senha da GEAP tem "#", que o dotenv trata como
    # inicio de comentario. Sem aspas ela chega cortada e o login falha.
    $valor = 'GEAP_SENHA="' + $Senha + '"'
    $achou = $false
    for ($i = 0; $i -lt $linhas.Count; $i++) {
        if ($linhas[$i] -match '^\s*GEAP_SENHA\s*=') { $linhas[$i] = $valor; $achou = $true }
    }
    if (-not $achou) { $linhas += $valor }

    # UTF-8 SEM BOM: com BOM o dotenv nao le a primeira variavel do arquivo.
    $utf8SemBom = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::WriteAllLines($Caminho, $linhas, $utf8SemBom)
    return "ok"
}

$alvos = @(
    (Join-Path $Raiz "servidor-local\.env"),
    (Join-Path $Raiz "unimed-mvp-final\.env")
)

if (@($alvos | Where-Object { Test-Path $_ }).Count -eq 0) {
    Write-Host ""
    Write-Host "ERRO: nenhum arquivo .env encontrado neste PC." -ForegroundColor Red
    Write-Host "Rode o ferramentas\instalar.bat primeiro."
    Write-Host ""
    exit 1
}

if (-not $Senha) {
    Write-Host ""
    Write-Host "Senha do portal GEAP neste computador" -ForegroundColor Cyan
    Write-Host ""
    Write-Host "A senha nao aparece na tela enquanto voce digita."
    $segura = Read-Host -AsSecureString "Senha do portal GEAP"
    $Senha = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
    )
    $seguraConf = Read-Host -AsSecureString "Digite de novo para conferir"
    $confirma = [Runtime.InteropServices.Marshal]::PtrToStringAuto(
        [Runtime.InteropServices.Marshal]::SecureStringToBSTR($seguraConf)
    )
    if ($Senha -ne $confirma) {
        Write-Host ""
        Write-Host "ERRO: as duas senhas nao sao iguais. Nada foi alterado." -ForegroundColor Red
        exit 1
    }
}

if (-not $Senha) {
    Write-Host "ERRO: senha vazia. Nada foi alterado." -ForegroundColor Red
    exit 1
}

if ($Senha.Contains('"')) {
    Write-Host ""
    Write-Host "ERRO: a senha tem aspas duplas, e isso quebra o arquivo de configuracao." -ForegroundColor Red
    Write-Host "Fale com o responsavel pelo robo antes de continuar."
    Write-Host ""
    exit 1
}

Write-Host ""
foreach ($alvo in $alvos) {
    $r = Gravar-Env -Caminho $alvo -Senha $Senha
    $nome = $alvo.Replace($Raiz, "").TrimStart("\")
    switch ($r) {
        "ok"      { Write-Host "  OK       $nome" -ForegroundColor Green }
        "ausente" { Write-Host "  IGNORADO $nome (nao existe neste PC)" -ForegroundColor DarkGray }
    }
}

Write-Host ""
Write-Host "Senha da GEAP gravada neste computador." -ForegroundColor Green
Write-Host ""
Write-Host "FALTA UM PASSO: reinicie o servidor." -ForegroundColor Yellow
Write-Host "  1. Feche a janela preta do robo (a do iniciar.bat)"
Write-Host "  2. Abra o iniciar.bat de novo"
Write-Host ""
