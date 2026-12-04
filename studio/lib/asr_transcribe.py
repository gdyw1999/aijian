# -*- coding: utf-8 -*-
"""本地语音识别：优先 openai-whisper，其次 faster-whisper。输出 JSON 到 stdout。"""
import json
import os
import sys


def via_openai(model_size, audio, language):
    import whisper

    cache = os.environ.get("WHISPER_CACHE") or os.path.join(
        os.path.expanduser("~"), ".cache", "whisper"
    )
    model = whisper.load_model(model_size, download_root=cache)
    result = model.transcribe(
        audio,
        language=None if language == "auto" else language,
        initial_prompt=("以下是一段普通话的内容。" if language == "zh" else None),
        verbose=False,
        fp16=False,
        word_timestamps=True,
    )
    cues = []
    for s in result.get("segments", []):
        text = (s.get("text") or "").strip()
        if not text:
            continue
        words = [
            {
                "start": round(float(w.get("start", 0)), 3),
                "end": round(float(w.get("end", 0)), 3),
                "word": str(w.get("word", "")).strip(),
            }
            for w in (s.get("words") or [])
            if str(w.get("word", "")).strip()
        ]
        cues.append({
            "start": round(float(s["start"]), 2),
            "end": round(float(s["end"]), 2),
            "text": text,
            "words": words,
        })
    return {
        "cues": cues,
        "language": result.get("language", language),
        "duration": cues[-1]["end"] if cues else 0,
        "engine": "openai-whisper",
    }


def via_faster(model_size, audio, language):
    from faster_whisper import WhisperModel

    model = WhisperModel(model_size, device="cpu", compute_type="int8")
    segments, info = model.transcribe(
        audio,
        language=None if language == "auto" else language,
        initial_prompt=("以下是一段普通话的内容。" if language == "zh" else None),
        vad_filter=True,
        beam_size=1,
        word_timestamps=True,
    )
    cues = []
    for s in segments:
        text = (s.text or "").strip()
        if text:
            words = [
                {"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word.strip()}
                for w in (s.words or [])
                if (w.word or "").strip()
            ]
            cues.append({
                "start": round(s.start, 2),
                "end": round(s.end, 2),
                "text": text,
                "words": words,
            })
    return {
        "cues": cues,
        "language": info.language,
        "duration": round(info.duration, 2),
        "engine": "faster-whisper",
    }


def main():
    model_size = sys.argv[1] if len(sys.argv) > 1 else "base"
    audio = sys.argv[2]
    language = sys.argv[3] if len(sys.argv) > 3 else "zh"

    errors = []
    for engine in (via_openai, via_faster):
        try:
            result = engine(model_size, audio, language)
            print(json.dumps(result, ensure_ascii=False))
            return
        except Exception as e:  # noqa: BLE001
            errors.append(f"{engine.__name__}: {e}")
    print(json.dumps({"cues": [], "error": " | ".join(errors)}, ensure_ascii=False))
    sys.exit(2)


if __name__ == "__main__":
    main()
