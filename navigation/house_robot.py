"""RoboBrain in a full ProcTHOR house. New skills on top of Robot:
  - explore every room, and look inside the fridge
  - open a closed door when the way to an object is blocked
  - fetch food from the fridge: open it, take the item, close it
  - deliver to the surface that is closest to the user
"""
import os, math
import prior
from skills import Robot                    # also adds localization/ to the path
from planner import GridMap, astar, to_xz, to_cell
from localizer import ObjectMap

HERE = os.path.dirname(os.path.abspath(__file__))
# big furniture is seen from far apart: merge its sightings over a bigger distance
BIG = {"DiningTable": 1.0, "CounterTop": 2.0, "Fridge": 1.0, "Sofa": 1.5,
       "ArmChair": 1.0, "CoffeeTable": 1.0, "Television": 1.0, "GarbageCan": 0.6}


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
    """A Robot in a ProcTHOR house. The user waits in `user_room`."""

    def __init__(self, house_id=69, user_room="LivingRoom", close_doors=("door|4|7",),
                 model="best_v4.pt", **overrides):
        self.house = prior.load_dataset("procthor-10k")["train"][house_id]
        self.user_room = user_room
        self.close_doors = list(close_doors)
        model_path = os.path.join(HERE, "..", "object-detection", "models", model)
        super().__init__(scene=self.house, random_spawn=False, model=model_path, **overrides)
        self.map = ObjectMap(merge_by_cls=BIG)
        self.rooms = {r["id"]: r for r in self.house["rooms"]}
        # doors between two rooms of the house (not the front door)
        self.inner_doors = [d["id"] for d in self.house.get("doors", [])
                            if d.get("room0") in self.rooms and d.get("room1") in self.rooms]
        self.prefer_near = None    # when set, choose the copy of an object closest to this point

    # ---------- where things are ----------
    def obj(self, oid):
        return next((o for o in self.meta["objects"] if o["objectId"] == oid), None)

    def room_of(self, x, z):
        """Id of the room that contains point (x, z), e.g. 'room|6'."""
        for rid, r in self.rooms.items():
            if inside(x, z, r["floorPolygon"]):
                return rid
        return None

    def current_room(self):
        p = self.meta["agent"]["position"]
        rid = self.room_of(p["x"], p["z"])
        return self.rooms[rid]["roomType"] if rid else "Unknown"

    def refresh_grid(self):
        """Doors changed: ask the simulator again where the robot can walk."""
        self.positions = self.c.step(action="GetReachablePositions").metadata["actionReturn"]
        self.grid = GridMap(self.positions)

    def can_reach(self, xz):
        cells = self.grid.goal_cells(xz, self.cfg["reach"])
        return bool(cells) and astar(self.grid, self.cell(), set(cells)) is not None

    # ---------- skill: explore the whole house ----------
    def look_around(self, p):
        for rot in (0, 90, 180, 270):
            for hor in (0, 30):
                e = self.c.step(action="TeleportFull", position=p, rotation=dict(x=0, y=rot, z=0),
                                horizon=hor, standing=True)
                if e.metadata["lastActionSuccess"]:
                    for d in self.loc.localize(e)[0]:
                        self.map.add(d)

    def explore(self):
        print("Exploring the house...")
        for room in self.house["rooms"]:
            for p in viewpoints(room, self.positions):
                self.look_around(p)
        self.scan_fridge()

        # the user waits in their room: start (and come back) there
        room = next(r for r in self.house["rooms"] if r["roomType"] == self.user_room)
        start = viewpoints(room, self.positions)[0]
        self.c.step(action="TeleportFull", position=start, rotation=dict(x=0, y=0, z=0),
                    horizon=0, standing=True)
        for did in self.close_doors:     # someone closed a door after the robot explored
            ok = self.c.step(action="CloseObject", objectId=did, forceAction=True).metadata["lastActionSuccess"]
            print(f"(door {did} closed: {ok})")
        self.refresh_grid()
        self.home = self.cell()

        for o in self.map.confirmed():
            rid = self.room_of(o["position"][0], o["position"][2])
            o["room"] = self.rooms[rid]["roomType"] if rid else "Unknown"
        print("Found:", ", ".join(sorted(
            f"{o['cls']} ({o.get('inside') or o['room']})" for o in self.map.confirmed())))

    # ---------- skill: look inside the fridge ----------
    def scan_fridge(self):
        """Open the fridge, look inside with the camera (YOLO), close it again."""
        fridge = next((o for o in self.meta["objects"] if o["objectType"] == "Fridge"), None)
        if not fridge:
            return
        fid, f = fridge["objectId"], fridge["position"]
        box = fridge["axisAlignedBoundingBox"]          # its size while closed

        old_conf = self.loc.conf
        self.loc.conf = self.cfg["verify_conf"]          # food inside is small: accept lower confidence
        self.c.step(action="OpenObject", objectId=fid, forceAction=True)
        spots = sorted((p for p in self.positions
                        if math.dist((p["x"], p["z"]), (f["x"], f["z"])) >= 0.75),
                       key=lambda p: math.dist((p["x"], p["z"]), (f["x"], f["z"])))[:4]
        n = 0
        for p in spots:
            e = self.c.step(action="TeleportFull", position=p, rotation=dict(x=0, y=0, z=0),
                            horizon=0, standing=True)
            if not e.metadata["lastActionSuccess"]:
                continue
            self.look_at((f["x"], f["y"], f["z"]))
            a = self.meta["agent"]
            for dh in (-15, 0, 15, 30):
                e = self.c.step(action="TeleportFull", position=a["position"], rotation=a["rotation"],
                                horizon=max(-30, min(60, a["cameraHorizon"] + dh)), standing=True)
                for d in self.loc.localize(e)[0]:
                    self.map.add(d)
                self.snapshot(f"fridge_{n}.jpg")
                n += 1
        self.c.step(action="CloseObject", objectId=fid, forceAction=True)
        self.loc.conf = old_conf

        c, s = box["center"], box["size"]
        for o in self.map.objects:
            x, y, z = o["position"]
            if o["cls"] != "Fridge" and all(abs(v - c[k]) <= s[k] / 2 + 0.15
                                            for v, k in ((x, "x"), (y, "y"), (z, "z"))):
                o["inside"] = "Fridge"
        found = sorted({o["cls"] for o in self.map.confirmed() if o.get("inside") == "Fridge"})
        print("Inside the fridge:", ", ".join(found) or "nothing seen")

    # ---------- skill: open a closed door ----------
    def open_door(self, did, action="OpenObject"):
        """Walk next to a door and open it (or close it with action='CloseObject')."""
        d = self.obj(did)
        dx, dy, dz = d["position"]["x"], d["position"]["y"], d["position"]["z"]
        cells = sorted(self.grid.goal_cells((dx, dz), self.cfg["reach"]),
                       key=lambda c: math.dist(to_xz(c), (dx, dz)))
        for goal in cells[:self.cfg["max_attempts"]]:
            if self.go(goal) is None:
                continue
            self.look_at((dx, dy, dz))
            ok = self.c.step(action=action, objectId=did).metadata["lastActionSuccess"]
            if not ok:   # the door can bump into the robot: push it anyway
                ok = self.c.step(action=action, objectId=did, forceAction=True).metadata["lastActionSuccess"]
            word = "opening" if action == "OpenObject" else "closing"
            print(f"  {word} the door: {'OK' if ok else 'failed'}")
            if ok:
                self.snapshot("door.jpg")
                self.refresh_grid()
                return True
        return False

    def ensure_reachable(self, pos):
        """If the way to pos is blocked, open the closed door of its room."""
        xz = (pos[0], pos[2])
        if self.can_reach(xz):
            return True
        rid = self.room_of(*xz)
        for did in self.inner_doors:
            d = next(x for x in self.house["doors"] if x["id"] == did)
            door = self.obj(did)
            if rid in (d["room0"], d["room1"]) and door and door.get("openable") and not door["isOpen"]:
                print(f"  the way is blocked: the door to the {self.rooms[rid]['roomType']} is closed")
                if self.open_door(did) and self.can_reach(xz):
                    return True
        return False

    # ---------- skill: fetch from the fridge ----------
    def fetch_from_fridge(self, cls):
        print(f"  the {cls} is in the fridge: open, take, close")
        if not super().interact("Fridge", "OpenObject", "openable"):
            return False
        ok = super().interact(cls, "PickupObject", "pickupable")
        super().interact("Fridge", "CloseObject", "openable")
        return ok

    # every skill goes through interact: add doors and the fridge here
    def interact(self, cls, action, prop):
        target = self.find(cls)
        if target:
            self.ensure_reachable(target["position"])
            if action == "PickupObject" and target.get("inside") == "Fridge":
                return self.fetch_from_fridge(cls)
        return super().interact(cls, action, prop)

    # ---------- delivering: use the surface next to the user ----------
    def find(self, cls):
        """Like Robot.find, but while delivering pick the copy closest to the user."""
        if self.prefer_near is not None:
            copies = [o for o in self.map.confirmed() if o["cls"] == cls]
            if copies:
                px, pz = self.prefer_near
                return min(copies, key=lambda o: (o["position"][0] - px) ** 2 + (o["position"][2] - pz) ** 2)
        return super().find(cls)

    def put(self, receptacle):
        """Put the held object on the receptacle that is closest to the user."""
        self.prefer_near = to_xz(self.home)
        try:
            return super().put(receptacle)
        finally:
            self.prefer_near = None

    # ---------- skills the user can ask for directly ----------
    def doors(self, is_open):
        """Inner doors that are open (or closed), nearest to the robot first."""
        a = self.meta["agent"]["position"]
        found = [self.obj(did) for did in self.inner_doors]
        found = [o for o in found if o and o.get("openable") and o["isOpen"] == is_open]
        return sorted(found, key=lambda o: math.dist((o["position"]["x"], o["position"]["z"]), (a["x"], a["z"])))

    def door_action(self, action):
        """'open the door' / 'close the door': the nearest door that needs it."""
        opening = action == "open"
        todo = self.doors(is_open=not opening)
        if not todo:
            print(f"  no {'closed' if opening else 'open'} door to {action}")
            return False
        return self.open_door(todo[0]["objectId"], "OpenObject" if opening else "CloseObject")

    def go_to_room(self, room_type):
        """Walk to a room of the house (opening its door if it is closed)."""
        room = next((r for r in self.house["rooms"] if r["roomType"] == room_type), None)
        if room is None:
            return False
        poly = room["floorPolygon"]
        cx = sum(p["x"] for p in poly) / len(poly)
        cz = sum(p["z"] for p in poly) / len(poly)
        self.ensure_reachable((cx, 0, cz))
        spots = viewpoints(room, self.positions)
        if not spots:
            print(f"  can't find a way into the {room_type}")
            return False
        ok = self.go(to_cell(spots[0]["x"], spots[0]["z"])) is not None
        print(f"  went to the {room_type}: now in the {self.current_room()}")
        return ok and self.current_room() == room_type

    def extra_targets(self):
        """Things the brain may name besides objects: the rooms, the user, and doors."""
        extra = {r["roomType"] for r in self.house["rooms"]} | {"User"}
        if any(self.obj(d) and self.obj(d).get("openable") for d in self.inner_doors):
            extra.add("Door")
        return sorted(extra)
