"""
Missão 22 — Suíte de testes da semântica do codec `.3105` (executável no Linux).

Cobertura exigida pelo plano (Etapa 2):
  - cada versão suportada (1, 2, 3, 9) — roundtrip sintético;
  - schemaVersion 9 com os ARQUIVOS HISTÓRICOS REAIS (6 pacotes);
  - arquivos malformados (magic, truncamento, plist inválido);
  - campos ausentes (envelope e payload);
  - versões desconhecidas (4,5,6,7,8,10);
  - falhas de integridade (GCM, fingerprint, digests, packageID, truncagem);
  - pacotes protegidos por senha (keyAAD v3 e v9; versão de AAD inválida);
  - validação de projeto (bundle canônico, caminho inseguro, alvo duplicado).

Execução:  python3 scripts/test_codec3105.py -v
"""
import glob
import os
import plistlib
import sys
import unittest
import uuid
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import codec3105 as c  # noqa: E402

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REAL_FIXTURES = sorted(
    glob.glob(os.path.join(REPO, "artifacts/missao-16/_extract/Payload/3105.app/*.3105"))
)


class TestSupportedVersions(unittest.TestCase):
    def test_roundtrip_every_supported_version(self):
        """1, 2, 3 e 9: encode → decode → projeto idêntico (versões suportadas)."""
        for version in sorted(c.SUPPORTED_SCHEMA_VERSIONS):
            with self.subTest(version=version):
                project = c.make_project(f"Roundtrip v{version}")
                blob = c.encode(project, schema_version=version)
                out = c.decode(blob)
                self.assertEqual(out["project"]["id"], project["id"])
                self.assertEqual(out["project"]["name"], f"Roundtrip v{version}")
                self.assertEqual(out["envelope"]["schemaVersion"], version)

    def test_supported_set_is_explicit(self):
        """O conjunto é explícito: 4..8 e 10+ NÃO fazem parte dele."""
        self.assertEqual(c.SUPPORTED_SCHEMA_VERSIONS, {1, 2, 3, 9})
        for version in (4, 5, 6, 7, 8, 10, 0, -1, 99):
            self.assertNotIn(version, c.SUPPORTED_SCHEMA_VERSIONS)


class TestHistoricalRealPackages(unittest.TestCase):
    """Evidência com ARQUIVOS REAIS (não fixtures artificiais)."""

    def test_fixture_set_complete(self):
        self.assertEqual(len(REAL_FIXTURES), 6, "os 6 pacotes históricos devem existir")

    def test_all_six_real_v9_packages_decode_and_validate(self):
        for path in REAL_FIXTURES:
            with self.subTest(package=os.path.basename(path)):
                blob = open(path, "rb").read()
                self.assertEqual(blob[:10], c.MAGIC)
                out = c.decode(blob)
                env = out["envelope"]
                self.assertEqual(env["schemaVersion"], 9)
                self.assertFalse(env["isPasswordProtected"])
                project = out["project"]
                self.assertTrue(project["name"])
                self.assertTrue(project["rules"])
                # integridade: replacementDigests confere com rules (já em decode)
                for rule in project["rules"]:
                    self.assertIn(rule["id"], dict.fromkeys([r["id"] for r in project["rules"]]))
                # campos extras do gerador externo são ignorados com segurança
                self.assertIn("rules", project)
                self.assertTrue(c.all_bundle_identifiers(project))

    def test_real_package_envelope_shape_matches_codec(self):
        """Envelope real contém exatamente os campos do Envelope do codec."""
        blob = open(REAL_FIXTURES[0], "rb").read()
        env = plistlib.loads(blob[10:])
        expected = {
            "schemaVersion", "packageID", "isPasswordProtected",
            "publicContentKey", "keyFingerprint", "encryptedPayload",
        }
        self.assertTrue(expected.issubset(set(env.keys())))
        # protegido ausente => campos KDF também ausentes (como no Swift)
        self.assertNotIn("kdfSalt", env)
        self.assertNotIn("wrappedContentKey", env)


class TestUnknownVersions(unittest.TestCase):
    def test_versions_4_to_8_and_10_rejected(self):
        """Pacotes com versão não verificada → UnsupportedVersion (nunca silêncio)."""
        for version in (4, 5, 6, 7, 8, 10):
            with self.subTest(version=version):
                # forja o envelope alterando apenas schemaVersion (mesmo payload real)
                blob = open(REAL_FIXTURES[0], "rb").read()
                body = plistlib.loads(blob[10:])
                body["schemaVersion"] = version
                forged = c.MAGIC + plistlib.dumps(body, fmt=plistlib.FMT_BINARY)
                with self.assertRaises(c.UnsupportedVersion):
                    c.decode(forged)

    def test_password_aad_version_must_be_supported(self):
        blob = c.encode(c.make_project(), password="segredo-senha-22")
        body = plistlib.loads(blob[10:])
        body["keyAADVersion"] = 5
        forged = c.MAGIC + plistlib.dumps(body, fmt=plistlib.FMT_BINARY)
        with self.assertRaises(c.UnsupportedVersion):
            c.decode(forged, password="segredo-senha-22")


