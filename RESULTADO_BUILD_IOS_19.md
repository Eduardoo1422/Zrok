# RESULTADO BUILD IOS — Missão 19

**Status:** BUILD APROVADO (sem erros), mas **sem IPA instalável** (unsigned, zip).

## Resumo

| Campo | Valor |
|---|---|
| Workflow | `ios-build.yml` (IOS Build) |
| Run | [50191883147](https://github.com/Eduardoo1422/3105/actions/runs/50191883147) |
| Job | `build` (ID 154791044180) — **success** (~1m33s) |
| Build ID | `m19-unsigned-001` |
| Snapshot commit | `93c4e66abddb511565b33e4bd1f919672fd0d394` |
| Scheme | `3105` (alvo `3105`) |
| Configuration | `Debug` |
| Destination | `generic/platform=iOS` |
| Signing | **off** (`use_signing=false`, `CODE_SIGNING_ALLOWED=NO`) |
| Xcode | 26.6 (app `Xcode_26.6.app`); iOS SDK 26.5 |
| Runner | `macos-latest` |

## Comando xcodebuild (canto do log)

```
xcodebuild -project ./ThreeOneOSFive.xcodeproj -scheme '3105' -configuration 'Debug' \
  -destination 'generic/platform=iOS' … CODE_SIGNING_ALLOWED=NO build
```

## Resultado

- **Conclusão:** success (job). Nenhum erro de compilação Swift/C.
- **Warnings (não bloqueantes):** 3 em Swift + vários em C de `ThreeOneOSFive/kexploit/*` (detalhes em `RELATORIO_MISSAO_19.md` §6).

## Artefato

- **Nome:** `ipa` (ID 17179208051)
- **Arquivo:** `m19-unsigned-001.ipa` (zip, não um IPA)
- **SHA-256:** `538b559db5998724cddf84396ca87aaca0266725b0a48bdf6c2ba156d81497a4`
- **Tamanho:** 4.572.593 bytes
- **Caminho local:** `/tmp/opencode/missao19/m19-unsigned-001.ipa`

## Não feito (pendente de autorização)

- Build assinado (`use_signing=true`) e exportação real de IPA (`xcodebuild -exportArchive`).
- Testes (backend/frontend iOS) — o workflow `ios-build.yml` não roda testes.
