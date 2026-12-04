# 节拍 / 起音分析（librosa）
# 用法: python beats.py <音频路径>
# 输出: 最后一行 JSON {"ok":true,"tempo":120.0,"beats":[...],"onsets":[...],"duration":8.0}
import json
import sys

def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "缺少音频路径"}, ensure_ascii=False))
        return 1
    path = sys.argv[1]

    try:
        import numpy as np
        import librosa
    except Exception as exc:  # 依赖没装好
        print(json.dumps({"ok": False, "error": f"缺少依赖: {exc}"}, ensure_ascii=False))
        return 2

    try:
        # 统一 22.05k 单声道；节拍分析用不到更高采样率
        y, sr = librosa.load(path, sr=22050, mono=True)
        if y.size == 0:
            print(json.dumps({"ok": False, "error": "音频是空的"}, ensure_ascii=False))
            return 3

        duration = float(len(y) / sr)
        onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=512)
        onsets = librosa.onset.onset_detect(onset_envelope=onset_env, sr=sr, hop_length=512,
                                            backtrack=False, units="time")

        tempo, beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr,
                                                     hop_length=512, units="frames")
        beats = librosa.frames_to_time(beat_frames, sr=sr, hop_length=512)

        tempo_value = float(np.atleast_1d(tempo)[0]) if tempo is not None else None

        print(json.dumps({
            "ok": True,
            "duration": round(duration, 3),
            "tempo": round(tempo_value, 2) if tempo_value else None,
            "beats": [round(float(t), 3) for t in beats],
            "onsets": [round(float(t), 3) for t in onsets],
            "sr": sr,
            "engine": "librosa",
            "version": getattr(librosa, "__version__", "?"),
        }, ensure_ascii=False))
        return 0
    except Exception as exc:
        print(json.dumps({"ok": False, "error": f"分析失败: {exc}"}, ensure_ascii=False))
        return 4

if __name__ == "__main__":
    sys.exit(main())
