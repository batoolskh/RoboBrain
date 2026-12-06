"""Find ProcTHOR houses with a SEPARATE kitchen and living room, on one numbered picture.
Usage: python pick_house.py [start] [how_many]
"""
import os, sys
import prior
from ai2thor.controller import Controller
from PIL import Image, ImageDraw

START = int(sys.argv[1]) if len(sys.argv) > 1 else 0
HOW_MANY = int(sys.argv[2]) if len(sys.argv) > 2 else 12
MAX_ROOMS = 4
NEED = ["Apple", "Book", "Laptop", "Television", "Mug", "Bread", "RemoteControl"]
KITCHEN = {"Fridge", "CounterTop", "StoveBurner", "SinkBasin", "Microwave"}
THUMB = 420

houses = prior.load_dataset("procthor-10k")["train"]
os.makedirs("candidates", exist_ok=True)


def kitchen_living_door(house):
    """True if a door connects the kitchen and the living room."""
    ids = {r["id"]: r["roomType"] for r in house["rooms"]}
    for d in house.get("doors", []):
        if {ids.get(d.get("room0")), ids.get(d.get("room1"))} == {"Kitchen", "LivingRoom"}:
            return True
    return False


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


def separated(c, house):
    """Stand in the middle of the living room and look around:
    if no kitchen furniture is in view, the rooms are separate."""
    reach = c.step("GetReachablePositions").metadata["actionReturn"]
    room = next(r for r in house["rooms"] if r["roomType"] == "LivingRoom")
    poly = room["floorPolygon"]
    cx = sum(p["x"] for p in poly) / len(poly)
    cz = sum(p["z"] for p in poly) / len(poly)
    spots = [p for p in reach if inside(p["x"], p["z"], poly)]
    if not spots:
        return False
    spot = min(spots, key=lambda p: (p["x"] - cx) ** 2 + (p["z"] - cz) ** 2)
    for rot in (0, 90, 180, 270):
        ev = c.step("Teleport", position=spot, rotation=dict(x=0, y=rot, z=0),
                    horizon=0, standing=True)
        for oid, (x1, y1, x2, y2) in ev.instance_detections2D.items():
            if oid.split("|")[0] in KITCHEN and x2 - x1 >= 15 and y2 - y1 >= 15:
                return False
    return True


c = None
found = []   # (number, rooms, has, missing, picture)
for i in range(START, len(houses)):
    house = houses[i]
    rooms = [r["roomType"] for r in house["rooms"]]
    if "Kitchen" not in rooms or "LivingRoom" not in rooms or len(rooms) > MAX_ROOMS:
        continue
    if not kitchen_living_door(house):
        continue

    if c is None:
        c = Controller(scene=house, width=600, height=600, fieldOfView=90,
                       renderInstanceSegmentation=True)
    else:
        c.reset(scene=house)

    if not separated(c, house):
        print(f"house {i}: open kitchen, skipped")
        continue

    types = {o["objectType"] for o in c.last_event.metadata["objects"]}
    has = [n for n in NEED if n in types]
    missing = [n for n in NEED if n not in types]

    cam = c.step("GetMapViewCameraProperties").metadata["actionReturn"]
    ev = c.step("AddThirdPartyCamera", **cam, skyboxColor="white")
    pic = Image.fromarray(ev.third_party_camera_frames[-1])
    pic.save(f"candidates/house_{i}.png")

    found.append((i, rooms, has, missing, pic))
    print(f"house {i}: SEPARATE rooms, {len(rooms)} rooms, has {len(has)}/{len(NEED)}, missing: {missing or '-'}")
    if len(found) == HOW_MANY:
        break
c.stop()

# one picture with all the candidates, numbered
cols = 4
rows = (len(found) + cols - 1) // cols
sheet = Image.new("RGB", (cols * THUMB, max(rows, 1) * (THUMB + 50)), "white")
draw = ImageDraw.Draw(sheet)
for k, (i, rooms, has, missing, pic) in enumerate(found):
    x, y = (k % cols) * THUMB, (k // cols) * (THUMB + 50)
    sheet.paste(pic.resize((THUMB, THUMB)), (x, y))
    draw.text((x + 8, y + THUMB + 6), f"House {i}  |  {len(rooms)} rooms  |  {len(has)}/{len(NEED)} items",
              fill="black")
    draw.text((x + 8, y + THUMB + 24), "missing: " + (", ".join(missing) or "nothing"),
              fill="red" if missing else "green")
sheet.save(f"candidates/separate_from_{START}.png")
print(f"\nsaved candidates/separate_from_{START}.png")
