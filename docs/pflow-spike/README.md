# pflow.xyz Spike (C)

This folder contains the offline, MIT-licensed pflow viewer spike.

Run from the repository root:

```powershell
python -m http.server 8020 --directory docs/pflow-spike
```

Open http://127.0.0.1:8020/.

The viewer uses vendored assets and imports `/api/dag/petri` data converted to pflow JSON-LD. See `评估结论.md` for the go/no-go decision.
