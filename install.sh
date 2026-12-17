#!/bin/sh
# Deoid CLI installer for macOS and Linux.
# Usage: curl -fsSL https://deoid.xyz/install.sh | sh
set -e

BASE="${DEOID_CLI_BASE_URL:-https://deoid.xyz}"
INSTALL_DIR="${DEOID_INSTALL_DIR:-$HOME/.deoid}"
BIN_DIR="$INSTALL_DIR/bin"

if ! command -v node >/dev/null 2>&1; then
  echo "Deoid CLI needs Node.js 18 or newer."
  echo "Install it from https://nodejs.org, then run this command again."
  exit 1
fi

NODE_MAJOR="$(node -p "process.versions.node.split('.')[0]")"
if [ "$NODE_MAJOR" -lt 18 ]; then
  echo "Deoid CLI needs Node.js 18 or newer. You have $(node -v)."
  exit 1
fi

mkdir -p "$BIN_DIR"

if command -v curl >/dev/null 2>&1; then
  curl -fsSL "$BASE/deoid.mjs" -o "$BIN_DIR/deoid.mjs"
elif command -v wget >/dev/null 2>&1; then
  wget -qO "$BIN_DIR/deoid.mjs" "$BASE/deoid.mjs"
else
  echo "Install curl or wget, then run this command again."
  exit 1
fi

chmod +x "$BIN_DIR/deoid.mjs"

cat > "$BIN_DIR/deoid" <<EOF
#!/bin/sh
exec node "$BIN_DIR/deoid.mjs" "\$@"
EOF
chmod +x "$BIN_DIR/deoid"

PATH_LINE="export PATH=\"\$HOME/.deoid/bin:\$PATH\""
for RC in "$HOME/.profile" "$HOME/.bashrc" "$HOME/.zshrc"; do
  if [ -f "$RC" ] && ! grep -F "$BIN_DIR" "$RC" >/dev/null 2>&1; then
    printf '\n# Deoid CLI\n%s\n' "$PATH_LINE" >> "$RC"
  fi
done
if ! command -v deoid >/dev/null 2>&1; then
  export PATH="$BIN_DIR:$PATH"
fi

echo ""
echo "Deoid CLI installed at $BIN_DIR/deoid"

if [ -r /dev/tty ] && [ -t 1 ]; then
  echo "Starting Deoid. It shows a code and opens your browser to approve this terminal."
  echo ""
  exec "$BIN_DIR/deoid"
fi

echo "Run deoid in a new terminal to sign in and start."
echo ""
echo "If the deoid command is not found, run:"
echo "  export PATH=\"\$HOME/.deoid/bin:\$PATH\""
