#!/usr/bin/env python3
"""Build the demo seed for the SoE Teaching Assignment Hub.

One source, two outputs:
  data/seed.json        -> loaded by the browser in demo mode
  supabase/seed.sql     -> loaded into Postgres after the migrations

All people, staff IDs, student IDs and courses are FICTIONAL demo data.
Run:  python3 tools/make_seed.py
"""
import json, uuid, os, datetime as dt

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NS = uuid.UUID("6f1c2a52-5e0b-4f43-9a51-0b5e7d1f2c11")


def uid(key):
    return str(uuid.uuid5(NS, key))


DEMO_DOMAIN = "demo-soe.example"

# ---------------------------------------------------------------- years/terms
academic_years = [
    {"id": "2025-26", "label": "2025/26", "start_date": "2025-08-01", "end_date": "2026-07-31"},
    {"id": "2026-27", "label": "2026/27", "start_date": "2026-08-01", "end_date": "2027-07-31"},
    {"id": "2027-28", "label": "2027/28", "start_date": "2027-08-01", "end_date": "2028-07-31"},
]
terms = [
    {"id": "2025-26-S1", "academic_year_id": "2025-26", "name": "Semester 1", "seq": 1, "start_date": "2025-09-01", "end_date": "2025-12-20"},
    {"id": "2025-26-S2", "academic_year_id": "2025-26", "name": "Semester 2", "seq": 2, "start_date": "2026-01-19", "end_date": "2026-05-16"},
    {"id": "2025-26-SU", "academic_year_id": "2025-26", "name": "Summer", "seq": 3, "start_date": "2026-06-01", "end_date": "2026-07-25"},
    {"id": "2026-27-S1", "academic_year_id": "2026-27", "name": "Semester 1", "seq": 1, "start_date": "2026-08-31", "end_date": "2026-12-19"},
    {"id": "2026-27-S2", "academic_year_id": "2026-27", "name": "Semester 2", "seq": 2, "start_date": "2027-01-18", "end_date": "2027-05-15"},
    {"id": "2026-27-SU", "academic_year_id": "2026-27", "name": "Summer", "seq": 3, "start_date": "2027-06-01", "end_date": "2027-07-24"},
    {"id": "2027-28-S1", "academic_year_id": "2027-28", "name": "Semester 1", "seq": 1, "start_date": "2027-08-30", "end_date": "2027-12-18"},
    {"id": "2027-28-S2", "academic_year_id": "2027-28", "name": "Semester 2", "seq": 2, "start_date": "2028-01-17", "end_date": "2028-05-13"},
]

# ---------------------------------------------------------------- programmes
programmes = [
    ("PRI", "B.Ed. Primary Education", "UG"),
    ("SEC", "B.Ed. Secondary Education", "UG"),
    ("ECE", "B.Ed. Early Childhood Education", "UG"),
    ("LEAD", "M.Ed. Educational Leadership", "PG"),
    ("LIT", "M.A. Literacy and Language Education", "PG"),
    ("RES", "MPhil/PhD Education", "PG"),
]
programmes = [{"id": uid("prog:" + c), "code": c, "name": n, "level": l} for c, n, l in programmes]
PROG = {p["code"]: p for p in programmes}

# ---------------------------------------------------------------- faculty
F = [
    # key, name, type, department, expertise
    ("F01", "Dr. Andre Campbell", "full_time", "Educational Studies", ["leadership", "research methods", "action research"]),
    ("F02", "Dr. Simone Whyte", "full_time", "Language, Literacy & Arts", ["literacy", "reading", "early literacy"]),
    ("F03", "Dr. Garfield Brown", "full_time", "Mathematics & Science Education", ["mathematics education", "numeracy", "statistics"]),
    ("F04", "Prof. Hyacinth Thompson", "full_time", "Educational Studies", ["research design", "doctoral supervision", "qualitative inquiry"]),
    ("F05", "Dr. Desmond Reid", "full_time", "Educational Studies", ["philosophy of education", "mixed methods", "data use"]),
    ("F06", "Dr. Natalie Edwards", "full_time", "Language, Literacy & Arts", ["language variation", "Creole linguistics", "literacy"]),
    ("F07", "Dr. Kevin Francis", "full_time", "Mathematics & Science Education", ["science education", "STEM", "secondary teaching"]),
    ("F08", "Dr. Paulette Morgan", "full_time", "Teacher Education", ["primary education", "practicum", "foundations"]),
    ("F09", "Dr. Winston Grant", "full_time", "Teacher Education", ["curriculum", "classroom management", "secondary teaching"]),
    ("F10", "Dr. Claudette Spence", "full_time", "Early Childhood", ["early childhood", "leadership", "play"]),
    ("F11", "Dr. Marlon Bailey", "full_time", "Educational Studies", ["school leadership", "school improvement", "inclusion"]),
    ("F12", "Dr. Sharon Williams-Lewis", "full_time", "Language, Literacy & Arts", ["children's literature", "writing pedagogy"]),
    ("F13", "Prof. Errol Johnson", "full_time", "Educational Studies", ["research methods", "doctoral supervision"]),
    ("F14", "Dr. Tanya Allen", "full_time", "Teacher Education", ["child development", "adolescent development", "play"]),
    ("F15", "Dr. Omar Clarke", "full_time", "Language, Literacy & Arts", ["English education", "multilingual learners", "assessment"]),
    ("F16", "Dr. Yvonne Hall", "full_time", "Early Childhood", ["family partnerships", "assessment", "inclusion"]),
    ("F17", "Dr. Ricardo Scott", "full_time", "Educational Studies", ["social studies", "history education", "education law"]),
    ("F18", "Dr. Annette Gordon", "full_time", "Early Childhood", ["special needs", "practicum"]),
    ("F19", "Dr. Dwayne Wright", "full_time", "Mathematics & Science Education", ["educational technology", "school finance"]),
    ("F20", "Dr. Karen Lindo", "full_time", "Educational Studies", ["literacy research", "internships", "leadership"]),
    ("F21", "Mrs. Sophia Barrett", "part_time", "Teacher Education", ["primary education"]),
    ("F22", "Mr. Leon Ferguson", "part_time", "Teacher Education", ["secondary teaching"]),
    ("F23", "Ms. Camille Powell", "part_time", "Early Childhood", ["play", "early childhood"]),
    ("F24", "Mr. Jermaine Walters", "part_time", "Language, Literacy & Arts", ["English education"]),
    ("F25", "Ms. Kadian Shaw", "adjunct", "Mathematics & Science Education", ["mathematics education"]),
    ("F26", "Mr. Damion Hylton", "adjunct", "Mathematics & Science Education", ["educational technology"]),
    ("F27", "Ms. Tamara Facey", "adjunct", "Early Childhood", ["numeracy", "early childhood"]),
    ("F28", "Mr. Courtney Dixon", "adjunct", "Educational Studies", ["school finance"]),
    ("F29", "Ms. Abigail Rowe", "adjunct", "Language, Literacy & Arts", ["reading", "assessment"]),
    ("F30", "Dr. Neville Patterson", "adjunct", "Educational Studies", ["leadership", "research methods"]),
]
faculty = []
for i, (k, name, typ, dept, exp) in enumerate(F, 1):
    local = name.split(" ", 1)[1].lower().replace(" ", ".").replace("'", "")
    faculty.append({
        "id": uid("fac:" + k), "key": k, "staff_id": "SOE-%04d" % (1000 + i), "full_name": name,
        "type": typ, "department": dept,
        "max_credits": 12 if typ == "full_time" else (6 if typ == "part_time" else 6),
        "availability": "Weekdays; evenings for PG" if typ != "adjunct" else "Evenings and Saturdays",
        "expertise": exp, "email": local + "@" + DEMO_DOMAIN, "active": True,
    })
