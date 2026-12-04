# -*- coding: utf-8 -*-
"""单轮语音转写适配层：OpenAI 兼容音频转写接口 + 本地 mock。"""
from __future__ import annotations

import os
from typing import Optional

from openai import OpenAI

MAX_AUDIO_BYTES = 10 * 1024 * 1024
ALLOWED_AUDIO_TYPES = {
    "audio/wav", "audio/x-wav", "audio/mpeg", "audio/mp3",
    "audio/webm", "audio/ogg", "audio/mp4", "audio/m4a", "audio/x-m4a",
}


class ASRError(Exception):
    def __init__(self, code: str, message: str, *, retryable: bool = False):
        super().__init__(message)
        self.code = code
        self.message = message
        self.retryable = retryable


def _config():
    key = (os.getenv("ASR_API_KEY") or "").strip()
    base = (os.getenv("ASR_BASE_URL") or "").strip() or None
    model = (os.getenv("ASR_MODEL") or "whisper-1").strip()
    mock = (os.getenv("ASR_MOCK_TRANSCRIPT") or "").strip()
    return key, base, model, mock


def transcribe_audio(raw: bytes, filename: str, content_type: str) -> str:
    ctype = (content_type or "").lower().split(";")[0].strip()
    if ctype not in ALLOWED_AUDIO_TYPES:
        raise ASRError("ASR_UNSUPPORTED", "不支持该音频格式，请改用 WAV、MP3、M4A 或 WebM")
    if not raw:
        raise ASRError("ASR_EMPTY", "音频内容为空，请重新录音")
    if len(raw) > MAX_AUDIO_BYTES:
        raise ASRError("ASR_TOO_LARGE", "音频不能超过 10 MB")
    key, base, model, mock = _config()
    if mock:
        return mock
    if not key:
        raise ASRError("ASR_NOT_CONFIGURED", "语音识别服务未配置，请改用文字输入")
    try:
        client = OpenAI(api_key=key, base_url=base, timeout=float(os.getenv("ASR_TIMEOUT", "35")))
        result = client.audio.transcriptions.create(
            model=model,
            file=(filename or "audio.webm", raw, ctype),
        )
        transcript = getattr(result, "text", "") or ""
        if not transcript.strip():
            raise ASRError("ASR_EMPTY", "没有识别到语音内容，请重新录音")
        return transcript.strip()
    except ASRError:
        raise
    except Exception as exc:
        text = str(exc).lower()
        if "timeout" in text or "timed out" in text:
            raise ASRError("ASR_TIMEOUT", "语音识别超时，请稍后重试", retryable=True) from exc
        raise ASRError("ASR_FAILED", "语音识别失败，请改用文字输入", retryable=True) from exc