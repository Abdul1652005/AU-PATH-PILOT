# AU Path Pilot - Project Guide

This guide describes the current implementation of AU Path Pilot, a student timetable planner and academic information application for Air University Islamabad's Creative Technologies programs.

## Contents

- [Project overview](#project-overview)
- [Technology and startup](#technology-and-startup)
- [Configuration](#configuration)
- [Accounts and roles](#accounts-and-roles)
- [Application architecture](#application-architecture)
- [Student workflows](#student-workflows)
- [Administrator workflows](#administrator-workflows)
- [API reference](#api-reference)
- [Database model](#database-model)
- [AI behavior](#ai-behavior)
- [Tests](#tests)
- [Project file map](#project-file-map)
- [Operational notes](#operational-notes)

## Project overview

AU Path Pilot includes:

- Student registration and sign-in using an email address or student ID.
- A course planner for the student's degree program, semester, section, and shift.
- One saved Student Dashboard timetable, built from database assignments.
- Timetable clash detection, alternative-section search, and an approval flow for proposed changes.
- Pathwise AI for timetable questions and general academic/technical help.
- Teacher, classroom, academic information, and course-path views.
- Administration pages for academic data, sections, and timetable imports.
- A shared light/dark theme preference.

The supported student programs are BS Software Engineering, BS Data Science, and BS Artificial Intelligence. Student sections are A, B, or C; shifts are I (morning) or II (evening).

## Technology and startup

The project is a Node.js application with:

- Express 5 for HTTP routes and static files.
- `express-session` for session-based authentication.
- SQLite through `better-sqlite3`.
- `bcryptjs` for password hashing.
- Plain HTML, CSS, and browser JavaScript in `public/`.
- Node's built-in test runner.

### Local setup

From the project directory:

```text
npm install
npm start
```

By default, the server listens on `http://localhost:3000`. Set `PORT` to use another port.

The first database initialization creates `data.sqlite`, applies schema upgrades, seeds sample content if appropriate, and loads the official schedule data in `db/timetable-data.js`.

### Sample accounts

The seed accounts documented in `README.md` are for local/demo use only:

- Student: `student@au.edu.pk` or student ID `242233`
- Admin: `admin@au.edu.pk`

The seeded passwords are `student123` and `admin123`, respectively. Seed accounts are only created when the users table is empty. Do not use these credentials in a public deployment.

## Configuration

Copy `.env.example` to `.env` beside `server.js` and set the Gemini API key. The key is required for AI assistant requests, but not for database-backed timetable checks and fixes.

| Variable | Purpose |
|---|---|
| `PORT` | HTTP port; defaults to `3000`. |
| `GEMINI_ENABLED` | Enables/disables Gemini; defaults to enabled when unset. |
| `GEMINI_API_KEY` | Gemini API key. |
| `GEMINI_MODEL` | Gemini model; defaults to `gemini-3.5-flash-lite`. |

Gemini is the only AI provider. Temporary Gemini failures may be retried. Keep `.env` private; the API key belongs only on the backend.

## Accounts and roles

Authentication is session-based. The browser receives the session cookie after a successful login; the cookie is HTTP-only and uses `SameSite=Lax`.

- **Student**: timetable, course selection, teacher/classroom information, course path, academic information, and Pathwise AI.
- **Admin**: information resources and management of subjects, teachers, classrooms, academic information, sections, and imports.

Registration validates the student's email, password length, student ID, degree, semester, section, shift, institution, and department. It also checks that a timetable exists for the selected profile.

Login attempts are limited per session; repeated failures temporarily lock sign-in attempts for 30 seconds.

## Application architecture

The application follows a small MVC-style structure:

1. `server.js` loads environment configuration, initializes SQLite, configures Express and sessions, mounts `/api`, and serves `public/`.
2. `routes/api.js` validates access through `AuthController` and dispatches to controllers.
3. Controllers implement authentication, timetable rules, AI orchestration, information views, administration, and imports.
4. `db/repository.js` reads database rows and builds `CourseSection`, `Timetable`, and related model objects.
5. Browser scripts render pages and call the JSON API.

### Main controllers and services

| Module | Responsibility |
|---|---|
| `AuthController.js` | Registration, authentication, sessions, and role/resource access checks. |
| `TimetableController.js` | Course catalogs, additional courses, clash previews, timetable retrieval, and approved saves. |
| `ClashDetector.js` | Detects overlapping time slots between selected course sections. |
| `SectionSuggester.js` | Searches section combinations, minimizes section changes, and explains blocked alternatives. |
| `AiController.js` | Routes timetable questions to database-backed logic and other assistant requests to an AI provider. |
| `InfoController.js` | Teacher, classroom, academic information, and course-path data. |
| `AdminController.js` | Admin CRUD operations and schedule validation. |
| `ImportController.js` | Validates and transactionally imports timetable rows and course paths. |
| `AIProviderManager.js` | Gemini configuration, request retries, and normalized errors. |

## Student workflows

### Course selection and saved timetable

The dashboard loads the student's saved assignments and displays a single timetable. The planner contains degree courses and optional additional Creative Technologies courses.

Selection limits enforced by the backend include:

- Additional courses may add no more than 3 credit hours.
- The total selected load may not exceed 22 credit hours.
- Selected sections must match the student's shift.
- Every proposed schedule is checked for time overlaps.

An unapproved preview does not update `student_subjects`.

### Clash detection and repair

1. The backend loads eligible sections and actual timetable slots from SQLite.
2. The clash detector reports overlapping subject sections and their times.
3. Repair search keeps core subject assignments fixed and considers conflicting additional-course sections.
4. Each candidate combination is checked against the complete selected schedule.
5. A valid proposal is shown as a temporary preview; no records are saved yet.
6. On acceptance, the backend revalidates the full proposal, writes only affected assignment rows in a transaction, reloads the schedule, and verifies the stored result.
7. Rejection leaves the saved schedule unchanged.

When no valid alternative exists, Pathwise AI reports the conflicting subjects and times, identifies database alternatives blocked by other selected classes, says no timetable changes were made, and recommends checking authorized options with the department or instructor. It does not recommend dropping a course.

### Pathwise AI

Pathwise AI supports timetable questions, course/teacher/classroom questions, and general technical study help. Timetable assignments are selected by backend logic, not invented by a language model. AI responses cannot save timetable changes.

Conversation history is stored in browser local storage per signed-in student. Pending timetable previews are transient and are not restored as actionable proposals after a page reload.

### Other student pages

- **Teachers**: lists teachers and indicates whether they teach the signed-in student's sections; teacher detail includes scheduled sections and subjects.
- **Rooms**: lists classrooms and their schedules.
- **Course path**: displays the student's program curriculum by semester, prerequisites, and whether subjects are currently offered.
- **Academic info**: displays sourced policy entries grouped by category, including applicability, official source links, and last-verified dates.

## Administrator workflows

The admin dashboard supports create, read, update, and delete operations for:

- Subjects
- Teachers
- Classrooms
- Academic information

Sections and section schedules have dedicated operations. Schedule validation checks day/time formatting, section-slot overlaps, room bookings, and teacher overlaps.

Academic information entries retain complete policy text, applicability, an official Air University source title/URL, and a last-verified date. The admin editor expands long text areas, the table wraps full content, and pagination controls stay below the list. The one-time database migration removes only placeholder policy rows and seeds the verified Islamabad undergraduate information; the migration category remains available for future sourced entries.

The import screen supports:

- **Rooms timetable rows**: room, day, start, end, subject code, section; shift/program/semester and teacher-related fields may also be supplied.
- **Teachers timetable rows**: teacher, day, start, end, subject code, section; room and related metadata may also be supplied.
- **Course path rows**: semester, code, name, and credit hours; prerequisite and program are optional.

Imports are previewed before commit. Validation reports row-specific issues such as missing columns, invalid times, duplicate slots, room conflicts, teacher conflicts, and section conflicts. Commit validates again and applies changes within a database transaction.

## API reference

All routes below are mounted under `/api`. Routes marked **Student** require timetable access; **Info** routes require information access; **Admin** routes require management access.

### Authentication and account

| Method | Route | Access | Description |
|---|---|---|---|
| `POST` | `/login` | Public | Authenticates a student or admin and starts a session. |
| `POST` | `/register` | Public | Registers a student. |
| `POST` | `/logout` | Session | Destroys the current session. |
| `GET` | `/me` | Session | Returns the signed-in user or `401`. |

### Student timetable and courses

| Method | Route | Access | Description |
|---|---|---|---|
| `GET` | `/timetable-sections` | Public | Gets section labels for a valid program, semester, and shift query. |
| `GET` | `/subjects` | Student | Lists courses and sections for the student's profile. |
| `GET` | `/additional-courses` | Student | Lists eligible additional courses. |
| `GET` | `/selection` | Student | Reads saved subject-to-section assignments. |
| `GET` | `/my-timetable` | Student | Reads the latest saved timetable. |
| `POST` | `/preview-clashes` | Student | Evaluates a proposed selection without saving it. |
| `POST` | `/check-clashes` | Student | Validates and saves a selection through the approval/save path. |
| `POST` | `/accept-timetable-suggestion` | Student | Revalidates and saves approved timetable assignments. |
| `GET` | `/course-path` | Student | Reads the curriculum for the signed-in user's program. |

### Academic information

| Method | Route | Access | Description |
|---|---|---|---|
| `GET` | `/teachers` | Info | Lists teachers and student-specific teaching matches. |
| `GET` | `/teachers/:id` | Info | Reads a teacher and their scheduled sections. |
| `GET` | `/classrooms` | Info | Lists classrooms. |
| `GET` | `/classrooms/:id` | Info | Reads a classroom and its timetable. |
| `GET` | `/academic-info` | Info | Reads academic information, optionally filtered by category. |

### AI

| Method | Route | Access | Description |
|---|---|---|---|
| `POST` | `/ai-chat` | Student | Returns a Pathwise AI response as JSON. |
| `POST` | `/ai-chat/stream` | Student | Streams response events using Server-Sent Events. |
| `POST` | `/ai-fix` | Student | Checks timetable clashes and returns a database-verified proposal or explanation. |

### Administration

| Method | Route | Access | Description |
|---|---|---|---|
| `GET` | `/admin/sections` | Admin | Lists sections with schedule data. |
| `POST` | `/admin/sections` | Admin | Creates a section and its timetable slots. |
| `PUT` | `/admin/sections/:id` | Admin | Updates a section and its timetable slots. |
| `DELETE` | `/admin/sections/:id` | Admin | Deletes a section. |
| `POST` | `/admin/import/:type/preview` | Admin | Validates import rows without committing them. |
| `POST` | `/admin/import/:type/commit` | Admin | Validates and commits import rows. |
| `GET` | `/admin/:entity` | Admin | Lists a supported admin entity. |
| `POST` | `/admin/:entity` | Admin | Creates a supported admin entity. |
| `PUT` | `/admin/:entity/:id` | Admin | Updates a supported admin entity. |
| `DELETE` | `/admin/:entity/:id` | Admin | Deletes a supported admin entity. |

Generic admin entities are `subjects`, `teachers`, `classrooms`, and `academic-info`.

## Database model

The SQLite database is `data.sqlite` in the project root. `db/database.js` defines schema creation, compatibility migrations, and seed data. `db/repository.js` converts database records into model objects.

| Table | Contents |
|---|---|
| `users` | Student/admin accounts, password hashes, role, and student profile. |
| `teachers` | Teacher names, departments, and email addresses. |
| `classrooms` | Room identifiers and departments. |
| `subjects` | Subject code, name, credit hours, program, and semester. |
| `course_sections` | Subject section label, shift, and assigned teacher. |
| `timetable_slots` | Day, start/end times, classroom, and parent section. |
| `student_subjects` | Saved user-to-subject-to-section assignments. |
| `clash_reports` | Persisted report payloads after successful saves. |
| `course_path` | Curriculum entries and prerequisites by program/semester. |
| `academic_info` | Full academic/migration text, campus/program applicability, official source title/URL, last-verified date, and last-updated date. |
| `app_migrations` | Markers for one-time timetable and academic-information migrations. |

Relationships use foreign keys. Deleting a subject cascades to its sections and saved subject assignments; deleting a section cascades to its slots. Teacher and classroom references on slots/sections may be cleared when those records are deleted.

`CourseSection` and `Timetable` are defined in `models/entities.js`. Overlap checks compare slots on the same day using interval overlap; adjacent, non-overlapping endpoints do not count as a clash.

## Tests

Run all tests with:

```text
npm test
```

The test script runs Node's test runner serially to avoid concurrent access conflicts in the shared SQLite database.

Test files:

- `test/ai-provider-manager.test.js`: Gemini retries and error handling.
- `test/timetable-optimizer.test.js`: clash detection, minimum-change solving, core-section preservation, approval persistence, and AI responses.
- `test/ui-refinement.test.js`: built-in schedule preferences, no-drop guidance, registration, and import validation.

## Project file map

```text
server.js                    Express startup and middleware
routes/api.js                JSON API routes and access control
controllers/                 Authentication, timetable, AI, admin, imports, and info logic
models/entities.js           Timetable, CourseSection, and ClashReport models
db/database.js               SQLite schema, migrations, and seed data
db/repository.js             Database-to-model access
db/timetable-data.js         Schedule rows loaded by the database migration
services/AIProviderManager.js Gemini request, retry, and error handling
public/index.html            Sign-in and registration
public/dashboard.html        Student timetable and course planner
public/ask-ai.html           Pathwise AI interface
public/teachers.html         Teacher directory
public/rooms.html            Classroom schedules
public/course-path.html      Program curriculum
public/academic.html         Academic information
public/admin.html            Admin data management
public/import.html           Admin timetable/course-path imports
public/css/style.css         Shared and page-specific styling, including themes
public/js/common.js          Shared navigation, account, and theme behavior
public/js/dashboard.js       Dashboard data loading and timetable workflows
public/js/ask-ai.js          Chat UI, local history, and proposal handling
public/js/admin.js           Admin CRUD interface
public/js/import.js          Import preview and commit interface
public/js/teachers.js        Teacher directory/detail interface
public/js/rooms.js           Room directory/detail interface
public/js/course-path.js     Curriculum interface
public/js/theme-init.js      Early theme preference initialization
test/                        Automated tests
.env.example                 Backend AI provider configuration template
README.md                    Short setup and feature overview
```

## Operational notes

- `npm run reset` removes the local SQLite database before starting the server; it is destructive to local account and timetable changes.
- The schedule and curriculum seed data includes sample/demo content. Replace or verify it against official university records before relying on it operationally.
- The current server configuration is intended for local/demo use. Before production, configure a private session secret, a persistent session store, HTTPS-secure cookies, and production-grade deployment settings.
