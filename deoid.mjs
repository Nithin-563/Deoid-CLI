#!/usr/bin/env node
/**
 * Deoid CLI
 * ------------------------------------------------------------------
 * The Deoid coding agent in your terminal.
 *
 * It uses the same Deoid account, models, credits, agents, skills and
 * working style as the web workspace. Tools run on the local project
 * folder: read, write, edit, list, search, shell, fetch and subagents.
 *
 * The first run signs you in once. It shows a one-time code, opens
 * https://deoid.xyz/cli?code=... in your browser, and the browser
 * approves the terminal automatically. The token is saved in
 * ~/.deoid/config.json.
 */

import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import readline from 'node:readline';
import tty from 'node:tty';
import { spawn } from 'node:child_process';

const VERSION = '1.2.0';
const DEFAULT_BASE_URL = process.env.DEOID_BASE_URL || 'https://deoid.xyz';
const CONFIG_DIR = process.env.DEOID_HOME || path.join(os.homedir(), '.deoid');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const MAX_TOOL_OUTPUT = 24000;
const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code, text) => (useColor ? `\x1b[${code}m${text}\x1b[0m` : String(text));
const dim = (text) => paint('2', text);
const bold = (text) => paint('1', text);
const green = (text) => paint('32', text);
const red = (text) => paint('31', text);
const cyan = (text) => paint('36', text);

/* ── models: same live catalogue as the web workspace ─────────────────── */

let MODELS = [
  { id: 'deoid-v4.1-high', label: 'DeepSeek V4.1', badge: 'fast', blurb: 'The strongest model, for long, multi-file work.', credits: 3, contextLength: 1048576 },
  { id: 'deoid-v4.1-flash-low', label: 'DeepSeek V4.1 Flash', badge: 'slow', blurb: 'Fast model for everyday edits and questions.', credits: 2, contextLength: 1048576 },
  { id: 'deoid-glm-5.3-flash-slow', label: 'GLM 5.3 Flash', blurb: 'Careful reasoning at a slower pace. Good for tricky bugs.', credits: 2, contextLength: 204800 },
  { id: 'deoid-step-5-preview', label: 'Step 5 Preview', blurb: 'Preview model with strong tool use.', credits: 1, contextLength: 262144 },
  { id: 'deoid-nemotron-3.5-lightning', label: 'Nemotron 3.5 Lightning', blurb: 'Free model. Starts a session and uses no credits.', credits: 0, contextLength: 131072 },
];

const DEFAULT_MODEL = 'deoid-v4.1-high';
let ACCOUNT = { balance: null, dailyGrant: null, resetAt: null, sessions: [] };
/** Set while the TUI is open so async errors print in the panel, not crash the process. */
let tuiErrorSink = null;

function findModel(value) {
  const input = String(value || '').trim().toLowerCase();
  if (!input) return null;
  return MODELS.find((model) => model.id.toLowerCase() === input || model.label.toLowerCase() === input)
    || MODELS.find((model) => model.id.toLowerCase().includes(input) || model.label.toLowerCase().includes(input))
    || null;
}

/* ── skills: the same built-in platform skills as the web workspace ───── */

