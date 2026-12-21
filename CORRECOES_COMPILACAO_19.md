# CORRECOES COMPILACAO — Missão 19

**Status:** Nenhuma correção necessária a nível de compilação — o build passou (job `success`).

## Erros de compilação

Nenhum. O job `build` (run 50191883147) concluiu com `success`; nenhum `error:` de compilador.

## Warnings (não bloqueantes)

Swift (3):

| Arquivo:linha | Warning |
|---|---|
| `ThreeOneOSFive/Zrok/ZrokFeatureManager.swift:20:27` | variable 'self' was written to, but never read |
| `ThreeOneOSFive/helpers/DisplayIdentityAttribution.swift:51:45` | 'windows' was deprecated in iOS 15.0: Use UIWindowScene.windows |
| `ThreeOneOSFive/App.swift:230:32` | expression is 'async' but is not marked with 'await' (is an error in the Swift 6 language mode) |

C (9, em `ThreeOneOSFive/kexploit/kexploit_opa334.m` e `ThreeOneOSFive/kexploit/krw.m`):

- `-Wstrict-prototypes` (kexploit_opa334.m:163:22)
- `-Wincompatible-pointer-types-discards-qualifiers` (kexploit_opa334.m:207:43; krw.m:186:43)
- `-Wdeprecated-declarations` (kexploit_opa334.m:243:13)
- `-Wunused-variable` (kexploit_opa334.m:243:9; kexploit_opa334.m:388:17)
- `-Wcomma` (kexploit_opa334.m:355:27)
- `-Wshorten-64-to-32` (kexploit_opa334.m:375:13; kexploit_opa334.m:375:21; kexploit_opa334.m:388:21)

Nenhum deles bloqueou a compilação (Swift 5 mode / C warnings). Correções, se desejadas, exigem autorização e nova build.
