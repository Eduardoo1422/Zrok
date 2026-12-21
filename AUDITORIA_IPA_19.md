# AUDITORIA IPA — Missão 19

**Status:** O "IPA" gerado é um **ZIP** (Payload-style) e está **sem assinatura** — não é um IPA instalável.

## O que foi gerado

- **Artefato:** nome `ipa` (ID 17179208051) no run [50191883147](https://github.com/Eduardoo1422/3105/actions/runs/50191883147)
- **Arquivo:** `m19-unsigned-001.ipa` — SHA-256 `538b559db5998724cddf84396ca87aaca0266725b0a48bdf6c2ba156d81497a4`, 4.572.593 bytes
- **Formato:** ZIP (estrutura `Payload/3105.app/…`), não um pacote de instalação (.ipa / xar).

## Conteúdo inspecionado (22 entradas)

```
Payload/
Payload/3105.app/
Payload/3105.app/3105                  (binário Mach-O de 64 bits / arm64)
Payload/3105.app/3105.debug.dylib
Payload/3105.app/__preview.dylib
Payload/3105.app/AppIcon60x60@2x.png, AppIcon76x76@2x~ipad.png
Payload/3105.app/Info.plist
Payload/3105.app/Assets.car
Payload/3105.app/*.lproj/Localizable.strings (en, vi, zh-Hans)
Payload/3105.app/HS ALTO.3105
Payload/3105.app/HS BARRIGA.3105
Payload/3105.app/HS PEITO.3105
Payload/3105.app/HS PESCOÇO.3105
Payload/3105.app/HS PESCOÇO-ANTENA.3105
Payload/3105.app/HS SACI.3105
```

## Info.plist (app)

- `CFBundleIdentifier = com.apple.mobile.MobileHouseArrest`
- `CFBundleShortVersionString = 2.0`, `CFBundleVersion = 8`
- `MinimumOSVersion = 16.0`
- `UIRequiredDeviceCapabilities = arm64` (build para dispositivo, não simulador)
- UTI `com.yangjiii.3105.patch-package` ("3105 Patch Package") e `ZrokAPIUrl` presentes

## Assinatura

- **Nenhuma:** o build usou `CODE_SIGNING_ALLOWED=NO` (use_signing=false).
- Não há provisionamento, identity ou entitlements no pacote.

## Conclusão

O pacote contém o app compilado a partir do commit `93c4e66` (estado atual do working tree) e os 6 recursos `.3105` embutidos. Porém, por ser um ZIP sem assinatura, **não é instalável** e não pode ser considerado IPA validado.