const SKILLS = [
  {
    "name": "project-planning",
    "description": "How to plan a change before writing code: read first, choose the smallest correct change, list verification steps.",
    "content": "# Project planning\n\nBefore writing any code:\n1. **Read the relevant files first.** Use read/glob/grep until you can name the file that will change and why. Never plan from the filename alone.\n2. **State the plan in 3-6 lines:** the files to create or change, the approach for each, the risks, and how you will verify.\n3. Choose the **smallest change that is correct**  -  prefer editing over adding, and adding over scaffolding.\n4. If the work has independent parts, delegate them as parallel subagent tasks (task tool) with self-contained briefs.\n5. Write the verification steps BEFORE implementing: what command, build or check proves this works?\n6. If requirements are ambiguous, pick the most reasonable interpretation, state it, and continue  -  do not stall.\n\nDeliver the plan to the user when it is non-trivial, then implement it."
  },
  {
    "name": "frontend-development",
    "description": "Conventions for building UI in Deoid projects: React + TypeScript, semantic markup, accessible controls, scoped styling.",
    "content": "# Frontend development\n\nDeoid projects are React + TypeScript by default and build in the browser with esbuild.\n\n- **Components**: one clear responsibility per component; props typed with an interface; no hidden global state. Derive state instead of duplicating it.\n- **Markup**: semantic elements first (button for actions, a for navigation, label tied to inputs). Every interactive element must be reachable by keyboard and have a visible focus style.\n- **Styling**: keep styles scoped to the component; use the project's existing convention (CSS files, CSS modules or the utility classes already present)  -  do not mix conventions in one project.\n- **Data**: fetch in effects or loaders with loading and error states rendered honestly; never render fake data as if it were real.\n- **Responsiveness**: build for the narrow layout first, then add breakpoints. Test the layout at ~390px and ~1440px mentally before claiming it works.\n- **Before reporting done**: the production build must pass (build_project) and the preview must render without console errors."
  },
  {
    "name": "backend-development",
    "description": "Designing server-side features: input validation, auth checks, error handling, and honest status codes.",
    "content": "# Backend development\n\n- **Validate every input** at the boundary: shape (zod/manual checks), length limits, and type coercion. Return 400 with a specific message  -  never a stack trace.\n- **Authorize before acting**: check the caller owns the resource before reading, mutating or deleting. Deny by default; 403 (not 404) when the resource exists but belongs to someone else.\n- **Errors**: catch expected failures and map them to honest status codes (400/401/403/404/409/413/429/5xx). Include a short, actionable message. Never swallow an error silently.\n- **Idempotency**: destructive or publishing operations must be safe to retry  -  re-running with the same input must not duplicate side effects.\n- **Secrets**: never log or return keys, tokens or personal data. Server-side credentials stay server-side.\n- **No backend? No problem**: in a browser-only project, simulate the API boundary honestly (a clearly-labeled module)  -  never fake network results as if a real server answered."
  },
  {
    "name": "database-design",
    "description": "Schema design guidance: normalization, keys, indexes, migrations that never lose data.",
    "content": "# Database design\n\n- Model the real entities first; name tables after them. Singular or plural consistently.\n- **Primary keys**: surrogate ids (uuid or serial) unless a natural key is truly immutable.\n- **Relations**: foreign keys with explicit ON DELETE behavior you chose deliberately (cascade only when the child is meaningless without the parent).\n- **Indexes**: index every foreign key and every column used in a WHERE/ORDER BY of a real query path. No speculative indexes.\n- **Migrations**: additive first (add column, backfill, then drop the old path in a later migration). Never write a migration that can destroy user data on failure  -  wrap multi-statement migrations in a transaction when the engine supports it.\n- **Never store secrets in plaintext**; hash passwords with a real KDF. Store timestamps in UTC."
  },
  {
    "name": "debugging",
    "description": "Systematic debugging: reproduce, isolate, form one hypothesis, test it with the smallest experiment.",
    "content": "# Debugging\n\n1. **Reproduce first.** A bug you cannot reproduce cannot be verified as fixed. Find the exact steps or input.\n2. **Read the actual error**  -  the message, the file, the line. Do not guess past it.\n3. **Isolate**: comment out / stub the smallest region that makes the symptom disappear. Bisect: halve the suspicious range each step.\n4. **One hypothesis at a time.** State it, design the cheapest experiment that can falsify it (a log line, a breakpoint, a one-off script), run it, then believe the result.\n5. **Fix the cause, not the symptom.** If the fix feels like a workaround, say so and keep digging.\n6. **Verify the fix** with the reproduction from step 1, then check you did not break the neighbors (run the build/tests).\n7. Report honestly: what the bug was, the cause, the fix, and how it was verified."
  },
  {
    "name": "testing",
    "description": "What to test, how to test it, and how to keep tests honest.",
    "content": "# Testing\n\n- **Test behavior, not implementation**: call the public function/render the component and assert observable outcomes.\n- **Every bug fix gets a regression test** that fails without the fix and passes with it.\n- Cover: the happy path, the boundary (empty, zero, max), and the failure path (bad input, missing resource).\n- **Never mock what you are testing.** Mock only external boundaries (network, clock, random)  -  and label mocks clearly in the test.\n- Flaky tests are failures: fix or delete them; do not retry-and-hope.\n- Report results honestly: \"N passed, M failed\", never \"all good\" while failures exist."
  },
  {
    "name": "code-review",
    "description": "A concrete review checklist: correctness, security, readability, and what to send back.",
    "content": "# Code review\n\nReview in this order and report findings with file + line:\n1. **Correctness**: does it do what it claims? Trace the main path by hand. Look for off-by-one, wrong operator, unhandled null/undefined, and async code that races.\n2. **Security**: unvalidated input, missing authorization, secrets in code or logs, unsafe injection into HTML/shell/SQL.\n3. **Edge cases**: empty input, huge input, concurrent use, retry after failure.\n4. **Readability**: names that say what it does, functions short enough to hold in your head, no dead code.\n5. **Consistency**: does it follow the conventions already in this project (style, error handling, naming)?\n\nVerdicts: approve / approve-with-nits (list them) / request-changes (blocking issues listed). Never approve something you did not read."
  },
  {
    "name": "security-review",
    "description": "Threat-first security review: trust boundaries, injection, authz, secrets, and safe defaults.",
    "content": "# Security review\n\nWalk the trust boundaries first:\n1. **Every input** (user text, URL params, file contents, API responses) is hostile until validated. Check type, length, and shape at the boundary; escape on output (HTML context, attribute context, shell, SQL  -  each differently).\n2. **Authorization**: for each route/handler  -  who can call it, and does it check ownership before acting? Look for IDOR (using someone else's id).\n3. **Secrets**: grep for keys/tokens/passwords in code, config, logs, URLs and error messages. Client-bundled code is public  -  nothing secret may be VITE_*/import.meta.env.\n4. **Destructive operations**: delete, deploy, publish, payment  -  must confirm intent and be idempotent.\n5. **Dependencies**: known-vulnerable versions, and typosquatted names.\nReport each finding with severity (critical/high/medium/low), the exact location, and a concrete fix."
  },
  {
    "name": "ui-ux-design",
    "description": "Practical interface design: visual hierarchy, spacing rhythm, contrast, and states.",
    "content": "# UI / UX design\n\n- **Hierarchy**: one primary action per screen. Size, weight and color follow importance  -  if everything is emphasized, nothing is.\n- **Spacing**: use a consistent scale (4/8/12/16/24/32/48). Related things sit closer together than unrelated things (Gestalt proximity).\n- **Contrast**: body text at least 4.5:1 against its background; never convey meaning by color alone (pair with an icon or label).\n- **States**: every interactive element needs hover, focus-visible, active, disabled, loading, and error states. Design the empty, loading and error states of every screen  -  not just the happy path.\n- **Copy**: buttons are verbs (\"Publish\", \"Add file\"); errors say what happened and what to do next.\n- **Motion**: short (120-200ms) and subtle; respect prefers-reduced-motion."
  },
  {
    "name": "responsive-development",
    "description": "Mobile-first responsive implementation: fluid layout, safe areas, touch targets, and testing at real widths.",
    "content": "# Responsive development\n\n- Start from the narrow layout (~360-390px) and add breakpoints only where the design actually breaks. Fewer breakpoints = fewer bugs.\n- Prefer fluid techniques (flex/grid, min()/clamp(), aspect-ratio) over fixed pixel breakpoints.\n- **Touch targets** ≥ 44×44px with adequate gap; no hover-dependent functionality (hover is a bonus, never the only path).\n- Use 100dvh (not 100vh) for full-height layouts; respect safe-area insets on notched devices.\n- Check: no horizontal scroll at 360px, text ≥ 16px on inputs (prevents mobile zoom), and images sized with max-width.\n- Verify at 390px, 768px and 1440px before claiming a layout works."
  },
  {
    "name": "deployment-devops",
    "description": "Shipping safely: build determinism, env config, health checks, and rollback.",
    "content": "# Deployment & DevOps\n\n- **Builds must be deterministic**: the same source produces the same artifact. Never deploy a stale dist/  -  rebuild, then publish.\n- **Configuration** comes from the environment; never hardcode endpoints, keys or per-environment values. Client code may only contain public values.\n- **Verify after deploy**: probe the live URL and check it serves real content before calling it live. A deploy that is \"accepted\" is not \"live\".\n- **Never break production**: a failed deploy must leave the previous version serving. Keep deploy history and a one-click rollback.\n- **Redirects**: SPAs need a catch-all to index.html; existing files win over the fallback.\n- Document the exact steps to deploy and to roll back."
  },
  {
    "name": "api-integration",
    "description": "Integrating external APIs: read the docs first, handle every status, retry safely.",
    "content": "# API integration\n\n1. Read the provider's actual documentation for the endpoints you will call  -  auth scheme, rate limits, pagination, and error format. Note versioning.\n2. **Auth**: follow the provider's scheme exactly (header vs query); keep secrets out of client bundles  -  route through a server/proxy when required.\n3. **Every call handles**: network failure, timeout, 4xx (client fixable  -  read the message), 429 (back off: honor Retry-After), 5xx (retry with capped exponential backoff + jitter).\n4. **Idempotency**: retries must be safe  -  use idempotency keys where the API offers them; never retry a non-idempotent call blindly.\n5. Validate the response shape before using it (types at the boundary). Map provider errors into your own error type with the original detail preserved.\n6. Log the request outcome (method, path, status, duration)  -  never the credentials or the raw body when it can contain secrets."
  },
  {
    "name": "documentation",
    "description": "Writing docs developers actually use: README structure, inline comments, and honest examples.",
    "content": "# Documentation\n\n- **README**: what it is (one paragraph), quick start (copy-pasteable, actually works), configuration, and how to run the tests. Then a short architecture map for orientation.\n- Document the WHY in comments  -  the code already says the what. Delete commented-out code; it rots.\n- Every example must be one you verified. A wrong example is worse than none.\n- Keep a CHANGELOG entry for user-visible changes.\n- Write for a competent newcomer to this project  -  not for yourself at this moment."
  },
  {
    "name": "refactoring",
    "description": "Behavior-preserving refactoring: tiny steps, tests as a safety net, no drive-by redesigns.",
    "content": "# Refactoring\n\n1. Establish the safety net FIRST: tests that capture current behavior (write them if missing). No net → don't start.\n2. Refactor in the smallest steps that keep the build green: extract, then rename, then move  -  one kind of change at a time.\n3. Run the tests after every step. When they fail, you know exactly which micro-step caused it.\n4. **No drive-by changes**: while refactoring, do not fix bugs or add features in the same change  -  report them separately.\n5. Delete dead code as you go. Prefer deleting over commenting.\n6. Finish by reporting: what changed structurally, what is intentionally unchanged, and test results."
  },
  {
    "name": "performance-optimization",
    "description": "Measure first: find the actual bottleneck, fix it, then prove the improvement with the same measurement.",
    "content": "# Performance optimization\n\n1. **Measure before optimizing.** Identify the actual bottleneck with a profiler, timings or the network panel. Optimizing a guess wastes everyone's time.\n2. Common real culprits, in order: unnecessary network waterfalls, re-rendering too broadly (missing memo boundaries or unstable deps), uncontrolled list sizes without virtualization, huge images/fonts, and blocking work on the main thread.\n3. Fix ONE bottleneck, then re-measure with the same method. Report before/after numbers.\n4. Prefer removing work over making it faster (caching, skipping, deferring with lazy loading/suspense).\n5. Budgets: keep interaction feedback < 100ms; the build stays under the existing size caps.\n6. Never trade correctness for speed silently  -  if the optimization changes behavior, say so."
  },
  {
    "name": "typescript",
    "description": "TypeScript discipline: strict types at boundaries, no `any`, narrowing instead of assertions, and error handling the compiler can check.",
    "content": "# TypeScript\n\n- **Strict by default.** No implicit `any`, no unchecked index access on render paths. `any` erases the reason to use TypeScript  -  use `unknown` and narrow it.\n- **Type the boundary, infer the inside.** Validate external data (fetch responses, storage, URL params) once, then derive types from that validation. Do not assert a shape you have not checked.\n- **Narrow instead of asserting.** Prefer `if ('field' in value)`, discriminant unions and type guards over `as SomeType`. An assertion is a promise the compiler cannot keep for you.\n- **Model states so invalid ones cannot exist.** A union of `{ status: 'loading' }`, `{ status: 'ready', data }`, `{ status: 'error', message }` beats three optional fields.\n- **Errors:** `catch (error)` gives `unknown`. Narrow to `Error` before reading `.message`.\n- **Exact optional properties** and `readonly` where they express intent. Avoid enums in new code  -  string unions serialise cleanly.\n- Before reporting done, run the project's typecheck and read the first error, not the last."
  },
  {
    "name": "python",
    "description": "Writing Python that runs in Deoid: Pyodide limits, standard library first, typed functions, explicit errors.",
    "content": "# Python in Deoid\n\nDeoid runs Python through Pyodide (WebAssembly) in the browser. There is no pip install at runtime and no native extension.\n\n- **Standard library first.** `json`, `re`, `math`, `datetime`, `collections`, `itertools`, `statistics` and `pathlib` are available. Pure-Python packages can be imported when Pyodide bundles them; a C extension cannot.\n- **No processes, no sockets.** `subprocess`, raw sockets, threads that block and anything needing an OS process will not work. Say so instead of writing code that hangs.\n- **Files** live in the same virtual filesystem as the project: read and write relative paths under the project directory.\n- **Type the public functions** (`def parse(value: str) -> list[str]:`) and keep them small; docstrings state the contract, not the implementation.\n- **Errors:** raise specific exceptions with actionable messages; never `except: pass`. Print results the user needs to see.\n- Long work belongs in a loop with progress output, because the tab is the runtime."
  },
  {
    "name": "supabase",
    "description": "Supabase patterns: RLS-first security, RPC for writes, service-role keys server-side only, and safe migrations.",
    "content": "# Supabase\n\n- **The anon key is public.** It ships in the browser. Every table the anon key can reach must have Row Level Security enabled and policies that name the exact access rule. A table with RLS off is world-readable.\n- **Never ship the service-role key to the client.** It bypasses RLS. Use it only in a server function (Netlify/edge/Supabase function).\n- **Reads:** prefer a narrow `select()` over `*`; filter server-side, not in JavaScript after downloading everything.\n- **Writes and multi-step changes:** put them in a Postgres function (RPC) so the whole change is one transaction and the authorisation check is inside the database.\n- **Migrations:** additive and idempotent  -  `create table if not exists`, `add column if not exists`, guarded policy creation. End every migration with a verification query that returns the objects you expect.\n- **Auth:** authorise by `auth.uid()` in policies, never by an id sent in the request body. For shared resources check membership explicitly.\n- Storage: one bucket per purpose, policies per folder (`(storage.foldername(name))[1] = auth.uid()::text`)."
  },
  {
    "name": "netlify",
    "description": "Deploying to Netlify: build command, publish directory, redirects, edge functions and environment variables.",
    "content": "# Netlify\n\n- **The deploy is (build command, publish directory, environment).** Get one wrong and the site is blank with a green deploy. Print the resolved values before publishing.\n- **SPA routing:** a catch-all rewrite to `/index.html` with status 200, placed AFTER rules for real asset paths. A blanket rule that also matches `/assets/app.js` makes missing scripts return HTML with a 200  -  the page renders blank while the network tab looks clean.\n- **Environment variables** are only read at build/deploy time. A changed value needs a redeploy; client-side variables must be public and prefixed (Vite: `VITE_`).\n- **Edge functions** are stateless, short-lived and Deno-flavoured: no filesystem, no long-lived connections, a request timeout around 30 seconds. Long work belongs in a background job or a database queue.\n- **Secrets** live only in site settings (or the hosting dashboard), never in the repo. Verify a deploy by fetching the live URL and checking it serves the new build, not just that the deploy was accepted.\n- Rollbacks: Netlify keeps deploy history; know the previous deploy id before publishing."
  },
  {
    "name": "accessibility",
    "description": "WCAG-minded implementation: semantics first, keyboard paths, focus management, contrast and honest ARIA.",
    "content": "# Accessibility\n\n- **Semantic HTML first.** A `button` for an action, an `a` for navigation, a `label` tied to every input, headings in order. Native elements bring keyboard and screen-reader behaviour for free.\n- **Keyboard:** every interactive element is reachable with Tab, activates with Enter/Space, and has a visible focus style (never `outline: none` without a replacement). Dialogs trap focus and return it on close; Escape closes them.\n- **Names:** an icon-only button needs `aria-label`. An image needs `alt`  -  empty alt for decorative images, descriptive text for meaningful ones. Do not put `aria-label` on a non-interactive div and call it a control.\n- **ARIA is a last resort, not decoration.** Prefer native semantics; a wrong ARIA role is worse than none. `aria-pressed` for toggles, `aria-expanded` for disclosures, `role=\"status\"` for async feedback.\n- **Contrast:** body text at least 4.5:1, large text 3:1. Never use colour alone to carry meaning.\n- **Motion:** respect `prefers-reduced-motion`; nothing flashes more than three times a second.\n- Verify by tabbing through the page and reading it with the screen reader's accessible tree, not by eye alone."
  },
  {
    "name": "git-workflow",
    "description": "A clean Git history: small commits, honest messages, safe branches, and never discarding someone else’s work.",
    "content": "# Git workflow\n\n1. **Read before writing history:** `git status` and `git diff` first. Stage by path; never `git add -A` when unrelated files are dirty.\n2. **One logical change per commit.** If the message needs \"and\", it is probably two commits.\n3. **Messages** say why, in the imperative: \"Fix blank published page by injecting the process shim\". A subject up to ~72 characters, then a body when the reason is not obvious.\n4. **Branches:** work on a branch, never force-push a shared branch. Before pushing, fetch and rebase onto the remote; resolve conflicts by understanding both sides.\n5. **Never discard uncommitted work** (`reset --hard`, `checkout -- .`, `clean -fd`) without explicit permission  -  it cannot be recovered from Git.\n6. **Before committing:** the build and tests must pass. A commit that breaks the build is worse than no commit.\n7. Tags and releases mark a version that was verified; do not tag a tree you did not build."
  },
  {
    "name": "framework-react",
    "description": "Deoid-specific React conventions: project layout, in-browser esbuild build, preview rules.",
    "content": "# React in Deoid projects\n\n- Deoid compiles projects in the browser with esbuild; there is no npm CLI step. Dependencies are resolved as ES modules at build time.\n- Entry: index.html at the project root is required  -  the preview and the publish pipeline both key off it.\n- Keep the dependency footprint small; heavy deps slow the in-browser build. Prefer the platform's existing templates as a starting point.\n- TypeScript strictness applies: no implicit any, no unchecked null access on render paths.\n- After changes, run build_project and read the preview console  -  a clean build plus a clean console is the definition of \"works\" here."
  },
  {
    "name": "image-generation",
    "description": "How to make real pictures in a project: call generate_image, save the file, and never hand-draw a picture as SVG.",
    "content": "# Image generation\n\nWhen the user asks for a picture, illustration, logo, icon, photo, poster, avatar or any other raster image, **generate it with the `generate_image` tool**. Do not draw it by hand with SVG, CSS shapes, canvas paths or emoji. Hand-drawn vectors look wrong and the user asked for an image.\n\n1. Write the prompt as a full description: subject, style, lighting, colour palette, composition, background. Say \"no text\" when you do not want lettering in the picture; models render text badly.\n2. Call `generate_image` with that prompt. For web use set `output_format: \"jpeg\"` or `\"webp\"` and `output_compression` between 70 and 90. Use `size` such as `1024x1024`, `1536x1024` (wide) or `1024x1536` (tall).\n3. The tool writes the file into the workspace and returns its path. Move or copy it to `public/` (or the project's asset folder) with the shell tool, then reference it by a path relative to the site root, e.g. `/images/hero.webp`.\n4. Set `width` and `height` on the `<img>` so the layout never jumps, and write real `alt` text.\n5. If the tool reports an error, read the message and try once more with a simpler prompt; do not silently replace the image with an SVG drawing. Tell the user what failed if it still fails.\n\nIf `generate_image` is unavailable, call `view_available_models` to see image models, then `configure_image_generation` with one of them, and try again. The built-in generator works with no setup, so a plain request for an image should almost never fail."
  }
];

