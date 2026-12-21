#!/usr/bin/env bash
# =============================================================================
# Missão 14 — Etapa 10: SCRIPT DE TESTE EM DISPOSITIVO REAL (iOS)
# =============================================================================
# Este script NÃO compila nada neste ambiente Linux (não há swiftc/xcodebuild).
# Ele foi preparado para ser executado em um Mac com Xcode, para validar no
# iPhone real a cadeia: painel web -> backend -> catálogo dinâmico -> download
# .3105 -> execução -> estados de UI.
#
# Uso (em um Mac, com o repositório clonado e um iPhone conectado/pareado):
#   chmod +x scripts/teste_dispositivo_missao_14.sh
#   ZROK_API_URL="http://<ip-da-macina>:3000/api/v1" \
#   ZROK_LICENSE_KEY="ZROK-XXXX-XXXX" \
#   ./scripts/teste_dispositivo_missao_14.sh
#
# Pré-condições:
#   - Xcode 15+ (xcodebuild, xcrun devicectl) instalado e Apple ID com signing
#   - iPhone fisico com iOS 17+ (preferencialmente iOS 18/26 para testar o
#     gate de sandbox), desbloqueado e pareado
#   - backend local acessivel pelo iPhone (mesma rede; nao usar producao)
#   - uma licença local criada no painel (nao usar credenciais reais)
# =============================================================================
set -uo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
SCHEME="ThreeOneOSFive"
PROJECT="$REPO/ThreeOneOSFive.xcodeproj"
OUT_DIR="${OUT_DIR:-$REPO/missao-14-evidencias-ios}"
LOG_FILE="$OUT_DIR/log-stream.txt"
BUILD_LOG="$OUT_DIR/xcodebuild.log"

log()  { printf '\n=== %s ===\n' "$*"; }
fail() { printf 'FALHA: %s\n' "$*"; exit 1; }

command -v xcodebuild >/dev/null 2>&1 || fail "xcodebuild ausente — este script precisa de um Mac com Xcode (Etapa 10: sem toolchain Apple neste ambiente Linux)."
command -v xcrun >/dev/null 2>&1 || fail "xcrun ausente."
mkdir -p "$OUT_DIR"

# -----------------------------------------------------------------------------
log "1. Ambiente Apple"
xcodebuild -version | tee "$OUT_DIR/xcodebuild-version.txt"
xcrun devicectl list devices 2>&1 | tee "$OUT_DIR/devices.txt" || true

# -----------------------------------------------------------------------------
log "2. Build para DISPOSITIVO REAL (nao simular compilacao)"
xcodebuild \
  -project "$PROJECT" \
  -scheme "$SCHEME" \
  -configuration Debug \
  -destination 'generic/platform=iOS' \
  -allowProvisioningUpdates \
  CODE_SIGN_STYLE=Automatic \
  build 2>&1 | tee "$BUILD_LOG" | tail -5
# Falha explicita se o build nao passar (nada de declarar iOS pronto sem compilar)
if ! grep -q "BUILD SUCCEEDED" "$BUILD_LOG"; then
  fail "xcodebuild nao reportou BUILD SUCCEEDED — veja $BUILD_LOG"
fi
echo "BUILD SUCCEEDED — compilação real aprovada" | tee "$OUT_DIR/build-status.txt"

# -----------------------------------------------------------------------------
log "3. Instalacao e lancamento no dispositivo"
DEVICE_NAME="${DEVICE_NAME:-}"
if [ -z "$DEVICE_NAME" ]; then
  DEVICE_NAME=$(xcrun devicectl list devices 2>/dev/null | awk '/iPhone/ {print $NF; exit}')
fi
[ -n "$DEVICE_NAME" ] || fail "Nenhum iPhone detectado (conecte e desbloqueie o aparelho)."

APP_PATH=$(find "$REPO/build" -name "*.app" -maxdepth 6 2>/dev/null | head -1)
[ -n "$APP_PATH" ] || APP_PATH=$(find ~/Library/Developer/Xcode/DerivedData -name "ThreeOneOSFive.app" -path "*iphoneos*" 2>/dev/null | head -1)
[ -n "$APP_PATH" ] || fail "Produto .app nao encontrado apos o build."