FAC = {f["key"]: f for f in faculty}

# ---------------------------------------------------------------- users & roles
users, user_roles, coord_links = [], [], []


def add_user(key, name, email, roles, faculty_key=None):
    u = {"id": uid("user:" + key), "key": key, "full_name": name, "email": email,
         "faculty_id": FAC[faculty_key]["id"] if faculty_key else None, "auth_user_id": None,
         "active": True}
    users.append(u)
    for r in roles:
        user_roles.append({"user_id": u["id"], "role": r})
    return u


U_DIR = add_user("DIR", "Prof. Beverley Daley", "director@" + DEMO_DOMAIN, ["director"])
U_UGS = add_user("UGS", "Ms. Janelle Murray", "ug.scheduler@" + DEMO_DOMAIN, ["ug_scheduler"])
U_PGS = add_user("PGS", "Mr. Andrew Ennis", "pg.scheduler@" + DEMO_DOMAIN, ["pg_scheduler"])
U_CON = add_user("CON", "Mrs. Olivia Grant-Henry", "contracts@" + DEMO_DOMAIN, ["contracts_officer"])
# Key administrator: adds people, gives them roles, deactivates leavers. Sees no teaching, leave or contract detail.
U_ADM = add_user("ADM", "Ms. Nadine Chambers", "hub.admin@" + DEMO_DOMAIN, ["system_admin"])
COORD = {"F08": "PRI", "F09": "SEC", "F10": "ECE", "F11": "LEAD", "F12": "LIT", "F13": "RES"}
UF = {}
for f in faculty:
    roles = ["faculty"] + (["coordinator"] if f["key"] in COORD else [])
    UF[f["key"]] = add_user(f["key"], f["full_name"], f["email"], roles, f["key"])
for fk, pc in COORD.items():
    coord_links.append({"programme_id": PROG[pc]["id"], "user_id": UF[fk]["id"]})

# ---------------------------------------------------------------- rooms
rooms = [
    ("Lecture Theatre 1", "SoE Main Block", 120, "Projector, PA system, lecture capture"),
    ("Room 101", "SoE Main Block", 45, "Projector, whiteboard"),
    ("Room 102", "SoE Main Block", 45, "Projector, whiteboard"),
    ("Room 103", "SoE Main Block", 30, "Smart board"),
    ("Room 201", "SoE Annex", 40, "Projector"),
    ("Room 202", "SoE Annex", 30, "Projector, movable desks"),
    ("Computer Lab", "SoE Annex", 28, "28 PCs, projector"),
    ("Early Years Studio", "SoE Annex", 25, "Play resources, sink"),
    ("PG Seminar Room 1", "Graduate Wing", 20, "Screen, video-conference kit"),
    ("PG Seminar Room 2", "Graduate Wing", 20, "Screen"),
]
rooms = [{"id": uid("room:" + n), "name": n, "building": b, "capacity": c, "equipment": e} for n, b, c, e in rooms]
ROOM = {r["name"]: r for r in rooms}

