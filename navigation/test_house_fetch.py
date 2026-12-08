"""Bring an apple from the kitchen to the user in the living room."""
from house_robot import HouseRobot

r = HouseRobot(house_id=5)
r.explore()
print("start room:", r.current_room())

print("pick up:", r.pick_up("Apple"))
print("now in:", r.current_room(), "| holding:", r.holding())
r.snapshot("house_pickup.png")

r.return_home()
print("back in:", r.current_room(), "| holding:", r.holding())
r.snapshot("house_home.png")
r.close()
