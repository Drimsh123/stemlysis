"""FFmpeg probing and the Demucs separation runner.

Licence gate: Demucs is a candidate model, not a cleared one. Before
commercial launch, review the model weights, code and dependency
licences and attribution obligations (spec TRD section 10). Nothing
in this code claims that review has happened.

If FFmpeg, Demucs or a GPU host is unavailable this module raises
ConfigError and the job fails honestly. It never writes silent or
placeholder stems.
"""
from __future__ import annotations

import importlib.util
import json
import pathlib
import shutil
import subprocess
import sys

from stemlysis_common.domain import stems_for_mode
from stemlysis_common.errors import ConfigError


def probe_duration_seconds(path: str) -> float:
    ffprobe = shutil.which("ffprobe")
    if not ffprobe:
        raise ConfigError("FFmpeg (ffprobe)")
    result = subprocess.run(
        [ffprobe, "-v", "quiet", "-print_format", "json", "-show_format", path],
        capture_output=True, text=True, timeout=120, check=False)
    if result.returncode != 0:
        raise ValueError("That audio file could not be read by FFmpeg.")
    try:
        duration = float(json.loads(result.stdout)["format"]["duration"])
    except (ValueError, KeyError, TypeError) as exc:
        raise ValueError("That audio file could not be read by FFmpeg.") from exc
    if duration <= 0:
        raise ValueError("That audio file has no readable duration.")
    return duration


def demucs_available() -> bool:
    return importlib.util.find_spec("demucs") is not None


def run_demucs(input_path: str, output_dir: str, mode: str, model: str) -> dict[str, str]:
    """Run real separation. Returns {stem_type: file_path}."""
    expected = stems_for_mode(mode)
    if not demucs_available():
        raise ConfigError("AI model (Demucs is not installed on this worker)")
    command = [sys.executable, "-m", "demucs", "-n", model, "--out", output_dir]
    if mode == "two-stem":
        command.append("--two-stems=vocals")
    command.append(input_path)
    result = subprocess.run(command, capture_output=True, text=True, timeout=60 * 60, check=False)
    if result.returncode != 0:
        tail = (result.stderr or result.stdout or "")[-1000:]
        raise RuntimeError(f"Separation model failed: {tail}")
    track_name = pathlib.Path(input_path).stem
    produced_dir = pathlib.Path(output_dir) / model / track_name
    # Demucs names the two-stem remainder "no_vocals"; the product
    # calls it "instrumental" (FR-009).
    file_for_stem = {stem: ("no_vocals" if stem == "instrumental" else stem) for stem in expected}
    outputs: dict[str, str] = {}
    source_duration = probe_duration_seconds(input_path)
    for stem, file_stem in file_for_stem.items():
        candidate = produced_dir / f"{file_stem}.wav"
        if not candidate.is_file() or candidate.stat().st_size <= 0:
            raise RuntimeError(f"Separation model did not produce the {stem} stem.")
        duration = probe_duration_seconds(str(candidate))
        if abs(duration - source_duration) > max(2.0, source_duration * 0.05):
            raise RuntimeError(f"The {stem} stem duration does not match the source track.")
        outputs[stem] = str(candidate)
    if set(outputs) != set(expected):
        raise RuntimeError("Separation model produced an unexpected set of stems.")
    return outputs