# ---------------------------------------------------------------- courses
C = {
    "PRI": [("PRI1101", "Foundations of Primary Education"), ("PRI1102", "Child Development and Learning"),
            ("PRI2101", "Teaching Primary Mathematics"), ("PRI2102", "Teaching Reading in the Primary Years"),
            ("PRI2103", "Primary Science Methods"), ("PRI2104", "Social Studies in the Primary Classroom"),
            ("PRI3101", "Assessment for Learning"), ("PRI3102", "Inclusive Primary Classrooms"),
            ("PRI3103", "Practicum Seminar I"), ("PRI3104", "Practicum Seminar II")],
    "SEC": [("SEC1101", "Introduction to Secondary Teaching"), ("SEC1102", "Adolescent Development"),
            ("SEC2101", "Curriculum Design for Secondary Schools"), ("SEC2102", "Teaching Secondary English"),
            ("SEC2103", "Teaching Secondary Mathematics"), ("SEC2104", "Science Pedagogy"),
            ("SEC2105", "History and Social Sciences Methods"), ("SEC3101", "Classroom Management"),
            ("SEC3102", "Educational Technology in the Secondary Classroom"), ("SEC3103", "Action Research for Teachers")],
    "ECE": [("ECE1101", "Foundations of Early Childhood Education"), ("ECE1102", "Play and Learning"),
            ("ECE2101", "Language and Literacy in Early Childhood"), ("ECE2102", "Early Numeracy"),
            ("ECE2103", "Family and Community Partnerships"), ("ECE3101", "Observation and Assessment of Young Children"),
            ("ECE3102", "Leadership in Early Childhood Settings"), ("ECE3103", "Special Needs in Early Childhood")],
    "LEAD": [("LEAD6001", "Educational Leadership Theory"), ("LEAD6002", "School Improvement and Change"),
             ("LEAD6003", "Education Law and Policy in the Caribbean"), ("LEAD6004", "Financial Management in Schools"),
             ("LEAD6005", "Instructional Leadership"), ("LEAD6006", "Data-Informed Decision Making"),
             ("LEAD6007", "Leading Inclusive Schools"), ("LEAD6010", "Leadership Internship")],
    "LIT": [("LIT6001", "Theories of Literacy"), ("LIT6002", "Language Variation in Caribbean Classrooms"),
            ("LIT6003", "Reading Assessment and Intervention"), ("LIT6004", "Children's and Adolescent Literature"),
            ("LIT6005", "Writing Pedagogy"), ("LIT6006", "Multilingual Learners"), ("LIT6010", "Literacy Research Project")],
    "RES": [("RES6001", "Research Methods in Education"), ("RES6002", "Quantitative Data Analysis"),
            ("RES6003", "Qualitative Inquiry"), ("RES7001", "Advanced Research Design"),
            ("RES7002", "Philosophy of Educational Research"), ("RES7003", "Doctoral Seminar"),
            ("RES7004", "Mixed Methods Research")],
}
MODES = ["face_to_face", "face_to_face", "blended", "online"]
courses = []
n = 0
for pc, lst in C.items():
    p = PROG[pc]
    for code, title in lst:
        n += 1
        mode = MODES[n % 4] if p["level"] == "UG" else ["online", "blended", "face_to_face"][n % 3]
        if "Practicum" in title or "Internship" in title or "Early Years" in title:
            mode = "face_to_face"
        courses.append({
            "id": uid("course:" + code), "code": code, "title": title, "level": p["level"],
            "programme_id": p["id"], "credits": 6 if ("Practicum" in title or "Internship" in title or "Project" in title) else 3,
            "delivery_mode": mode, "semester": "Semester 1 and 2",
        })
COURSE = {c["code"]: c for c in courses}

# ---------------------------------------------------------------- sections
sections = []
UG_SLOTS = [(d, t) for t in ["08:00", "10:00", "13:00", "15:00"] for d in ["Mon", "Tue", "Wed", "Thu", "Fri"]]
PG_SLOTS = [(d, t) for t in ["17:00", "18:00"] for d in ["Mon", "Tue", "Wed", "Thu"]] + [("Sat", "09:00"), ("Sat", "13:00")]
busy_fac, busy_room = {}, {}
slot_i = {"UG": 0, "PG": 0}


def end_of(start, level):
    h, m = map(int, start.split(":"))
    h += 3 if level == "PG" else 2
    return "%02d:%02d" % (h, m)


def pick_slot(term, level, fkey):
    slots = PG_SLOTS if level == "PG" else UG_SLOTS
    for _ in range(len(slots)):
        d, t = slots[slot_i[level] % len(slots)]
        slot_i[level] += 1
        if fkey and (term, fkey, d, t) in busy_fac:
            continue
        if fkey:
            busy_fac[(term, fkey, d, t)] = 1
        return d, t
    return slots[0]


def pick_room(term, d, t, cap):
    for r in sorted(rooms, key=lambda r: r["capacity"]):
        if r["capacity"] >= cap and (term, r["name"], d, t) not in busy_room and "Seminar" not in r["name"] or (
                cap <= 20 and "Seminar" in r["name"] and (term, r["name"], d, t) not in busy_room):
            if r["capacity"] >= cap and (term, r["name"], d, t) not in busy_room:
                busy_room[(term, r["name"], d, t)] = 1
                return r
    return None


SUBMITTED = {"PRI": "F08", "SEC": "F09", "ECE": "F10", "LEAD": "F11", "LIT": "F12", "RES": "F13"}


def add_section(term, code, sec_no, fkey, status, cap=None, expected=None, actual=None, submitted_at="2026-10-15T10:00:00",
                suggested=None, force_slot=None, force_room=None, extra=None):
    c = COURSE[code]
    p = next(p for p in programmes if p["id"] == c["programme_id"])
    level = c["level"]
    cap = cap or (35 if level == "UG" else 20)
    expected = expected if expected is not None else cap - 5
    if force_slot:
        d, t = force_slot
    else:
        d, t = pick_slot(term, level, fkey)
    room, link = None, None
    if c["delivery_mode"] == "online":
        link = "https://meet.example.edu/soe/%s-%s" % (code.lower(), sec_no.lower())
    elif force_room:
        room = ROOM[force_room]
    elif status not in ("requested",):
        room = pick_room(term, d, t, cap)
    s = {
        "id": uid("sec:%s:%s:%s" % (term, code, sec_no)), "course_id": c["id"], "term_id": term, "section_no": sec_no,
        "faculty_id": FAC[fkey]["id"] if fkey else None, "suggested_faculty_id": FAC[suggested]["id"] if suggested else None,
        "day": d, "start_time": t, "end_time": end_of(t, level),
        "room_id": room["id"] if room else None, "online_link": link,
        "expected_enrolment": expected, "actual_enrolment": actual, "cap": cap,
        "submitted_by": UF[SUBMITTED[p["code"]]]["id"], "submitted_at": submitted_at,
        "status": status, "needs_reassignment": False, "override_approved": False,
        "acknowledged_warnings": [], "notes": "",
    }
    if extra:
        s.update(extra)
    sections.append(s)
    return s


