#!/usr/bin/env bash
# Missão 21 — Etapa 8: checagens ESTÁTICAS do app iOS (sem Xcode/macOS).
#
# IMPORTANTE: isto NÃO compila o app. São verificações de fonte que cobrem
# os invariantes da migração para patches dinâmicos. A compilação iOS
# (swift/xcodebuild) NÃO é executável neste ambiente e por isso NÃO é
# declarada aprovada no RELATORIO_MISSAO_21.md.
#
# Uso: bash scripts/ios_static_checks_missao21.sh
set -u
cd "$(dirname "$0")/.."

PASS=0
FAIL=0

check() {
  local desc="$1"; shift
  if "$@" >/dev/null 2>&1; then
    echo "PASS  $desc"
    PASS=$((PASS+1))
  else
    echo "FAIL  $desc"
    FAIL=$((FAIL+1))
  fi
}

not_found() { ! grep -rn "$1" "$2" >/dev/null 2>&1; }
found() { grep -rn "$1" "$2" >/dev/null 2>&1; }

echo "== Missão 21 — checagens estáticas iOS (fonte) =="

# 1. Nenhuma dependência da lista hardcoded removida
check "SwagFunctionsView.swift não existe mais" \
  test ! -f ThreeOneOSFive/Zrok/SwagFunctionsView.swift
check "nenhuma invocação de SwagFunctionsView( no código" \
  not_found "SwagFunctionsView(" ThreeOneOSFive/Zrok
check "nenhum .3105 empacotado em ThreeOneOSFive/ (bundle inputs)" \
  bash -c '! find ThreeOneOSFive -name "*.3105" | grep -q .'
check "pbxproj sem referência a arquivos .3105" \
  bash -c '! grep -q "\.3105" ThreeOneOSFive.xcodeproj/project.pbxproj'
check "nenhum nome de patch hardcoded (HS ALTO/BARRIGA/PEITO/SACI...) no Swift" \
  bash -c '! grep -rn "HS ALTO\|HS BARRIGA\|HS PEITO\|HS SACI\|HS PESCOÇO" ThreeOneOSFive/Zrok --include="*.swift"'

# 2. Navegação: 2 abas (Home + Catálogo dinâmico)
check "SwagBottomNavView declara só as abas Home e Catálogo (sem tuple de aba Patches)" \
  bash -c 'grep -q "(\"Home\", \"house.fill\")" ThreeOneOSFive/Zrok/SwagBottomNavView.swift && grep -q "(\"Catálogo\", \"square.grid.2x2.fill\")" ThreeOneOSFive/Zrok/SwagBottomNavView.swift && ! grep "Patches" ThreeOneOSFive/Zrok/SwagBottomNavView.swift | grep -v "^\s*//" | grep -q .'
check "ActivationView não referencia mais SwagFunctionsView como aba" \
  not_found "SwagFunctionsView()" ThreeOneOSFive/Zrok/ActivationView.swift
check "ActivationView renderiza ZrokPublishedTabsView na aba do catálogo" \
  found "ZrokPublishedTabsView" ThreeOneOSFive/Zrok/ActivationView.swift

# 3. Estados de erro/vazio (nunca simular patches)
check "catálogo tem estado vazio próprio (\"Nenhum patch publicado\")" \
  found "Nenhum patch publicado" ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift
check "catálogo tem estado de erro para API indisponível" \
  found "Não foi possível carregar o catálogo" ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift
check "sync service registra lastError (erro propagado, não silêncio)" \
  found "lastError" ThreeOneOSFive/Zrok/RemoteAppConfigSyncService.swift

# 4. Download: magic + SHA-256 + gates de integridade
check "download valida magic bytes 3105PATCH" \
  found "3105PATCH" ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift
check "download valida SHA-256 do pacote" \
  found "sha256" ThreeOneOSFive/Zrok/ZrokPatchDownloadManager.swift

# 5. Ativação: só marca ativado APÓS sucesso real (receipt), nunca antes;
#    falha mostra erro claro e NÃO grava receipt de ativação.
check "isApplied deriva apenas de receipts reais de sucesso" \
  found "isApplied = publishedReceipts\[id\] != nil" ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift
check "falha no download/aplicação: mensagem de erro, sem gravar receipt" \
  bash -c 'grep -A3 "case .failure(let error):" ThreeOneOSFive/Zrok/ZrokPublishedTabsView.swift | grep -q "Erro"'

# 6. Catálogo remoto: contrato validado no cliente
check "RemoteAppConfigSyncService valida estrutura do catálogo" \
  found "validateCatalogStructure" ThreeOneOSFive/Zrok/RemoteAppConfigSyncService.swift

# 7. Sem placeholders no cliente
check "nenhum placeholder Anti-Ban / Instant Patch Loader / Cache Cleaner no Swift" \
  bash -c '! grep -rn "Anti-Ban\|Instant Patch Loader\|Cache Cleaner" ThreeOneOSFive/Zrok --include="*.swift"'

echo
echo "Resultado: $PASS PASS / $FAIL FAIL"
[ "$FAIL" -eq 0 ]
