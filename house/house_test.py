"""Step 1: can the VM open a ProcTHOR house at all?"""
import time
import prior
from ai2thor.controller import Controller
from PIL import Image

houses = prior.load_dataset("procthor-10k")["train"]

# pick a small house that has a kitchen and a living room
for i in range(len(houses)):
    house = houses[i]
    rooms = [r["roomType"] for r in house["rooms"]]
    if "Kitchen" in rooms and "LivingRoom" in rooms and len(rooms) <= 3:
        break
print("house", i, "rooms:", rooms)

t = time.time()
c = Controller(scene=house, width=600, height=600, fieldOfView=90,
               gridSize=0.25, renderDepthImage=True)
print("loaded in", round(time.time() - t, 1), "s")

ev = c.last_event
types = sorted({o["objectType"] for o in ev.metadata["objects"]})
print(len(types), "object types:", types)

pos = c.step("GetReachablePositions").metadata["actionReturn"]
print("reachable positions:", len(pos))

Image.fromarray(ev.frame).save("house_test.png")
c.stop()
