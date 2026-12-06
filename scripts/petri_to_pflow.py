# -*- coding: utf-8 -*-
"""Convert the C backend /api/dag/petri payload to pflow JSON-LD."""
from __future__ import annotations

import argparse
import json
from pathlib import Path


def convert_petri(payload: dict) -> dict:
    data = payload.get("data", payload)
    if not isinstance(data, dict):
        raise ValueError("Petri payload must be an object")
    places_in = data.get("places") or []
    transitions_in = data.get("transitions") or []
    arcs_in = data.get("arcs") or []

    places = {}
    for index, item in enumerate(places_in):
        place_id = str(item.get("id") or "p_%d" % (index + 1))
        places[place_id] = {
            "@type": "Place",
            "label": item.get("label") or place_id,
            "initial": [int(item.get("tokens") or 0)],
            "capacity": [1],
            "x": 60 + (index % 5) * 220,
            "y": 70 + (index // 5) * 180,
            "offset": 0,
        }

    transitions = {}
    for index, item in enumerate(transitions_in):
        transition_id = str(item.get("id") or "t_%d" % (index + 1))
        transitions[transition_id] = {
            "@type": "Transition",
            "label": item.get("label") or transition_id,
            "x": 130 + (index % 4) * 240,
            "y": 160 + (index // 4) * 180,
        }

    arcs = []
    for item in arcs_in:
        source = str(item.get("from") or item.get("source") or "")
        target = str(item.get("to") or item.get("target") or "")
        if source and target:
            arcs.append({
                "@type": "Arrow",
                "source": source,
                "target": target,
                "weight": [1],
                "inhibitTransition": False,
            })

    return {
        "@context": "https://pflow.xyz/schema",
        "@type": "PetriNet",
        "@version": "1.1",
        "token": ["https://pflow.xyz/tokens/black"],
        "places": places,
        "transitions": transitions,
        "arcs": arcs,
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input")
    parser.add_argument("output")
    args = parser.parse_args()
    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    converted = convert_petri(payload)
    Path(args.output).write_text(json.dumps(converted, ensure_ascii=False, indent=2), encoding="utf-8")
    print("wrote %s: %d places, %d transitions, %d arcs" % (
        args.output, len(converted["places"]), len(converted["transitions"]), len(converted["arcs"])))


if __name__ == "__main__":
    main()
