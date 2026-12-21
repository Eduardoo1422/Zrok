# Plano de Execução do Projeto Zrok

## 1. Objetivo Geral do Zrok
O **Zrok** é um ecossistema multiplataforma avançado para dispositivos iOS que unifica a descoberta, instalação e gerenciamento de conteúdo personalizado (patches `.3105`, temas, wallpapers `.tendies` e recursos), operando sem necessidade de jailbreak persistente, e conectado a um backend robusto em Node.js (TypeScript, Express, Prisma ORM, PostgreSQL) com painel administrativo em React e controle via bot do Telegram.

---

## 2. Histórico de Implementação e Auditoria

### Fase 1 — Auditoria Inicial e Mapeamento Arquitetural (Concluída)
- Mapeamento completo da estrutura de diretórios (`backend/`, `web/`, `ThreeOneOSFive/`, `docs/`).
- Documentação da arquitetura de API, guias de repositório e auditoria arquitetural (`docs/API_ARCHITECTURE.md`, `docs/SWAG_EXTERNAL_ARCHITECTURE_AUDIT.md`).

### Fase 2 — Sistema de Patches `.3105` (Aprovada com Ressalvas)
- **Implementação:**
  - Persistência e sincronização da interface em `SwagFunctionsView.swift` via `DevicePatchService.latestReceipt`.
  - Fluxo de restauração de patches publicados em `ZrokPublishedTabsView.swift` com persistência em `UserDefaults`.
  - Implementação do método `cleanupInactiveBackups` em `PatchTransaction.swift` para limpeza segura de backups e journals.
- **Auditoria de Evidências:**
  - Validação do formato binário `.3105` (Magic bytes `3105PATCH\0` + envelope `bplist00`).
  - Cobertura de 112 testes automatizados no backend, incluindo validação profunda de fixtures reais (`HS ALTO.3105`).
- **Ressalvas:**
  - Necessidade de comprovação integral da decodificação `bplist` em hardware real.
  - Validação física da limpeza de backups em dispositivo iOS.

### Fase 3 — Sistema de Keys e Licenciamento (Aprovada)
- **Implementação:**
  - Modelo de chave única no backend com HMAC-SHA256 e bcrypt.
  - Tratamento de concorrência e rate limiting administrativo/público.
  - Fluxos de migração de chaves legadas e rotação de credenciais.
- **Validação:**
  - Cobertura exaustiva de testes (112 testes aprovados).
  - Verificação de segurança: chaves nunca são armazenadas em texto puro.

### Fase 4 — Validação Integrada em Dispositivo iOS Físico (Em Andamento)
- **Status:** Auditoria de integração concluída; Matriz de testes físicos finalizada; Auditoria de assinatura e conectividade realizada.
- **Preparação:** Roteiro completo de validação estruturado para execução em iPhone real.

---

## 3. Status Atual e Pendências

| Fase | Descrição | Status |
|---|---|---|
| 1 | Auditoria Inicial | CONCLUÍDA |
| 2 | Sistema de Patches .3105 | APROVADA COM RESSALVAS |
| 3 | Sistema de Keys e Licenciamento | APROVADA |
| 4 | Validação Física e Integração | **EM ANDAMENTO** |
| 5 | Produção e Empacotamento | PENDENTE |

---

## 4. Matriz de Testes Físicos (iPhone)

### 4.1. Inicialização e Interface
- **TF-INIT-01:** Primeiro início (exibição de `ZrokKeyAuthView`).
- **TF-INIT-02:** Inicialização com licença salva (salto automático para Home).
- **TF-INIT-03:** Inicialização sem conexão (resiliência offline).
- **TF-INIT-04:** Persistência visual pós-reboot do dispositivo.

### 4.2. Licenciamento e Autenticação
- **TF-LIC-01:** Ativação com chave válida (persistência no Keychain).
- **TF-LIC-02:** Rejeição de chave inválida/formato incorreto.
- **TF-LIC-03:** Cadastro de username (`ZrokRegisterUsernameView`).
- **TF-LIC-04:** Licença pausada/revogada/expirada (redirecionamento p/ login).
- **TF-LIC-05:** Logout e ativação de nova licença.
- **TF-LIC-06:** Revalidação automática ao retornar do background (`scenePhase`).

### 4.3. Sistema de Patches .3105
- **TF-PATCH-01:** Download de patch publicado (autenticação e integridade).
- **TF-PATCH-02:** Aplicação atômica e geração de journal.
- **TF-PATCH-03:** Restauração (rollback) segura via interface.
- **TF-PATCH-04:** Prevenção de aplicação duplicada.
- **TF-PATCH-05:** Recuperação após interrupção (crash recovery journal).
- **TF-PATCH-06:** Limpeza de backups inativos (`cleanupInactiveBackups`).
- **TF-PATCH-07:** Rejeição de pacote corrompido/malformado.

### 4.4. Integração Administrativa
- **TF-ADM-01:** Publicação de novo recurso via Painel Admin.
- **TF-ADM-02:** Sincronização imediata no App iOS.
- **TF-ADM-03:** Notificação de auditoria no Telegram.

---

## 5. Próximas Etapas (Fase 4)
1. Fornecer informações de assinatura (Team ID / Provisioning Profile) para geração do IPA.
2. Configurar túnel ou endpoint acessível para o backend de teste.
3. Gerar e assinar o IPA atualizado.
4. Executar a Matriz de Testes Físicos e documentar evidências.

---

## 6. Restrições e Segurança
- **Ambiente de Teste:** Utilizar apenas licenças e hardware de teste.
- **Sigilo:** Nunca expor chaves privadas, certificados ou segredos nos logs.
- **Integridade:** Não realizar operações destrutivas fora do ambiente de laboratório.
