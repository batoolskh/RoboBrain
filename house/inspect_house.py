"""What can be opened in the house: doors, fridge, and what is inside the fridge."""
import sys
import prior
from ai2thor.controller import Controller

HOUSE = int(sys.argv[1]) if len(sys.argv) > 1 else 69
house = prior.load_dataset("procthor-10k")["train"][HOUSE]

print("rooms:", [(r["id"], r["roomType"]) for r in house["rooms"]])
print("\ndoors in the house file:")
for d in house.get("doors", []):
    print(" ", d.get("id"), "|", d.get("assetId"), "| between", d.get("room0"), "and", d.get("room1"),
          "| openness:", d.get("openness"), "| openable:", d.get("openable"))

c = Controller(scene=house, width=300, height=300)
objs = c.last_event.metadata["objects"]

print("\nopenable objects in the simulator:")
for o in objs:
    if o["openable"]:
        print(" ", o["objectType"], "|", o["objectId"], "| open:", o["isOpen"])

print("\ninside the fridge:")
for f in objs:
    if f["objectType"] == "Fridge":
        print(" ", f["objectId"], "->", f.get("receptacleObjectIds"))
c.stop()
