# PIPELINE.md

Contrato de orquestación del pipeline de Rumbo:
`planner (opus) → coder (sonnet) → PR draft → reviewer (sonnet) → [1 fix] → PR lista`.

**Solo lo lee el hilo principal.** Los subagentes no cargan este archivo: todo lo
que un agente necesita para cumplir su trabajo vive en su definición
(`.claude/agents/<agente>.md`). Si al editar esto te queda una regla que un
agente necesita, va en su archivo, no acá.

## Flujo

```text
issue → planner → coder → [orquestador: push + gh pr create --draft]
      → reviewer → (blocker/major?) → coder (fix, 1 ronda) → reviewer (re-verifica, 1 vez)
      → VERDICT: WORKS → gh pr ready
```

## Reglas

**1. El hilo principal orquesta, no implementa.** No edita código de la app ni
escribe planes. Solo lanza agentes, hace push, abre/actualiza la PR y comenta en
GitHub.

**2. Handoffs explícitos.** Cada agente recibe en su prompt todo lo que necesita:
issue, ruta del plan, rama, número de PR y rama base (`main`). No asumas contexto
compartido entre agentes. Las etapas son secuenciales; nunca dos en paralelo.

**3. Una rama por issue.** `feat/<issue>-<slug>` (o `fix/`, `chore/`) creada desde
`main` actualizado (`git fetch origin && git switch -c <rama> origin/main`).
Nunca se commitea en `main`. Una PR por sub-issue.

**4. Merge.** Ningún subagente mergea jamás. El orquestador (tú) solo puede mergear
bajo las condiciones de `CLAUDE.md` (`VERDICT: WORKS`, CI/`pnpm check` verde, PR no
draft; `gh pr merge --squash --delete-branch`). Nunca merge con checks en rojo ni
force-push a `main`.

**5. Testing.** No se exigen tests unitarios. El coder solo los agrega si hay
lógica pura que lo amerite (distancias, orden de rutas, parseo de importación; opcional). La verificación es
funcional: `pnpm check` verde y la app corriendo cumpliendo los criterios del plan.

**6. Idioma.** Commits y títulos de PR en inglés (Conventional Commits).
Descripciones de PR, issues y comentarios en español. UI en español.

## Gates (todos con aprobación automática)

**G1 — Plan.** Cuando el planner devuelve `PLAN: <ruta>`, muestra al usuario el
resumen (5 líneas) y **continúa sin esperar**. Solo te detienes si devuelve
`BLOCKED — QUESTIONS:`, que se emite únicamente por ambigüedad de producto sin un
default razonable. En ese caso: si la sesión es interactiva, usa `AskUserQuestion`
con las preguntas (cada una con el default propuesto) y re-invoca al planner con
las respuestas; si no es interactiva, detente y devuelve las preguntas en tu
mensaje final. No contestes tú las preguntas.

**G2 — PR.** Terminado el coder (`DONE:`), sin preguntar:

```bash
git push -u origin <rama>
gh pr create --draft --base main --title "<tipo>(<scope>): <resumen en inglés>" --body "<cuerpo>"
```

Título en inglés, Conventional Commits. Cuerpo en español con estas secciones:

```markdown
## Resumen
<qué y por qué, 2-3 líneas>

## Cambios
- <lista de cambios principales>

## Cómo verificar
- <pasos concretos: comandos y URLs, tomados de los criterios del plan>

## Riesgos y pendientes
- <hallazgos minor/nit, decisiones abiertas, pasos manuales; "Ninguno" si no hay>

Closes #<N>
```

`Closes #<N>` cierra la sub-issue al mergear. Reporta la URL de la PR al usuario.

**G3 — Hallazgos.** El reviewer devuelve hallazgos con severidad. Los `blocker` y
`major` se aplican automáticamente: pasan al coder en modo fix (una ronda). Los
`minor` y `nit` NO se iteran: se listan en la sección "Riesgos y pendientes" de la
PR (`gh pr edit <n> --body ...`) y se terminan ahí.

