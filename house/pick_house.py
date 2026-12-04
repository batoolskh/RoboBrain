"""Save top-down pictures of candidate houses so we can pick one."""
import os
import prior
from ai2thor.controller import Controller
from PIL import Image

START = 100        # change to 200, 300... to see different houses
HOW_MANY = 12
MAX_ROOMS = 5      # allow a bedroom / bathroom too

houses = prior.load_dataset("procthor-10k")["train"]
os.makedirs("candidates", exist_ok=True)

def kitchen_living_door(house):
    """True if a door connects the kitchen and the living room."""
    ids = {r["id"]: r["roomType"] for r in house["rooms"]}
    for d in house.get("doors", []):
        pair = {ids.get(d.get("room0")), ids.get(d.get("room1"))}
        if pair == {"Kitchen", "LivingRoom"}:
            return True
    return False

c = None
found = 0
for i in range(START, len(houses)):
    house = houses[i]
    rooms = [r["roomType"] for r in house["rooms"]]
    if "Kitchen" not in rooms or "LivingRoom" not in rooms or len(rooms) > MAX_ROOMS:
        continue
    if not kitchen_living_door(house):
        continue

    if c is None:
        c = Controller(scene=house, width=800, height=800)
    else:
        c.reset(scene=house)

    cam = c.step("GetMapViewCameraProperties").metadata["actionReturn"]
    ev = c.step("AddThirdPartyCamera", **cam, skyboxColor="white")
    Image.fromarray(ev.third_party_camera_frames[-1]).save(f"candidates/house_{i}.png")
    print(f"house {i}: {rooms}")

    found += 1
    if found == HOW_MANY:
        break

c.stop()
