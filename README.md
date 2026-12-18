# Deoid CLI

The Deoid coding agent in your terminal. It uses the same account, models,
agents, skills and tools as the Deoid web workspace, and works on the files
in the folder where you start it.

## Install

macOS and Linux:

```sh
curl -fsSL https://deoid.xyz/install.sh | sh
```

Windows (PowerShell):

```powershell
irm https://deoid.xyz/install.ps1 | iex
```

Both installers need Node.js 18 or newer. They put the `deoid` command in
`~/.deoid/bin` (Windows: `%USERPROFILE%\.deoid\bin`) and add it to your PATH.

After install, Deoid starts by itself. It shows a one-time code and opens
`https://deoid.xyz/cli?code=...` in your browser. If you are signed out, the
page sends you to sign in and comes back. Then it fills the code and approves
the terminal automatically. The CLI opens right after approval.

You can also run `deoid login` later. The page still lets you type the code by
hand. The CLI saves its session token in `~/.deoid/config.json`.

## Use

```sh
deoid                        # open the terminal UI
deoid "add a dark mode"      # run one prompt and exit
deoid -m deoid-v4.1-high     # DeepSeek V4.1 (fast, 3 credits)
deoid -a plan                # pick an agent
deoid models                 # list models with live prices
deoid agents                 # list agents
deoid skills                 # list built-in skills
deoid whoami                 # show the account, credits and sessions
deoid handoff <code>         # print a chat handed off from another device
deoid logout                 # remove the saved session
```

Inside the terminal UI:

```text
/new [name]              create a project folder and choose where it lives
/open, /cd               choose a folder to work in
/models, /model <id>     show or switch models
/agents, /agent <id>     show or switch agents
/credits, /sessions      show credits and running sessions
/skills, /skill <name>   list or load a skill
/handoff                 make a code to continue this chat on web, desktop or Android
/handoff <code>          load a chat from another device into this CLI session
/clear  /login  /logout  /help  /exit
```

Type `/` to open the command menu. Use Up and Down to pick a command, Tab to
complete it and Enter to run it. The header shows the current folder, account,
available credits, active model and the running session time.

## Models

The CLI loads the same live model list as the web app, so a changed model
name or price appears in both. The built-in fallback list is:

| Model id | Label | Credits |
| --- | --- | --- |
| `deoid-v4.1-high` | DeepSeek V4.1 | 3 |
| `deoid-v4.1-flash-low` | DeepSeek V4.1 Flash | 2 |
| `deoid-glm-5.3-flash-slow` | GLM 5.3 Flash | 2 |
| `deoid-ergo-1.0` | Ergo 1.0 | 1 |
| `deoid-step-5-preview` | Step 5 Preview | 1 |
| `deoid-nemotron-3.5-lightning` | Nemotron 3.5 Lightning | 0 |

## Tools

`read_file`, `write_file`, `edit_file`, `list_dir`, `glob_files`,
`grep_files`, `run_shell`, `fetch_url`, `web_search`, `todo_write`,
`todo_read`, `skill_load` and `task`.

`task` starts a subagent. The CLI includes the same primary agents (`build`,
`plan`), subagents (`general`, `explore`, `review`, `test-runner`,
`git-curator`) and specialists (`frontend`, `backend`, `database`,
`designer`, `debugger`, `tester`, `security`, `researcher`, `writer`,
`devops`, `architect`) as the web workspace. The CLI also carries the same 23
built-in skills.

## Credits and limits

The CLI uses the same credit wallet and sessions as the web app. The server
checks every chat request. A paid model starts a 60 minute session and takes
its credits from your balance. When the session time ends, the next request
needs a new session. A model with 0 credits runs free. The CLI cannot skip
this check: `/api/deoid-cli/v1/chat` enforces it on the server.

## Server setup

One-time login and CLI requests use the `deoid-cli` edge function. Before the
first use, run `Deoid Web/sql/29_deoid_cli_auth.sql` in the Supabase SQL
editor. It creates the `deoid_cli_codes` and `deoid_cli_tokens` tables. Run
`Deoid Web/sql/30_model_names.sql` to show the real model names in the web
picker.

The installers download `deoid.mjs` from `https://deoid.xyz/deoid.mjs`. The
copy in `Deoid Web/public/` is the file that goes live. Keep it in sync with
`Deoid Cli/deoid.mjs` after edits.

## Source and license

The Deoid CLI is open source under the MIT license. See `LICENSE`.

`deoid.mjs` is the whole program. It is plain JavaScript for Node.js with no
build step and no bundled dependencies. It is also the file the installers
download, so the code that runs on your machine is the code you can read here.

To run it from a checkout:

```sh
cd "Deoid Cli"
node deoid.mjs
```

The source lives at https://github.com/Nithin-563/Deoid-CLI. Issues and
patches are welcome there. The hosted web app and the Deoid server stay
separate from this license.