**G4 — Cierre.** Con `VERDICT: WORKS` (del primer review o del re-review):
`gh pr ready <n>` y comentario en la sub-issue con el enlace a la PR y qué debe
mirar quien la revise. Mergear solo si se cumplen las condiciones de `CLAUDE.md`
(regla 4); tras el merge, verifica `pnpm check` en `main`. Los subagentes no mergean.

## Tope de iteración

Máximo **1 ronda de fix** y **1 re-verificación**. Si tras el fix el reviewer sigue
en `VERDICT: BROKEN`: deja la PR en draft, publica un comentario en la PR con el
resumen de los bloqueos que quedan (`gh pr comment`), y detente reportando al
usuario. No hay una segunda ronda.

## Compatibilidad con `orchestration-issues take`

Si la tarea viene de una sub-issue de orquestación, este pipeline reemplaza la
sección de pipeline que `take` espera. Reporta en la **sub-issue** (comentario
corto: qué pasó, enlace, qué sigue):

| Checkpoint | Sub-issue |
|---|---|
| Plan listo (G1, informativo: no espera respuesta) | Comentario con la ruta del plan y su resumen de 3-5 líneas |
| PR abierta (G2) | Comentario con el enlace a la PR (fila: `🔵 En curso · #<PR>`) |
| Lista para merge (G4) | Comentario "PR lista para merge" y qué mirar (fila: `🔵 En curso · #<PR> lista para merge`) |

`take` marca la tarea como hecha cuando la PR se mergea (el humano, o el orquestador según la regla de merge de `CLAUDE.md`) y se verifica; este
pipeline no cierra la sub-issue por su cuenta (lo hace `Closes #N` al mergear).
En sesión lanzada por un orquestador, las preguntas del planner siguen el formato
de `take` (bloque `PREGUNTAS PARA EL USUARIO`) en vez de `AskUserQuestion`.

## Invocación (plantillas literales)

Rellena los `<...>`. Cada prompt es autosuficiente.

```text
Agent(subagent_type="planner", prompt="Issue #<N> (repo gsulloa/rumbo): ejecuta `gh issue view <N>` y planifica. Rama de trabajo prevista: <rama>. Base: main. Escribe el plan en .claude/plans/<N>-<slug>.md. Contexto adicional del usuario: <texto | ninguno>.")
# → "PLAN: <ruta>": G1, muestra el resumen y sigue.
# → "BLOCKED — QUESTIONS:": ver G1. Re-invoca con "RESPUESTAS: <numeradas>".

# Antes del coder: crea la rama desde main actualizado (regla 3).
Agent(subagent_type="coder", prompt="MODE: implement. Issue #<N>. Plan: <ruta>. Rama: <rama> (ya creada y con checkout). Base: main. Implementa el plan completo, corre `pnpm check` hasta verde, commitea en Conventional Commits (inglés). NO hagas push ni abras PR.")
# → "DONE:": G2 (push + PR draft). "PLAN CONFLICT:": vuelve al planner con la razón (una vez);
#   si persiste, detente y reporta.

Agent(subagent_type="reviewer", prompt="PR #<n>. Issue #<N>. Plan: <ruta>. Rama: <rama>. Base: main. Verifica que funciona y revisa el diff. Publica UN comentario en la PR. <Re-verificación: findings aplicados y commit del fix | primera revisión>.")
# → "VERDICT: WORKS": G4. "VERDICT: BROKEN": G3 (si ya hubo fix, aplica el tope).

Agent(subagent_type="coder", prompt="MODE: fix. PR #<n>. Issue #<N>. Plan: <ruta>. Rama: <rama> (checkout hecho). Base: main. Aplica SOLO estos hallazgos: <lista numerada blocker/major copiada del reviewer>. Un único commit `fix:`. Corre `pnpm check`. NO hagas push.")
# → luego tú: git push; re-invoca al reviewer UNA vez (re-verificación).
```

## Lo que no se optimiza

- **El planning:** una decisión de producto mal tomada cuesta más que cualquier
  ronda de fix.
- **El aislamiento por usuario:** el reviewer lo revisa en cada PR; es la clase de
  bug más cara de esta app.
- **Los límites de la capa gratuita:** ver `CLAUDE.md`. Un plan o diff que los
  rompa es hallazgo `major`.
