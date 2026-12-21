#!/usr/bin/env bash
# Missão 22 — Etapa 8: checagens ESTÁTICAS iOS (sem Xcode/macOS).
#
# IMPORTANTE: isto NÃO compila o app. A compilação iOS exige macOS/Xcode e a
# infra de CI exige commit+push (não autorizados nesta missão) — ver
# RELATORIO_MISSAO_22.md (§6/§7). Aqui se cobre os INVARIANTES de fonte:
#   1. todas as checagens da Missão 21 continuam verdes (via sub-script);
#   2. o suporte a schemaVersion 9 no codec é EXPLÍCITO e não afrouxa nada.
#
# Uso: bash scripts/ios_static_checks_missao22.sh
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

found() { grep -rn "$1" "$2" >/dev/null 2>&1; }
not_found() { ! grep -rn "$1" "$2" >/dev/null 2>&1; }

CODEC=ThreeOneOSFive/helpers/PatchPackageCodec.swift

echo "== Missão 22 — checagens estáticas iOS (fonte) =="

# ---- 1. Regressão: toda a suíte da Missão 21 precisa continuar verde ----
if bash scripts/ios_static_checks_missao21.sh > /tmp/m21_checks.out 2>&1; then
  echo "PASS  suíte Missão 21 completa (17 checagens) preservada"
  PASS=$((PASS+1))
else
  echo "FAIL  suíte Missão 21 completa preservada (ver /tmp/m21_checks.out)"
  FAIL=$((FAIL+1))
fi

# ---- 2. Suporte a schemaVersion 9 (Etapa 2) -----------------------------
check "codec declara o conjunto EXPLÍCITO supportedSchemaVersions = [1,2,3,9]" \
  found 'supportedSchemaVersions: Set<Int> = \[1, 2, 3, 9\]' "$CODEC"

check "NENHUM guard de faixa min...max restante (nenhuma versão fora do conjunto passa)" \
  bash -c "! grep -n 'minimumSchemaVersion\\.\\.\\.latestSchemaVersion' $CODEC | grep -q ."

check "encode usa o conjunto suportado (guarda 1)" \
  bash -c "grep -A1 'guard supportedSchemaVersions.contains(schemaVersion)' $CODEC | grep -q unsupportedVersion"

check "parseEnvelope usa o conjunto suportado (guarda 2 — leitura)" \
  bash -c "grep -A1 'guard supportedSchemaVersions.contains(envelope.schemaVersion)' $CODEC | grep -q unsupportedVersion"

check "keyAADVersion desconhecida => unsupportedVersion (erro ESPECÍFICO, não genérico)" \
  bash -c "grep -B2 -A3 'keyAADVersion ?? envelope.schemaVersion' $CODEC | grep -q unsupportedVersion"

check "versão de codificação padrão inalterada (latestSchemaVersion = 3)" \
  found 'latestSchemaVersion = 3' "$CODEC"

check "erro unsupportedVersion continua declarado no PatchPackageError" \
  found 'case unsupportedVersion' ThreeOneOSFive/helpers

# ---- 3. Integridade NÃO foi afrouxada pelo suporte a v9 -----------------
check "verificação de keyFingerprint (SHA-256 da content key) presente" \
  found 'keyFingerprint' "$CODEC"
check "digests de replacementData verificados no decode" \
  found 'replacementDigests' "$CODEC"
check "AAD versionado por schemaVersion preservado (payloadAAD)" \
  found '3105PATCH/v' "$CODEC"
check "magic bytes 3105PATCH preservados" \
  found '3105PATCH' "$CODEC"
check "pacote privado continua exigindo proteção (>= 3)" \
  found 'privatePatchRequiresPassword' "$CODEC"

# ---- 4. Ferramentas de verificação executáveis existem ------------------
check "harness Python do codec existe (scripts/codec3105.py)" \
  test -f scripts/codec3105.py
check "suíte Python do codec existe (scripts/test_codec3105.py)" \
  test -f scripts/test_codec3105.py
check "os 6 pacotes históricos reais continuam em artifacts/ (evidência)" \
  bash -c '[ "$(ls artifacts/missao-16/_extract/Payload/3105.app/*.3105 2>/dev/null | wc -l)" -eq 6 ]'
check "nenhum .3105 voltou a ser bundle input do app" \
  bash -c '! find ThreeOneOSFive -name "*.3105" | grep -q .'

echo
echo "Resultado: $PASS PASS / $FAIL FAIL"
[ "$FAIL" -eq 0 ]