# --- 2026/27 Semester 2 : the main demo term -----------------------------------
T = "2026-27-S2"
S2 = [
    # code, sec, faculty, status
    ("LEAD6001", "A", "F01", "acknowledged"), ("LEAD6005", "A", "F01", "sent"), ("RES6001", "A", "F01", "acknowledged"),
    ("SEC3103", "A", "F01", "pending_override"),
    ("LIT6001", "A", "F02", "acknowledged"), ("LIT6003", "A", "F02", "sent"), ("PRI2102", "A", "F02", "acknowledged"),
    ("ECE2101", "A", "F02", "pending_override"),
    ("SEC2103", "A", "F03", "acknowledged"), ("PRI2101", "A", "F03", "acknowledged"), ("ECE2102", "A", "F03", "sent"),
    ("RES6002", "A", "F03", "sent"),
    ("RES7001", "A", "F04", "acknowledged"), ("RES7003", "A", "F04", "acknowledged"), ("RES6003", "A", "F04", "room_confirmed"),
    ("RES7002", "A", "F05", "acknowledged"), ("RES7004", "A", "F05", "sent"), ("LEAD6006", "A", "F05", "acknowledged"),
    ("LIT6002", "A", "F06", "acknowledged"),
    ("SEC2104", "A", "F07", "acknowledged"), ("SEC1101", "A", "F07", "sent"), ("PRI2103", "A", "F07", "pending_override"),
    ("PRI1101", "A", "F08", "room_confirmed"), ("PRI3103", "A", "F08", "acknowledged"),
    ("SEC2101", "A", "F09", "acknowledged"), ("SEC3101", "A", "F09", "room_confirmed"),
    ("ECE1101", "A", "F10", "acknowledged"), ("ECE3102", "A", "F10", "sent"),
    ("LEAD6002", "A", "F11", "acknowledged"), ("LEAD6007", "A", "F11", "drafted"),
    ("LIT6004", "A", "F12", "acknowledged"), ("LIT6005", "A", "F12", "sent"),
    ("RES6001", "B", "F13", "acknowledged"),
    ("PRI1102", "A", "F14", "acknowledged"), ("SEC1102", "A", "F14", "acknowledged"), ("ECE1102", "A", "F14", "sent"),
    ("SEC2102", "A", "F15", "acknowledged"), ("LIT6006", "A", "F15", "queried"), ("PRI3101", "A", "F15", "sent"),
    ("ECE2103", "A", "F16", "acknowledged"), ("ECE3101", "A", "F16", "sent"), ("PRI3102", "A", "F16", "drafted"),
    ("SEC2105", "A", "F17", "acknowledged"), ("PRI2104", "A", "F17", "acknowledged"), ("LEAD6003", "A", "F17", "sent"),
    # 4th course for Dr. Scott (UG + PG): placed in Pending Director Override, no request sent yet.
    # The LEAD coordinator can send the request from their dashboard.
    ("LEAD6005", "B", "F17", "pending_override"),
    ("ECE3103", "A", "F18", "acknowledged"), ("PRI3104", "A", "F18", "drafted"),
    ("SEC3102", "A", "F19", "acknowledged"), ("LEAD6004", "A", "F19", "sent"),
    ("LIT6010", "A", "F20", "acknowledged"), ("LEAD6010", "A", "F20", "drafted"),
    ("PRI1101", "B", "F21", "acknowledged"), ("SEC1101", "B", "F22", "sent"), ("ECE1102", "B", "F23", "acknowledged"),
    ("SEC2102", "B", "F24", "drafted"),
    ("PRI2101", "B", "F25", "acknowledged"), ("SEC3102", "B", "F26", "sent"), ("ECE2102", "B", "F27", "drafted"),
    ("LEAD6004", "B", "F28", "sent"), ("LIT6003", "B", "F29", "acknowledged"),
]
for code, sec, fk, st in S2:
    extra = {}
    if fk == "F03" and code == "RES6002":
        extra["override_approved"] = True
    if fk == "F06":
        extra["needs_reassignment"] = True
    add_section(T, code, sec, fk, st, extra=extra)
# deliberate conflicts for the demo
s_clash = next(s for s in sections if s["term_id"] == T and COURSE["ECE1102"]["id"] == s["course_id"] and s["section_no"] == "A")
s_ref = next(s for s in sections if s["term_id"] == T and COURSE["PRI1102"]["id"] == s["course_id"])
s_clash["day"], s_clash["start_time"], s_clash["end_time"] = s_ref["day"], s_ref["start_time"], s_ref["end_time"]
if s_ref["room_id"] and COURSE["ECE1102"]["delivery_mode"] != "online":
    pass
# room double-booking: SEC2101-A placed in the same room/time as SEC3101-A
a = next(s for s in sections if s["term_id"] == T and s["course_id"] == COURSE["SEC2101"]["id"])
b = next(s for s in sections if s["term_id"] == T and s["course_id"] == COURSE["SEC3101"]["id"])
a["day"], a["start_time"], a["end_time"] = "Wed", "13:00", "15:00"
b["day"], b["start_time"], b["end_time"] = "Wed", "13:00", "15:00"
a["room_id"] = b["room_id"] = ROOM["Room 102"]["id"]
# under capacity: PRI1101-A expects 60 in a 45-seat room
p11 = next(s for s in sections if s["term_id"] == T and s["course_id"] == COURSE["PRI1101"]["id"] and s["section_no"] == "A")
p11["cap"], p11["expected_enrolment"], p11["room_id"] = 60, 58, ROOM["Room 101"]["id"]
p11["day"], p11["start_time"], p11["end_time"] = "Mon", "08:00", "10:00"

# unstaffed requests close to term start
add_section(T, "ECE1101", "B", None, "requested", submitted_at="2026-11-28T09:30:00", suggested="F23")
add_section(T, "PRI2104", "B", None, "requested", submitted_at="2026-12-02T14:10:00", suggested="F21")
add_section(T, "SEC2103", "B", None, "requested", submitted_at="2026-12-03T11:00:00", suggested="F25")
add_section(T, "RES6003", "B", None, "requested", submitted_at="2026-12-08T16:45:00", suggested="F30")
add_section(T, "LIT6005", "B", None, "requested", submitted_at="2026-12-14T08:20:00")

