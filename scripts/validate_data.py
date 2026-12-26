#!/usr/bin/env python3
"""检查 exercises.json、plan.json、videos.json、guide.json 和示范图是否一致。

用法：python3 scripts/validate_data.py
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
RESOURCES = ROOT / "Packages/FitnessCore/Sources/FitnessCore/Resources"
IMAGES = ROOT / "FitnessApp/Assets.xcassets/ExerciseImages"
BODY_PARTS = {"legs", "chest", "back", "shoulders", "arms", "core"}
UNITS = {"reps", "seconds"}
REQUIRED = ["id", "nameZh", "nameEn", "equipmentZh", "equipmentEn", "bodyPart",
            "primaryMuscles", "images", "tipsZh", "unit", "increment"]


def main():
    errors = []
    exercises = json.loads((RESOURCES / "exercises.json").read_text())
    plan = json.loads((RESOURCES / "plan.json").read_text())

    ids = [e.get("id") for e in exercises]
    if len(ids) != len(set(ids)):
        errors.append("动作 id 有重复")

    for e in exercises:
        name = e.get("id", "?")
        missing = [key for key in REQUIRED if key not in e]
        if missing:
            errors.append(f"{name}: 缺少字段 {missing}")
            continue
        if e["bodyPart"] not in BODY_PARTS:
            errors.append(f"{name}: bodyPart 不合法 {e['bodyPart']}")
        if e["unit"] not in UNITS:
            errors.append(f"{name}: unit 不合法 {e['unit']}")
        if not isinstance(e["increment"], (int, float)) or e["increment"] < 0:
            errors.append(f"{name}: increment 不合法 {e['increment']}")
        if not 3 <= len(e["tipsZh"]) <= 5:
            errors.append(f"{name}: tipsZh 应该有 3 到 5 条，现在 {len(e['tipsZh'])} 条")
        if len(e["images"]) not in (1, 2):
            errors.append(f"{name}: 应该有 1 到 2 张图（起始、结束）")
        for image in e["images"]:
            if not (IMAGES / f"{image}.imageset" / f"{image}.svg").exists():
                errors.append(f"{name}: 缺少图片 {image}.svg")

    known = set(ids)

    videos = json.loads((RESOURCES / "videos.json").read_text())
    for exercise_id, items in videos.items():
        if exercise_id not in known:
            errors.append(f"videos.json: {exercise_id} 不在 exercises.json 里")
        if not 1 <= len(items) <= 2:
            errors.append(f"videos.json: {exercise_id} 应该有 1 到 2 个视频")
        for video in items:
            missing = [key for key in ("platform", "id", "title", "author") if not video.get(key)]
            if missing:
                errors.append(f"videos.json: {exercise_id} 的视频缺少 {missing}")
            if video.get("platform") not in ("youtube", "bilibili", "douyin"):
                errors.append(f"videos.json: {exercise_id} 的 platform 只能是 youtube、bilibili 或 douyin")
            if video.get("platform") == "bilibili" and not str(video.get("id", "")).startswith("BV"):
                errors.append(f"videos.json: {exercise_id} 的 B 站 id 应该是 BV 号")
            if video.get("platform") == "douyin" and not str(video.get("id", "")).isdigit():
                errors.append(f"videos.json: {exercise_id} 的抖音 id 应该是一串数字")

    guide = json.loads((RESOURCES / "guide.json").read_text())
    for episode in guide["episodes"]:
        where = f"guide.json 第 {episode.get('number', '?')} 集"
        missing = [key for key in ("number", "nameZh", "platform", "id", "durationSeconds", "thumbnail") if not episode.get(key)]
        if missing:
            errors.append(f"{where}: 缺少 {missing}")
            continue
        if episode["platform"] != "bilibili" or not episode["id"].startswith("BV"):
            errors.append(f"{where}: 只支持 B 站视频，id 应该是 BV 号")
        if episode["steps"] and not all(isinstance(episode.get(key), int) for key in ("aid", "cid")):
            errors.append(f"{where}: 有 steps 就要有 aid 和 cid，不然手机上放不出来")
        previous = 0
        for step in episode["steps"]:
            missing = [key for key in ("nameZh", "posterAt", "start", "end", "setsZh", "repsZh", "tipsZh") if not step.get(key)]
            if missing:
                errors.append(f"{where}: {step.get('nameZh', '?')} 缺少 {missing}")
                continue
            if not previous <= step["start"] < step["end"] <= episode["durationSeconds"]:
                errors.append(f"{where}: {step['nameZh']} 的起止时间不对，或者和上一段重叠")
            if not step["start"] <= step["posterAt"] <= step["end"]:
                errors.append(f"{where}: {step['nameZh']} 的 posterAt 不在这一段里")
            if (step["posterAt"] // 6 + 1) // 100 >= len(episode.get("previews", [])):
                errors.append(f"{where}: {step['nameZh']} 的 posterAt 超出了 previews 的范围")
            if not 3 <= len(step["tipsZh"]) <= 6:
                errors.append(f"{where}: {step['nameZh']} 的 tipsZh 应该有 3 到 6 条")
            previous = step["end"]

    for template in plan["templates"]:
        for item in template["exercises"]:
            if item["exerciseId"] not in known:
                errors.append(f"训练 {template['id']}: 动作 {item['exerciseId']} 不在 exercises.json 里")
            if not 0 < item["targetMin"] <= item["targetMax"]:
                errors.append(f"训练 {template['id']}: {item['exerciseId']} 目标范围不合法")

    if errors:
        print("\n".join(errors))
        sys.exit(1)
    print(f"OK：{len(exercises)} 个动作，{len(plan['templates'])} 套训练，{len(videos)} 个动作有示范视频")


if __name__ == "__main__":
    main()
