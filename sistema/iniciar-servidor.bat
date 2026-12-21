@echo off
setlocal EnableDelayedExpansion

rem Este arquivo fica em sistema\. RAIZ e a pasta principal do robo.
for %%I in ("%~dp0..") do set "RAIZ=%%~fI\"

title Robo de Guias - Unimed, SC Saude, Casacaresc
echo ============================================================
echo   ROBO DE GUIAS - Clinica Luciano Noceti
echo   Planos atendidos: Unimed, SC Saude, Casacaresc
echo ============================================================

rem ---------------------------------------------------------------------
rem Pre-checagem do ambiente
rem
rem Sem isto, uma dependencia faltando aparecia como um stack trace de
rem MODULE_NOT_FOUND (ou a janela fechando sozinha), sem indicar o que fazer.
rem ---------------------------------------------------------------------
where node >nul 2>&1
if errorlevel 1 (
    echo.
    echo ERRO: Node.js nao esta instalado neste computador.
    echo Baixe em https://nodejs.org e instale, depois rode o ferramentas\instalar.bat.
    goto :erro
)

rem Checar o ARQUIVO que o servidor realmente carrega, nao so a pasta:
rem uma pasta node_modules pode existir e estar oca (foi o que aconteceu ao
rem copiar de dentro do OneDrive, que deixa arquivos como atalho de nuvem).
if not exist "%RAIZ%servidor-local\node_modules\tsx\dist\cli.mjs" (
    echo.
    echo ERRO: as dependencias do SERVIDOR estao faltando ou incompletas.
    echo.
    echo Feche esta janela e rode, nesta pasta:
    echo   Remove-Item servidor-local\node_modules -Recurse -Force
    echo   ferramentas\instalar.bat
    goto :erro
)

if not exist "%RAIZ%unimed-mvp-final\node_modules\playwright\index.js" (
    echo.
    echo ERRO: as dependencias do ROBO estao faltando ou incompletas.
    echo O servidor ate abre, mas o robo falha na hora de executar a guia.
    echo.
    echo Feche esta janela e rode, nesta pasta:
    echo   Remove-Item unimed-mvp-final\node_modules -Recurse -Force
    echo   ferramentas\instalar.bat
    goto :erro
)

rem Restos de OneDrive dentro do .git quebram o git pull com
rem "fatal: bad object refs/desktop.ini" — a maquina para de receber
rem atualizacoes em silencio. Limpar e barato, entao limpa sozinho.
if exist "%RAIZ%.git" (
    del /s /q "%RAIZ%.git\desktop.ini" >nul 2>&1
)

rem ---------------------------------------------------------------------
rem O codigo desta pasta esta atualizado?
rem
rem O iniciar.bat roda "git pull" e segue em frente mesmo quando ele falha.
rem Em 18/12/2026 um PC foi aberto a tarde e continuou com a versao velha
rem (recusava o codigo ABA novo) sem ninguem perceber. Aqui confere de novo:
rem busca a versao do GitHub e, se esta pasta nao tem essa versao, NAO abre.
rem O pull nao e refeito aqui porque reescreveria este arquivo enquanto ele
rem roda (ver comentario no iniciar.bat).
rem ---------------------------------------------------------------------
where git >nul 2>&1
if errorlevel 1 (
    echo.
    echo ============================================================
    echo   ERRO: o git nao esta instalado neste computador
    echo ============================================================
    echo Sem ele o robo nunca se atualiza. Instale o Git for Windows
    echo em https://git-scm.com e abra o iniciar.bat de novo.
    goto :erro
)

git -C "%RAIZ%." rev-parse --git-dir >nul 2>&1
if errorlevel 1 (
    echo.
    echo ============================================================
    echo   ERRO: esta pasta do robo nao se atualiza sozinha
    echo ============================================================
    echo Pasta: !RAIZ!
    echo Ela foi copiada, e nao baixada do GitHub, entao o iniciar.bat
    echo nao consegue trazer as correcoes. Tire um print desta tela e
    echo mande para o responsavel pelo robo.
    goto :erro
)

git -C "%RAIZ%." fetch -q origin main
if errorlevel 1 (
    echo.
    echo ============================================================
    echo   AVISO: nao consegui conferir se o robo esta atualizado
    echo ============================================================
    echo O GitHub nao respondeu. Confira a internet deste computador.
    echo O robo vai abrir com a versao que ja esta nesta pasta.
    echo Se a internet estiver ok e este aviso continuar, mande um
    echo print para o responsavel pelo robo.
    echo.
    pause
    goto :versao_ok
)

