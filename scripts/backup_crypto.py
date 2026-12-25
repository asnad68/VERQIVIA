#!/usr/bin/env python3
"""Authenticated, streaming encryption for VERQIVIA recovery artifacts.

Format v2: versioned header + AES-256-GCM ciphertext/tag.
The passphrase is read only from an environment variable and never accepted
as a command-line argument (which could leak through process listings).
"""
from __future__ import annotations

import argparse
import os
import struct
import sys
import tempfile
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

MAGIC = b"VQBK"
FORMAT_VERSION = 2
KDF_ITERATIONS = 600_000
SALT_BYTES = 16
NONCE_BYTES = 12
TAG_BYTES = 16
CHUNK_BYTES = 1024 * 1024
HEADER = struct.Struct(">4sBI16s12s")


class BackupCryptoError(Exception):
    """Raised when an encrypted backup cannot be safely processed."""


def passphrase_from_environment(variable_name: str) -> bytes:
    if not variable_name or not variable_name.replace("_", "").isalnum():
        raise BackupCryptoError("The passphrase environment-variable name is invalid.")
    value = os.environ.get(variable_name, "")
    encoded = value.encode("utf-8")
    if len(encoded) < 32:
        raise BackupCryptoError("The backup passphrase must contain at least 32 UTF-8 bytes.")
    return encoded


def derive_key(passphrase: bytes, salt: bytes, iterations: int) -> bytes:
    if iterations != KDF_ITERATIONS:
        raise BackupCryptoError("The encrypted backup uses an unsupported key-derivation profile.")
    derivation = PBKDF2HMAC(
        algorithm=hashes.SHA256(),
        length=32,
        salt=salt,
        iterations=iterations,
    )
    return derivation.derive(passphrase)


def temporary_output(destination: Path):
    destination.parent.mkdir(parents=True, exist_ok=True)
    file_descriptor, temporary_name = tempfile.mkstemp(
        prefix="." + destination.name + ".",
        suffix=".tmp",
        dir=str(destination.parent),
    )
    try:
        os.chmod(temporary_name, 0o600)
    except OSError:
        pass
    return file_descriptor, Path(temporary_name)


def encrypt_file(source: Path, destination: Path, passphrase: bytes) -> None:
    source = Path(source)
    destination = Path(destination)
    if source.resolve() == destination.resolve():
        raise BackupCryptoError("Input and output paths must be different.")
    if not source.is_file():
        raise BackupCryptoError("The source file does not exist.")

    salt = os.urandom(SALT_BYTES)
    nonce = os.urandom(NONCE_BYTES)
    key = derive_key(passphrase, salt, KDF_ITERATIONS)
    header = HEADER.pack(MAGIC, FORMAT_VERSION, KDF_ITERATIONS, salt, nonce)

    encryptor = Cipher(algorithms.AES(key), modes.GCM(nonce)).encryptor()
    encryptor.authenticate_additional_data(header)
    fd, temporary_path = temporary_output(destination)
    try:
        with os.fdopen(fd, "wb") as target, source.open("rb") as input_file:
            target.write(header)
            while True:
                chunk = input_file.read(CHUNK_BYTES)
                if not chunk:
                    break
                encrypted = encryptor.update(chunk)
                if encrypted:
                    target.write(encrypted)
            tail = encryptor.finalize()
            if tail:
                target.write(tail)
            target.write(encryptor.tag)
            target.flush()
            os.fsync(target.fileno())
        os.replace(temporary_path, destination)
    except Exception:
        temporary_path.unlink(missing_ok=True)
        raise


def decrypt_file(source: Path, destination: Path, passphrase: bytes) -> None:
    source = Path(source)
    destination = Path(destination)
    if source.resolve() == destination.resolve():
        raise BackupCryptoError("Input and output paths must be different.")
    if not source.is_file():
        raise BackupCryptoError("The encrypted backup file does not exist.")

    file_size = source.stat().st_size
    if file_size < HEADER.size + TAG_BYTES:
        raise BackupCryptoError("The encrypted backup is truncated.")

    with source.open("rb") as encrypted_file:
        header = encrypted_file.read(HEADER.size)
        if len(header) != HEADER.size:
            raise BackupCryptoError("The encrypted backup header is incomplete.")
        try:
            magic, version, iterations, salt, nonce = HEADER.unpack(header)
        except struct.error as exc:
            raise BackupCryptoError("The encrypted backup header is malformed.") from exc
        if magic != MAGIC or version != FORMAT_VERSION:
            raise BackupCryptoError("The encrypted backup format is unsupported.")
        if iterations != KDF_ITERATIONS:
            raise BackupCryptoError("The encrypted backup key-derivation profile is unsupported.")

        encrypted_length = file_size - HEADER.size - TAG_BYTES
        encrypted_file.seek(file_size - TAG_BYTES)
        tag = encrypted_file.read(TAG_BYTES)
        if len(tag) != TAG_BYTES:
            raise BackupCryptoError("The encrypted backup authentication tag is missing.")
        encrypted_file.seek(HEADER.size)

        key = derive_key(passphrase, salt, iterations)
        decryptor = Cipher(algorithms.AES(key), modes.GCM(nonce, tag)).decryptor()
        decryptor.authenticate_additional_data(header)
        fd, temporary_path = temporary_output(destination)
        remaining = encrypted_length
        try:
            with os.fdopen(fd, "wb") as target:
                while remaining:
                    chunk = encrypted_file.read(min(CHUNK_BYTES, remaining))
                    if not chunk:
                        raise BackupCryptoError("The encrypted backup is truncated.")
                    remaining -= len(chunk)
                    plaintext = decryptor.update(chunk)
                    if plaintext:
                        target.write(plaintext)
                try:
                    final_plaintext = decryptor.finalize()
                except InvalidTag as exc:
                    raise BackupCryptoError(
                        "Backup authentication failed; the passphrase is wrong or the file was modified."
                    ) from exc
                if final_plaintext:
                    target.write(final_plaintext)
                target.flush()
                os.fsync(target.fileno())
            # Plaintext is exposed at the destination only after GCM authentication succeeds.
            os.replace(temporary_path, destination)
        except Exception:
            temporary_path.unlink(missing_ok=True)
            raise


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Encrypt/decrypt VERQIVIA backup files using AES-256-GCM.")
    parser.add_argument("operation", choices=("encrypt", "decrypt"))
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument(
        "--passphrase-env",
        default="VERQIVIA_D1_BACKUP_ENCRYPTION_PASSPHRASE",
        help="Environment variable containing the passphrase; the secret itself is never accepted as an argument.",
    )
    args = parser.parse_args(argv)
    try:
        passphrase = passphrase_from_environment(args.passphrase_env)
        if args.operation == "encrypt":
            encrypt_file(args.input, args.output, passphrase)
            print("Authenticated AES-256-GCM encryption completed.")
        else:
            decrypt_file(args.input, args.output, passphrase)
            print("Authenticated AES-256-GCM decryption completed.")
        return 0
    except (BackupCryptoError, OSError) as exc:
        print("VERQIVIA backup crypto failed: " + str(exc), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
