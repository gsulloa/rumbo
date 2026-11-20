# Plantillas de prompt para ChatGPT (RB-2)

Flujo: Plantilla A genera `place.json` → revisión humana → Plantilla B genera `guide.es.json` a partir
del `place.json` revisado → `pnpm test`. Formato completo en [content-format.md](./content-format.md).

## Plantilla A — `place.json`

````text
Eres un investigador de patrimonio y turismo cultural. Responde SOLO con un objeto JSON válido:
sin texto adicional y sin bloques de código (sin ```).

Entrada:
- Lugar: {{NOMBRE}}
- Ciudad: {{CIUDAD}}
- País (ISO 3166-1 alfa-2): {{PAIS_ISO2}}

Estructura exacta (no agregues claves):
{
  "schemaVersion": 1,
  "slug": "kebab-case-sin-acentos",
  "name": "Nombre del lugar",
  "summary": "Máx. 200 caracteres, español neutro",
  "location": { "lat": 0.000000, "lng": 0.000000 },
  "address": "Opcional",
  "wikidata": "Q… (opcional)",
  "city": "{{CIUDAD}}",
  "country": "{{PAIS_ISO2}}",
  "categories": ["una o más de la lista cerrada"],
  "estimatedVisitMinutes": 30,
  "sources": [
    { "title": "Título", "url": "https://...", "accessedAt": "AAAA-MM-DD", "license": "opcional" }
  ]
}

Reglas:
- `slug` en kebab-case, sin acentos ni mayúsculas.
- Coordenadas comprobadas en OpenStreetMap o Wikipedia, con 6 decimales y `lat` primero.
- `categories` solo de: iglesia, museo, plaza, edificio-historico, mirador, parque, mercado,
  monumento, barrio, puerta-muralla, puente, sinagoga, mezquita.
- `wikidata`: QID del artículo (p. ej. Q1192737) si lo verificas en wikidata.org.
- `estimatedVisitMinutes` entero entre 5 y 240.
- `sources`: URLs https reales y verificables; `accessedAt` = fecha de hoy.
- Si no sabes un dato opcional (`address`, `osm`, `wikidata`, `photos`), omítelo. No inventes.
````

## Plantilla B — `guide.es.json`

````text
Eres guionista de audioguías turísticas. Responde SOLO con un objeto JSON válido, sin texto adicional
y sin bloques de código (sin ```).

Entrada: este place.json ya revisado:
{{PLACE_JSON}}

Estructura exacta (no agregues claves, no incluyas `audio`):
{
  "schemaVersion": 1,
  "slug": "<placeSlug>-es",
  "placeSlug": "<slug del place.json>",
  "language": "es",
  "title": "...",
  "summary": "Máx. 280 caracteres",
  "body": "Markdown simple: historia, contexto, curiosidades verificables",
  "script": { "long": "...", "short": "... (opcional)" },
  "contentVersion": 1,
  "sources": [ { "title": "...", "url": "https://...", "accessedAt": "AAAA-MM-DD" } ],
  "metadata": { "generatedBy": "<nombre del modelo>", "generatedAt": "AAAA-MM-DDThh:mm:ssZ" }
}

Reglas del guion (`script.long`):
- 2–4 minutos: entre 300 y 550 palabras, español neutro, escrito para el oído.
- Frases cortas, sin listas ni markdown; párrafos separados por una línea en blanco.
- Números y siglos en palabras ("siglo trece", no "s. XIII"); sin siglas sin explicar.
- Orientación ("frente a usted", "a su izquierda") solo si es cierta.
- `script.short` opcional: 45–90 s (≈ 110–220 palabras).
- Solo hechos respaldados por las fuentes; si dudas de un dato, no lo incluyas.
````

## Plantilla C — punto interno (`stops/<punto>/guide.es.json`)

Para una parte de un sitio grande con guía propia (#53). Se genera a partir del `place.json` revisado y
del nombre del punto.

````text
Eres guionista de audioguías turísticas. Responde SOLO con un objeto JSON válido, sin texto adicional
y sin bloques de código (sin ```).

Entrada: este place.json ya revisado:
{{PLACE_JSON}}
Punto interno: {{NOMBRE_DEL_PUNTO}} (carpeta {{PUNTO_SLUG}}, orden recomendado {{ORDEN}})

Estructura exacta (no agregues claves, no incluyas `audio` ni `script.short`):
{
  "schemaVersion": 1,
  "slug": "<placeSlug>-<punto>-es",
  "placeSlug": "<slug del place.json>",
  "stop": { "order": 1 },
  "language": "es",
  "title": "Nombre del punto",
  "summary": "Máx. 280 caracteres",
  "body": "Markdown: ## Resumen, ## Qué mirar y ## Notas (qué se verificó y qué se omitió)",
  "script": { "long": "..." },
  "contentVersion": 1,
  "sources": [ { "title": "...", "url": "https://...", "accessedAt": "AAAA-MM-DD" } ],
  "metadata": { "generatedBy": "<nombre del modelo>", "generatedAt": "AAAA-MM-DDThh:mm:ssZ" }
}

Reglas del guion (`script.long`):
- Entre 150 y 300 palabras (el schema acepta 120–450), español neutro, escrito para el oído.
- Frases cortas, sin listas ni markdown; párrafos separados por una línea en blanco.
- Números, años y siglos en palabras; en el `body` se permiten cifras.
- Orientación ("a su izquierda") solo si es cierta.
- Al menos 2 fuentes verificables; si dos fuentes discrepan en un dato, no lo uses o dilo en `## Notas`.
````

## Checklist de revisión humana

- [ ] Las coordenadas, abiertas en `https://www.openstreetmap.org/?mlat=<lat>&mlon=<lng>#map=19/<lat>/<lng>`, caen sobre el lugar.
- [ ] Cada URL de fuente abre y respalda lo dicho.
- [ ] Fechas y nombres contrastados.
- [ ] El guion leído en voz alta fluye, sin cifras raras.
- [ ] `pnpm test` en verde.
- [ ] El slug no colisiona con uno existente.