git -C "%RAIZ%." merge-base --is-ancestor FETCH_HEAD HEAD
if errorlevel 1 (
    echo.
    echo ============================================================
    echo   ERRO: O ROBO NAO SE ATUALIZOU - ele nao vai abrir
    echo ============================================================
    echo.
    echo Existe uma versao nova do robo, mas a atualizacao desta pasta
    echo falhou. Abrir a versao velha pode repetir erros ja corrigidos.
    echo.
    echo 1. Feche esta janela e abra o iniciar.bat de novo. Algumas
    echo    causas sao corrigidas sozinhas na primeira tentativa.
    echo 2. Se esta mensagem aparecer de novo, role a janela ate o
    echo    topo, tire um print do que aparece logo abaixo de
    echo    "Atualizando codigo do robo..." e mande para o responsavel.
    echo.
    echo Pasta: !RAIZ!
    echo Arquivos alterados nesta pasta:
    git -C "%RAIZ%." status --short --untracked-files=no
    goto :erro
)
:versao_ok

if not exist "%RAIZ%servidor-local\.env" (
    echo.
    echo ERRO: o arquivo servidor-local\.env nao existe.
    echo Feche esta janela e rode o ferramentas\instalar.bat para configurar as credenciais.
    goto :erro
)

rem Campo da senha GEAP pronto nos dois .env: a atualizacao (git pull) nunca
rem mexe no .env, entao, se a linha GEAP_SENHA nao existe, acrescenta
rem GEAP_SENHA="" para so completar com a senha. A senha nunca vem do GitHub
rem (o repositorio e publico). Se a linha ja existe, nao mexe.
for %%F in ("%RAIZ%servidor-local\.env" "%RAIZ%unimed-mvp-final\.env") do (
    if exist %%F (
        findstr /r /b /c:"GEAP_SENHA *=" %%F >nul 2>&1 || (
            >>%%F echo.
            >>%%F echo # Senha do portal GEAP: coloque entre as aspas. Ou rode ferramentas\configurar-geap.bat
            >>%%F echo GEAP_SENHA=""
            echo Campo GEAP_SENHA criado em %%F - complete com a senha da GEAP.
        )
    )
)

rem ---------------------------------------------------------------------
rem Troca de senha obrigatoria
rem
rem SENHA_VERSAO.txt vem do GitHub e muda quando a senha do portal e
rem trocada. .senha-versao fica so neste PC e guarda a ultima versao ja
rem aplicada aqui. Se os dois diferem, pede a senha antes de iniciar.
rem ---------------------------------------------------------------------
rem Ate 21/12/2026 o .senha-versao ficava na pasta principal. Passa para
rem sistema\ sem perder a versao ja aplicada: sem isto, cada PC pediria a
rem senha de novo no primeiro inicio depois da atualizacao.
if exist "%RAIZ%.senha-versao" (
    if not exist "%RAIZ%sistema\.senha-versao" move /y "%RAIZ%.senha-versao" "%RAIZ%sistema\.senha-versao" >nul
    if exist "%RAIZ%.senha-versao" del /q "%RAIZ%.senha-versao" >nul 2>&1
)

set "VERSAO_REPO="
set "VERSAO_LOCAL="
if exist "%RAIZ%sistema\SENHA_VERSAO.txt" set /p VERSAO_REPO=<"%RAIZ%sistema\SENHA_VERSAO.txt"
if exist "%RAIZ%sistema\.senha-versao" set /p VERSAO_LOCAL=<"%RAIZ%sistema\.senha-versao"

if not defined VERSAO_REPO goto :iniciar
if "!VERSAO_REPO!"=="!VERSAO_LOCAL!" goto :iniciar

echo.
echo ============================================================
echo   ATENCAO - A SENHA DO PORTAL UNIMED FOI TROCADA
echo ============================================================
echo.
echo Digite a senha nova para atualizar neste computador.
echo Isso e pedido uma unica vez por PC.
echo.
echo Se voce nao tem a senha, feche esta janela e peca ao
echo responsavel pelo robo.
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%RAIZ%sistema\trocar-senha.ps1" -Raiz "%RAIZ%."
if errorlevel 1 (
    echo.
    echo ============================================================
    echo   A SENHA NAO FOI ATUALIZADA - o robo nao vai iniciar
    echo ============================================================
    echo.
    echo Rode o iniciar.bat de novo quando tiver a senha correta.
    echo.
    pause
    exit /b 1
)

:iniciar
rem Robo Casacaresc: prepara Python, dependencias e senha. Nunca bloqueia o servidor.
if exist "%RAIZ%robo-casacaresc\preparar.bat" call "%RAIZ%robo-casacaresc\preparar.bat"

echo.
echo Iniciando servidor do robo de guias (Unimed, SC Saude, Casacaresc)...
cd /d "%RAIZ%servidor-local"
npm run dev

rem Se chegou aqui, o servidor PAROU. Nunca deixar a janela fechar sozinha:
rem sem isto, qualquer falha na largada some da tela antes de ser lida.
echo.
echo ============================================================
echo   O SERVIDOR PAROU
echo ============================================================
echo.
echo Se voce nao fechou de proposito, a mensagem de erro esta
echo logo acima. Tire um print dela e mande para o responsavel.
echo.

:erro
echo.
pause
