"""RoboBrain in a full ProcTHOR house: same Robot skills, room-aware exploration."""
import math
import prior
from skills import Robot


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


def viewpoints(room, reach, spacing=1.5):
    """Reachable spots inside a room, about `spacing` apart, starting near the center."""
    poly = room["floorPolygon"]
    cx = sum(p["x"] for p in poly) / len(poly)
    cz = sum(p["z"] for p in poly) / len(poly)
    spots = [p for p in reach if inside(p["x"], p["z"], poly)]
    spots.sort(key=lambda p: (p["x"] - cx) ** 2 + (p["z"] - cz) ** 2)
    chosen = []
    for p in spots:
        if all(math.dist((p["x"], p["z"]), (q["x"], q["z"])) >= spacing for q in chosen):
            chosen.append(p)
    return chosen


class HouseRobot(Robot):
    """A Robot that lives in a ProcTHOR house. The user waits in `user_room`."""

    def __init__(self, house_id=5, user_room="LivingRoom", **overrides):
        self.house = prior.load_dataset("procthor-10k")["train"][house_id]
        self.user_room = user_room
        super().__init__(scene=self.house, random_spawn=False, **overrides)

    def room_of(self, x, z):
        for r in self.house["rooms"]:
            if inside(x, z, r["floorPolygon"]):
                return r["roomType"]
        return "Unknown"

    def current_room(self):
        p = self.meta["agent"]["position"]
        return self.room_of(p["x"], p["z"])

    def explore(self):
        """Visit viewpoints in every room, look around, and build the object map."""
        print("Exploring the house...")
        for room in self.house["rooms"]:
            for p in viewpoints(room, self.positions):
                for rot in (0, 90, 180, 270):
                    for hor in (0, 30):
                        e = self.c.step(action="TeleportFull", position=p,
                                        rotation=dict(x=0, y=rot, z=0),
                                        horizon=hor, standing=True)
                        if e.metadata["lastActionSuccess"]:
                            for d in self.loc.localize(e)[0]:
                                self.map.add(d)

        # the user waits in their room: start (and come back) there
        room = next(r for r in self.house["rooms"] if r["roomType"] == self.user_room)
        start = viewpoints(room, self.positions)[0]
        self.c.step(action="TeleportFull", position=start,
                    rotation=dict(x=0, y=0, z=0), horizon=0, standing=True)
        self.home = self.cell()

        for o in self.map.confirmed():
            o["room"] = self.room_of(o["position"][0], o["position"][2])
        print("Found:", ", ".join(sorted(f"{o['cls']} ({o['room']})" for o in self.map.confirmed())))
