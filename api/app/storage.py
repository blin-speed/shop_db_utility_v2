import base64
import json
import os
import re
from pathlib import Path
from typing import Any

import boto3

from app.config import settings

FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")


_API_DIR = Path(__file__).resolve().parents[1]


def _sketch_root() -> Path:
    p = Path(settings.sketch_dir)
    root = p if p.is_absolute() else (_API_DIR / p).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_backup_dir() -> Path:
    if (settings.backup_dir or "").strip():
        p = Path(settings.backup_dir.strip())
        target = p if p.is_absolute() else (_API_DIR / p).resolve()
        target.mkdir(parents=True, exist_ok=True)
        return target

    for candidate in (
        Path.home() / "storage" / "downloads",
        Path("/storage/emulated/0/Download"),
    ):
        if candidate.is_dir() and os.access(candidate, os.W_OK):
            target = candidate / "TrayiFashionsBackups"
            target.mkdir(parents=True, exist_ok=True)
            return target

    fallback = _sketch_root() / "_backups"
    fallback.mkdir(parents=True, exist_ok=True)
    return fallback


def save_sketch_files(
    sketch_id: str,
    source_json: dict[str, Any],
    preview_png_base64: str,
) -> tuple[str, str]:
    source_key = f"{sketch_id}.json"
    preview_key = f"{sketch_id}.png"

    b64_data = preview_png_base64.split(",", 1)[1] if "," in preview_png_base64 else preview_png_base64
    png_bytes = base64.b64decode(b64_data)

    root = _sketch_root()
    source_bytes = json.dumps(source_json, ensure_ascii=False).encode("utf-8")
    (root / source_key).write_bytes(source_bytes)
    (root / preview_key).write_bytes(png_bytes)

    if (
        settings.r2_endpoint_url
        and settings.r2_bucket
        and settings.r2_access_key_id
        and settings.r2_secret_access_key
    ):
        s3 = boto3.client(
            "s3",
            endpoint_url=settings.r2_endpoint_url,
            aws_access_key_id=settings.r2_access_key_id,
            aws_secret_access_key=settings.r2_secret_access_key,
        )
        s3.put_object(
            Bucket=settings.r2_bucket,
            Key=source_key,
            Body=source_bytes,
            ContentType="application/json",
        )
        s3.put_object(
            Bucket=settings.r2_bucket,
            Key=preview_key,
            Body=png_bytes,
            ContentType="image/png",
        )

    return source_key, preview_key


def read_sketch_file(filename: str) -> tuple[bytes, str]:
    if not FILENAME_RE.match(filename) or ".." in filename:
        raise ValueError("invalid filename")

    path = _sketch_root() / filename
    if not path.is_file():
        raise FileNotFoundError(filename)

    if filename.endswith(".json"):
        media_type = "application/json"
    elif filename.endswith(".png"):
        media_type = "image/png"
    else:
        media_type = "application/octet-stream"
    return path.read_bytes(), media_type