# --- 2026/27 Semester 1 : current term, published, live enrolment -------------
T1 = "2026-27-S1"
s1_plan = [
    ("PRI1101", "F08"), ("PRI2101", "F03"), ("PRI2102", "F02"), ("PRI2103", "F07"), ("PRI3101", "F15"), ("PRI3103", "F18"),
    ("SEC1101", "F09"), ("SEC1102", "F14"), ("SEC2102", "F24"), ("SEC2103", "F25"), ("SEC2104", "F07"), ("SEC3102", "F19"),
    ("ECE1101", "F10"), ("ECE1102", "F23"), ("ECE2101", "F06"), ("ECE2103", "F16"), ("ECE3101", "F16"),
    ("LEAD6001", "F11"), ("LEAD6002", "F01"), ("LEAD6003", "F17"), ("LEAD6005", "F20"),
    ("LIT6001", "F02"), ("LIT6002", "F06"), ("LIT6004", "F12"), ("LIT6006", "F15"),
    ("RES6001", "F13"), ("RES6002", "F03"), ("RES6003", "F04"), ("RES7001", "F04"), ("RES7002", "F05"), ("RES7003", "F05"),
    ("PRI3102", "F21"), ("SEC2105", "F17"), ("ECE2102", "F27"), ("LEAD6004", "F28"), ("LIT6003", "F29"), ("SEC3101", "F22"),
    ("LEAD6006", "F01"), ("LIT6005", "F12"), ("PRI1102", "F14"),
]
for i, (code, fk) in enumerate(s1_plan):
    cap = 35 if COURSE[code]["level"] == "UG" else 20
    actual = cap - 9 + (i * 7) % 14  # some over cap, some low
    if code == "LIT6006":
        actual = 4
    add_section(T1, code, "A", fk, "published", cap=cap, actual=actual, submitted_at="2026-05-20T10:00:00")

# --- 2026/27 Summer : a few PG courses ----------------------------------------
for code, fk, st in [("RES7003", "F13", "drafted"), ("LEAD6010", "F11", "drafted"), ("LIT6010", "F20", "requested")]:
    add_section("2026-27-SU", code, "A", fk if st != "requested" else None, st, submitted_at="2026-12-01T10:00:00")

# --- 2025/26 : history ---------------------------------------------------------
for tid in ["2025-26-S1", "2025-26-S2"]:
    for i, (code, fk) in enumerate(s1_plan[:30]):
        cap = 35 if COURSE[code]["level"] == "UG" else 20
        add_section(tid, code, "A", fk, "published", cap=cap, actual=cap - 6 + (i * 5) % 9,
                    submitted_at="2025-05-10T10:00:00")

# --- 2027/28 Semester 1 : upcoming year (provisional) --------------------------
for code, fk, st in [("PRI1101", "F08", "drafted"), ("SEC1101", "F09", "drafted"), ("ECE1101", "F10", "drafted"),
                     ("LEAD6001", "F11", "drafted"), ("LIT6001", "F12", "drafted"), ("RES6001", "F13", "drafted"),
                     ("PRI2101", "F03", "drafted"), ("RES7001", "F04", "drafted"), ("LEAD6005", "F01", "drafted"),
                     ("SEC2104", "F07", "requested"), ("LIT6002", "F06", "requested"), ("ECE2101", "F02", "drafted")]:
    add_section("2027-28-S1", code, "A", fk if st != "requested" else None, st, submitted_at="2026-12-10T10:00:00",
                suggested=fk if st == "requested" else None)

# ---------------------------------------------------------------- leave
leave, leave_private = [], []


def add_leave(key, fk, ltype, full, released, start, end, approved, reason, doc=None):
    lid = uid("leave:" + key)
    leave.append({"id": lid, "faculty_id": FAC[fk]["id"], "is_full": full, "courses_released": released,
                  "start_date": start, "end_date": end, "status": "approved", "approved_by": U_DIR["id"], "approval_date": approved,
                  "entered_by": U_CON["id"], "entered_at": approved + "T15:00:00"})
    leave_private.append({"leave_id": lid, "leave_type": ltype, "reason": reason, "document": doc})


add_leave("L1", "F06", "sabbatical", True, 0, "2027-01-04", "2027-07-31", "2026-12-10",
          "Approved sabbatical to complete a book on Caribbean language education.", "sabbatical-approval-letter.pdf")
add_leave("L2", "F07", "partial_release", False, 1, "2027-01-04", "2027-05-31", "2026-11-20",
          "Release from one course for an externally funded STEM teacher project.", "grant-award-notice.pdf")
add_leave("L3", "F20", "vacation", True, 0, "2026-12-21", "2027-01-08", "2026-11-02", "Annual vacation leave.")
add_leave("L4", "F16", "sick", True, 0, "2026-09-14", "2026-10-09", "2026-09-15", "Medical leave (certificate on file).",
          "medical-certificate.pdf")

# ---------------------------------------------------------------- duties
duty_types = [
    ("sup_phd_main", "Supervision: PhD, main supervisor", "supervision", "per student"),
    ("sup_phd_co", "Supervision: PhD, co-supervisor", "supervision", "per student"),
    ("sup_edd_main", "Supervision: EdD, main supervisor", "supervision", "per student"),
    ("sup_edd_co", "Supervision: EdD, co-supervisor", "supervision", "per student"),
    ("sup_mphil_main", "Supervision: MPhil, main supervisor", "supervision", "per student"),
    ("sup_mphil_co", "Supervision: MPhil, co-supervisor", "supervision", "per student"),
    ("sup_ma_main", "Supervision: MA, main supervisor", "supervision", "per student"),
    ("sup_ma_co", "Supervision: MA, co-supervisor", "supervision", "per student"),
    ("sup_ug_main", "Supervision: undergraduate project, main", "supervision", "per student"),
    ("sup_ug_co", "Supervision: undergraduate project, co", "supervision", "per student"),
    ("programme_coordination", "Programme coordination", "coordination", "per role"),
    ("committee_examinations", "Committee: Examinations", "committee", "per role"),
    ("committee_quality", "Committee: Quality assurance", "committee", "per role"),
    ("committee_prof_dev", "Committee: Professional development team", "committee", "per role"),
    ("committee_grad_studies", "Committee: Graduate studies", "committee", "per role"),
    ("committee_other", "Committee or admin role: other", "committee", "per role"),
    ("research_centre_lead", "Research centre lead", "other", "per role"),
    ("special_project", "Special project", "other", "per role"),
    ("other_approved", "Other approved role", "other", "per role"),
]
duty_types = [{"code": c, "label": l, "category": cat, "unit": u} for c, l, cat, u in duty_types]
duty_weightings = [{"id": uid("w:" + d["code"]), "duty_type": d["code"], "value": None,
                    "effective_academic_year": "2026-27", "set_by": None, "set_at": None} for d in duty_types]

