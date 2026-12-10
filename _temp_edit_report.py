from docx import Document
from docx.shared import Inches, Pt
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.text.paragraph import Paragraph
from PIL import Image
import os, tempfile

SRC = r"C:\Users\abdul\Downloads\AU_Path_Pilot_Final_Report.docx"
OUT = r"D:\au-path-pilot\AU_Path_Pilot_Final_Report_Updated.docx"
DIAG = r"D:\DIAGRAMS"
if os.path.exists(OUT):
    raise FileExistsError(OUT)
doc = Document(SRC)

def table(marker):
    key = marker[marker.lower().find("figure"):] if "figure" in marker.lower() else marker
    for t in doc.tables:
        if key.lower() in t.cell(0, 0).text.lower():
            return t
    raise KeyError(marker)

def para(value):
    for p in doc.paragraphs:
        if p.text.strip() == value:
            return p
    raise KeyError(value)

def remove_para(value):
    for p in list(doc.paragraphs):
        if p.text.strip() == value:
            p._element.getparent().remove(p._element)

def remove_table(marker):
    t = table(marker)
    t._tbl.getparent().remove(t._tbl)

def move_pair(t, p, anchor):
    anchor.addnext(t._tbl)
    t._tbl.addnext(p._p)
    return p._p

def add_pic(t, path, max_w=5.95, max_h=6.35):
    im = Image.open(path)
    ratio = im.width / im.height
    w = min(max_w, max_h * ratio)
    h = w / ratio
    cell = t.cell(0, 0)
    ps = list(cell.paragraphs)
    p = ps[0]
    for pp in ps:
        for r in list(pp.runs):
            pp._p.remove(r._r)
    for pp in ps[1:]:
        pp._element.getparent().remove(pp._element)
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(0)
    p.add_run().add_picture(path, width=Inches(w), height=Inches(h))
    for row in t.rows:
        trpr = row._tr.get_or_add_trPr()
        if trpr.find(qn("w:cantSplit")) is None:
            trpr.append(OxmlElement("w:cantSplit"))

figs = [
    ("[INSERT SCREENSHOT - FIGURE 2.1: SYSTEM ARCHITECTURE DIAGRAM]", "System_Architecture.png", "Figure 2.1: System Architecture Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.4: USE CASE DIAGRAM]", "Use_Case.drawio (2).png", "Figure 2.2: Use Case Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.5: ACTIVITY DIAGRAM]", "Student_Activity_Diagram.png", "Figure 2.3: Student Activity Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.6: STUDENT SEQUENCE DIAGRAM]", "Student_Sequence_Diagram.png", "Figure 2.4: Student Course Enrollment Sequence Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.7: CONTROLLERS LAYER CLASS DIAGRAM]", "Class_Diagram.drawio.png", "Figure 2.5: System Class Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.8: MODELS, LOGIC AND DATABASE LAYER CLASS DIAGRAM]", "Admin_Activity_Diagram.png", "Figure 2.6: Admin Activity Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.9: STUDENT AND ADMIN LOGIN PAGE]", "Login_Sequence diagram.png", "Figure 2.7: Login Sequence Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.10: STUDENT DASHBOARD]", "Admin_Sequence_Diagram.png", "Figure 2.8: Admin Timetable Management Sequence Diagram"),
    ("[INSERT SCREENSHOT - FIGURE 2.11: SUBJECT AND SECTION SELECTION]", "Clash_Detection_State_Diagram.png", "Figure 2.9: Clash Detection State Diagram"),
]
used = []
for marker, file, new_cap in figs:
    t = table(marker)
    old_no = marker.split("FIGURE ")[1].split(":")[0]
    cap = next(p for p in doc.paragraphs if p.text.strip().startswith("Figure 2.") and p.text.split(":")[0].split()[-1] == old_no)
    cap.text = new_cap
    add_pic(t, os.path.join(DIAG, file))
    used.append((t, cap))

# Move login, admin sequence and clash-state illustrations out of the application-screen section.
anchor = para("Figure 2.6: Admin Activity Diagram")._p
for t, p in used[6:]:
    anchor = move_pair(t, p, anchor)

# Database diagrams were not supplied.
remove_table("[INSERT SCREENSHOT - FIGURE 2.2: DATABASE ER DIAGRAM]")
remove_table("[INSERT SCREENSHOT - FIGURE 2.3: DATABASE TABLES OR DATABASE STRUCTURE]")
remove_para("Figure 2.2: Database ER Diagram")
remove_para("Figure 2.3: Database Tables or Database Structure")
dbp = para("The database helps maintain organized records and supports timetable operations.")
el = OxmlElement("w:p")
dbp._p.addnext(el)
np = Paragraph(el, dbp._parent)
np.style = dbp.style
np.add_run("A database ER diagram and database table screenshot were not included in the supplied files.")

updates = {
    "Use Case Diagram": "Use Case Diagram",
    "Activity Diagram": "Student and Admin Activity Diagrams",
    "Student Sequence Diagram": "Login, Student, and Admin Sequence Diagrams",
    "Controllers Layer Class Diagram": "Clash Detection State Diagram",
    "Models, Logic and Database Layer Class Diagram": "System Class Diagram",
}
for p in doc.paragraphs:
    if p.text.strip() in updates:
        p.text = updates[p.text.strip()]

