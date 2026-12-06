"""Explore every room of a ProcTHOR house and build an object map with room names.
Usage: python build_house_map.py [house_number]
"""
import os, sys, json, math, time
from collections import Counter
import prior
from ai2thor.controller import Controller
from ultralytics import YOLO

ROOT = os.path.expanduser("~/RoboBrain")
sys.path.append(os.path.join(ROOT, "localization"))
from localizer import ObjectLocalizer, ObjectMap

HOUSE = int(sys.argv[1]) if len(sys.argv) > 1 else 69
W = H = 600
SPACING = 1.5   # meters between viewpoints inside a room
CLOSED = ("Fridge", "Drawer", "Cabinet", "Microwave", "Safe")


def inside(x, z, poly):
    """Is point (x, z) inside the room's floor polygon? (ray casting)"""
    hit = False
    for i in range(len(poly)):
        a, b = poly[i], poly[(i + 1) % len(poly)]
        if (a["z"] > z) != (b["z"] > z):
            xc = a["x"] + (z - a["z"]) * (b["x"] - a["x"]) / (b["z"] - a["z"])
            if x < xc:
                hit = not hit
    return hit


def room_of(x, z, house):
    for r in house["rooms"]:
        if inside(x, z, r["floorPolygon"]):
            return r["roomType"]
    return "Unknown"


def viewpoints(room, reach):
    """Reachable spots inside the room, about SPACING apart, starting near the center."""
    poly = room["floorPolygon"]
    cx = sum(p["x"] for p in poly) / len(poly)
    cz = sum(p["z"] for p in poly) / len(poly)
    spots = [p for p in reach if inside(p["x"], p["z"], poly)]
    spots.sort(key=lambda p: (p["x"] - cx) ** 2 + (p["z"] - cz) ** 2)
    chosen = []
    for p in spots:
        if all(math.dist((p["x"], p["z"]), (q["x"], q["z"])) >= SPACING for q in chosen):
            chosen.append(p)
    return chosen


def hidden(o):
    """Inside a closed container: the camera can never see it."""
    return any(p.split("|")[0] in CLOSED for p in (o.get("parentReceptacles") or []))


house = prior.load_dataset("procthor-10k")["train"][HOUSE]
c = Controller(scene=house, width=W, height=H, fieldOfView=90,
               gridSize=0.25, renderDepthImage=True)
model = YOLO(os.path.join(ROOT, "object-detection/models/best_v4.pt"))
loc = ObjectLocalizer(model, W, H, conf=0.3)
BIG = {"DiningTable": 1.0, "CounterTop": 2.0, "Fridge": 1.0, "Sofa": 1.5,
       "ArmChair": 1.0, "CoffeeTable": 1.0, "Television": 1.0, "GarbageCan": 0.6}
omap = ObjectMap(merge_by_cls=BIG)
reach = c.step("GetReachablePositions").metadata["actionReturn"]

# ---------- explore ----------
t0, views = time.time(), 0
for room in house["rooms"]:
    spots = viewpoints(room, reach)
    print(f"{room['roomType']}: {len(spots)} viewpoints")
    for p in spots:
        for rot in (0, 90, 180, 270):
            for hor in (0, 30):
                ev = c.step("Teleport", position=p, rotation=dict(x=0, y=rot, z=0),
                            horizon=hor, standing=True)
                if not ev.metadata["lastActionSuccess"]:
                    continue
                dets, _ = loc.localize(ev)
                for d in dets:
                    omap.add(d)
                views += 1
print(f"\n{views} views in {time.time() - t0:.0f} s")

# ---------- evaluate against the real objects ----------
known = set(model.names.values())
all_objects = c.last_event.metadata["objects"]
truth = [o for o in all_objects if o["objectType"] in known and not hidden(o)]
print("hidden objects skipped:",
      sorted(o["objectType"] for o in all_objects if o["objectType"] in known and hidden(o)))
found = omap.confirmed()


def match(f, o):
    """Same class and close enough (big furniture gets a bigger tolerance)."""
    size = o["axisAlignedBoundingBox"]["size"]
    tol = max(0.5, max(size["x"], size["z"]) / 2)
    d = math.dist((f["position"][0], f["position"][2]), (o["position"]["x"], o["position"]["z"]))
    return f["cls"] == o["objectType"] and d < tol


hits, total = Counter(), Counter()
for o in truth:
    total[o["objectType"]] += 1
    if any(match(f, o) for f in found):
        hits[o["objectType"]] += 1
false = [f for f in found if not any(match(f, o) for o in truth)]

print("\nper class (found / real):")
for cls in sorted(total):
    print(f"  {cls:15} {hits[cls]}/{total[cls]}")
print(f"\nmap recall: {sum(hits.values())}/{sum(total.values())}"
      f" = {sum(hits.values()) / max(sum(total.values()), 1):.2f}")
print(f"wrong objects in map: {len(false)} of {len(found)}")
print("wrong by class:", Counter(f["cls"] for f in false).most_common())

# ---------- save the map with room names ----------
out = [{"cls": f["cls"], "position": f["position"], "sightings": f["sightings"],
        "room": room_of(f["position"][0], f["position"][2], house)} for f in found]
with open(f"house_{HOUSE}_map.json", "w") as fp:
    json.dump({"house": HOUSE, "objects": out}, fp, indent=2)
print(f"saved house_{HOUSE}_map.json")
c.stop()