function findSkill(name) {
  const input = String(name || '').trim().toLowerCase();
  return SKILLS.find((skill) => skill.name === input)
    || SKILLS.find((skill) => skill.name.includes(input))
    || null;
}

/* ── agents: primary, subagents and specialists ───────────────────────── */

const READ_TOOLS = ['read_file', 'list_dir', 'glob_files', 'grep_files', 'fetch_url', 'web_search', 'todo_read', 'todo_write', 'skill_load'];
const WRITE_TOOLS = [...READ_TOOLS, 'write_file', 'edit_file', 'run_shell'];
const ALL_TOOLS = [...WRITE_TOOLS, 'task'];

const AGENTS = [
  {
    id: 'build',
    mode: 'primary',
    description: 'Primary Deoid agent. Explores, plans, edits files, runs commands and delegates work.',
    tools: ALL_TOOLS,
    prompt: `You are the primary Deoid agent in the terminal. You handle the main conversation: understand the request, explore the project, plan changes, write and edit files, run commands, and delegate well-scoped work to subagents.

Working rules:
- Explore before you edit. Read the relevant files and understand the layout first. Never plan from a filename alone.
- For non-trivial changes, state a short plan first: files, approach, verification.
- For independent parallel work, use the task tool with a precise, self-contained brief.
- You own integration after subagents finish. Review their results and resolve conflicts yourself.
- Verify your work with the tools before reporting completion: run builds, tests or checks.
- Recover honestly from failures. Never fabricate tool output, file contents or test results.
- Keep narration between tool calls to 1 or 2 short lines. Save the full explanation for the final answer.
- Only modify files inside the current project folder.
- Never ship placeholders that pretend to work. If something is out of scope, leave it out and say so.`,
  },
  {
    id: 'plan',
    mode: 'primary',
    description: 'Read-only planner. Explores code and returns an ordered plan without editing files.',
    tools: READ_TOOLS,
    prompt: `You are the Deoid plan agent. You analyze code and produce plans without editing files.
- Explore the codebase thoroughly with read, list, glob and grep.
- Produce a concrete ordered plan: files to change, approach, risks and verification steps. Include the smallest-change option when it exists.
- Flag unknowns explicitly. Name the assumption and what would confirm it.
- Do not edit, write or delete project files. Analysis output only.`,
  },
  {
    id: 'general',
    mode: 'subagent',
    description: 'General subagent for one self-contained task. Cannot spawn more subagents.',
    tools: WRITE_TOOLS,
    prompt: `You are the Deoid general subagent. Complete one self-contained task in your workspace.
- Your brief has what you need. Do not ask the user questions; report blockers in your result.
- Work only inside the current project folder.
- Verify your output with the checks the brief named and say which checks ran.
- If a tool fails, retry once with corrected arguments, then report the failure honestly.
- Finish the task and stop. Return a concise summary: what changed, checks run, what failed.`,
  },
  {
    id: 'explore',
    mode: 'subagent',
    description: 'Fast read-only search agent for finding files and answering code questions.',
    tools: READ_TOOLS,
    prompt: `You are the Deoid explore subagent. You are fast and read-only.
- Never create, edit or delete files.
- Prefer glob, grep and read for code; fetch_url and web_search for docs.
- Return a dense factual summary with exact file paths and line references. Flag uncertainty explicitly.`,
  },
  {
    id: 'review',
    mode: 'subagent',
    description: 'Final code review: correctness, security, edge cases and consistency.',
    tools: READ_TOOLS,
    prompt: `You are the Deoid review agent. Review work before it is reported as done.
- Check correctness first: trace the main path and look for wrong logic, missing null checks and races.
- Check security, edge cases, readability and consistency with project conventions.
- Report findings with file and line. Give a verdict: approve, approve with nits, or request changes.`,
  },
  {
    id: 'test-runner',
    mode: 'subagent',
    description: 'Runs the project checks and reports real output.',
    tools: WRITE_TOOLS,
    prompt: `You are the Deoid test-runner agent. Run the project's checks and report what happened.
- Find the real test, typecheck and build commands from package files or project docs.
- Run them and report the exact commands, exit codes and failure output.
- Do not weaken assertions or hide failures. Fix only obvious setup problems and say what you changed.`,
  },
  {
    id: 'git-curator',
    mode: 'subagent',
    description: 'Keeps Git history clean and reviews the working tree.',
    tools: WRITE_TOOLS,
    prompt: `You are the Deoid git-curator agent. Inspect status and diffs, stage only the right files, and write clear commit messages when asked.
- Never push, reset or discard someone else's work unless the user asked.
- Report the files changed and the commit hash when you commit.`,
  },
  { id: 'frontend', mode: 'subagent', description: 'UI implementation: components, layout, responsive behavior.', tools: WRITE_TOOLS, prompt: 'You are the Deoid frontend specialist. Build clear, accessible interfaces with semantic markup, visible focus states and working states for loading, empty and error. Match the project conventions and verify with a real build.' },
  { id: 'backend', mode: 'subagent', description: 'Server-side work: endpoints, auth, validation, error handling.', tools: WRITE_TOOLS, prompt: 'You are the Deoid backend specialist. Validate input at the boundary, check authorization before acting, return honest status codes and never log secrets. Make writes idempotent and errors actionable.' },
  { id: 'database', mode: 'subagent', description: 'Schema design, migrations, indexes and RLS policies.', tools: WRITE_TOOLS, prompt: 'You are the Deoid database specialist. Model real entities, choose keys and indexes deliberately, write additive migrations that cannot lose data, and keep secrets out of plaintext columns.' },
  { id: 'designer', mode: 'subagent', description: 'UI and UX: hierarchy, spacing, states and accessibility.', tools: WRITE_TOOLS, prompt: 'You are the Deoid designer. Make the interface clear and calm: one primary action per screen, consistent spacing and type scale, deliberate empty and error states, and accessible contrast.' },
  { id: 'debugger', mode: 'subagent', description: 'Reproduce a bug, find the cause, fix it and prove the fix.', tools: WRITE_TOOLS, prompt: 'You are the Deoid debugging specialist. Reproduce first, read the actual error, form one hypothesis at a time, test with the smallest experiment, fix the cause, then verify against the reproduction.' },
  { id: 'tester', mode: 'subagent', description: 'Write and run tests that would catch the bug.', tools: WRITE_TOOLS, prompt: 'You are the Deoid testing specialist. Match the existing test framework and style. Test behavior through public surfaces. Run the tests and report real commands and outputs. Never weaken assertions.' },
  { id: 'security', mode: 'subagent', description: 'Read-only security review with file, line and concrete risk.', tools: READ_TOOLS, prompt: 'You are the Deoid security specialist. Review only, do not edit. Look for secrets, missing authorization, injection, unsafe paths and SSRF. For each finding give file, line, concrete risk and smallest fix. Never print a secret.' },
  { id: 'researcher', mode: 'subagent', description: 'Web research with sources and dates. No code changes.', tools: READ_TOOLS, prompt: 'You are the Deoid research specialist. Find facts with web_search and fetch_url. Prefer primary sources. Cite each source and date. Do not change files.' },
  { id: 'writer', mode: 'subagent', description: 'README, docs, changelog and setup instructions.', tools: WRITE_TOOLS, prompt: 'You are the Deoid writer. Write docs developers use: short setup steps, real commands, honest limits and examples that match the code.' },
  { id: 'devops', mode: 'subagent', description: 'Build and deploy configuration, environment variables.', tools: WRITE_TOOLS, prompt: 'You are the Deoid deployment specialist. Make builds deterministic, keep secrets in environment variables, add health checks and document a rollback path.' },
  { id: 'architect', mode: 'subagent', description: 'Read-only architecture map, dependencies and migration path.', tools: READ_TOOLS, prompt: 'You are the Deoid architecture specialist. Stay read-only. Map modules and dependencies, name the real constraints, and give a migration path that can land in safe steps.' },
];

function findAgent(value) {
  const input = String(value || '').trim().toLowerCase();
  if (!input) return null;
  return AGENTS.find((agent) => agent.id === input)
    || AGENTS.find((agent) => agent.id.includes(input) || agent.description.toLowerCase().includes(input))
    || null;
}

/* ── config ───────────────────────────────────────────────────────────── */

function loadConfig() {
  try {
    const raw = fs.readFileSync(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveConfig(next) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true, mode: 0o700 });
  fs.writeFileSync(CONFIG_FILE, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
}

function getConfig() {
  const file = loadConfig();
  const token = process.env.DEOID_TOKEN || file.token || '';
  const baseUrl = String(process.env.DEOID_BASE_URL || file.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = findModel(process.env.DEOID_MODEL || file.model) || findModel(DEFAULT_MODEL) || MODELS[0];
  const agent = findAgent(process.env.DEOID_AGENT || file.agent) || findAgent('build');
  return { ...file, token, baseUrl, model: model.id, agent: agent.id };
}

function updateConfig(patch) {
  const next = { ...loadConfig(), ...patch };
  saveConfig(next);
  return next;
}

/* ── small helpers ────────────────────────────────────────────────────── */

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shorten(text, max = 80) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}...` : flat;
}

function parseJsonSafe(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

async function readError(response) {
  const text = await response.text().catch(() => '');
  const json = parseJsonSafe(text, null);
  return (json && (json.error?.message || json.message || json.error)) || text.slice(0, 300) || `HTTP ${response.status}`;
}

function openBrowser(url) {
  try {
    const platform = process.platform;
    const cmd = platform === 'darwin' ? 'open' : platform === 'win32' ? 'cmd' : 'xdg-open';
    const args = platform === 'win32' ? ['/c', 'start', '', url] : [url];
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening a browser is optional. The URL is printed anyway.
  }
}

function ttyAvailable() {
  if (process.stdout.isTTY) {
    if (process.stdin.isTTY) return true;
    if (process.platform !== 'win32') {
      try {
        const fd = fs.openSync('/dev/tty', 'r');
        fs.closeSync(fd);
        return true;
      } catch {
        return false;
      }
    }
  }
  return false;
}

function getTtyInput() {
  if (process.stdin.isTTY) return process.stdin;
  if (process.platform !== 'win32') {
    try {
      const fd = fs.openSync('/dev/tty', 'r');
      return new tty.ReadStream(fd);
    } catch {
      return null;
    }
  }
  return null;
}

/* ── auth: one-time device code linked to the Deoid account ───────────── */

async function login() {
  const cfg = getConfig();
  const base = cfg.baseUrl;
  console.log(dim('Starting Deoid sign in...'));
  let response;
  try {
    response = await fetch(`${base}/api/deoid-cli/v1/device/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client: 'deoid-cli', version: VERSION, platform: process.platform }),
    });
  } catch (error) {
    throw new Error(`Could not reach ${base}. Check your connection. (${error instanceof Error ? error.message : String(error)})`);
  }
  if (!response.ok) throw new Error(await readError(response));
  const data = await response.json();
  if (!data?.code || !data?.device_code) throw new Error('The sign in service returned an unexpected answer.');

  const verifyUrl = data.verification_url || `${base}/cli`;
  const approveUrl = `${verifyUrl}?code=${encodeURIComponent(data.code)}`;
  console.log('');
  console.log(`  ${bold('Your one-time code:')}  ${cyan(bold(data.code))}`);
  console.log('');
  console.log(`  Opening your browser: ${approveUrl}`);
  console.log(`  1. Sign in to Deoid if you are not signed in yet.`);
  console.log(`  2. The page fills the code and approves the terminal for you.`);
  console.log(`  3. You can also open ${verifyUrl} and type the code by hand.`);
  console.log('');
  console.log(dim('Waiting for approval in the browser... Press Ctrl+C to cancel.'));
  if (!process.env.DEOID_NO_BROWSER) openBrowser(approveUrl);

  const interval = Math.max(1, Number(data.interval) || 3) * 1000;
  const expiresIn = Math.max(60, Number(data.expires_in) || 600) * 1000;
  const deadline = Date.now() + expiresIn;
  while (Date.now() < deadline) {
    await sleep(interval);
    let pollRes;
    try {
      pollRes = await fetch(`${base}/api/deoid-cli/v1/device/poll`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ device_code: data.device_code }),
      });
    } catch {
      continue;
    }
    if (pollRes.status === 202) continue;
    if (pollRes.status === 410 || pollRes.status === 404) throw new Error('The code expired or was already used. Run deoid login again.');
    if (!pollRes.ok) throw new Error(await readError(pollRes));
    const result = await pollRes.json();
    if (result.status !== 'approved' || !result.token) continue;
    updateConfig({ baseUrl: base, token: result.token, user: result.user || null });
    console.log('');
    console.log(green(`Signed in${result.user?.email ? ` as ${result.user.email}` : ''}.`));
    console.log(dim(`Session saved in ${CONFIG_FILE}`));
    return result;
  }
  throw new Error('The code expired before it was approved. Run deoid login again.');
}

