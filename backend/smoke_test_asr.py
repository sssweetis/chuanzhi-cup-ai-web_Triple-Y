# -*- coding: utf-8 -*-
"""ASR 本地 mock 与输入边界回归。"""
import os
import unittest

from asr import ASRError, transcribe_audio


class AsrTests(unittest.TestCase):
    def setUp(self):
        self.old = os.environ.get("ASR_MOCK_TRANSCRIPT")
        os.environ["ASR_MOCK_TRANSCRIPT"] = "请帮我看看这个考研报名通知"
        os.environ.pop("ASR_API_KEY", None)

    def tearDown(self):
        if self.old is None:
            os.environ.pop("ASR_MOCK_TRANSCRIPT", None)
        else:
            os.environ["ASR_MOCK_TRANSCRIPT"] = self.old

    def test_mock_transcript(self):
        self.assertEqual(transcribe_audio(b"fake-audio", "test.wav", "audio/wav"), "请帮我看看这个考研报名通知")

    def test_unsupported_audio(self):
        with self.assertRaises(ASRError) as ctx:
            transcribe_audio(b"x", "test.txt", "text/plain")
        self.assertEqual(ctx.exception.code, "ASR_UNSUPPORTED")

    def test_empty_audio(self):
        with self.assertRaises(ASRError) as ctx:
            transcribe_audio(b"", "test.wav", "audio/wav")
        self.assertEqual(ctx.exception.code, "ASR_EMPTY")

    def test_too_large(self):
        with self.assertRaises(ASRError) as ctx:
            transcribe_audio(b"x" * (10 * 1024 * 1024 + 1), "test.wav", "audio/wav")
        self.assertEqual(ctx.exception.code, "ASR_TOO_LARGE")


if __name__ == "__main__":
    unittest.main(verbosity=2)