"""用 Python 3 离线生成工作室场景 JSON，仅使用标准库。

生成封面对应的波形场景，将 terrain.json 导入工作室：
    python terrain.py -o terrain.json

增大波幅、调整频率与颜色：
    python terrain.py --amplitude 1.2 --frequency 1.6 --color "#cda5ff" -o hills.json

生成三叶结场景，或直接在终端查看 JSON：
    python terrain.py --shape knot -o knot.json
    python terrain.py

波形在 x、y ∈ [-π, π] 上采样。amplitude 控制高度，frequency 控制疏密。
封面取 phase=0。phase 是采样时的相位，导出的 JSON 只有四个场景字段。
"""

import argparse
import json
import math
from pathlib import Path
import re


WAVE_AMPLITUDE = 0.9
WAVE_FREQUENCY = 1.35
COLORS = {"wave": "#b69af5", "knot": "#75f2c9"}


def wave_height(x, y, amplitude=WAVE_AMPLITUDE, frequency=WAVE_FREQUENCY, phase=0.0):
    """给定平面坐标，求曲面在该点的高度。"""
    return amplitude * math.sin(x * frequency + phase) * math.cos(y * frequency)


def finite_number(text):
    value = float(text)
    if not math.isfinite(value):
        raise argparse.ArgumentTypeError("请输入有限数值")
    return value


def hex_color(text):
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", text):
        raise argparse.ArgumentTypeError("颜色格式为 #rrggbb，例如 #b69af5")
    return text.lower()


def main():
    parser = argparse.ArgumentParser(description="离线生成可导入工作室的场景 JSON")
    parser.add_argument("--shape", choices=COLORS, default="wave", help="曲面 wave 或三叶结 knot")
    parser.add_argument("--color", type=hex_color, help="十六进制颜色，例如 #b69af5")
    parser.add_argument("--amplitude", type=finite_number, default=WAVE_AMPLITUDE, help="波幅")
    parser.add_argument("--frequency", type=finite_number, default=WAVE_FREQUENCY, help="空间频率")
    parser.add_argument("-o", "--output", type=Path, help="UTF-8 JSON 文件路径，默认打印到终端")
    args = parser.parse_args()
    scene = {
        "shape": args.shape,
        "color": args.color or COLORS[args.shape],
        "amplitude": args.amplitude,
        "frequency": args.frequency,
    }
    text = json.dumps(scene, ensure_ascii=False, allow_nan=False, indent=2)
    if args.output is None:
        print(text)
    else:
        args.output.write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