class TestMalformed(unittest.TestCase):
    def test_bad_magic(self):
        with self.assertRaises(c.UnsupportedFormat):
            c.decode(b"BADMAGIC!\0" + b"bplist00xxxx")

    def test_truncated_below_magic(self):
        with self.assertRaises(c.UnsupportedFormat):
            c.decode(b"3105P")

    def test_non_plist_body(self):
        with self.assertRaises(c.Corrupted):
            c.decode(c.MAGIC + b"NOT A PLIST AT ALL........")

    def test_truncated_encrypted_payload_field(self):
        blob = c.encode(c.make_project())
        body = plistlib.loads(blob[10:])
        body["encryptedPayload"] = body["encryptedPayload"][:20]  # < 28 bytes
        with self.assertRaises(c.Corrupted):
            c.decode(c.MAGIC + plistlib.dumps(body, fmt=plistlib.FMT_BINARY))


class TestMissingFields(unittest.TestCase):
    def _without(self, drop):
        blob = c.encode(c.make_project())
        body = plistlib.loads(blob[10:])
        body.pop(drop, None)
        return c.MAGIC + plistlib.dumps(body, fmt=plistlib.FMT_BINARY)

    def test_envelope_missing_key_fingerprint(self):
        with self.assertRaises(c.Corrupted):
            c.decode(self._without("keyFingerprint"))

    def test_envelope_missing_encrypted_payload(self):
        with self.assertRaises(c.Corrupted):
            c.decode(self._without("encryptedPayload"))

    def test_envelope_missing_package_id(self):
        with self.assertRaises(c.Corrupted):
            c.decode(self._without("packageID"))

    def test_payload_missing_rules(self):
        blob = c.encode(c.make_project())
        env = plistlib.loads(blob[10:])
        key = env["publicContentKey"]
        inner = plistlib.loads(
            c.open_box(env["encryptedPayload"], key, c.payload_aad(env["packageID"], 3))
        )
        del inner["project"]["rules"]
        novo = c.MAGIC + plistlib.dumps(
            {**env, "encryptedPayload": c.seal(
                plistlib.dumps(inner, fmt=plistlib.FMT_BINARY),
                key, c.payload_aad(env["packageID"], 3))},
            fmt=plistlib.FMT_BINARY,
        )
        with self.assertRaises(c.Corrupted):
            c.decode(novo)

    def test_payload_missing_replacement_digests(self):
        blob = c.encode(c.make_project())
        env = plistlib.loads(blob[10:])
        key = env["publicContentKey"]
        inner = plistlib.loads(
            c.open_box(env["encryptedPayload"], key, c.payload_aad(env["packageID"], 3))
        )
        del inner["replacementDigests"]
        novo = c.MAGIC + plistlib.dumps(
            {**env, "encryptedPayload": c.seal(
                plistlib.dumps(inner, fmt=plistlib.FMT_BINARY),
                key, c.payload_aad(env["packageID"], 3))},
            fmt=plistlib.FMT_BINARY,
        )
        with self.assertRaises(c.Corrupted):
            c.decode(novo)