para("The following screenshots demonstrate the main application interfaces.").text = (
    "Application interface screenshots were not included in the supplied files. "
    "The diagrams above document system design and are not screenshots of the running application."
)
for marker, cap in [
    ("[INSERT SCREENSHOT - FIGURE 2.12: STUDENT TIMETABLE AND CLASH DETECTION]", "Figure 2.12: Student Timetable and Clash Detection"),
    ("[INSERT SCREENSHOT - FIGURE 2.13: ALTERNATIVE SECTION SUGGESTIONS]", "Figure 2.13: Alternative Section Suggestions"),
    ("[INSERT SCREENSHOT - FIGURE 2.14: PATHWISE AI ASSISTANT]", "Figure 2.14: Pathwise AI Assistant"),
    ("[INSERT SCREENSHOT - FIGURE 2.15: ADMIN DASHBOARD]", "Figure 2.15: Admin Dashboard"),
    ("[INSERT SCREENSHOT - FIGURE 2.16: ADMIN ACADEMIC INFORMATION MANAGEMENT]", "Figure 2.16: Admin Academic Information Management"),
]:
    remove_table(marker)
    remove_para(cap)

# AI controller screenshot and the repository screenshot (split to keep code readable).
tmp = tempfile.mkdtemp(prefix="au_path_pilot_figures_")
repo = Image.open(os.path.join(DIAG, "REPOSITORY JS.png")).convert("RGB")
mid = repo.height // 2
top = os.path.join(tmp, "repository_part1.png")
bottom = os.path.join(tmp, "repository_part2.png")
repo.crop((0, 0, repo.width, mid)).save(top)
repo.crop((0, mid, repo.width, repo.height)).save(bottom)

ai = table("[INSERT SCREENSHOT - FIGURE 3.2: AICONTROLLER.JS SHOWING MULTIPLE METHODS]")
para("Figure 3.2: AiController.js Showing Multiple Methods").text = "Figure 3.1: AI Controller Clash Analysis and Suggestion Logic"
add_pic(ai, os.path.join(DIAG, "AI CONTROLLER.png"))

r1 = table("[INSERT SCREENSHOT - FIGURE 3.5: REPOSITORY PATTERN IN REPOSITORY.JS]")
r1cap = para("Figure 3.5: Repository Pattern in repository.js")
r1cap.text = "Figure 3.2: Repository Section-Loading Code (Part 1)"
add_pic(r1, top)
r2 = table("[INSERT SCREENSHOT - FIGURE 3.3: SESSION CONFIGURATION IN SERVER.JS]")
r2cap = para("Figure 3.3: Session Configuration in server.js")
r2cap.text = "Figure 3.3: Repository Section-Loading Code (Part 2)"
add_pic(r2, bottom)
move_pair(r2, r2cap, r1cap._p)

for marker, cap in [
    ("[INSERT SCREENSHOT - FIGURE 3.1: PROJECT FOLDER STRUCTURE IN VS CODE]", "Figure 3.1: Project Folder Structure in VS Code"),
    ("[INSERT SCREENSHOT - FIGURE 3.4: DATABASE ACCESS IN A CONTROLLER]", "Figure 3.4: Database Access in a Controller"),
    ("[INSERT SCREENSHOT - FIGURE 3.6: AUTHENTICATION MIDDLEWARE]", "Figure 3.6: Authentication Middleware"),
    ("[INSERT SCREENSHOT - FIGURE 3.7: DATABASE TRANSACTION IN TIMETABLECONTROLLER.JS]", "Figure 3.7: Database Transaction in TimetableController.js"),
]:
    remove_table(marker)
    remove_para(cap)

# No running-application or terminal images were supplied for Chapter 4.
for marker, cap in [
    ("[INSERT SCREENSHOT - FIGURE 4.1: STUDENT LOGIN TESTING]", "Figure 4.1: Student Login Testing"),
    ("[INSERT SCREENSHOT - FIGURE 4.2: TIMETABLE CLASH DETECTION TESTING]", "Figure 4.2: Timetable Clash Detection Testing"),
    ("[INSERT SCREENSHOT - FIGURE 4.3: ALTERNATIVE SECTION TESTING]", "Figure 4.3: Alternative Section Testing"),
    ("[INSERT SCREENSHOT - FIGURE 4.4: ADMIN FUNCTIONALITY TESTING]", "Figure 4.4: Admin Functionality Testing"),
    ("[INSERT SCREENSHOT - FIGURE 4.5: AUTOMATED TEST EXECUTION IN TERMINAL]", "Figure 4.5: Automated Test Execution in Terminal"),
    ("[INSERT SCREENSHOT - FIGURE 4.6: AUTOMATED TESTING SUMMARY SHOWING 46 PASSED AND 0 FAILED]", "Figure 4.6: Automated Testing Summary Showing 46 Passed and 0 Failed"),
]:
    remove_table(marker)
    remove_para(cap)
para("The complete automated test output was saved as a text file.").text = (
    "No application or terminal screenshots were included in the supplied files. "
    "The testing outcomes are summarized in this chapter; visual test evidence should be added if available."
)
remove_para("The report includes two terminal screenshots showing the test execution and final results. The manual testing section also documents the test cases performed by the development team.")
remove_para("Supporting Evidence File: chapter-4-test-output.txt")

remove_table("[OFFICIAL AIR UNIVERSITY LOGO PLACEHOLDER]")
doc.save(OUT)
print("saved", OUT)
print("embedded_images", len(doc.inline_shapes))
print("remaining_screenshot_placeholders", sum("INSERT SCREENSHOT" in t.cell(0, 0).text for t in doc.tables))
