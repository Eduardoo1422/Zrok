# Roteiro de homologação do app iOS (Missão 23 — Etapa 8)

> **Natureza:** roteiro de **execução manual em aparelho real** (ou simulador,
> indicado em cada bloco). **Este roteiro NÃO foi executado em aparelho físico
> nesta missão** — nenhuma homologação em dispositivo real está declarada.
> Ele é a lista de passos a executar *fisicamente* quando o aparelho e a
> assinatura estiverem disponíveis (ver `RELATORIO_MISSAO_23.md`, pendências).
>
> **Escopo:** validar as quatro áreas — **Catálogo, Download, Aplicação e
> Logs** — sem expor licenças, tokens ou chaves nas evidências coletadas.
>
> **Fatos do app usados aqui (comprovados no código, nada inventado):**
> - API base: chave `ZrokAPIUrl` do `ThreeOneOSFive/Info.plist` →
>   `https://zrok-api.onrender.com/api/v1` (endpoint de catálogo:
>   `GET /config/published`).
> - Catálogo: `RemoteAppConfigSyncService` (cache em `UserDefaults`;
>   em erro preserva a última configuração válida e reporta `status=error`).
> - Download/aplicação: `ZrokPatchDownloadManager.downloadAndApplyPatch`
>   (valida magic `3105PATCH\0`, decodifica com `PatchPackageCodec`, confere
>   SHA-256 contra o catálogo, aplica via `DevicePatchService`).
> - Estado aplicado: `publishedReceipts`/`appliedVersions` — gravados em
>   `UserDefaults` (`ZrokPublishedVersion_<id>`, `ZrokPublishedProjectID_<id>`)
>   **somente após sucesso**; restaurados na abertura da tela.
> - Alvo do ambiente de homologação (produção × isolado) é **decisão do
>   operador** — este roteiro não altera `Info.plist` nem aponta o app para
>   outro backend.

---

## Estados de um recurso — glossário obrigatório (Missão 24)

**Distinguir estes 4 estados é essencial para não registrar falsos positivos.**
Cada estado tem local de verificação próprio:

| Estado | O que significa | Onde é verificado | Como chegar nele |
|---|---|---|---|
| **PUBLICADO** | O backend anunciou a versão no catálogo (`GET /config/published` traz `version` + `sha256`) | Tela do catálogo no app + resposta do endpoint (painel/curl) | Publicar no painel (`POST /admin/patch/:id/publish`) |
| **BAIXADO** | Os bytes do pacote chegaram ao aparelho (rede OK) | Log/status de download no app — **apenas isso** | Tocar o download com rede disponível |
| **VALIDADO** | Os bytes baixados passaram em: magic `3105PATCH\0` → decodificação (`PatchPackageCodec`) → **SHA-256 igual ao anunciado** | O app só prossegue para aplicação após os 3; divergência → pacote descartado (`integrityCheckFailed`) | Decorrência do download bem-sucedido |
| **APLICADO** | `DevicePatchService` concluiu com **sucesso**, receipt gravado e `UserDefaults` (`ZrokPublishedVersion_<id>`) atualizado | Marcação "aplicado" na tela + `✓ Aplicado com sucesso` + presença do receipt | Só após o app concluir a aplicação |

**Regras de ouro:**
1. **Download concluído NÃO é patch aplicado** — o estado máximo do passo de
   download é **VALIDADO**. Só o receipt (Área C) prova **APLICADO**.
2. **PUBLICADO sem VALIDADO** é normal (foi anunciado mas ninguém baixou).
3. **BAIXADO sem VALIDADO** não deve existir: SHA divergente → descarte
   ( Área B3 ). Se a tela mostrar qualquer marca de aplicado sem receipt →
   **REPROVADO** (falso estado — Área C3).
4. Ao registrar evidências, escrever o **estado alcançado**
   (`publicado`/`baixado`/`validado`/`aplicado`), nunca só "ok".

### Mapa das 8 verificações exigidas (Missão 24) → áreas deste roteiro

| # | Verificação exigida | Onde está |
|---|---|---|
| 1 | Acesso ao catálogo dinâmico | A1 |
| 2 | Carregamento dos recursos publicados | A2 (+A5 atualização) |
| 3 | Download de um recurso | B1 (**estado: baixado→validado**) |
| 4 | Verificação de versão e integridade | A2 (versão anunciada) + B3 (SHA) |
| 5 | Aplicação pelo aplicativo | C1/C2 (**estado: aplicado**) |
| 6 | Persistência do estado após fechar/abrir | C4 |
| 7 | Tratamento de falhas de rede | A4 (catálogo) + B2 (download) |
| 8 | Registro de logs e diagnóstico de erros | Área D |

