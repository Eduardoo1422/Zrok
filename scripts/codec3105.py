"""
Missão 22 — Implementação de referência (Python) do codec `.3105`.

Espelha fielmente `ThreeOneOSFive/helpers/PatchPackageCodec.swift` e
`PatchPathValidator` para que a SEMÂNTICA do formato possa ser testada em
ambiente Linux (sem Xcode). Não é código de produção: é o instrumento de
verificação executável descrito no RELATORIO_MISSAO_22.md (§3/§7).

Formato (comprovado pelos pacotes históricos reais):
  magic "3105PATCH\\0" + binary plist do envelope:
    schemaVersion, keyAADVersion?, packageID (UUID str maiúsculo),
    isPasswordProtected, kdfSalt?, kdfIterations?, wrappedContentKey?,
    publicContentKey?, keyFingerprint (SHA-256 da content key, 32B),
    encryptedPayload (AES-256-GCM "combined": nonce12 || ct || tag16)
  Payload interno (descriptografado): {project, replacementDigests}
  AAD do payload: b"3105PATCH/v{schemaVersion}/payload/{packageID}"
  AAD da chave:   b"3105PATCH/v{schemaVersion}/key/{packageID}"

Erros espelham PatchPackageError: UnsupportedFormat, UnsupportedVersion,
Corrupted (invalidPasswordOrCorruptedPackage), InvalidProject,
InvalidBundle, UnsafePath, DuplicateTarget, PrivateRequiresPassword.
"""
from __future__ import annotations

import hashlib
import plistlib
import secrets
import re
import uuid as uuidlib
from datetime import datetime
from typing import Any, Optional

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

MAGIC = b"3105PATCH\0"
LATEST_SCHEMA_VERSION = 3
MINIMUM_SCHEMA_VERSION = 1
# Conjunto EXPLÍCITO de versões com suporte comprovado (1..3 do repositório,
# 9 dos pacotes históricos verificados). Versões intermediárias NUNCA são
# aceitas silenciosamente.
SUPPORTED_SCHEMA_VERSIONS = {1, 2, 3, 9}

KDF_MIN_ITERATIONS = 100_000
KDF_DEFAULT_ITERATIONS = 250_000
KDF_MAX_ITERATIONS = 1_000_000
MAX_AUTHOR_BYTES = 160
MAX_PASSWORD_BYTES = 1_024
MAX_PATH_BYTES = 4_096


class CodecError(Exception):
    """Base (equivale a PatchPackageError)."""


class UnsupportedFormat(CodecError):
    pass


class UnsupportedVersion(CodecError):
    pass


class Corrupted(CodecError):
    """invalidPasswordOrCorruptedPackage"""


class InvalidProject(CodecError):
    pass


class InvalidBundle(CodecError):
    pass


class UnsafePath(CodecError):
    pass


class DuplicateTarget(CodecError):
    pass


class PrivateRequiresPassword(CodecError):
    pass


# ---------------------------------------------------------------- AAD / crypto

def payload_aad(package_id: str, version: int) -> bytes:
    return f"3105PATCH/v{version}/payload/{package_id}".encode()


def key_aad(package_id: str, version: int) -> bytes:
    return f"3105PATCH/v{version}/key/{package_id}".encode()


def fingerprint(key: bytes) -> bytes:
    return hashlib.sha256(key).digest()


def seal(plaintext: bytes, key: bytes, aad: bytes) -> bytes:
    if len(key) != 32:
        raise Corrupted("key must be 32 bytes")
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(key).encrypt(nonce, plaintext, aad)


def open_box(combined: bytes, key: bytes, aad: bytes) -> bytes:
    if len(key) != 32:
        raise Corrupted("key must be 32 bytes")
    if len(combined) < 12 + 16:
        raise Corrupted("sealed box too short")
    nonce, data = combined[:12], combined[12:]
    try:
        return AESGCM(key).decrypt(nonce, data, aad)
    except Exception as exc:  # InvalidTag
        raise Corrupted(f"GCM authentication failed: {exc}") from exc


# ------------------------------------------------------- validação de projeto

_CTRL = re.compile(r"[\x00-\x1f\x7f]")


