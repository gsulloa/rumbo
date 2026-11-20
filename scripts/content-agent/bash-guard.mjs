#!/usr/bin/env node
// Hook PreToolUse (matcher Bash) del agente de contenido. Lee el JSON del hook por stdin y rechaza
// (exit 2, mensaje a stderr) todo comando que no sea EXACTAMENTE `pnpm [-s] content-worker <args>`
// con args de un alfabeto estricto: sin espacios raros, saltos de línea ni metacaracteres de shell.
// Claude Code divide los comandos compuestos y auto-permite algunos de solo lectura (ls, cat...),
// por eso las reglas de permisos por patrón no bastan: este hook es el control real.
import { readFileSync } from "node:fs";

// Un argumento es una palabra segura o un texto entre comillas dobles (p. ej. --reason "motivo")
// sin `$`, `` ` ``, `\`, `!`, `"` ni saltos de línea: dentro de comillas dobles lo demás es inerte.
const ARG = String.raw`(?:[A-Za-z0-9_./:@=,+-]+|"[A-Za-z0-9 _./:@=,+;&|()<>?¿¡%#'áéíóúüñÁÉÍÓÚÜÑ-]*")`;
const ALLOWED = new RegExp(`^pnpm( -s)? content-worker( ${ARG})*$`);

let command = "";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  command = input?.tool_input?.command;
} catch {
  // JSON ilegible: se deniega abajo.
}

const safe =
  typeof command === "string" &&
  ALLOWED.test(command) &&
  !/(^|[ "/])\.\.([ "/]|$)/.test(command);

if (safe) process.exit(0);
process.stderr.write(
  "Denegado: solo se permite `pnpm content-worker <args>` sin encadenar, redirigir ni sustituir comandos.\n",
);
process.exit(2);
