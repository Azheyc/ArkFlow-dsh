"""Create a new editable Jianying draft from a single UTF-8 JSON request on stdin."""

import json
import shutil
import sys
import tempfile
import time
import uuid
from pathlib import Path

from pyJianYingDraft import (
    AudioMaterial,
    AudioSegment,
    DraftFolder,
    Timerange,
    TrackSpec,
    TrackType,
    VideoMaterial,
    VideoSegment,
)


def append_clips(script, clips, track_type, material_type, segment_type):
    if not clips:
        return
    track_name = track_type.name
    script.append_track(TrackSpec(track_type, track_name))
    position = 0
    for clip in clips:
        path = Path(clip["path"]).resolve(strict=True)
        if not path.is_file():
            raise ValueError(f"素材路径不是文件：{path}")
        material = material_type(str(path))
        start = clip.get("sourceStartMs", 0) * 1000
        duration = material.duration - start
        if isinstance(material, VideoMaterial) and material.material_type == "photo":
            duration = min(duration, 3_000_000)
        if "durationMs" in clip:
            duration = clip["durationMs"] * 1000
        if duration <= 0 or start + duration > material.duration:
            raise ValueError(f"素材截取范围超出可用时长：{path}")
        segment = segment_type(material, Timerange(position, duration), source_timerange=Timerange(start, duration))
        script.add_segment(segment, track_name)
        position += duration


def publish_draft(staged, destination):
    # Exclusive creation protects an existing draft and concurrent attempts with the same name.
    destination.mkdir()
    created = []
    try:
        for name in ("draft_content.json", "draft_meta_info.json"):
            target = destination / name
            with (staged / name).open("rb") as source, target.open("xb") as output:
                created.append(target)
                shutil.copyfileobj(source, output)
    except BaseException:
        for target in reversed(created):
            target.unlink()
        destination.rmdir()
        raise


def create_draft(request):
    root = Path(request["outputDirectory"]).resolve(strict=True)
    name = request["draftName"]
    destination = root / name
    if destination.exists() or destination.is_symlink():
        raise FileExistsError(f"草稿已存在，请使用新名称：{destination}")
    with tempfile.TemporaryDirectory(prefix=".novaflow-draft-", dir=root) as temporary:
        staged = Path(temporary) / name
        script = DraftFolder(temporary).create_draft(name, request["width"], request["height"], request.get("fps", 30))
        append_clips(script, request.get("visualClips"), TrackType.video, VideoMaterial, VideoSegment)
        append_clips(script, request.get("audioClips"), TrackType.audio, AudioMaterial, AudioSegment)
        if request.get("subtitlePath"):
            subtitles = Path(request["subtitlePath"]).resolve(strict=True)
            if not subtitles.is_file():
                raise ValueError(f"字幕路径不是文件：{subtitles}")
            script.import_srt(str(subtitles), "字幕")
        if script.duration <= 0:
            raise ValueError("草稿没有可用的媒体片段或字幕。")
        script.save()
        metadata_file = staged / "draft_meta_info.json"
        metadata = json.loads(metadata_file.read_text(encoding="utf-8"))
        now = time.time_ns() // 1000
        metadata.update(
            draft_id=str(uuid.uuid4()).upper(),
            draft_name=name,
            draft_fold_path=destination.as_posix(),
            draft_root_path=root.as_posix(),
            tm_draft_create=now,
            tm_draft_modified=now,
            tm_duration=script.duration,
        )
        metadata_file.write_text(json.dumps(metadata, ensure_ascii=False), encoding="utf-8")
        publish_draft(staged, destination)
    return {"durationMs": script.duration / 1000}


if __name__ == "__main__":
    try:
        result = create_draft(json.load(sys.stdin))
    except Exception as error:
        print(f"剪映草稿生成失败（{type(error).__name__}）：{error}", file=sys.stderr)
        sys.exit(1)
    print(json.dumps(result))