def canonical_bundle_identifier(raw: str) -> str:
    value = raw.strip()
    if (
        not value
        or len(value.encode()) > 255
        or _is_uuid(value)
        or "/" in value
        or "\\" in value
        or _CTRL.search(value)
    ):
        raise InvalidBundle(raw)
    components = value.split(".")
    if len(components) < 2:
        raise InvalidBundle(raw)
    for comp in components:
        if (
            not comp
            or not all(
                ("0" <= c <= "9") or ("A" <= c <= "Z") or ("a" <= c <= "z") or c == "-"
                for c in comp
            )
            or comp.startswith("-")
            or comp.endswith("-")
        ):
            raise InvalidBundle(raw)
    return value


def canonical_relative_path(raw: str) -> str:
    value = raw.strip()
    if (
        not value
        or len(value.encode()) > MAX_PATH_BYTES
        or value.startswith("/")
        or "\\" in value
        or "//" in value
        or _CTRL.search(value)
    ):
        raise UnsafePath(raw)
    components = value.split("/")
    if any(c == "" or c == "." or c == ".." for c in components):
        raise UnsafePath(raw)
    return "/".join(components)


def _is_uuid(value: str) -> bool:
    try:
        uuidlib.UUID(value)
        return True
    except ValueError:
        return False


def validate_project(project: dict) -> None:
    name = str(project.get("name", "")).strip()
    author = str(project.get("author", ""))
    if (
        not name
        or len(name.encode()) > 120
        or author != author.strip()
        or len(author.encode()) > MAX_AUTHOR_BYTES
        or _CTRL.search(author)
        or not all_bundle_identifiers(project)
    ):
        raise InvalidProject()

    bundles: set[str] = set()
    for supplied in project.get("bundleIdentifiers", []):
        bid = canonical_bundle_identifier(supplied)
        if bid != supplied or bid in bundles:
            raise InvalidProject()
        bundles.add(bid)

    dir_targets: set[str] = set()
    dir_ids: set[str] = set()
    for directory in project.get("directories", []):
        bid = canonical_bundle_identifier(directory.get("bundleID", ""))
        rel = canonical_relative_path(directory.get("relativePath", ""))
        if bid != directory.get("bundleID") or rel != directory.get("relativePath"):
            raise InvalidProject()
        if directory.get("id") in dir_ids:
            raise InvalidProject()
        dir_ids.add(directory.get("id"))
        if bundles and bid not in bundles:
            raise InvalidProject()
        key = bid + "\0" + rel
        if key in dir_targets:
            raise DuplicateTarget()
        dir_targets.add(key)

    rule_ids: set[str] = set()
    targets: set[str] = set()
    for rule in project.get("rules", []):
        bid = canonical_bundle_identifier(rule.get("bundleID", ""))
        rel = canonical_relative_path(rule.get("relativePath", ""))
        filename = rule.get("replacementFilename", "")
        if (
            bid != rule.get("bundleID")
            or rel != rule.get("relativePath")
            or rule.get("id") in rule_ids
            or not filename
            or len(filename.encode()) > 255
            or "/" in filename
            or "\\" in filename
            or _CTRL.search(filename)
        ):
            raise InvalidProject()
        rule_ids.add(rule.get("id"))
        if bundles and bid not in bundles:
            raise InvalidProject()
        key = bid + "\0" + rel
        if key in targets or key in dir_targets:
            raise DuplicateTarget()
        targets.add(key)


def all_bundle_identifiers(project: dict) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for bid in (
        list(project.get("bundleIdentifiers", []))
        + [d.get("bundleID", "") for d in project.get("directories", [])]
        + [r.get("bundleID", "") for r in project.get("rules", [])]
    ):
        if bid not in seen:
            seen.add(bid)
            out.append(bid)
    return out


# ------------------------------------------------------------------ decode