xcrun devicectl device install app --device "$DEVICE_NAME" "$APP_PATH" 2>&1 | tee "$OUT_DIR/install.txt"
BUNDLE_ID=$(defaults read "$APP_PATH/Info.plist" CFBundleIdentifier 2>/dev/null || echo "dev.zrok.enterprise")
xcrun devicectl device process launch --device "$DEVICE_NAME" "$BUNDLE_ID" 2>&1 | tee "$OUT_DIR/launch.txt"

# -----------------------------------------------------------------------------
log "4. Captura de logs do app durante os testes (em segundo plano)"
xcrun devicectl device console --device "$DEVICE_NAME" > "$LOG_FILE" 2>&1 &
CONSOLE_PID=$!
trap 'kill $CONSOLE_PID 2>/dev/null || true' EXIT

# -----------------------------------------------------------------------------
cat <<'CHECKLIST'

5. CHECKLIST MANUAL NO APARELHO (executar agora, com o backend local no ar)

   Cenário A — primeiro patch publicado no painel:
     [ ] No painel web: criar patch -> enviar .3105 -> Publicar.
     [ ] No app: aba "Catálogo" -> o patch aparece SEM reinstalar o IPA.
     [ ] Badge de versão "v1.0.0" visível; botão "Executar".
     [ ] Tocar Executar -> estado "Carregando/Baixando" -> "✓ Aplicado com sucesso".
     [ ] Botão vira "Restaurar"; badge "• Aplicado".

   Cenário B — dinamismo (patch que nunca existiu):
     [ ] Criar OUTRO patch novo no painel e publicar.
     [ ] Ele aparece no app após o sync (<=30s ou ao voltar ao 1º plano)
          sem qualquer rebuild do app.

   Cenário C — rename:
     [ ] Renomear o patch no painel; NÃO re-publicar.
     [ ] Após o sync, o novo nome aparece no app (mesmo resourceId).

   Cenário D — substituição (nova versão):
     [ ] Enviar novo .3105 (Replace) e re-publicar.
     [ ] No app: badge "Atualização disponível" + botão "Atualizar".
     [ ] Ao atualizar: restaura a versão anterior e baixa a nova;
          hash SHA-256 conferido (log "integrity" sem erro).

   Cenário E — desativação:
     [ ] Desativar o patch no painel.
     [ ] No app: elemento com badge "Indisponível" e botão desabilitado;
          download recusado (404) sem crash.

   Cenário F — falha de conexão:
     [ ] Desligar a rede do iPhone (modo avião).
     [ ] Ao voltar ao app: banner "⚠️ Falha de sincronização — exibindo dados
          locais" + "Última atualização: ..."; catálogo cacheado continua
          visível (nunca substituído por resposta incompleta).
     [ ] Reconectar -> banner some após novo sync.

   Cenário G — pacote inválido no upload:
     [ ] Tentar enviar arquivo sem magic "3105PATCH\0" -> painel mostra erro
          explícito; nada é publicado.

   Cenário H — pacote corrompido/ausente no servidor:
     [ ] (Operador) corromper/remover o arquivo no storage e re-publicar.
     [ ] No app: estado "⚠️ Erro: Falha de integridade..." ou
          "Pacote indisponível..." — NUNCA "Aplicado".

   Estados de UI obrigatórios (Etapa 8):
     [ ] Carregando / Disponível / Baixando / Pronto / Indisponível /
         Atualização disponível / Falha de sincronização /
         Pacote incompatível / Falha de aplicação — sem loading infinito.

   Gate de sandbox (Etapa 5, iOS 26+):
     [ ] Com sandbox escape INATIVO: Executar -> erro claro
          "Acesso ao sandbox não está ativo..." (não um erro genérico).
     [ ] Com sandbox escape ATIVO: execução real dentro do container alvo.

   Grupos embutidos (Etapa 2):
     [ ] Aba "Patches" (SwagFunctionsView) continua funcionando normalmente
          com os grupos embutidos — nada foi removido.

CHECKLIST

# -----------------------------------------------------------------------------
log "6. Encerrar captura e arquivar evidências"
kill $CONSOLE_PID 2>/dev/null || true
{
  echo "data=$(date -Is)"
  echo "xcodebuild_log=$BUILD_LOG"
  echo "console_log=$LOG_FILE"
  echo "install=$OUT_DIR/install.txt"
  echo "launch=$OUT_DIR/launch.txt"
} | tee "$OUT_DIR/index.txt"

log "Evidências em $OUT_DIR"
echo "Preencha o checklist acima e anexe os logs ao RELATORIO_MISSAO_14.md (seção D)."
