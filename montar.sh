#!/bin/zsh
# Monta o app. Uso: ./montar.sh            -> ~/Applications/Financeiro.app
#                   ./montar.sh teste DIR  -> versão de teste em DIR
set -e
cd "${0:A:h}"
[[ "$1" == teste ]] && { APP="$2/Teste.app"; EXTRA=(-D TESTE); ID=local.financeiro.teste; } || { APP="$HOME/Applications/Financeiro.app"; EXTRA=(); ID=local.financeiro; }
TMP=$(mktemp -d); NOVO="$TMP/App.app/Contents"
mkdir -p "$NOVO/MacOS" "$NOVO/Resources"
node teste.js > /dev/null
node -e "const fs=require('fs');fs.writeFileSync(process.argv[1],fs.readFileSync('tela.html','utf8').replace('/*LOGICA*/',()=>fs.readFileSync('logica.js','utf8')))" "$NOVO/Resources/tela.html"
[[ -f icone.icns ]] && cp icone.icns "$NOVO/Resources/"
cat > "$NOVO/Info.plist" <<P
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>CFBundleName</key><string>Financeiro</string><key>CFBundleIdentifier</key><string>$ID</string><key>CFBundleExecutable</key><string>Financeiro</string><key>CFBundleIconFile</key><string>icone</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleShortVersionString</key><string>1.0</string><key>CFBundleDevelopmentRegion</key><string>pt_BR</string><key>LSMinimumSystemVersion</key><string>13.0</string><key>NSHighResolutionCapable</key><true/></dict></plist>
P
swiftc -O -swift-version 5 "${EXTRA[@]}" App.swift -o "$NOVO/MacOS/Financeiro"
codesign --force --sign - "$TMP/App.app" 2>/dev/null
mkdir -p "${APP:h}"; rm -rf "$APP"; mv "$TMP/App.app" "$APP"; rmdir "$TMP"
echo "Pronto: $APP"