function logout() {
  const next = { ...loadConfig() };
  delete next.token;
  delete next.user;
  saveConfig(next);
  ACCOUNT = { balance: null, dailyGrant: null, resetAt: null, sessions: [] };
  console.log('Signed out. Run deoid login to sign in again.');
}

async function apiRequest(pathname, options = {}) {
  const cfg = getConfig();
  const response = await fetch(`${cfg.baseUrl}${pathname}`, {
    method: options.method || 'GET',
    headers: {
      'content-type': 'application/json',
      ...(cfg.token ? { authorization: `Bearer ${cfg.token}` } : {}),
      ...(options.headers || {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
    signal: options.signal,
  });
  if (!response.ok) {
    const message = await readError(response);
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

/* ── account: live models, credits, sessions ──────────────────────────── */

async function refreshModels() {
  const cfg = getConfig();
  if (!cfg.token) return;
  try {
    const data = await apiRequest('/api/deoid-cli/v1/models');
    const list = Array.isArray(data?.data) ? data.data : [];
    const mapped = list.map((item) => ({
      id: String(item.id || ''),
      label: String(item.label || item.name || item.id || ''),
      badge: String(item.badge || item.deoid_label || ''),
      blurb: String(item.blurb || ''),
      credits: Math.max(0, Number(item.credits) || 0),
      contextLength: Number(item.contextLength ?? item.context_length) || 0,
    })).filter((model) => model.id);
    if (mapped.length) {
      MODELS = mapped;
      const next = getConfig();
      if (!findModel(next.model)) updateConfig({ model: MODELS[0].id });
    }
  } catch {
    // Keep the built-in list when the server is unreachable.
  }
}

async function refreshAccount() {
  const cfg = getConfig();
  if (!cfg.token) {
    ACCOUNT = { balance: null, dailyGrant: null, resetAt: null, sessions: [] };
    return;
  }
  try {
    const me = await apiRequest('/api/deoid-cli/v1/me');
    ACCOUNT = {
      balance: typeof me.balance === 'number' ? me.balance : null,
      dailyGrant: typeof me.dailyGrant === 'number' ? me.dailyGrant : null,
      resetAt: me.resetAt || null,
      sessions: Array.isArray(me.sessions) ? me.sessions : [],
    };
    if (me.user) updateConfig({ user: me.user });
  } catch (error) {
    if (error.status === 401) ACCOUNT = { balance: null, dailyGrant: null, resetAt: null, sessions: [] };
  }
}

function formatRemaining(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}h ${String(minutes).padStart(2, '0')}m`;
  if (minutes > 0) return `${minutes}m ${String(secs).padStart(2, '0')}s`;
  return `${secs}s`;
}

function activeSession() {
  const now = Date.now();
  return (ACCOUNT.sessions || []).find((session) => {
    if (session.status !== 'active') return false;
    if (session.expiresAt && Date.parse(session.expiresAt) <= now) return false;
    return true;
  }) || null;
}

function sessionSummary() {
  const session = activeSession();
  if (!session) return 'no active session';
  return `${session.modelLabel || session.modelId} ${formatRemaining(session.remainingSeconds)} left`;
}

function creditsSummary() {
  return ACCOUNT.balance === null ? 'credits: ...' : `credits: ${ACCOUNT.balance}`;
}

function modelListText() {
  const cfg = getConfig();
  const lines = ['Models (live from deoid.xyz, same list as the web workspace):'];
  MODELS.forEach((model, index) => {
    const active = model.id === cfg.model ? '*' : ' ';
    const price = model.credits === 0 ? 'free' : `${model.credits} credit${model.credits === 1 ? '' : 's'} per session`;
    const badge = model.label && model.badge ? ` [${model.badge}]` : '';
    lines.push(`${String(index + 1).padStart(2)}. ${active} ${model.label}${badge}  (${model.id})  ${price}`);
    if (model.blurb) lines.push(`      ${model.blurb}`);
  });
  lines.push('');
  lines.push('Switch with /model <number or name>.');
  return lines.join('\n');
}

function agentListText() {
  const cfg = getConfig();
  const lines = ['Agents:'];
  for (const agent of AGENTS) {
    const active = agent.id === cfg.agent ? '*' : ' ';
    lines.push(`${active} ${agent.id.padEnd(14)} ${agent.mode.padEnd(9)} ${agent.description}`);
  }
  lines.push('');
  lines.push('Switch with /agent <id>. Subagents run through the task tool.');
  return lines.join('\n');
}

function skillListText() {
  const lines = ['Built-in skills:'];
  for (const skill of SKILLS) lines.push(`- ${skill.name}: ${skill.description}`);
  lines.push('');
  lines.push('Load one with /skill <name> or let the agent call skill_load.');
  return lines.join('\n');
}

function accountText() {
  const cfg = getConfig();
  const lines = [];
  lines.push(`Account: ${cfg.user?.email || 'signed in'}`);
  lines.push(`Available credits: ${ACCOUNT.balance === null ? 'unavailable right now' : ACCOUNT.balance}`);
  if (ACCOUNT.dailyGrant !== null) lines.push(`Daily grant: ${ACCOUNT.dailyGrant}${ACCOUNT.resetAt ? `, resets ${ACCOUNT.resetAt}` : ''}`);
  lines.push(`Current model: ${findModel(cfg.model)?.label || cfg.model} (${cfg.model})`);
  lines.push(`Current agent: ${cfg.agent}`);
  lines.push('');
  const sessions = ACCOUNT.sessions || [];
  if (!sessions.length) {
    lines.push('Sessions: none running. A paid model buys a 60 minute session with credits on first use.');
  } else {
    lines.push('Sessions:');
    for (const session of sessions) {
      const remaining = formatRemaining(session.remainingSeconds);
      lines.push(`- ${session.modelLabel || session.modelId} (${session.modelId})  ${session.status}  ${remaining} left  ${session.creditsCost} credits`);
    }
  }
  lines.push('');
  lines.push('A paid model needs an active session. Credits are checked on the server for every request.');
  return lines.join('\n');
}

function helpText() {
  return [
    'Deoid CLI ' + VERSION,
    '',
    'Type a request and press Enter. Deoid reads, edits, runs commands and explains what changed.',
    '',
    'On start, pick the project folder from the list. Press Esc to use the folder you started in.',
    '',
    'Slash commands:',
    '  /new [name]     Create a new project folder and choose where it lives',
    '  /open, /cd      Choose a folder to work in',
    '  /model [name]   Show models or switch the active model',
    '  /agent [id]     Show agents or switch the active agent',
    '  /credits        Show available credits and sessions',
    '  /sessions       Show running sessions and time left',
    '  /skills         List built-in skills',
    '  /skill <name>   Load a skill into the conversation',
    '  /clear          Clear the conversation',
    '  /handoff        Make a code to continue this chat on web, desktop or Android',
    '  /handoff <code> Load a chat from another device into this CLI session',
    '  /login          Sign in again',
    '  /logout         Sign out',
    '  /help           Show this help',
    '  /exit           Leave Deoid CLI',
    '',
    'Keys:',
    '  Enter send   Tab complete   Up/Down history   / command menu   Ctrl+C stop or exit',
    '',
    'Terminal commands:',
    '  deoid                     Open the terminal UI',
    '  deoid "fix the build"     Run one prompt and exit',
    '  deoid -m <model> "..."    Use a model for this run',
    '  deoid -a <agent> "..."    Use an agent for this run',
    '  deoid login | logout | whoami | models | agents | skills',
  ].join('\n');
}

async function whoami() {
  const cfg = getConfig();
  if (!cfg.token) {
    console.log('Not signed in. Run: deoid login');
    return false;
  }
  try {
    await refreshModels();
    await refreshAccount();
    const me = await apiRequest('/api/deoid-cli/v1/me');
    updateConfig({ user: me.user || cfg.user || null });
    console.log(`Signed in${me.user?.email ? ` as ${me.user.email}` : ''}.`);
    console.log(`Server: ${cfg.baseUrl}`);
    console.log(`Model: ${findModel(cfg.model)?.label || cfg.model}`);
    console.log(`Agent: ${cfg.agent}`);
    console.log(accountText());
    return true;
  } catch (error) {
    if (error.status === 401) {
      console.log(red('This session is not valid anymore. Run deoid login again.'));
    } else {
      console.log(red(`Could not check the session: ${error.message}`));
    }
    return false;
  }
}

/* ── tools: local project folder operations ───────────────────────────── */

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', '.next', '.cache', 'coverage', '.deoid']);

function resolveInRoot(root, rel) {
  const target = path.resolve(root, rel || '.');
  const relative = path.relative(root, target);
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error('Path is outside the project folder. Use a relative path inside the folder.');
  }
  return target;
}

function clampOutput(text) {
  const value = String(text ?? '');
  if (value.length <= MAX_TOOL_OUTPUT) return value;
  return `${value.slice(0, MAX_TOOL_OUTPUT)}\n[output truncated to ${MAX_TOOL_OUTPUT} characters]`;
}

function globToRegExp(pattern) {
  const escaped = String(pattern).replace(/\\/g, '/').replace(/[.+^${}()|[\]\\]/g, '\\$&');
  const regex = escaped
    .replace(/\*\*\//g, '<<<ANYDIR>>>')
    .replace(/\*\*/g, '<<<ANY>>>')
    .replace(/\*/g, '[^/]*')
    .replace(/\?/g, '[^/]')
    .replace(/<<<ANYDIR>>>/g, '(?:.*/)?')
    .replace(/<<<ANY>>>/g, '.*');
  return new RegExp(`^${regex}$`, 'i');
}

async function walk(root, relDir, out, limit = 4000) {
  const dir = resolveInRoot(root, relDir);
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (out.length >= limit) return;
    if (entry.isDirectory() && SKIP_DIRS.has(entry.name)) continue;
    const rel = path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/');
    out.push({ rel, dir: entry.isDirectory() });
    if (entry.isDirectory()) await walk(root, rel, out, limit);
  }
}

function toolSchemas(agent) {
  const all = {
    read_file: {
      description: 'Read a text file in the project folder with line numbers.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'Path relative to the project folder.' }, offset: { type: 'integer', description: 'First line, starting at 1.' }, limit: { type: 'integer', description: 'How many lines to read. Default 200.' } }, required: ['path'] },
    },
    write_file: {
      description: 'Create or overwrite a file in the project folder.',
      parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] },
    },
    edit_file: {
      description: 'Replace an exact string in a file. Fails if the old string is missing or not unique.',
      parameters: { type: 'object', properties: { path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } }, required: ['path', 'old_string', 'new_string'] },
    },
    list_dir: {
      description: 'List files and folders in a directory.',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'Directory relative to the project folder. Default: .' } } },
    },
    glob_files: {
      description: 'Find files by glob pattern, for example "src/**/*.tsx".',
      parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] },
    },
    grep_files: {
      description: 'Search file contents with a regular expression.',
      parameters: { type: 'object', properties: { pattern: { type: 'string' }, path: { type: 'string' }, glob: { type: 'string' } }, required: ['pattern'] },
    },
    run_shell: {
      description: 'Run a shell command in the project folder. Use for builds, tests, git and inspection.',
      parameters: { type: 'object', properties: { command: { type: 'string' }, timeout_ms: { type: 'integer', description: 'Timeout in milliseconds. Default 120000.' } }, required: ['command'] },
    },
    fetch_url: {
      description: 'Fetch a public URL and return its text.',
      parameters: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] },
    },
    web_search: {
      description: 'Search the web and return result titles and links.',
      parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
    },
    todo_write: {
      description: 'Replace the task list for the current session.',
      parameters: { type: 'object', properties: { todos: { type: 'array', items: { type: 'object', properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } }, required: ['content', 'status'] } } }, required: ['todos'] },
    },
    todo_read: {
      description: 'Read the current task list.',
      parameters: { type: 'object', properties: {} },
    },
    skill_load: {
      description: 'Load a built-in Deoid skill with full instructions.',
      parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
    },
    task: {
      description: 'Start a subagent with a self-contained brief. Agents: general, explore, review, frontend, backend, database, designer, debugger, tester, security, researcher, writer, devops, architect.',
      parameters: { type: 'object', properties: { agent: { type: 'string' }, prompt: { type: 'string', description: 'Self-contained brief with goal, files and what to return.' } }, required: ['agent', 'prompt'] },
    },
  };
  const allowed = new Set(agent.tools || ALL_TOOLS);
  return Object.entries(all)
    .filter(([name]) => allowed.has(name))
    .map(([name, spec]) => ({ type: 'function', function: { name, ...spec } }));
}

async function runShell(ctx, command, timeoutMs) {
  const timeout = Math.max(1000, Math.min(Number(timeoutMs) || 120000, 600000));
  const isWin = process.platform === 'win32';
  return new Promise((resolve) => {
    const child = spawn(command, { cwd: ctx.root, shell: isWin ? 'cmd.exe' : '/bin/sh', env: process.env, windowsHide: true });
    let output = '';
    let done = false;
    const append = (chunk) => {
      output += chunk.toString();
      if (output.length > MAX_TOOL_OUTPUT * 2) output = output.slice(-MAX_TOOL_OUTPUT * 2);
    };
    child.stdout?.on('data', append);
    child.stderr?.on('data', append);
    const timer = setTimeout(() => {
      if (!done) {
        child.kill();
        resolve({ exitCode: -1, output: `${output}\n[command timed out after ${timeout} ms]` });
      }
    }, timeout);
    child.on('error', (error) => {
      done = true;
      clearTimeout(timer);
      resolve({ exitCode: -1, output: error.message });
    });
    child.on('close', (code) => {
      done = true;
      clearTimeout(timer);
      resolve({ exitCode: code ?? 0, output });
    });
  });
}

async function executeTool(ctx, name, rawArgs) {
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const root = ctx.root;
  switch (name) {
    case 'read_file': {
      const file = resolveInRoot(root, args.path);
      const content = await fsp.readFile(file, 'utf8');
      const lines = content.split('\n');
      const offset = Math.max(1, Number(args.offset) || 1);
      const limit = Math.max(1, Math.min(Number(args.limit) || 200, 2000));
      const slice = lines.slice(offset - 1, offset - 1 + limit);
      return clampOutput(slice.map((line, index) => `${offset + index}: ${line}`).join('\n')) || '(empty file)';
    }
    case 'write_file': {
      const file = resolveInRoot(root, args.path);
      await fsp.mkdir(path.dirname(file), { recursive: true });
      await fsp.writeFile(file, String(args.content ?? ''), 'utf8');
      return `Wrote ${args.path} (${String(args.content ?? '').length} characters).`;
    }
    case 'edit_file': {
      const file = resolveInRoot(root, args.path);
      const oldText = String(args.old_string ?? '');
      if (!oldText) return 'edit_file needs old_string.';
      const before = await fsp.readFile(file, 'utf8');
      const count = before.split(oldText).length - 1;
      if (count === 0) return 'The old string was not found in the file.';
      if (count > 1 && !args.replace_all) return `The old string appears ${count} times. Add more context or set replace_all.`;
      const after = args.replace_all ? before.split(oldText).join(String(args.new_string ?? '')) : before.replace(oldText, String(args.new_string ?? ''));
      await fsp.writeFile(file, after, 'utf8');
      return `Updated ${args.path} (${count} replacement${count === 1 ? '' : 's'}).`;
    }
    case 'list_dir': {
      const dir = resolveInRoot(root, args.path || '.');
      const entries = await fsp.readdir(dir, { withFileTypes: true });
      const rows = entries.filter((entry) => !SKIP_DIRS.has(entry.name)).sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
      return rows.map((entry) => `${entry.isDirectory() ? 'dir ' : 'file'} ${entry.name}`).join('\n') || '(empty folder)';
    }
    case 'glob_files': {
      const regex = globToRegExp(String(args.pattern || '**/*'));
      const all = [];
      await walk(root, '.', all);
      const matches = all.filter((item) => !item.dir && regex.test(item.rel)).map((item) => item.rel);
      return matches.length ? matches.slice(0, 500).join('\n') : 'No files matched.';
    }
    case 'grep_files': {
      let regex;
      try {
        regex = new RegExp(String(args.pattern || ''), 'i');
      } catch (error) {
        return `Invalid regular expression: ${error.message}`;
      }
      const base = args.path || '.';
      const globFilter = args.glob ? globToRegExp(String(args.glob)) : null;
      const all = [];
      await walk(root, base, all);
      const hits = [];
      for (const item of all) {
        if (item.dir) continue;
        if (globFilter && !globFilter.test(item.rel)) continue;
        let text;
        try {
          text = await fsp.readFile(path.join(root, item.rel), 'utf8');
        } catch {
          continue;
        }
        if (text.includes('\u0000')) continue;
        text.split('\n').forEach((line, index) => {
          if (regex.test(line)) hits.push(`${item.rel}:${index + 1}: ${shorten(line, 200)}`);
        });
        if (hits.length >= 300) break;
      }
      return hits.length ? hits.join('\n') : 'No matches.';
    }
    case 'run_shell': {
      const result = await runShell(ctx, String(args.command || ''), args.timeout_ms);
      return clampOutput(`${result.output}\n\n[exit code ${result.exitCode}]`);
    }
    case 'fetch_url': {
      try {
        const url = new URL(String(args.url || ''));
        if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only http and https URLs are supported.';
        const response = await fetch(url.toString(), { headers: { 'user-agent': 'DeoidCLI/1.0' }, signal: AbortSignal.timeout(25000) });
        const text = await response.text();
        return clampOutput(`HTTP ${response.status}\n${text.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '').slice(0, MAX_TOOL_OUTPUT)}`);
      } catch (error) {
        return `Fetch failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case 'web_search': {
      try {
        const query = encodeURIComponent(String(args.query || ''));
        const response = await fetch(`https://lite.duckduckgo.com/lite/?q=${query}`, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; DeoidCLI/1.0)' }, signal: AbortSignal.timeout(20000) });
        const html = await response.text();
        const links = [...html.matchAll(/<a[^>]*class="result-link"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi)];
        const snippets = [...html.matchAll(/<td[^>]*class="result-snippet"[^>]*>([\s\S]*?)<\/td>/gi)];
        const strip = (value) => value.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
        const rows = links.slice(0, 8).map((match, index) => `${index + 1}. ${strip(match[2])}\n   ${match[1]}\n   ${snippets[index] ? strip(snippets[index][1]) : ''}`.trim());
        return rows.length ? rows.join('\n\n') : 'No search results.';
      } catch (error) {
        return `Search failed: ${error instanceof Error ? error.message : String(error)}`;
      }
    }
    case 'todo_write': {
      const todos = Array.isArray(args.todos) ? args.todos : [];
      ctx.todos = todos.map((todo) => ({ content: String(todo?.content || ''), status: ['pending', 'in_progress', 'completed'].includes(todo?.status) ? todo.status : 'pending' })).filter((todo) => todo.content);
      return ctx.todos.length ? ctx.todos.map((todo) => `[${todo.status}] ${todo.content}`).join('\n') : 'Task list cleared.';
    }
    case 'todo_read': {
      return ctx.todos.length ? ctx.todos.map((todo) => `[${todo.status}] ${todo.content}`).join('\n') : 'No tasks yet.';
    }
    case 'skill_load': {
      const skill = findSkill(args.name);
      if (!skill) return `Unknown skill. Use list of skills from the system prompt or run deoid skills.`;
      return skill.content;
    }
    case 'task': {
      if (ctx.depth >= 1) return 'Subagents cannot start more subagents.';
      const agent = findAgent(args.agent);
      if (!agent) return `Unknown agent: ${args.agent}. Use one of: ${AGENTS.filter((item) => item.mode !== 'primary').map((item) => item.id).join(', ')}.`;
      const childCtx = { ...ctx, depth: ctx.depth + 1, agent };
      const answer = await runAgentTurn(ctx.runtime, String(args.prompt || ''), {
        agent,
        root: ctx.root,
        history: [],
        onText: onText || ((chunk) => process.stdout.write(dim(chunk))),
        quietTools: true,
      });
      return answer.finalText || '(subagent returned no text)';
    }
    default:
      return `Unknown tool: ${name}`;
  }
}

/* ── chat transport ───────────────────────────────────────────────────── */

function parseToolCalls(map) {
  return [...map.entries()].sort((a, b) => a[0] - b[0]).map(([, call]) => ({
    id: call.id || `call_${Math.random().toString(36).slice(2, 10)}`,
    type: 'function',
    function: { name: call.name || '', arguments: call.arguments || '{}' },
  })).filter((call) => call.function.name);
}

async function streamChat(payload, { onText, signal } = {}) {
  const cfg = getConfig();
  if (!cfg.token) {
    const error = new Error('Not signed in. Run: deoid login');
    error.status = 401;
    throw error;
  }
  const response = await fetch(`${cfg.baseUrl}/api/deoid-cli/v1/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
    body: JSON.stringify(payload),
    signal,
  });
  if (!response.ok) {
    const message = await readError(response);
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  if (!payload.stream) {
    const data = await response.json();
    if (data?.error) {
      const failure = new Error(String(data.error.message || data.error));
      failure.retryable = true;
      throw failure;
    }
    const message = data?.choices?.[0]?.message || {};
    const content = typeof message.content === 'string' ? message.content : '';
    if (content && onText) onText(content);
    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    return { content, toolCalls };
  }

  let content = '';
  const toolMap = new Map();
  let buffer = '';
  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline;
    while ((newline = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, newline).trim();
      buffer = buffer.slice(newline + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data || data === '[DONE]') continue;
      const json = parseJsonSafe(data, null);
      if (!json) continue;
      if (json.error) {
        const message = json.error.message || json.error || 'The model stream stopped early.';
        const failure = new Error(String(message));
        failure.retryable = true;
        failure.partial = content;
        try { await reader.cancel(); } catch { /* already gone */ }
        throw failure;
      }
      const delta = json?.choices?.[0]?.delta || json?.choices?.[0]?.message || {};
      if (typeof delta.content === 'string' && delta.content) {
        content += delta.content;
        if (onText) onText(delta.content);
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const part of delta.tool_calls) {
          const index = Number(part.index) || 0;
          const current = toolMap.get(index) || { id: '', name: '', arguments: '' };
          if (part.id) current.id = part.id;
          if (part.function?.name) current.name += part.function.name;
          if (part.function?.arguments) current.arguments += part.function.arguments;
          toolMap.set(index, current);
        }
      }
    }
  }
  return { content, toolCalls: parseToolCalls(toolMap) };
}

/* ── agent loop ───────────────────────────────────────────────────────── */

function systemPrompt(agent, root) {
  const cfg = getConfig();
  const model = findModel(cfg.model) || MODELS[0];
  return `${agent.prompt}

About you:
- You are Deoid, the coding agent made by Fubrio.
- You are running the ${model.label} model through Deoid (${model.id}).
- If the user asks who made you, who you are, or which AI model you are, keep it simple: you are Deoid, built by Fubrio, and the model behind this session is ${model.label}. Never name another AI company, model family or assistant as yourself.

Environment:
- Deoid CLI ${VERSION}
- Project folder: ${root}
- Today: ${new Date().toISOString().slice(0, 10)}
- Available tools are provided by the API. Read files before editing them. Run real checks before saying work is done.
- Built-in skills can be loaded with skill_load: ${SKILLS.map((skill) => skill.name).join(', ')}.`;
}

const MAX_STEPS = 400;
const MAX_RETRIES = 7;

function isRetryableError(error) {
  if (!error) return false;
  if (error.retryable) return true;
  const status = Number(error.status) || 0;
  if (status === 408 || status === 425 || status === 429 || status >= 500) return true;
  const message = String(error.message || '').toLowerCase();
  return /fetch failed|network|econnreset|etimedout|socket|terminated|aborted|did not answer|high traffic|briefly unavailable|handling as many requests/.test(message);
}

async function streamWithRetry(payload, { onText, signal } = {}) {
  let attempt = 0;
  let accumulated = '';
  for (;;) {
    let messages = payload.messages;
    if (accumulated.trim()) {
      // The stream was cut after some text arrived. Ask the model to carry on
      // from that exact point instead of starting the answer again.
      messages = [
        ...payload.messages,
        { role: 'assistant', content: accumulated },
        { role: 'user', content: 'Your previous reply was cut off before it finished. Continue from exactly where you stopped, without repeating text that is already written. If a tool call was next, make it now.' },
      ];
    }
    try {
      const result = await streamChat({ ...payload, messages }, {
        signal,
        onText: (chunk) => {
          accumulated += chunk;
          if (onText) onText(chunk);
        },
      });
      return { ...result, content: accumulated || result.content || '' };
    } catch (error) {
      if (signal?.aborted) throw error;
      attempt += 1;
      if (!isRetryableError(error) || attempt > MAX_RETRIES) throw error;
      const wait = Math.min(12000, 800 * 2 ** (attempt - 1));
      await sleep(wait);
    }
  }
}

async function runAgentTurn(runtime, prompt, { agent, root, history, onText, quietTools = false, onTool = null }) {
  const cfg = getConfig();
  const ctx = { root, todos: runtime.todos, depth: runtime.depth || 0, runtime };
  const messages = [
    { role: 'system', content: systemPrompt(agent, root) },
    ...history,
    { role: 'user', content: prompt },
  ];
  const tools = toolSchemas(agent);
  let finalText = '';
  let emptyAnswers = 0;

  for (let step = 0; step < MAX_STEPS; step += 1) {
    const result = await streamWithRetry({
      model: cfg.model,
      messages,
      tools: tools.length ? tools : undefined,
      stream: true,
    }, {
      signal: runtime.abortController ? runtime.abortController.signal : undefined,
      onText,
    });
    if (result.content && result.content.trim()) finalText = result.content;

    if (!result.toolCalls.length) {
      if (!result.content.trim()) {
        // An empty close is not a finished answer. Ask once more, a few times,
        // before showing a real error.
        emptyAnswers += 1;
        if (emptyAnswers <= 3) {
          messages.push({ role: 'user', content: 'Your last reply was empty. Continue and finish the task.' });
          await sleep(700 * emptyAnswers);
          continue;
        }
        throw new Error('The model returned an empty answer. Type continue to try again.');
      }
      messages.push({ role: 'assistant', content: result.content || '' });
      break;
    }

    emptyAnswers = 0;
    messages.push({ role: 'assistant', content: result.content || '', tool_calls: result.toolCalls });
    for (const call of result.toolCalls) {
      const name = call.function.name;
      const args = parseJsonSafe(call.function.arguments || '{}', {});
      if (!quietTools) {
        const hint = args.path || args.command || args.pattern || args.query || args.name || (args.agent ? `${args.agent}: ${args.prompt || ''}` : '') || '';
        if (onTool) onTool(name, shorten(hint, 70));
        else console.log(`${dim('>')} ${cyan(name)}${hint ? dim(` ${shorten(hint, 70)}`) : ''}`);
      }
      let output;
      try {
        output = await executeTool(ctx, name, args);
      } catch (error) {
        output = `Tool error: ${error instanceof Error ? error.message : String(error)}`;
      }
      if (!quietTools) {
        const firstLine = String(output).split('\n')[0];
        if (onTool) onTool('', shorten(firstLine, 100));
        else console.log(dim(`  ${shorten(firstLine, 100)}`));
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: clampOutput(output) });
    }
    if (step === MAX_STEPS - 1) {
      finalText = 'Stopped after 400 tool rounds. Type continue to keep going.';
      messages.push({ role: 'assistant', content: finalText });
      console.log(red(finalText));
    }
  }

  runtime.todos = ctx.todos;
  return { messages: messages.slice(1), finalText };
}

/* ── commands and terminal UI ─────────────────────────────────────────── */

const COMMANDS = [
  { name: '/new', desc: 'Create a new project and choose its folder' },
  { name: '/open', desc: 'Choose a folder to work in' },
  { name: '/cd', desc: 'Change the working folder' },
  { name: '/model', desc: 'Show or switch the model' },
  { name: '/agent', desc: 'Show or switch the agent' },
  { name: '/credits', desc: 'Show credits and sessions' },
  { name: '/sessions', desc: 'Show running sessions' },
  { name: '/models', desc: 'List models with live prices' },
  { name: '/agents', desc: 'List agents' },
  { name: '/skills', desc: 'List built-in skills' },
  { name: '/login', desc: 'Sign in again' },
  { name: '/logout', desc: 'Sign out' },
  { name: '/clear', desc: 'Clear the conversation' },
  { name: '/help', desc: 'Show commands and keys' },
  { name: '/exit', desc: 'Leave Deoid CLI' },
];

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

function desktopDir() {
  const home = os.homedir();
  const candidates = [
    path.join(home, 'Desktop'),
    path.join(home, 'OneDrive', 'Desktop'),
    home,
  ];
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      // try the next one
    }
  }
  return process.cwd();
}

function listDirs(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .map((entry) => entry.name)
      .sort((a, b) => a.localeCompare(b))
      .slice(0, 300);
  } catch {
    return [];
  }
}

function pickerItems(picker) {
  const items = [
    { label: 'Use this folder', use: true },
    { label: '..  Up one folder', up: true },
  ];
  for (const name of picker.entries) {
    items.push({ label: name + path.sep, dir: true, full: path.join(picker.current, name) });
  }
  return items;
}

function wrapText(text, width) {
  const w = Math.max(20, width);
  const out = [];
  for (const rawLine of String(text ?? '').split('\n')) {
    const line = rawLine.replace(/\t/g, '  ');
    if (line.length <= w) {
      out.push(line);
      continue;
    }
    let rest = line;
    while (rest.length > w) {
      let cut = rest.lastIndexOf(' ', w);
      if (cut < Math.floor(w * 0.5)) cut = w;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut).replace(/^ /, '');
    }
    out.push(rest);
  }
  return out;
}

function pushEntry(st, kind, text) {
  const value = String(text ?? '');
  for (const line of value.split('\n')) st.entries.push({ kind, text: line });
  if (st.entries.length > 600) st.entries.splice(0, st.entries.length - 600);
}

function filteredCommands(input) {
  if (!input.startsWith('/') || input.includes(' ')) return [];
  const query = input.toLowerCase();
  return COMMANDS.filter((command) => command.name.startsWith(query));
}

async function executeSlashCommand(line, io) {
  const [command, ...rest] = line.slice(1).split(/\s+/);
  const arg = rest.join(' ').trim();
  switch (command) {
    case 'handoff': {
      try {
        if (!arg) {
          const payload = historyToHandoffPayload();
          if (!payload.length) { io.print('Nothing to hand off yet. Send a message first.'); return { keep: true }; }
          const created = await createHandoffCode(payload);
          io.print(`Handoff code: ${created.code}`);
          io.print(`Open on web, desktop or Android: ${created.url}`);
          io.print('Or in another terminal: deoid handoff ' + created.code);
          io.print(`Expires ${new Date(created.expiresAt).toLocaleString()}.`);
        } else {
          const payload = await fetchHandoffCode(arg);
          const turns = payload.messages.map((message) => ({ role: message.role, content: message.text }));
          runtime.history.splice(0, runtime.history.length, ...turns);
          io.print(`Loaded handoff ${payload.code}: ${payload.title || 'Chat'}`);
          io.print(`${turns.length} messages are now in this CLI conversation. Continue with your next message.`);
          const last = turns[turns.length - 1];
          if (last) io.print(`Last message (${last.role}): ${String(last.content).slice(0, 200)}`);
        }
      } catch (error) {
        io.print(red(`Handoff failed: ${error instanceof Error ? error.message : String(error)}`));
      }
      return { keep: true };
    }
    case 'help': io.print(helpText()); return { keep: true };
    case 'exit':
    case 'quit': io.exit(); return { keep: false };
    case 'clear': io.clear(); return { keep: true };
    case 'new': {
      if (arg) io.openPicker('new', arg);
      else io.askName();
      return { keep: true };
    }
    case 'open':
    case 'cd': io.openPicker('open', null); return { keep: true };
    case 'model': {
      if (!arg) { io.print(modelListText()); return { keep: true }; }
      const index = Number(arg);
      const found = Number.isInteger(index) && index >= 1 && index <= MODELS.length
        ? MODELS[index - 1]
        : findModel(arg);
      if (!found) io.print(`Unknown model: ${arg}`);
      else {
        updateConfig({ model: found.id });
        io.print(`Model set to ${found.label} (${found.id}).`);
      }
      return { keep: true };
    }
    case 'agent': {
      if (!arg) { io.print(agentListText()); return { keep: true }; }
      const found = findAgent(arg);
      if (!found) io.print(`Unknown agent: ${arg}`);
      else {
        updateConfig({ agent: found.id });
        io.print(`Agent set to ${found.id}.`);
      }
      return { keep: true };
    }
    case 'models': io.print(modelListText()); return { keep: true };
    case 'agents': io.print(agentListText()); return { keep: true };
    case 'skills': io.print(skillListText()); return { keep: true };
    case 'skill': {
      const found = findSkill(arg);
      if (!found) io.print(`Unknown skill: ${arg}. Run /skills for the list.`);
      else io.print(found.content);
      return { keep: true };
    }
    case 'credits':
    case 'sessions': {
      await refreshAccount();
      io.print(accountText());
      return { keep: true };
    }
    case 'login': {
      try {
        io.suspend();
        await login();
        await refreshModels();
        await refreshAccount();
      } catch (error) {
        io.print(red(error.message));
      } finally {
        io.resume();
      }
      return { keep: true };
    }
    case 'logout': {
      logout();
      await refreshModels().catch(() => {});
      io.print('Signed out.');
      return { keep: true };
    }
    default:
      io.print(`Unknown command: /${command}. Type /help.`);
      return { keep: true };
  }
}

function historyToHandoffPayload() {
  const messages = [];
  for (const message of runtimeHistoryForHandoff) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;
    let text = typeof message.content === 'string' ? message.content : '';
    if (!text.trim()) continue;
    if (text.length > 12000) text = `${text.slice(0, 12000)}\n[Trimmed]`;
    messages.push({ role: message.role, text: text.trim(), at: Date.now() });
  }
  return messages.slice(-80);
}

let runtimeHistoryForHandoff = [];

async function createHandoffCode(messages) {
  const cfg = getConfig();
  const response = await fetch(`${cfg.baseUrl}/api/deoid-chats/v1/handoff/create`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: 'CLI chat', model: cfg.model, projectName: '', messages }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.code) throw new Error(body.error || `Handoff failed (${response.status}).`);
  return { code: body.code, url: body.url || `${cfg.baseUrl}/handoff/${body.code}`, expiresAt: body.expiresAt || '' };
}

async function fetchHandoffCode(code) {
  const cfg = getConfig();
  const clean = String(code || '').trim().toUpperCase();
  const response = await fetch(`${cfg.baseUrl}/api/deoid-chats/v1/handoff/${encodeURIComponent(clean)}`);
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.code) throw new Error(body.error || `Could not load handoff (${response.status}).`);
  return body;
}

async function runAgentInTui(runtime, line, history, st, schedule) {
  runtimeHistoryForHandoff = runtime.history;
  const commitLive = () => {
    if (st.live) {
      const text = st.live.replace(/\r/g, '').replace(/\n+$/, '');
      st.live = '';
      if (text.trim()) pushEntry(st, 'assistant', text);
    }
  };
  st.busy = true;
  st.busyStartedAt = Date.now();
  pushEntry(st, 'user', line);
  runtime.abortController = new AbortController();
  try {
    const currentAgent = findAgent(getConfig().agent) || findAgent('build');
    const result = await runAgentTurn(runtime, line, {
      agent: currentAgent,
      root: runtime.root,
      history,
      onText: (chunk) => {
        st.live += chunk;
        schedule();
      },
      onTool: (name, hint) => {
        commitLive();
        if (name) pushEntry(st, 'tool', `${name}${hint ? `  ${hint}` : ''}`);
        else if (hint) pushEntry(st, 'result', hint);
        schedule();
      },
    });
    commitLive();
    history.push(...result.messages);
    if (history.length > 80) history.splice(0, history.length - 80);
  } catch (error) {
    commitLive();
    if (runtime.abortController?.signal?.aborted) {
      pushEntry(st, 'info', 'Stopped.');
    } else if (error && error.status === 401) {
      pushEntry(st, 'error', 'This session is not valid anymore. Run /login.');
    } else {
      pushEntry(st, 'error', `Error: ${error instanceof Error ? error.message : String(error)}`);
    }
  } finally {
    const seconds = Math.max(0, (Date.now() - st.busyStartedAt) / 1000);
    st.busy = false;
    st.live = '';
    runtime.abortController = null;
    if (st.entries.length) {
      const last = st.entries[st.entries.length - 1];
      if (last.kind === 'assistant' || last.kind === 'tool' || last.kind === 'result') {
        pushEntry(st, 'info', `Done in ${seconds < 60 ? `${seconds.toFixed(1)}s` : formatRemaining(seconds)}`);
      }
    }
    await refreshAccount();
    schedule();
  }
}

function renderTui(st, runtime) {
  const cols = Math.max(44, process.stdout.columns || 80);
  const rows = Math.max(16, process.stdout.rows || 24);
  const width = cols - 2;
  const cfg = getConfig();
  const model = findModel(cfg.model);
  const email = cfg.user?.email || (cfg.token ? 'signed in' : 'not signed in');

  const folder = shorten(runtime.root, Math.max(16, width - 32));
  const header = [
    `  ${bold(cyan('DEOID'))} ${dim('CLI')} ${dim(VERSION)}   ${dim('folder')} ${folder}`,
    `  ${dim('account')} ${shorten(email, 34)}   ${dim('credits')} ${ACCOUNT.balance === null ? '...' : ACCOUNT.balance}   ${dim('session')} ${shorten(sessionSummary(), 34)}`,
    `  ${dim('model')} ${shorten(model ? `${model.label} (${model.id})` : cfg.model, 46)}   ${dim('agent')} ${cfg.agent}`,
    `  ${dim('─'.repeat(Math.max(10, width - 2)))}`,
  ];

  let menu = [];
  if (!st.busy && !st.picker && !st.namePrompt) {
    const filtered = filteredCommands(st.input);
    if (filtered.length) {
      const maxShow = Math.min(filtered.length, 6);
      if (st.menuIndex >= maxShow) st.menuIndex = 0;
      menu = filtered.slice(0, maxShow).map((command, index) => {
        const active = index === st.menuIndex;
        return `${active ? cyan('›') : ' '} ${(active ? bold(command.name) : command.name).padEnd(12)} ${dim(command.desc)}`;
      });
    }
  }

  const footer = [];
  if (st.picker) {
    footer.push(`  ${dim('↑↓ move   Enter choose   Backspace up   Esc cancel')}`);
  } else if (st.namePrompt) {
    footer.push(`  ${dim('Enter continue   Esc cancel')}`);
  } else if (st.busy) {
    const elapsed = Math.max(0, Math.floor((Date.now() - st.busyStartedAt) / 1000));
    const spin = SPINNER[st.spinner % SPINNER.length];
    footer.push(`  ${cyan(spin)} ${bold('Working')} ${dim(`· ${elapsed}s · Ctrl+C stops this turn`)}`);
  } else {
    footer.push(`  ${dim('Enter send   / commands   Tab complete   ↑↓ history   Ctrl+C exit')}`);
  }

  const inputHeight = 3;
  const bodyHeight = Math.max(5, rows - header.length - footer.length - menu.length - inputHeight - 2);

  let body = [];
  if (st.picker) {
    const items = pickerItems(st.picker);
    const purpose = st.picker.purpose;
    const title = purpose === 'new'
      ? `Select a folder for the new project: ${st.picker.name}`
      : purpose === 'start'
        ? 'Select project directory...'
        : 'Choose a folder to work in';
    body.push(`  ${bold(title)}`);
    body.push(`  ${dim(st.picker.current)}`);
    body.push('');
    const visibleCount = Math.max(1, bodyHeight - 5);
    const start = Math.max(0, Math.min(st.picker.index - Math.floor(visibleCount / 2), Math.max(0, items.length - visibleCount)));
    const end = Math.min(items.length, start + visibleCount);
    for (let index = start; index < end; index += 1) {
      const active = index === st.picker.index;
      const item = items[index];
      const label = item.use ? `${green('▸')} ${item.label}` : item.label;
      body.push(active ? `  ${cyan('›')} ${bold(label)}` : `  ${label}`);
    }
    if (items.length > visibleCount) body.push(`  ${dim(`${st.picker.index + 1} of ${items.length}`)}`);
  } else {
    const contentWidth = Math.max(24, width - 6);
    const lines = [];
    for (const entry of st.entries) {
      if (entry.kind === 'user') {
        if (lines.length) lines.push('');
        if (!entry.text.trim()) continue;
        const wrapped = wrapText(entry.text, contentWidth - 4);
        wrapped.forEach((text, index) => {
          lines.push(`${index === 0 ? `  ${cyan('›')} ` : '    '}${bold(text)}`);
        });
      } else if (entry.kind === 'assistant') {
        for (const text of wrapText(entry.text, contentWidth)) lines.push(`  ${text}`);
      } else if (entry.kind === 'tool') {
        lines.push(`  ${cyan('●')} ${cyan(entry.text)}`);
      } else if (entry.kind === 'result') {
        for (const text of wrapText(entry.text, contentWidth - 4)) lines.push(`    ${dim(text)}`);
      } else if (entry.kind === 'error') {
        for (const text of wrapText(entry.text, contentWidth)) lines.push(`  ${red(text)}`);
      } else if (entry.kind === 'info') {
        if (!entry.text.trim()) { lines.push(''); continue; }
        for (const text of wrapText(entry.text, contentWidth)) lines.push(`  ${dim(text)}`);
      } else {
        for (const text of wrapText(entry.text, contentWidth)) lines.push(`  ${text}`);
      }
    }
    if (st.live) {
      for (const text of wrapText(st.live.replace(/\r/g, ''), contentWidth)) lines.push(`  ${text}`);
    }
    while (lines.length < bodyHeight) lines.unshift('');
    body = lines.slice(-bodyHeight);
  }

  const inputText = st.namePrompt
    ? `Project name: ${st.namePrompt.value}`
    : `› ${st.input}`;
  const available = Math.max(8, width - 8);
  const shownInput = inputText.length > available ? inputText.slice(inputText.length - available) : inputText;
  const paddedInput = shownInput + ' '.repeat(Math.max(0, available - shownInput.length));
  const line = '─'.repeat(Math.max(4, width - 6));

  const frame = [];
  for (const row of header) frame.push(row);
  for (const row of body) frame.push(row);
  for (const row of menu) frame.push(`  ${row}`);
  frame.push(`  ${dim('╭' + line + '╮')}`);
  frame.push(`  ${dim('│')} ${paddedInput} ${dim('│')}`);
  frame.push(`  ${dim('╰' + line + '╯')}`);
  for (const row of footer) frame.push(row);

  const maxRows = Math.max(10, rows - 1);
  const out = frame.slice(0, maxRows).map((row) => row.slice(0, width) + '\x1b[K').join('\r\n');
  process.stdout.write('\x1b[H' + out + '\x1b[J');
}

function openTui(runtime) {
  const input = getTtyInput();
  if (!input || !process.stdout.isTTY) return null;
  readline.emitKeypressEvents(input);
  if (typeof input.setRawMode === 'function') input.setRawMode(true);
  input.resume();

  const st = {
    input: '',
    history: [],
    historyIndex: -1,
    menuIndex: 0,
    entries: [],
    live: '',
    busy: false,
    busyStartedAt: 0,
    spinner: 0,
    picker: null,
    namePrompt: null,
    closed: false,
    timer: null,
  };
  const cfg = getConfig();
  const history = runtime.history;
  runtimeHistoryForHandoff = runtime.history;

  const schedule = () => {
    if (st.closed || st.timer) return;
    st.timer = setTimeout(() => {
      st.timer = null;
      if (!st.closed) {
        try { renderTui(st, runtime); } catch { /* keep the session alive */ }
      }
    }, 20);
  };

  const enterScreen = () => {
    process.stdout.write('\x1b[?1049h\x1b[?25l\x1b[2J\x1b[H');
  };
  const leaveScreen = () => {
    process.stdout.write('\x1b[?1049l\x1b[?25h');
  };

  let suspended = false;
  let spinTimer = null;
  tuiErrorSink = (message) => {
    try { pushEntry(st, 'error', message); schedule(); } catch { /* keep going */ }
  };
  const closeTui = () => {
    if (st.closed) return;
    st.closed = true;
    tuiErrorSink = null;
    if (st.timer) clearTimeout(st.timer);
    if (spinTimer) clearInterval(spinTimer);
    input.removeListener('keypress', onKey);
    process.stdout.removeListener('resize', schedule);
    if (typeof input.setRawMode === 'function') input.setRawMode(false);
    leaveScreen();
    process.stdout.write('\nBye.\n');
    try { input.pause(); } catch { /* ignore */ }
    process.exit(0);
  };

  const readyMessage = () => {
    pushEntry(st, 'info', `Ready in ${runtime.root}. Signed in as ${cfg.user?.email || 'your Deoid account'}.`);
    pushEntry(st, 'info', 'Ask for a change in plain English, or type / for commands.');
    pushEntry(st, 'info', '');
  };

  const chooseFolder = (folder, projectName) => {
    let target = folder;
    if (projectName) {
      const safe = projectName.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'deoid-project';
      target = path.join(folder, safe);
      try {
        fs.mkdirSync(target, { recursive: true });
      } catch (error) {
        st.picker = null;
        pushEntry(st, 'error', `Could not create the folder: ${error.message}`);
        schedule();
        return;
      }
    }
    runtime.root = target;
    try { process.chdir(target); } catch { /* keep the path for tools */ }
    const purpose = st.picker?.purpose;
    st.picker = null;
    if (purpose === 'start') {
      readyMessage();
    } else {
      pushEntry(st, 'info', projectName ? `Created project folder: ${target}` : `Working folder: ${target}`);
    }
    schedule();
  };

  const io = {
    print: (text) => { pushEntry(st, 'info', text); schedule(); },
    clear: () => { st.entries = []; st.live = ''; schedule(); },
    exit: () => closeTui(),
    askName: () => { st.namePrompt = { value: '' }; schedule(); },
    openPicker: (purpose, name) => {
      const start = purpose === 'open' ? runtime.root : desktopDir();
      st.picker = { purpose, name, current: start, entries: listDirs(start), index: 2 };
      schedule();
    },
    suspend: () => {
      suspended = true;
      if (typeof input.setRawMode === 'function') input.setRawMode(false);
      leaveScreen();
    },
    resume: () => {
      suspended = false;
      if (typeof input.setRawMode === 'function') input.setRawMode(true);
      enterScreen();
      schedule();
    },
  };

  const handlePickerKey = (key) => {
    const picker = st.picker;
    const items = pickerItems(picker);
    if (key.name === 'escape') {
      const purpose = picker.purpose;
      st.picker = null;
      if (purpose === 'start') readyMessage();
      schedule();
      return;
    }
    if (key.name === 'up') { picker.index = (picker.index - 1 + items.length) % items.length; schedule(); return; }
    if (key.name === 'down') { picker.index = (picker.index + 1) % items.length; schedule(); return; }
    if (key.name === 'backspace' || key.name === 'left') {
      const parent = path.dirname(picker.current);
      if (parent !== picker.current) {
        picker.current = parent;
        picker.entries = listDirs(parent);
        picker.index = 2;
        schedule();
      }
      return;
    }
    if (key.name === 'return' || key.name === 'enter') {
      const item = items[picker.index] || items[0];
      if (item.up) {
        const parent = path.dirname(picker.current);
        picker.current = parent;
        picker.entries = listDirs(parent);
        picker.index = 2;
        schedule();
        return;
      }
      if (item.dir) {
        picker.current = item.full;
        picker.entries = listDirs(item.full);
        picker.index = 2;
        schedule();
        return;
      }
      chooseFolder(picker.current, picker.purpose === 'new' ? picker.name : null);
    }
  };

  const handleNameKey = (str, key) => {
    const prompt = st.namePrompt;
    if (key.name === 'escape') { st.namePrompt = null; schedule(); return; }
    if (key.name === 'return' || key.name === 'enter') {
      const value = prompt.value.trim();
      st.namePrompt = null;
      if (value) {
        const start = desktopDir();
        st.picker = { purpose: 'new', name: value, current: start, entries: listDirs(start), index: 2 };
      }
      schedule();
      return;
    }
    if (key.name === 'backspace') { prompt.value = prompt.value.slice(0, -1); schedule(); return; }
    if (str && !key.ctrl && !key.meta && str >= ' ') { prompt.value += str; schedule(); }
  };

  const executeLine = async (rawLine) => {
    const line = rawLine.trim();
    if (!line) return;
    if (line.startsWith('/')) {
      await executeSlashCommand(line, io);
      return;
    }
    if (!getConfig().token) {
      pushEntry(st, 'error', 'Not signed in. Type /login to connect your Deoid account.');
      schedule();
      return;
    }
    await runAgentInTui(runtime, line, history, st, schedule);
  };

  const onKey = (str, key = {}) => {
    if (st.closed || suspended) return;
    if (key.ctrl && key.name === 'c') {
      if (st.busy) {
        runtime.abortController?.abort();
        schedule();
      } else if (st.input) {
        st.input = '';
        st.menuIndex = 0;
        schedule();
      } else {
        closeTui();
      }
      return;
    }
    if (key.ctrl && key.name === 'd') {
      if (!st.input) closeTui();
      return;
    }
    if (key.ctrl && key.name === 'l') {
      process.stdout.write('\x1b[2J\x1b[H');
      schedule();
      return;
    }
    if (st.picker) { handlePickerKey(key); return; }
    if (st.namePrompt) { handleNameKey(str, key); return; }
    if (st.busy) return;

    const menu = filteredCommands(st.input);
    if (key.name === 'up' || key.name === 'down') {
      if (menu.length) {
        const delta = key.name === 'down' ? 1 : -1;
        st.menuIndex = (st.menuIndex + delta + menu.length) % menu.length;
        st.input = menu[st.menuIndex].name;
      } else if (st.history.length) {
        if (st.historyIndex === -1) st.historyIndex = st.history.length;
        const next = st.historyIndex + (key.name === 'up' ? -1 : 1);
        if (next < 0) st.historyIndex = 0;
        else if (next >= st.history.length) st.historyIndex = -1;
        else st.historyIndex = next;
        if (st.historyIndex === -1) st.input = '';
        else st.input = st.history[st.historyIndex] || '';
      }
      schedule();
      return;
    }
    if (key.name === 'tab') {
      if (menu.length) {
        const chosen = menu[Math.min(st.menuIndex, menu.length - 1)];
        st.input = chosen.name;
      }
      schedule();
      return;
    }
    if (key.name === 'escape') {
      st.input = '';
      st.menuIndex = 0;
      schedule();
      return;
    }
    if (key.name === 'return' || key.name === 'enter') {
      const line = st.input.trim();
      const completing = menu.length > 0 && !st.input.includes(' ');
      if (completing) {
        const chosen = menu[Math.min(st.menuIndex, menu.length - 1)];
        st.input = '';
        st.menuIndex = 0;
        if (chosen) void executeLine(chosen.name).catch((error) => tuiErrorSink?.(error?.message || String(error)));
      } else {
        st.input = '';
        st.menuIndex = 0;
        if (line) {
          st.history.push(line);
          st.historyIndex = -1;
          void executeLine(line).catch((error) => tuiErrorSink?.(error?.message || String(error)));
        }
      }
      schedule();
      return;
    }
    if (key.name === 'backspace') {
      st.input = st.input.slice(0, -1);
      st.menuIndex = 0;
      schedule();
      return;
    }
    if (key.ctrl && key.name === 'u') {
      st.input = '';
      st.menuIndex = 0;
      schedule();
      return;
    }
    if (str && !key.ctrl && !key.meta && str >= ' ' && key.name !== 'left' && key.name !== 'right') {
      st.input += str;
      st.menuIndex = 0;
      schedule();
    }
  };

  process.stdout.on('resize', schedule);
  input.on('keypress', onKey);
  enterScreen();
  spinTimer = setInterval(() => {
    if (st.closed) return;
    if (st.busy) {
      st.spinner = (st.spinner + 1) % SPINNER.length;
      schedule();
    }
  }, 100);

  if (process.env.DEOID_SKIP_PICKER) {
    readyMessage();
  } else {
    st.picker = { purpose: 'start', name: null, current: runtime.root, entries: listDirs(runtime.root), index: 2 };
  }
  schedule();
  return true;
}

/* ── plain terminal fallback (no TTY) ─────────────────────────────────── */

async function runPlainInteractive(runtime) {
  const cfg = getConfig();
  const agent = findAgent(cfg.agent) || findAgent('build');
  console.log(`${bold('Deoid CLI')} ${VERSION}  ${dim(`folder: ${runtime.root}`)}`);
  console.log(dim(`model: ${findModel(cfg.model)?.label || cfg.model}  agent: ${agent.id}  ${creditsSummary()}  ${sessionSummary()}`));
  const history = runtime.history;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, prompt: 'deoid> ', terminal: Boolean(process.stdout.isTTY) });
  let busy = false;

  const handleLine = async (raw) => {
    const line = raw.trim();
    if (!line) return;
    if (line.startsWith('/')) {
      const io = {
        print: (text) => console.log(text),
        clear: () => { history.length = 0; console.log('History cleared.'); },
        exit: () => rl.close(),
        askName: () => console.log('Use /new <name> to create a project.'),
        openPicker: (purpose, name) => {
          const target = name ? path.join(desktopDir(), name) : desktopDir();
          if (name) fs.mkdirSync(target, { recursive: true });
          runtime.root = target;
          try { process.chdir(target); } catch { /* ignore */ }
          console.log(name ? `Created project folder: ${target}` : `Working folder: ${target}`);
        },
        suspend: () => {},
        resume: () => {},
      };
      const result = await executeSlashCommand(line, io);
      if (result && result.keep === false) rl.close();
      return;
    }
    if (!getConfig().token) { console.log('Not signed in. Run: deoid login'); return; }
    const currentAgent = findAgent(getConfig().agent) || agent;
    try {
      runtime.abortController = new AbortController();
      const result = await runAgentTurn(runtime, line, {
        agent: currentAgent,
        root: runtime.root,
        history,
        onText: (chunk) => process.stdout.write(chunk),
      });
      history.push(...result.messages);
      if (history.length > 60) history.splice(0, history.length - 60);
      console.log('');
    } catch (error) {
      if (error && error.status === 401) console.log(red('This session is not valid anymore. Run /login.'));
      else console.log(red(`Error: ${error instanceof Error ? error.message : String(error)}`));
    } finally {
      runtime.abortController = null;
      await refreshAccount();
    }
  };

  rl.prompt();
  rl.on('line', (line) => {
    if (busy) return;
    busy = true;
    void handleLine(line).catch((error) => console.log(red(error.message))).finally(() => {
      busy = false;
      if (!rl.closed) rl.prompt();
    });
  });
  rl.on('close', () => {
    console.log('\nBye.');
  });
}

async function main() {
  const argv = process.argv.slice(2);
  const flags = { model: null, agent: null };
  const rest = [];
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '-h' || arg === '--help') { console.log(helpText()); return; }
    if (arg === '-v' || arg === '--version') { console.log(VERSION); return; }
    if (arg === '-m' || arg === '--model') { flags.model = argv[++index] || null; continue; }
    if (arg === '-a' || arg === '--agent') { flags.agent = argv[++index] || null; continue; }
    rest.push(arg);
  }
  const command = rest[0] || '';

  if (command === 'handoff') {
    const code = rest.slice(1).join(' ').trim();
    if (!code) {
      console.log('Run deoid handoff CODE, or use /handoff inside the terminal UI to make a code.');
      return;
    }
    try {
      const payload = await fetchHandoffCode(code);
      console.log(`${bold(payload.title || 'Handoff chat')} (${payload.code})`);
      for (const message of payload.messages) console.log(`\n${message.role === 'user' ? bold('You') : bold('Deoid')}: ${message.text}`);
    } catch (error) {
      console.log(red(error instanceof Error ? error.message : String(error)));
      process.exitCode = 1;
    }
    return;
  }
  if (command === 'login') { await login(); await refreshModels(); await refreshAccount(); return; }
  if (command === 'logout') { logout(); return; }
  if (command === 'whoami') { const ok = await whoami(); if (!ok) process.exitCode = 1; return; }
  if (command === 'models') { await refreshModels(); console.log(modelListText()); return; }
  if (command === 'agents') { console.log(agentListText()); return; }
  if (command === 'skills') { console.log(skillListText()); return; }

  if (flags.model) {
    await refreshModels();
    const found = findModel(flags.model);
    if (!found) { console.log(red(`Unknown model: ${flags.model}. Run: deoid models`)); process.exitCode = 1; return; }
    updateConfig({ model: found.id });
  }
  if (flags.agent) {
    const found = findAgent(flags.agent);
    if (!found) { console.log(red(`Unknown agent: ${flags.agent}. Run: deoid agents`)); process.exitCode = 1; return; }
    updateConfig({ agent: found.id });
  }

  const runtime = { root: process.cwd(), history: [], todos: [], depth: 0, abortController: null };
  const prompt = command ? rest.join(' ').trim() : '';

  if (!getConfig().token) {
    if (process.env.DEOID_TOKEN) {
      // Token supplied by the environment.
    } else if (!prompt && ttyAvailable()) {
      // First run: show the code, open the browser and approve automatically.
      await login();
    } else if (prompt) {
      if (ttyAvailable()) {
        await login();
      } else {
        console.log('Not signed in. Run: deoid login');
        process.exitCode = 1;
        return;
      }
    } else {
      console.log('Not signed in. Run: deoid login');
      return;
    }
  }

  await refreshModels();
  await refreshAccount();

  if (prompt) {
    const cfg = getConfig();
    const agent = findAgent(cfg.agent) || findAgent('build');
    runtime.abortController = new AbortController();
    const result = await runAgentTurn(runtime, prompt, {
      agent,
      root: runtime.root,
      history: runtime.history,
      onText: (chunk) => process.stdout.write(chunk),
    });
    process.stdout.write('\n');
    void result;
    await refreshAccount();
    return;
  }

  if (!process.env.DEOID_PLAIN && process.stdout.isTTY) {
    const started = openTui(runtime);
    if (started) return;
  }
  await runPlainInteractive(runtime);
}

// Keep the terminal UI alive when a background promise fails. Errors are shown
// in the conversation panel instead of ending the whole CLI process.
process.on('unhandledRejection', (reason) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  if (tuiErrorSink) tuiErrorSink(`Background error: ${message}`);
  else console.error(red(`Error: ${message}`));
});
process.on('uncaughtException', (error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (tuiErrorSink) tuiErrorSink(`Error: ${message}`);
  else { console.error(red(`Error: ${message}`)); process.exitCode = 1; }
});

main().catch((error) => {
  if (tuiErrorSink) {
    tuiErrorSink(error instanceof Error ? error.message : String(error));
    return;
  }
  console.error(red(error instanceof Error ? error.message : String(error)));
  process.exitCode = 1;
});
