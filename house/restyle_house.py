"""Give a house a modern look: plain light walls and light floors."""
import os
from collections import Counter
import prior
from ai2thor.controller import Controller
from PIL import Image

HOUSE = 5   # put the house number you like most

houses = prior.load_dataset("procthor-10k")["train"]

def mat_name(m):
    return m["name"] if isinstance(m, dict) else m

def set_mat(obj, key, name):
    if isinstance(obj.get(key), dict):
        obj[key]["name"] = name
    else:
        obj[key] = name

# 1. list the materials that exist, so we pick real names
walls, floors = Counter(), Counter()
for i in range(500):
    h = houses[i]
    for w in h["walls"]:
        walls[mat_name(w["material"])] += 1
    for r in h["rooms"]:
        floors[mat_name(r["floorMaterial"])] += 1

def pick(counter, words):
    for name, _ in counter.most_common():
        if any(w.lower() in name.lower() for w in words):
            return name
    return counter.most_common(1)[0][0]

WALL = pick(walls, ["White", "Plaster", "Light"])
FLOOR = pick(floors, ["LightWood", "Oak", "Birch", "Wood"])
print("wall material:", WALL, "| floor material:", FLOOR)

# 2. apply them to our house
house = houses[HOUSE]
for w in house["walls"]:
    set_mat(w, "material", WALL)
for r in house["rooms"]:
    set_mat(r, "floorMaterial", FLOOR)

# 3. pictures: top-down + what the robot sees
os.makedirs("restyle", exist_ok=True)
c = Controller(scene=house, width=800, height=800, fieldOfView=90)
Image.fromarray(c.last_event.frame).save("restyle/robot_view.png")
cam = c.step("GetMapViewCameraProperties").metadata["actionReturn"]
ev = c.step("AddThirdPartyCamera", **cam, skyboxColor="white")
Image.fromarray(ev.third_party_camera_frames[-1]).save("restyle/top_down.png")
c.stop()
