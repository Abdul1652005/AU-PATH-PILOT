[![AU Path Pilot CI](https://github.com/Abdul1652005/AU-PATH-PILOT/actions/workflows/build.yml/badge.svg)](https://github.com/Abdul1652005/AU-PATH-PILOT/actions/workflows/build.yml)
# AU Path Pilot

Web-based student timetable management and clash detection (SCD Assignment 02, Air University Islamabad).

See [PROJECT_GUIDE.md](PROJECT_GUIDE.md) for the architecture, workflows, API routes, database model, configuration, and project file map.

## Run
    npm install
    npm start          # http://localhost:3000
    npm run reset      # wipe and re-seed the database

Sample accounts: student@au.edu.pk / student123, admin@au.edu.pk / admin123

## AI clash fixing
Copy `.env.example` to `.env` in the same directory as `server.js`, set `GEMINI_API_KEY`, then restart the Node server. Assistant requests use Gemini (`gemini-3.5-flash-lite`) only. Keep `.env` private and never put the API key in `public/` or client-side configuration. Timetable clash detection and schedule optimization use the backend database and solver, not generated schedules.
Gemini's answer is always re-checked by our own ClashDetector. Without a key, a built-in solver is used.
Clash repair keeps all core-subject sections fixed and searches only conflicting additional courses. It checks every available additional-course section against the complete selected schedule, explores combinations, minimizes section changes, and prefers valid alternatives in the student's registered section. When no combination is valid, Pathwise AI identifies the selected classes and times blocking alternatives and recommends confirming authorized options with the department or instructor; it never recommends dropping a course or saves changes before student approval. The dashboard's single timetable is loaded from saved database assignments, and accepting an AI proposal refreshes it from the database. Ask AI keeps a local conversation history per student account.

## Student and admin UI
- Additional CT courses are collapsed by default and can be filtered by degree, semester, and search. Adding a course enforces the 3-credit extra allowance, the 22-credit total, and the student's shift.
- The dashboard displays one saved timetable. Proposed section changes are shown temporarily for approval and are revalidated before only affected section assignments are saved.
- The light/dark theme toggle is shared across screens and remembers the selection in browser storage.
- Import previews report duplicate time slots and room/teacher overlaps. Importing asks for confirmation before updating schedules or replacing a course path.

## Tests
    npm test

## Screens (public/)
| Screen | File | Who |
|---|---|---|
| Startup splash and login | index.html | everyone |
| Student dashboard | dashboard.html | student |
| Teachers and rooms | teachers.html | student |
| Course path | course-path.html | student |
| Academic info | academic.html | student |
| Admin dashboard | admin.html | admin |
| Data import | import.html | admin |

## Structure (matches the UML)
- Boundary: public/ (pages and js)
- Control: controllers/ (AuthController, TimetableController, ClashDetector, SectionSuggester, InfoController, AdminController, ImportController, AiController)
- Entity: models/entities.js and the SQLite tables in db/database.js