duties = []


def add_duty(key, fk, dtype, title, ay="2026-27", term=None, start="2026-08-01", end="2027-07-31"):
    duties.append({"id": uid("duty:" + key), "faculty_id": FAC[fk]["id"], "duty_type": dtype, "title": title,
                   "academic_year_id": ay, "term_id": term, "start_date": start, "end_date": end,
                   "approved_by": U_DIR["id"], "status": "approved"})


for fk, pc in COORD.items():
    add_duty("coord-" + fk, fk, "programme_coordination", "Coordinator, " + PROG[pc]["name"])
add_duty("D1", "F04", "committee_grad_studies", "Chair, Graduate Studies Committee")
add_duty("D2", "F14", "committee_examinations", "Examinations Committee member")
add_duty("D3", "F16", "committee_quality", "Quality Assurance lead for the School")
add_duty("D4", "F18", "committee_prof_dev", "Professional Development Team")
add_duty("D5", "F05", "research_centre_lead", "Lead, Centre for Caribbean Education Research (demo)")
add_duty("D6", "F19", "special_project", "Digital learning transition project", term="2026-27-S2",
         start="2027-01-04", end="2027-05-31")
add_duty("D7", "F01", "committee_other", "Timetabling working group")

supervision = []
sid = [0]


def add_sup(fk, level, role, status, start="2024-09-01", end="2028-07-31"):
    sid[0] += 1
    supervision.append({"id": uid("sup:%d" % sid[0]), "faculty_id": FAC[fk]["id"],
                        "student_ref": "STU-%02d-%04d" % (20 + sid[0] % 6, 1000 + sid[0] * 37 % 9000),
                        "level": level, "role": role, "student_status": status, "academic_year_id": "2026-27",
                        "term_id": None, "start_date": start, "expected_completion": end})


for _ in range(4): add_sup("F04", "PhD", "main", "active")
for _ in range(2): add_sup("F04", "PhD", "co", "active")
for _ in range(3): add_sup("F04", "MPhil", "main", "active")
for _ in range(2): add_sup("F04", "PhD", "main", "writing_up")
for _ in range(3): add_sup("F05", "EdD", "main", "active")
for _ in range(3): add_sup("F05", "PhD", "main", "active")
for _ in range(4): add_sup("F05", "MA", "main", "active", start="2026-01-15", end="2027-07-31")
for _ in range(2): add_sup("F13", "PhD", "main", "active")
for _ in range(3): add_sup("F11", "MA", "main", "active", start="2026-01-15", end="2027-07-31")
for _ in range(2): add_sup("F12", "MA", "main", "writing_up", start="2025-09-01", end="2027-01-31")
for _ in range(2): add_sup("F17", "UG project", "main", "active", start="2026-09-01", end="2027-05-31")
add_sup("F01", "MPhil", "co", "active")
add_sup("F02", "MA", "main", "active", start="2026-01-15", end="2027-07-31")

# ---------------------------------------------------------------- contracts
contracts = []


def add_contract(key, fk, codes, status, rate, hours, due, docs, term=T):
    secs = [s["id"] for s in sections if s["term_id"] == term and s["faculty_id"] == FAC[fk]["id"]
            and COURSE_BY_ID[s["course_id"]]["code"] in codes]
    contracts.append({"id": uid("ctr:" + key), "faculty_id": FAC[fk]["id"], "term_id": term, "section_ids": secs,
                      "rate": rate, "currency": "JMD", "hours": hours, "status": status,
                      "start_date": "2027-01-11", "end_date": "2027-05-22", "due_date": due, "documents": docs,
                      "updated_at": "2026-12-01T10:00:00"})


COURSE_BY_ID = {c["id"]: c for c in courses}
add_contract("C1", "F25", ["PRI2101"], "signed", 6500, 39, "2026-12-18", ["contract-F25-signed.pdf"])
add_contract("C2", "F26", ["SEC3102"], "approved", 6500, 39, "2027-01-08", [])
add_contract("C3", "F27", ["ECE2102"], "drafted", 6500, 39, "2026-12-12", [])
add_contract("C4", "F28", ["LEAD6004"], "issued", 7800, 39, "2027-01-08", ["contract-F28-issued.pdf"])
add_contract("C5", "F29", ["LIT6003"], "signed", 7800, 39, "2026-12-18", ["contract-F29-signed.pdf"])

# ---------------------------------------------------------------- overrides


def sec_of(term, code, fk):
    return next(s for s in sections if s["term_id"] == term and s["course_id"] == COURSE[code]["id"]
                and s["faculty_id"] == FAC[fk]["id"])


overrides = []


def add_override(key, fk, code, term, count, reason, rtype, by, at, status, comment=None, decided_at=None):
    s = sec_of(term, code, fk)
    o = {"id": uid("ovr:" + key), "faculty_id": FAC[fk]["id"], "section_ids": [s["id"]], "term_id": term,
         "course_count": count, "course_limit": 3 if fk != "F07" else 2, "total_workload": None, "reason": reason,
         "role_type": rtype, "requested_by": by["id"], "requested_at": at, "status": status,
         "director_comment": comment, "decided_by": U_DIR["id"] if decided_at else None, "decided_at": decided_at}
    overrides.append(o)
    s["override_id"] = o["id"]
    return o


add_override("O1", "F01", "SEC3103", T, 4,
             "Only lecturer qualified in action research available on Tuesday evenings this term.", "staffing_shortage",
             U_UGS, "2026-12-09T11:20:00", "pending")