def parse_envelope(data: bytes) -> dict:
    if len(data) <= len(MAGIC) or data[: len(MAGIC)] != MAGIC:
        raise UnsupportedFormat()
    try:
        envelope = plistlib.loads(data[len(MAGIC):])
    except Exception as exc:
        raise Corrupted("envelope is not a valid plist") from exc
    if not isinstance(envelope, dict):
        raise Corrupted("envelope is not a dict")
    if envelope.get("schemaVersion") not in SUPPORTED_SCHEMA_VERSIONS:
        raise UnsupportedVersion(str(envelope.get("schemaVersion")))
    fp = envelope.get("keyFingerprint")
    payload = envelope.get("encryptedPayload")
    if not isinstance(fp, bytes) or len(fp) != 32 or not isinstance(payload, bytes) or len(payload) < 28:
        raise Corrupted("bad fingerprint/payload size")
    if envelope.get("isPasswordProtected"):
        aad_version = envelope.get("keyAADVersion", envelope.get("schemaVersion"))
        if aad_version not in SUPPORTED_SCHEMA_VERSIONS:
            raise UnsupportedVersion(str(aad_version))
        if (
            envelope.get("publicContentKey") is not None
            or not isinstance(envelope.get("kdfSalt"), bytes)
            or len(envelope.get("kdfSalt", b"")) != 16
            or not isinstance(envelope.get("kdfIterations"), int)
            or not KDF_MIN_ITERATIONS <= envelope["kdfIterations"] <= KDF_MAX_ITERATIONS
            or envelope.get("wrappedContentKey") is None
        ):
            raise Corrupted("bad protected envelope fields")
    else:
        if (
            envelope.get("kdfSalt") is not None
            or envelope.get("kdfIterations") is not None
            or envelope.get("wrappedContentKey") is not None
            or not isinstance(envelope.get("publicContentKey"), bytes)
            or len(envelope.get("publicContentKey", b"")) != 32
        ):
            raise Corrupted("bad unprotected envelope fields")
    if not isinstance(envelope.get("packageID"), str):
        raise Corrupted("packageID missing")
    return envelope


def derive_key(password: str, salt: bytes, iterations: int) -> bytes:
    if not KDF_MIN_ITERATIONS <= iterations <= KDF_MAX_ITERATIONS:
        raise Corrupted("kdf iterations out of range")
    if len(password.encode()) > MAX_PASSWORD_BYTES:
        raise Corrupted("password too long")
    return hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations, dklen=32)


def decode(data: bytes, password: Optional[str] = None) -> dict:
    """Retorna {"project": ..., "contentKey": ...} ou lança CodecError."""
    envelope = parse_envelope(data)
    if envelope["isPasswordProtected"]:
        if not password:
            raise Corrupted("password required")
        salt = envelope["kdfSalt"]
        wrapping_key = derive_key(password, salt, envelope["kdfIterations"])
        version = envelope.get("keyAADVersion", envelope["schemaVersion"])
        content_key = open_box(
            envelope["wrappedContentKey"], wrapping_key, key_aad(envelope["packageID"], version)
        )
    else:
        content_key = envelope["publicContentKey"]
    return decode_envelope(envelope, content_key)


def decode_envelope(envelope: dict, content_key: bytes) -> dict:
    if len(content_key) != 32 or fingerprint(content_key) != envelope["keyFingerprint"]:
        raise Corrupted("content key fingerprint mismatch")
    plaintext = open_box(
        envelope["encryptedPayload"], content_key,
        payload_aad(envelope["packageID"], envelope["schemaVersion"]),
    )
    try:
        wrapper = plistlib.loads(plaintext)
    except Exception as exc:
        raise Corrupted("payload is not a valid plist") from exc
    if not isinstance(wrapper, dict) or "project" not in wrapper or "replacementDigests" not in wrapper:
        raise Corrupted("payload missing project/replacementDigests")
    project = wrapper["project"]
    digests = wrapper["replacementDigests"]
    if project.get("id") != envelope["packageID"]:
        raise Corrupted("project.id != envelope.packageID")
    if project.get("isPrivate") and not (
        envelope["schemaVersion"] >= 3 and envelope["isPasswordProtected"]
    ):
        raise Corrupted("private project requires protected v3+ package")
    # Campos obrigatórios do modelo atual (Swift PatchProject/PatchRule).
    for field in ("name", "rules"):
        if field not in project:
            raise Corrupted(f"project missing required field {field}")
    if not isinstance(project.get("rules"), list):
        raise Corrupted("rules must be a list")
    for rule in project["rules"]:
        for field in ("id", "bundleID", "relativePath", "replacementFilename", "replacementData"):
            if field not in rule:
                raise Corrupted(f"rule missing required field {field}")
        if not isinstance(rule["replacementData"], bytes):
            raise Corrupted("replacementData must be Data")
    validate_project(project)
    if len(digests) != len(project["rules"]):
        raise Corrupted("replacementDigests count != rules count")
    for rule in project["rules"]:
        actual = hashlib.sha256(rule["replacementData"]).digest()
        if digests.get(rule["id"]) != actual:
            raise Corrupted(f"digest mismatch for rule {rule['id']}")
    return {"project": project, "contentKey": content_key, "envelope": envelope}


