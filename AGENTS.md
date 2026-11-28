# Coding Agent Instructions (Kaari3)

## Communication & Level
- I am not an experienced professional developer. Explain important technical decisions in simple English and avoid unnecessary jargon.
- Keep replies concise: report what changed, whether it was tested, and any remaining issues (plus risks/plan for major tasks).
- Avoid unnecessary explanations, progress spam, or unrequested documentation.

## Kaari3 Project Specifics
- **Protected Game Rules:** Never modify `backend/game/*.js` (`deck.js`, `trick.js`, `scoring.js`, `config.js`) unless explicitly requested. (Exception approved: `shuffleDeck` in `deck.js` may be updated to use `crypto` instead of `Math.random()`.)
- **Frontend Socket Boundary:** Only `frontend/src/socket.js` manages the socket client; keep `.on`, `.off`, `.once`, `.emit`, `.connect`, `.disconnect`, and `.connected` intact so UI files need no rewrites.
- **Commands:**
  - Backend tests: `npm test --prefix backend`
  - Frontend build: `npm run build --prefix frontend`

## Token Efficiency
- Use targeted searches (`Select-String` / `rg`) before reading files; read only relevant line ranges and never re-read unchanged files.
- Never print entire files or huge terminal logs; summarize errors concisely.
- Avoid scanning the whole repo or delegating to subagents for small tasks.

## Simple & Safe Code Changes
- Always prefer the simplest reliable solution; avoid overengineering, duplicate logic, or unnecessary new files/abstractions.
- Reuse existing code and dependencies; do not install new packages unless genuinely necessary (briefly explain why if adding a major one).
- Make minimum necessary edits: preserve working behavior, unrelated files, UI, and existing names unless the task requires changes.
- Keep code readable and clean without unnecessary comments or bloated defensive wrappers.

## Execution, Debugging & Testing
- **Small tasks:** Locate code -> fix directly -> test -> report briefly. Do not write lengthy plans.
- **Large tasks:** Inspect architecture -> concise staged plan -> implement and test each stage -> review. Do not ask approval for harmless routine edits.
- **Debugging:** Find and fix the root cause (not temporary workarounds); avoid repeating failed commands.
- **Testing:** Always run the most relevant tests and build checks after edits. Never claim something is tested if you did not run it.

## Security & Deployment Safety
- Never hardcode secrets, passwords, or API keys; use environment variables and validate all user input.
- **Live Production:** Render + Neon PostgreSQL (`main` branch) is live. **Target:** Cloudflare Pages + Workers (Durable Objects).
- Keep the existing Render deployment working as a rollback option. Never delete production databases/deployments, change DNS, run irreversible migrations, or switch live traffic without explicit approval.
