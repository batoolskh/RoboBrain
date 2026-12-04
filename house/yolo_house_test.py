"""Step 2: stand in the middle of each room, look around, and check YOLO."""
import os
import numpy as np
import prior
from ai2thor.controller import Controller
from ultralytics import YOLO
from PIL import Image

HOUSE = 5
MODEL = os.path.expanduser("~/RoboBrain/object-detection/models/best_v3.pt")
os.makedirs("views", exist_ok=True)

house = prior.load_dataset("procthor-10k")["train"][HOUSE]
c = Controller(scene=house, width=600, height=600, fieldOfView=90, gridSize=0.25,
               renderDepthImage=True, renderInstanceSegmentation=True)
model = YOLO(MODEL)
known = set(model.names.values())
reach = c.step("GetReachablePositions").metadata["actionReturn"]

tp = fp = fn = 0
for room in house["rooms"]:
    poly = room["floorPolygon"]
    cx = np.mean([p["x"] for p in poly])
    cz = np.mean([p["z"] for p in poly])
    spot = min(reach, key=lambda p: (p["x"] - cx) ** 2 + (p["z"] - cz) ** 2)

    for rot in (0, 90, 180, 270):
        ev = c.step("Teleport", position=spot, rotation=dict(x=0, y=rot, z=0),
                    horizon=30, standing=True)
        if not ev.metadata["lastActionSuccess"]:
            print("teleport failed:", ev.metadata["errorMessage"])
            continue

        # ground truth: known classes clearly in view (box at least 20x20 px)
        seen = set()
        for oid, (x1, y1, x2, y2) in ev.instance_detections2D.items():
            cls = oid.split("|")[0]
            if cls in known and x2 - x1 >= 20 and y2 - y1 >= 20:
                seen.add(cls)

        r = model(ev.cv2img, conf=0.4, verbose=False)[0]
        pred = {model.names[int(k)] for k in r.boxes.cls}
        tp += len(seen & pred)
        fp += len(pred - seen)
        fn += len(seen - pred)

        name = f"{room['roomType']}_{rot}"
        Image.fromarray(r.plot()[..., ::-1]).save(f"views/{name}.png")
        print(f"{name}\n  real: {sorted(seen)}\n  yolo: {sorted(pred)}")

print(f"\nprecision {tp / max(tp + fp, 1):.2f}   recall {tp / max(tp + fn, 1):.2f}")
c.stop()
