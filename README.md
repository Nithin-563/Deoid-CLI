# Deoid CLI

A terminal coding agent. It runs in the folder where you start it, reads and edits files, runs shell commands, and talks to the Deoid models through your Deoid account.

This repository holds the command line client only. The Deoid web app, desktop apps and Android app are not part of it.

## Requirements

Node.js 18 or newer. That is the only thing you need installed.

## Install

macOS and Linux:

```sh
curl -fsSL https://deoid.xyz/install.sh | sh
```

Windows PowerShell:

```powershell
irm https://deoid.xyz/install.ps1 | iex
```

The installers put `deoid` in `~/.deoid/bin` (on Windows `%USERPROFILE%\.deoid\bin`) and add that folder to your PATH. Then the CLI starts and asks you to approve the terminal in your browser. Sign in to Deoid once, approve the code, and the terminal is signed in from then on.

If you prefer to run it from a clone:

```sh
node deoid.mjs
```

## Commands

```
deoid                     start the terminal UI
deoid "fix the build"     run one prompt and exit
deoid -m deoid-ergo-1.0   use a model for this run
deoid -a plan             use an agent for this run
deoid models              show models and prices
deoid agents              show agents
deoid skills              show built-in skills
deoid whoami              show the signed in account and credits
deoid login               sign in again
deoid logout              remove the saved session
```

Inside the UI, `/` opens the command list. Useful ones are `/new` to make a project folder, `/open` to change folder, `/model`, `/agent`, `/credits`, `/clear` and `/help`. On start the UI asks you to pick the project folder. Press Esc if you just want the folder you ran `deoid` in.

## How it works

The CLI is a single file, `deoid.mjs`. It has no npm dependencies apart from Node itself. When you send a message it calls `https://deoid.xyz/api/deoid-cli/v1/chat` with your session token, then runs any tools the model asks for on your machine. File tools stay inside the project folder you picked. Shell commands run with your normal user permissions, so check what the agent is about to run if you are working in an important directory.

The session token is saved in `~/.deoid/config.json` with mode 600. `deoid logout` deletes it.

Your models and credits come from your Deoid account. The server checks credits on every request; the client cannot skip that.

## Settings

Environment variables you can set:

- `DEOID_HOME` changes where the config file lives.
- `DEOID_BASE_URL` points the CLI at another Deoid deployment.
- `DEOID_MODEL` and `DEOID_AGENT` set defaults.
- `DEOID_TOKEN` uses a token without saving it to disk.
- `DEOID_NO_BROWSER=1` stops `deoid login` from opening a browser.
- `DEOID_PLAIN=1` skips the full screen UI.
- `NO_COLOR=1` turns off colour.

## Development

Edit `deoid.mjs` and run `node --check deoid.mjs`. There is no build step. Open an issue if you find a bug. Small focused pull requests are welcome.

## Licence

MIT. See `LICENSE`.
