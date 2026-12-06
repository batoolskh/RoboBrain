"""Test the new skills in house 69: a closed bedroom door, and food in the fridge."""
from house_robot import HouseRobot

r = HouseRobot(house_id=69)
r.explore()

for item in ("Laptop", "Apple"):
    print(f"\n=== bring the {item} (robot is in the {r.current_room()}) ===")
    ok = r.pick_up(item)
    print(f"picked up: {ok} | in the {r.current_room()} | holding: {r.holding()}")
    r.return_home()
    print(f"back in the {r.current_room()} | holding: {r.holding()}")
    r.snapshot(f"house_{item}.jpg")
    if r.holding():   # hand it over: release it, then remove it so it doesn't block the way
        held = r.meta["inventoryObjects"][0]["objectId"]
        r.c.step(action="DropHandObject", forceAction=True)
        r.c.step(action="DisableObject", objectId=held)
        print("handed over:", r.holding() is None)

r.close()
