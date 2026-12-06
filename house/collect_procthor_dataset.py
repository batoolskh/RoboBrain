"""Collect a YOLO dataset from ProcTHOR houses, labeled automatically by the simulator.
House 69 (our demo house) is kept out, so we can test on it fairly.
Usage: python collect_procthor_dataset.py [n_houses]
"""
import os, sys, random, shutil
import prior
from ai2thor.controller import Controller
from ultralytics import YOLO
from PIL import Image

ROOT = os.path.expanduser("~/RoboBrain")
N_HOUSES = int(sys.argv[1]) if len(sys.argv) > 1 else 40
TEST_HOUSE = 69
OUT = os.path.join(ROOT, "object-detection", "procthor_dataset")
W = H = 640
MIN_BOX = 12          # ignore objects smaller than 12x12 px
VIEWS_PER_ROOM = 8
random.seed(0)

# keep the same class ids as our current model, so we can fine-tune it
names = YOLO(os.path.join(ROOT, "object-detection/models/best_v3.pt")).names
cls_id = {v: k for k, v in names.items()}


def inside(x, z, poly):
    """Is point (x, z) inside a room's floor polygon? (ray casting)"""
    hit = False
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        if (a["z"] > z) != (b["z"] > z):
            xc = a["x"] + (z - a["z"]) * (b["x"] - a["x"]) / (b["z"] - a["z"])
            if x < xc:
                hit = not hit
    return hit


for split in ("train", "val"):
    for sub in ("images", "labels"):
        os.makedirs(f"{OUT}/{split}/{sub}", exist_ok=True)

houses = prior.load_dataset("procthor-10k")["train"]
pool = [i for i in range(1000) if i != TEST_HOUSE]
random.shuffle(pool)

c, count = None, 0
for k, i in enumerate(pool[:N_HOUSES]):
    house = houses[i]
    if c is None:
        c = Controller(scene=house, width=W, height=H, fieldOfView=90,
                       renderInstanceSegmentation=True)
    else:
        c.reset(scene=house)
    split = "val" if k % 5 == 0 else "train"   # every 5th house goes to validation
    reach = c.step("GetReachablePositions").metadata["actionReturn"] or []

    for room in house["rooms"]:
        spots = [p for p in reach if inside(p["x"], p["z"], room["floorPolygon"])]
        for p in random.sample(spots, min(VIEWS_PER_ROOM, len(spots))):
            ev = c.step("Teleport", position=p,
                        rotation=dict(x=0, y=random.choice(range(0, 360, 30)), z=0),
                        horizon=random.choice([0, 15, 30, 45]), standing=True)
            if not ev.metadata["lastActionSuccess"]:
                continue
            lines = []
            for oid, (x1, y1, x2, y2) in ev.instance_detections2D.items():
                cls = oid.split("|")[0]
                if cls in cls_id and x2 - x1 >= MIN_BOX and y2 - y1 >= MIN_BOX:
                    lines.append(f"{cls_id[cls]} {(x1 + x2) / 2 / W:.6f} {(y1 + y2) / 2 / H:.6f} "
                                 f"{(x2 - x1) / W:.6f} {(y2 - y1) / H:.6f}")
            name = f"h{i}_{count}"
            Image.fromarray(ev.frame).save(f"{OUT}/{split}/images/{name}.jpg", quality=90)
            with open(f"{OUT}/{split}/labels/{name}.txt", "w") as f:
                f.write("\n".join(lines))
            count += 1
    print(f"house {i} ({split}): {count} images so far")
c.stop()

with open(f"{OUT}/data.yaml", "w") as f:
    f.write("path: .\ntrain: train/images\nval: val/images\n")
    f.write(f"nc: {len(names)}\nnames: {[names[k] for k in sorted(names)]}\n")
shutil.make_archive(OUT, "zip", OUT)
print("saved", OUT + ".zip")