add_override("O2", "F02", "ECE2101", T, 4, "Specialist in early literacy; part-time pool fully booked.",
             "specialist_expertise", U_UGS, "2026-12-07T09:05:00", "more_info",
             "Could ECE2101 go to a part-time lecturer instead? Please confirm the part-time pool.", "2026-12-11T14:00:00")
add_override("O3", "F03", "RES6002", T, 4, "Quantitative analysis course; no other statistics specialist free.",
             "overload_pay", U_PGS, "2026-12-02T10:00:00", "approved",
             "Approved for this semester only, with overload pay. Recruit a second statistics lecturer for 2027/28.",
             "2026-12-05T16:30:00")
add_override("O4", "F07", "PRI2103", T, 3, "Cover for science methods while recruitment completes.",
             "temporary_cover", U_UGS, "2026-12-15T13:40:00", "pending")
# history: a declined request in 2025/26
hist = sec_of("2025-26-S2", "LEAD6003", "F17")
overrides.append({"id": uid("ovr:O5"), "faculty_id": FAC["F17"]["id"], "section_ids": [hist["id"]],
                  "term_id": "2025-26-S2", "course_count": 4, "course_limit": 3, "total_workload": None,
                  "reason": "Requested fourth course to cover a resignation.", "role_type": "temporary_cover",
                  "requested_by": U_PGS["id"], "requested_at": "2026-01-06T10:00:00", "status": "declined",
                  "director_comment": "Declined: hire an adjunct instead.", "decided_by": U_DIR["id"],
                  "decided_at": "2026-01-08T12:00:00"})
for s in sections:
    s.setdefault("override_id", None)

# ---------------------------------------------------------------- comments, queries, notifications
comments = [
    {"id": uid("cm:1"), "section_id": sec_of(T, "ECE2101", "F02")["id"], "author_user_id": UF["F10"]["id"],
     "kind": "comment", "body": "If Dr. Whyte cannot take this, Ms. Powell has taught it before.", "at": "2026-12-12T09:00:00", "status": None},
    {"id": uid("cm:2"), "section_id": sec_of(T, "ECE2101", "F02")["id"], "author_user_id": U_UGS["id"],
     "kind": "comment", "body": "Thanks. Waiting for the Director's decision on the override.", "at": "2026-12-12T11:15:00", "status": None},
    {"id": uid("cm:3"), "section_id": sec_of(T, "PRI1101", "F08")["id"], "author_user_id": UF["F08"]["id"],
     "kind": "change_request", "body": "Please move Section A to a larger room: we expect about 58 students.",
     "at": "2026-12-14T10:30:00", "status": "open"},
]
# Coordination notes: UG and PG coordinators talking about a lecturer they share.
coordination_notes = [
    {"id": uid("cn:1"), "faculty_id": FAC["F01"]["id"], "term_id": T, "author_user_id": UF["F09"]["id"],
     "body": "Dr. Campbell is on 4 courses this semester across SEC, LEAD and RES. Could one of the PG sections go to Dr. Patterson so we stay within the limit?",
     "at": "2026-12-11T14:20:00"},
    {"id": uid("cn:2"), "faculty_id": FAC["F01"]["id"], "term_id": T, "author_user_id": UF["F11"]["id"],
     "body": "LEAD needs him for the leadership seminar. The PG Scheduler has asked the Director for an override; I will confirm once decided.",
     "at": "2026-12-12T09:05:00"},
]
# Direct messages between coordinators (UG <-> PG)
direct_messages = [
    {"id": uid("dm:1"), "from_user_id": UF["F12"]["id"], "to_user_id": UF["F08"]["id"],
     "body": "Hi Paulette, Dr. Whyte is on four courses this semester, two of them yours. Could PRI2102 go to Mrs. Barrett so LIT keeps her for the seminar?",
     "faculty_id": FAC["F02"]["id"], "term_id": T, "at": "2026-12-13T10:10:00", "read_at": "2026-12-13T12:00:00"},
    {"id": uid("dm:2"), "from_user_id": UF["F08"]["id"], "to_user_id": UF["F12"]["id"],
     "body": "Makes sense. I'll ask the UG Scheduler today and let you know.",
     "faculty_id": FAC["F02"]["id"], "term_id": T, "at": "2026-12-13T12:05:00", "read_at": None},
    {"id": uid("dm:3"), "from_user_id": U_DIR["id"], "to_user_id": UF["F08"]["id"],
     "body": "Paulette, before I decide on Dr. Francis for PRI2103: his partial release brings his limit to 2. Is there anyone else who could cover science methods?",
     "faculty_id": FAC["F07"]["id"], "term_id": T, "at": "2026-12-15T15:30:00", "read_at": None},
    {"id": uid("dm:4"), "from_user_id": U_UGS["id"], "to_user_id": UF["F09"]["id"],
     "body": "Winston, SEC3103 still has Dr. Campbell over the limit. If the override is declined, would Mr. Ferguson be acceptable for that section?",
     "faculty_id": FAC["F01"]["id"], "term_id": T, "at": "2026-12-16T08:40:00", "read_at": None},
]
queries = [
    {"id": uid("q:1"), "faculty_id": FAC["F15"]["id"], "target_table": "sections",
     "target_id": sec_of(T, "LIT6006", "F15")["id"], "body": "I was told this would be online, not blended. Can you confirm?",
     "status": "open", "at": "2026-12-13T08:45:00", "response": None},
]
notifications = []


def notify(key, user, ntype, msg, table, rid, at, read=False):
    notifications.append({"id": uid("n:" + key), "recipient_user_id": user["id"], "type": ntype, "message": msg,
                          "related_table": table, "related_id": rid, "created_at": at, "read": read})


notify("1", U_DIR, "override_request", "New override request: Dr. Andre Campbell, SEC3103 (4 courses).", "overrides",
       uid("ovr:O1"), "2026-12-09T11:20:00")
notify("2", U_DIR, "override_request", "New override request: Dr. Kevin Francis, PRI2103 (over reduced limit 2).",
       "overrides", uid("ovr:O4"), "2026-12-15T13:40:00")
notify("3", U_UGS, "override_decision", "Director asked for more information on Dr. Simone Whyte, ECE2101.",
       "overrides", uid("ovr:O2"), "2026-12-11T14:00:00")