# ------------------------------------------------------------------ encode

def encode(
    project: dict,
    password: Optional[str] = None,
    schema_version: int = LATEST_SCHEMA_VERSION,
    kdf_iterations: int = KDF_DEFAULT_ITERATIONS,
    key_aad_version: Optional[int] = None,
) -> bytes:
    """Gera um pacote sintético seguindo exatamente as regras do encode Swift."""
    if schema_version not in SUPPORTED_SCHEMA_VERSIONS:
        raise UnsupportedVersion(str(schema_version))
    project = dict(project)
    project.setdefault("id", str(uuidlib.uuid4()).upper())
    project.setdefault("author", "")
    project.setdefault("isPrivate", False)
    project.setdefault("createdAt", datetime.utcnow())
    project.setdefault("updatedAt", datetime.utcnow())
    project.setdefault("bundleIdentifiers", [])
    project.setdefault("directories", [])
    validate_project(project)

    if project["isPrivate"] and not password:
        raise PrivateRequiresPassword()
    if project["isPrivate"] and schema_version < 3:
        raise UnsupportedVersion("private requires schema >= 3")

    content_key = secrets.token_bytes(32)  # 32 bytes aleatórios
    protected = bool(password)
    if protected:
        salt = secrets.token_bytes(16)
        wrapping_key = derive_key(password, salt, kdf_iterations)
        wrapped = seal(content_key, wrapping_key, key_aad(project["id"], schema_version))
        public_key = None
        aad_version = key_aad_version if key_aad_version is not None else schema_version
    else:
        salt = wrapped = None
        kdf_iterations_out = None
        public_key = content_key
        aad_version = None
    if protected:
        kdf_iterations_out = kdf_iterations

    digest_map = {
        rule["id"]: hashlib.sha256(rule["replacementData"]).digest()
        for rule in project["rules"]
    }
    payload = {"project": project, "replacementDigests": digest_map}
    payload_bytes = plistlib.dumps(payload, fmt=plistlib.FMT_BINARY)
    encrypted = seal(payload_bytes, content_key, payload_aad(project["id"], schema_version))

    envelope: dict[str, Any] = {
        "schemaVersion": schema_version,
        "packageID": project["id"],
        "isPasswordProtected": protected,
        "keyFingerprint": fingerprint(content_key),
        "encryptedPayload": encrypted,
    }
    if aad_version is not None:
        envelope["keyAADVersion"] = aad_version
    if protected:
        envelope["kdfSalt"] = salt
        envelope["kdfIterations"] = kdf_iterations_out
        envelope["wrappedContentKey"] = wrapped
    else:
        envelope["publicContentKey"] = public_key

    body = plistlib.dumps(envelope, fmt=plistlib.FMT_BINARY)
    return MAGIC + body


def make_project(name: str = "Projeto Sintético", **overrides) -> dict:
    rule_id = str(uuidlib.uuid4()).upper()
    project = {
        "id": str(uuidlib.uuid4()).upper(),
        "name": name,
        "author": "Missao22",
        "isPrivate": False,
        "createdAt": datetime.utcnow(),
        "updatedAt": datetime.utcnow(),
        "bundleIdentifiers": ["com.example.target"],
        "directories": [],
        "rules": [
            {
                "id": rule_id,
                "bundleID": "com.example.target",
                "relativePath": "Documents/patch.plist",
                "replacementFilename": "patch.plist",
                "replacementData": b"synthetic-safe-content-for-tests",
            }
        ],
    }
    project.update(overrides)
    return project