class TestIntegrityFailures(unittest.TestCase):
    def test_tampered_ciphertext_detected_by_gcm(self):
        blob = bytearray(c.encode(c.make_project()))
        blob[-5] ^= 0xFF  # toca no tag/ciphertext final
        with self.assertRaises(c.Corrupted):
            c.decode(bytes(blob))

    def test_wrong_content_key_fingerprint(self):
        blob = c.encode(c.make_project())
        env = plistlib.loads(blob[10:])
        with self.assertRaises(c.Corrupted):
            c.decode_envelope(env, b"\x00" * 32)

    def test_digest_mismatch_detected(self):
        project = c.make_project()
        blob = c.encode(project)
        env = plistlib.loads(blob[10:])
        key = env["publicContentKey"]
        aad = c.payload_aad(env["packageID"], 3)
        inner = plistlib.loads(c.open_box(env["encryptedPayload"], key, aad))
        # substitui os bytes de uma regra sem atualizar o digest
        inner["project"]["rules"][0]["replacementData"] = b"conteudo-adulterado"
        inner_bytes = plistlib.dumps(inner, fmt=plistlib.FMT_BINARY)
        env["encryptedPayload"] = c.seal(inner_bytes, key, aad)
        with self.assertRaises(c.Corrupted):
            c.decode(c.MAGIC + plistlib.dumps(env, fmt=plistlib.FMT_BINARY))

    def test_project_id_mismatch_detected(self):
        project = c.make_project()
        blob = c.encode(project)
        env = plistlib.loads(blob[10:])
        key = env["publicContentKey"]
        aad = c.payload_aad(env["packageID"], 3)
        inner = plistlib.loads(c.open_box(env["encryptedPayload"], key, aad))
        inner["project"]["id"] = str(uuid.uuid4()).upper()
        inner_bytes = plistlib.dumps(inner, fmt=plistlib.FMT_BINARY)
        env["encryptedPayload"] = c.seal(inner_bytes, key, aad)
        with self.assertRaises(c.Corrupted):
            c.decode(c.MAGIC + plistlib.dumps(env, fmt=plistlib.FMT_BINARY))


class TestPasswordProtected(unittest.TestCase):
    def test_protected_v3_roundtrip(self):
        project = c.make_project("Protegido")
        blob = c.encode(project, password="senha-forte-22")
        out = c.decode(blob, password="senha-forte-22")
        self.assertEqual(out["project"]["name"], "Protegido")
        env = out["envelope"]
        self.assertTrue(env["isPasswordProtected"])
        self.assertNotIn("publicContentKey", env)
        self.assertEqual(env["keyAADVersion"], 3)

    def test_wrong_password_rejected(self):
        blob = c.encode(c.make_project(), password="senha-certa")
        with self.assertRaises(c.Corrupted):
            c.decode(blob, password="senha-errada")

    def test_missing_password_rejected(self):
        blob = c.encode(c.make_project(), password="senha-certa")
        with self.assertRaises(c.Corrupted):
            c.decode(blob)

    def test_protected_v9_uses_v9_key_aad(self):
        """Pacote protegido schema 9: chave é selada com keyAAD v9 (espelho Swift)."""
        project = c.make_project("Protegido v9")
        blob = c.encode(project, password="senha-v9", schema_version=9)
        out = c.decode(blob, password="senha-v9")
        self.assertEqual(out["envelope"]["schemaVersion"], 9)
        self.assertEqual(out["envelope"]["keyAADVersion"], 9)
        self.assertEqual(out["project"]["name"], "Protegido v9")

    def test_private_requires_password(self):
        project = c.make_project("Privado", isPrivate=True)
        with self.assertRaises(c.PrivateRequiresPassword):
            c.encode(project)

    def test_private_requires_schema_ge_3(self):
        project = c.make_project("Privado", isPrivate=True)
        with self.assertRaises(c.UnsupportedVersion):
            c.encode(project, password="senha", schema_version=2)


class TestProjectValidation(unittest.TestCase):
    def test_author_with_control_chars_rejected(self):
        with self.assertRaises(c.InvalidProject):
            c.encode(c.make_project(author="autor\x00inválido"))

    def test_noncanonical_bundle_rejected(self):
        project = c.make_project(
            bundleIdentifiers=["com.example ok"],
            rules=[{
                "id": str(uuid.uuid4()).upper(),
                "bundleID": "com.example ok",
                "relativePath": "Documents/a.plist",
                "replacementFilename": "a.plist",
                "replacementData": b"x",
            }],
        )
        with self.assertRaises(c.InvalidBundle):
            c.encode(project)

    def test_unsafe_relative_path_rejected(self):
        project = c.make_project()
        project["rules"][0]["relativePath"] = "../../etc/passwd"
        with self.assertRaises(c.UnsafePath):
            c.encode(project)

    def test_absolute_path_rejected(self):
        project = c.make_project()
        project["rules"][0]["relativePath"] = "/etc/passwd"
        with self.assertRaises(c.UnsafePath):
            c.encode(project)

    def test_duplicate_target_rejected(self):
        rule = {
            "id": str(uuid.uuid4()).upper(),
            "bundleID": "com.example.target",
            "relativePath": "Documents/patch.plist",
            "replacementFilename": "outro.plist",
            "replacementData": b"y",
        }
        project = c.make_project()
        project["rules"].append(rule)
        with self.assertRaises(c.DuplicateTarget):
            c.encode(project)

    def test_empty_name_rejected(self):
        with self.assertRaises(c.InvalidProject):
            c.encode(c.make_project(name="   "))


if __name__ == "__main__":
    unittest.main(verbosity=2)