---

## Pré-requisitos comuns (todas as áreas)

1. Aparelho iOS compatível (deployment target **16.0**) ou simulador.
2. Build do app com o estado atual do working tree (hoje: **pendente de
   compilação real** — ver `RELATORIO_MISSAO_23.md`; sem build não há
   homologação em aparelho).
3. Acesso ao backend do ambiente escolhido pelo operador para homologação.
4. Licença/ativação válida na aba **Ativação** (o download exige sessão
   ativa — sem ela o app responde `Aplicativo não ativado`).
5. Evidências: anotar data/hora, versão do app (`CFBundleShortVersionString`
   / `CFBundleVersion`), tela e resultado. **Nunca** colar chaves, tokens,
   `Authorization` ou conteúdo de `.3105` nos registros.

---

## Área A — Catálogo

**Objetivo:** o app abre, carrega e reage corretamente a vazio, falha e
atualização do catálogo público.

| # | Passo | Resultado esperado (aprovado) |
|---|---|---|
| A1 | **Abre:** iniciar o app com rede disponível | Aba do catálogo abre sem crash; itens aparecem (ou tela de vazio, se 0 itens) |
| A2 | **Carrega:** observar o carregamento inicial | Elementos do catálogo exibem **versão** e indicador de disponibilidade (verde/amarelo/vermelho conforme `availability`); log `ZrokApp: Config version updated to <versão>` no console |
| A3 | **Vazio:** com backend servindo `GET /config/published` sem itens (ou recurso despublicado na tela) | Estado vazio exibido — **sem crash, sem item fantasma** de sessão anterior (item despublicado some ao recarregar) |
| A4 | **Falha de conexão:** ativar modo avião e reabrir/recarregar o catálogo | Mensagem de erro de rede exibida (`Error loading data: ...` no console); **última configuração válida é preservada** (cache `UserDefaults`) — não perde a tela; ao restaurar rede, recarrega |
| A5 | **Atualização:** publicar nova versão de um recurso no painel (ou alterar `hero title`/tema remoto) e recarregar o catálogo | Catálogo passa a exibir a **nova versão**; log `ZrokApp: Config version updated to <nova>`; item com versão anterior some se despublicado |

**Reprovado em:** crash ao abrir; item despublicado continuando visível;
tela vazia sem mensagem quando há falha de rede; app fingindo carregar sem
resultado.

---

## Área B — Download

**Objetivo:** baixar apenas o que está publicado, com integridade
verificada, e recusar corretamente o resto.

| # | Passo | Resultado esperado (aprovado) |
|---|---|---|
| B1 | **Recurso publicado:** tocar o download de um recurso publicado com versão vigente, rede disponível | Download conclui → estado **BAIXADO**; se magic+SHA conferirem → estado **VALIDADO** (aqui **NUNCA** deve aparecer marca de "aplicado"); pacote entra no cache local (verificado por SHA) |
| B2 | **Falha de conexão:** modo avião durante o download | `Erro de rede: ...` exibido; **nenhum estado de "aplicado" é gravado** (só o resultado da Área C define isso) |
| B3 | **SHA-256:** conferir que os bytes baixados batem com o anunciado | O app compara `PackageDigest.sha256Hex` com o `sha256` do catálogo — divergência → pacote **descartado** com `integrityCheckFailed` (mensagem de integridade exibida); nunca segue para aplicação |
| B4 | **Pacote inválido:** forneçer/servir arquivo sem magic `3105PATCH\0` (teste de mesa: trocar o arquivo servido por um `.txt` no ambiente de homologação) | Recusa na validação/decodificação (`Erro ao decodificar pacote .3105: ...`); **nada é aplicado**; sem estado novo |
| B5 | **Versão indisponível:** tentar baixar versão despublicada/`PATCH_IN_DEVELOPMENT`/recurso não liberado | Recusa do backend → mensagem do tipo `notAvailable` (ex.: `PATCH_IN_DEVELOPMENT`) ou `404 PATCH_NOT_PUBLISHED` após despublicar; **sem download parcial aplicado** |

**Reprovado:** download de versão despublicada; pacote com SHA divergente
aceito; aplicação sem validação; erro de rede deixando estado inconsistente.

---

## Área C — Aplicação (só após validação)

**Objetivo:** o estado "aplicado" só nasce de sucesso real e sobrevive
corretamente a falhas e reinícios.

