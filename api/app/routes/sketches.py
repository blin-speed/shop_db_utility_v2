from datetime import datetime, timezone
import re
from typing import Any
import uuid

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from app.auth import require_operator
from app.storage import read_sketch_file, save_sketch_files

router = APIRouter(prefix="/api/sketches", tags=["sketches"])
_FILENAME_RE = re.compile(r"^[a-zA-Z0-9._-]+$")


class SketchCreateIn(BaseModel):
    source_json: dict[str, Any]
    preview_png_base64: str


@router.post("", dependencies=[Depends(require_operator)])
def create_sketch(body: SketchCreateIn):
    sketch_id = f"sk_{uuid.uuid4().hex[:12]}"
    try:
        source_key, preview_key = save_sketch_files(
            sketch_id=sketch_id,
            source_json=body.source_json,
            preview_png_base64=body.preview_png_base64,
        )
    except Exception:
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_SKETCH", "detail": "Could not save sketch image."},
        )
    return {
        "id": sketch_id,
        "source_key": source_key,
        "preview_key": preview_key,
        "updated_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/{filename}", dependencies=[Depends(require_operator)])
def get_sketch(filename: str):
    if not _FILENAME_RE.match(filename) or ".." in filename:
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_FILENAME", "detail": "Invalid sketch filename."},
        )
    try:
        data, media_type = read_sketch_file(filename)
    except ValueError:
        raise HTTPException(
            status_code=400,
            detail={"code": "INVALID_FILENAME", "detail": "Invalid sketch filename."},
        )
    except FileNotFoundError:
        raise HTTPException(
            status_code=404,
            detail={"code": "NOT_FOUND", "detail": "Sketch not found."},
        )
    return Response(content=data, media_type=media_type)
