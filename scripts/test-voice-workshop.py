"""End-to-end private reader workshop checks. No network or third-party dependencies."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
from zipfile import ZipFile

script = Path(__file__).resolve().parents[1]/".agent/skills/shijianus-blog/scripts/voice.py"


def invoke(*args, stdin="", fail=False):
    result = subprocess.run([sys.executable, str(script), *map(str,args)], text=True,
                            encoding="utf-8", input=stdin, capture_output=True)
    assert (result.returncode != 0) == fail, result.stderr
    return result.stdout


with tempfile.TemporaryDirectory() as tmp:
    for lang in ("zh","en"):
        for mode in ("offline","ai"):
            root = Path(tmp)/(lang+mode)
            msg = invoke("init",root,"--lang",lang,"--mode",mode)
            assert ("less accurate" if lang=="en" else "準確") in msg
            assert (root/"prompt.md").exists() == (mode=="ai")
            invoke("export",root,fail=True)
            if mode=="offline":
                invoke("ask",root,stdin="AB\nB\nPRIVATE\nPRIVATE\n"*8)
                invoke("ask",root)
            session=root/"session.json"
            d=json.loads(session.read_text(encoding="utf-8"))
            d["original"]="PRIVATE"
            if mode=="ai":
                d["approved_rules"]=["Use concrete examples."]
                d["ratings"]=dict(zip(d["ratings"],[85,90,90,80,85,10]))
                d["factual_errors"]=1
                d["baseline_minutes"],d["assisted_minutes"]=24,30
            session.write_text(json.dumps(d),encoding="utf-8")
            invoke("export",root)
            report=json.loads((root/"my-writing-voice/report.json").read_text(encoding="utf-8"))
            if mode=="ai":
                assert report["equal_weight_index"]==86.67 and report["minutes_saved"]==-6
                assert report["readiness"].startswith("blocked")
            else:
                assert "equal_weight_index" not in report
            with ZipFile(root/"my-writing-voice.zip") as archive:
                assert archive.namelist()==["my-writing-voice/SKILL.md"]
                skill=archive.read(archive.namelist()[0]).decode()
                assert "PRIVATE" not in skill and "shijianus" not in skill.lower()
            invoke("export",root,fail=True)
            invoke("export",root,"--name","../invalid",fail=True)
            d["ratings"]["slop"]=101
            session.write_text(json.dumps(d),encoding="utf-8")
            invoke("export",root,"--name","another",fail=True)
            print(lang,mode,"OK")