notify("4", U_PGS, "override_decision", "Director approved the override for Dr. Garfield Brown, RES6002.", "overrides",
       uid("ovr:O3"), "2026-12-05T16:30:00", True)
notify("5", U_PGS, "needs_reassignment", "LIT6002 Section A needs reassignment: lecturer unavailable (leave).",
       "sections", sec_of(T, "LIT6002", "F06")["id"], "2026-12-10T15:00:00")
notify("6", UF["F12"], "needs_reassignment", "LIT6002 Section A needs a new lecturer.", "sections",
       sec_of(T, "LIT6002", "F06")["id"], "2026-12-10T15:00:00")
notify("7", UF["F06"], "leave_added", "An approved leave record was added to your profile.", "leave", uid("leave:L1"),
       "2026-12-10T15:00:00")
notify("8", UF["F01"], "assigned", "You have been assigned SEC3103 Section A (Semester 2), pending Director approval.",
       "sections", sec_of(T, "SEC3103", "F01")["id"], "2026-12-09T11:20:00")
notify("9", UF["F15"], "assigned", "You have been assigned LIT6006 Section A (Semester 2).", "sections",
       sec_of(T, "LIT6006", "F15")["id"], "2026-12-01T10:00:00", True)
notify("10", U_UGS, "query", "Dr. Omar Clarke queried LIT6006 Section A.", "queries", uid("q:1"), "2026-12-13T08:45:00")
notify("11", UF["F09"], "status_change", "SEC2101 Section A moved to Acknowledged by Faculty.", "sections",
       sec_of(T, "SEC2101", "F09")["id"], "2026-12-08T10:00:00")
notify("12", U_CON, "contract_overdue", "Contract for Ms. Tamara Facey (ECE2102) is overdue: still Drafted.",
       "contracts", uid("ctr:C3"), "2026-12-13T07:00:00")
for f in faculty:
    if f["key"] in ("F01", "F03", "F07", "F08", "F09", "F10", "F11", "F12", "F13", "F04", "F02"):
        notify("ny-" + f["key"], UF[f["key"]], "next_year", "Provisional assignments for 2027/28 are now available.",
               "academic_years", None, "2026-12-10T10:00:00")

audit = [
    {"id": uid("a:1"), "at": "2026-12-10T15:00:00", "user_id": U_CON["id"], "action": "insert", "table_name": "leave",
     "record_id": uid("leave:L1"), "old_value": None, "new_value": {"faculty": "Dr. Natalie Edwards", "is_full": True}},
    {"id": uid("a:2"), "at": "2026-12-05T16:30:00", "user_id": U_DIR["id"], "action": "override_decision",
     "table_name": "overrides", "record_id": uid("ovr:O3"), "old_value": {"status": "pending"}, "new_value": {"status": "approved"}},
]

settings = {"id": 1, "course_limit": 3, "workload_threshold": None, "unstaffed_warning_days": 42,
            "override_reminder_working_days": 3, "low_enrolment_ratio": 0.4, "updated_by": None, "updated_at": None}

seed = {
    "_note": "FICTIONAL demo data. No real staff, students or courses.",
    "generated": dt.date.today().isoformat(),
    "settings": settings, "academic_years": academic_years, "terms": terms, "programmes": programmes,
    "faculty": faculty, "users": users, "user_roles": user_roles, "programme_coordinators": coord_links,
    "rooms": rooms, "courses": courses, "sections": sections, "leave": leave, "leave_private": leave_private,
    "duty_types": duty_types, "duty_weightings": duty_weightings, "duties": duties, "supervision": supervision,
    "contracts": contracts, "overrides": overrides, "comments": comments, "coordination_notes": coordination_notes, "direct_messages": direct_messages, "queries": queries,
    "notifications": notifications, "audit": audit,
}
with open(os.path.join(ROOT, "data", "seed.json"), "w") as fh:
    json.dump(seed, fh, indent=1)

# ---------------------------------------------------------------- SQL


def lit(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, dict):
        return "'" + json.dumps(v).replace("'", "''") + "'::jsonb"
    if isinstance(v, list):
        return "'{" + ",".join('"' + str(x).replace('"', '\\"').replace("'", "''") + '"' for x in v) + "}'"
    return "'" + str(v).replace("'", "''") + "'"


SKIP = {"key"}
ORDER = ["academic_years", "terms", "programmes", "faculty", "users", "user_roles", "programme_coordinators", "rooms",
         "courses", "overrides", "sections", "leave", "leave_private", "duty_types", "duty_weightings", "duties",
         "supervision", "contracts", "comments", "coordination_notes", "direct_messages", "queries", "notifications"]
TABLE = {"users": "app_users"}
out = ["-- Demo seed for SoE Teaching Assignment Hub. FICTIONAL data. Generated by tools/make_seed.py",
       "-- Run after the migrations, as the postgres role (e.g. supabase db reset, or paste into the SQL editor).",
       "begin;", "set local session_replication_role = replica; -- skip triggers/FKs order while seeding", ""]
out.append("update public.settings set course_limit = %d, workload_threshold = null, unstaffed_warning_days = %d, "
           "override_reminder_working_days = %d, low_enrolment_ratio = %s where id = 1;" % (
               settings["course_limit"], settings["unstaffed_warning_days"], settings["override_reminder_working_days"],
               settings["low_enrolment_ratio"]))
for t in ORDER:
    rows = seed[t]
    if not rows:
        continue
    cols = [c for c in rows[0].keys() if c not in SKIP]
    out.append("-- %s (%d)" % (t, len(rows)))
    for r in rows:
        out.append("insert into public.%s (%s) values (%s);" % (
            TABLE.get(t, t), ", ".join(cols), ", ".join(lit(r.get(c)) for c in cols)))
    out.append("")
out.append("commit;")
with open(os.path.join(ROOT, "supabase", "seed.sql"), "w") as fh:
    fh.write("\n".join(out) + "\n")

print("faculty", len(faculty), "courses", len(courses), "programmes", len(programmes), "sections", len(sections),
      "S2 sections", sum(1 for s in sections if s["term_id"] == T))
