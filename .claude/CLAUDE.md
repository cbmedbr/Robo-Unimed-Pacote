# Robô Unimed — instruções para o agente

## Leitura obrigatória antes de alterar qualquer código do robô

1. **`docs/FLUXOS_NEGOCIO.md`** — o SOP da operação: a sequência exata de passos que o robô executa no
   portal. É a fonte da verdade do processo. **A sequência descrita ali não pode ser alterada por
   refatoração ou otimização.** Se uma mudança de código conflitar com o SOP, pare e pergunte.
2. **`docs/DOCUMENTACAO_ROBO.md`** — como o processo está implementado (arquitetura, seletores, códigos de
   erro). Toda alteração no robô deve atualizar este documento.
3. **`docs/CHANGELOG_ROBO.md`** — registro cronológico das mudanças.

## Invariantes do processo (resumo — detalhes no `docs/FLUXOS_NEGOCIO.md`)

- Execução de sessão: sempre **Finalizar parcial** (`#Button_Parcial`) + **Confirmar**. Nunca
  "Gravar e finalizar" (`#Button_Submit`).
- A data gravada é sempre a data em que a sessão foi realizada — nunca a data de hoje. Padrão: a da
  agenda; desde 22/12/2026 a equipe pode trocar no CRM a data do plano (até 30 dias da agenda).
- Paciente intercâmbio não apresenta token; paciente local apresenta QR Code antes da data.
- Busca da guia: campo *Data de atendimento* em branco, filtro pelo nome do beneficiário.
- Toda guia: tipo de atendimento *Outras terapias*, regime *Ambulatorial*.
- Profissional executante é o psicólogo que realmente atendeu — sem fallback.

## Estrutura

- `servidor-local/` — servidor HTTP (Express, porta 9876) que recebe chamadas do CRM, cria jobs no
  Supabase e spawna o robô como subprocesso.
- `unimed-mvp-final/` — robô Playwright que automatiza o portal SGU-Card da Unimed.
- `robo-casacaresc/` — robô Python do portal Casacaresc.
- `docs/` — documentação (SOP, implementação, changelog, portal SC Saúde, LEIA-ME de instalação).
- `sistema/` — arquivos internos da partida: `iniciar-servidor.bat`, `trocar-senha.ps1`,
  `SENHA_VERSAO.txt` e o `.senha-versao` local de cada PC.
- `ferramentas/` — scripts rodados à mão: `instalar.bat`, `configurar-geap`, `configurar-scsaude`,
  `observar-scsaude`.
- Na pasta principal ficam só `iniciar.bat` e `trocar-senha.bat` (pedido do responsável em 21/12/2026).
  Não crie arquivos soltos ali. O `iniciar.bat` tem de continuar mínimo: o `git pull` o reescreve enquanto
  o `cmd` o lê. Se precisar mudar, mexa só na última linha e mantenha os bytes anteriores idênticos.
- O CRM (`CRM-ClinicaLN`) fica em outro repositório e consome este servidor via HTTP.

## Credenciais

Ficam em `servidor-local/.env` e `unimed-mvp-final/.env` (`UNIMED_USUARIO`, `UNIMED_SENHA`), fora do
controle de versão. Nunca escreva senhas em arquivos versionados, documentação ou mensagens de commit.

**Este repositório é público.** Qualquer segredo commitado fica exposto na internet e permanece no
histórico do git mesmo depois de removido. O `.env` de cada máquina é criado pelo `ferramentas/instalar.bat`, que
pede as credenciais na hora — a senha nunca trafega pelo repositório.