| # | Passo | Resultado esperado (aprovado) |
|---|---|---|
| C1 | **Só após validação:** aplicar um pacote recém-baixado | O app **só** chama a aplicação depois de magic + decodificação + SHA corretos (estado **VALIDADO**); sem esses passos não há chamada de aplicação |
| C2 | **Estado só após sucesso:** observar o resultado da aplicação | Em sucesso (**APLICADO**): `✓ Aplicado com sucesso`, item marcado como aplicado (receipt registrado) e versão gravada (`ZrokPublishedVersion_<id>`); **em falha do `DevicePatchService`: `⚠️ Erro: ...` e NENHUM receipt/estado gravado** (permanece VALIDADO) |
| C3 | **Falha não produz forço estado:** forçar falha de aplicação (ex.: pacote válido para versão de sistema incompatível, ou interromper no meio) | Mensagem de erro exibida; item **não** aparece como aplicado; próxima tentativa permite revalidar do zero |
| C4 | **Estado restaurado após reiniciar:** forçar saída do app (swipe up) e reabrir, com um item aplicado | Item volta a aparecer como aplicado (restauração via `UserDefaults` + `DevicePatchService.latestReceipt`); versão exibida é a mesma gravada no C2 |
| C5 | **Reversão do ciclo:** despublicar o item (painel) e recarregar | Item some do catálogo; estado local deixa de ser exibido para novo download (download passa a ser recusado — Área B5) |

**Reprovado:** estado "aplicado" sem receipt; falha de aplicação marcando
sucesso; estado perdido após reiniciar com sucesso anterior; falso estado
para item despublicado.

---

## Área D — Logs (coleta para diagnóstico, sem expor segredos)

**Objetivo:** coletar evidência suficiente para diagnosticar falhas **sem**
incluir licenças, tokens ou chaves.

### O que COLETAR (seguro)

App (console — `print()` do app, visível no console do Xcode ao executar
com o aparelho/simulador conectado, ou no Console.app para build instalado):

- `ZrokApp: Config version updated to <versão>` — versão do catálogo aceita.
- `Error loading data: <erro>` — falha de carga do catálogo/config.
- `ZrokApp: Applied remote hero title/theme...` — config remota aplicada.
- Mensagens de status da tela: `✓ Aplicado com sucesso`, `⚠️ Erro: <motivo>`.
- Mensagens do download: `Erro de rede: ...`, `Erro ao decodificar pacote .3105: ...`,
  `Erro ao aplicar patch no dispositivo: ...`, `Não autorizado: <motivo>`,
  `Erro no servidor (código <N>)`, mensagens de `notAvailable`/integridade.
- Resultado das Áreas A–C: data/hora, versão do app (`CFBundleShortVersionString`
  + `CFBundleVersion`), recurso/versão afetado (nome e versão, **não** o binário).

Backend (log do serviço, se o diagnóstico exigir):

- Linhas `[storage] ...` (`status=ok`, `AVISO` de efêmero, `FATAL`).
- Códigos de erro de contrato: `PATCH_NOT_PUBLISHED`, `PATCH_IN_DEVELOPMENT`,
  `STORAGE_ERROR`, `INTEGRITY_ERROR`.

### O que NUNCA coletar/publicar

- Chaves de licença, `ZrokLicenseId`, `ZrokUsernameToken`, conteúdo do
  Keychain (credenciais de sessão), tokens de API, cabeçalhos
  `Authorization`, `DATABASE_URL`, variáveis de ambiente com segredos.
- Conteúdo binário dos pacotes `.3105` (são patches — nada de anexar o
  arquivo ao relatório).
- Screenshots mostrando chaves/tokens na tela de ativação.

### Como registrar

1. Uma linha por observação: `data/hora — área (A1..C5) — resultado — log relevante`.
2. Anexar apenas os trechos de log listados em "coletar".
3. Se um log contiver acidentalmente um segredo, **não** publicar — coletar
  de novo com o trecho limpo.

---

## Declaração de execução

- [ ] Área A executada em aparelho/simulador (data: ______)
- [ ] Área B executada (data: ______)
- [ ] Área C executada (data: ______)
- [ ] Área D — coleta praticada nos testes acima (data: ______)
- [ ] Estados registrados por verificação conforme o glossário
      (`publicado`/`baixado`/`validado`/`aplicado` — data: ______)

> **Enquanto os itens acima não forem preenchidos com data real de execução,
> NÃO declarar "homologação em aparelho real"** — testes automatizados e
> checagens estáticas não substituem esta execução física
> (ver `RELATORIO_MISSAO_23.md`, classificação e pendências).
