# Formato de proyecto de Tijo (`.tijo.json`)

Es el archivo que genera **Exportar proyecto** y que lee **Importar proyecto**. Sirve para pasar un proyecto a otro navegador o hacer una copia de seguridad. Es JSON (UTF-8) y está validado con `zod` en `app/src/core/project-file.ts`.

**Versión del formato:** `1` (`schemaVersion` del archivo). Un archivo de una versión **más nueva** que la app se rechaza con un mensaje claro; uno más viejo se migrará (hoy solo existe la 1).

## Qué lleva y qué NO lleva

| Lleva | NO lleva (a propósito) |
|---|---|
| Nombre, fechas, etapa y ajustes del proyecto | El video o el audio |
| Datos del archivo de origen: nombre, tamaño, duración, resolución, fps | La ruta del archivo en tu equipo, ni la clave del archivo enlazado (`handleKey`) |
| La transcripción (texto original pegado y/o interpretada con tiempos por palabra) | Claves de API ni ningún ajuste de la persona |
| Las ideas, con su puntaje, razones, estado y ediciones de clip | Identificadores de proyecto ajenos: al importar se crean **identificadores nuevos** |

Al importar, el proyecto queda **sin archivo de video enlazado**: hay que volver a elegir el video cuando se necesite. Importar dos veces el mismo archivo crea dos proyectos distintos.

## Estructura

```jsonc
{
  "format": "tijo-project",          // siempre este valor
  "schemaVersion": 1,                // versión del formato del archivo
  "exportedAt": "2026-12-20T12:00:00.000Z",   // ISO 8601
  "appVersion": "0.1.0",             // opcional: versión de Tijo que lo exportó
  "project": {
    "id": "…", "name": "Podcast ep 42",       // id: se reemplaza al importar
    "createdAt": "2026-12-20T09:00:00.000Z",
    "updatedAt": "2026-12-20T09:30:00.000Z",
    "schemaVersion": 1,              // versión del esquema de Project (para migraciones)
    "stage": "created",              // created | audio | transcribed | ideated | done
    "source": {
      "kind": "video",               // video | audio | transcript
      "fileName": "podcast_ep42.mp4",
      "size": 1500000,               // bytes
      "duration": 4324,              // segundos (0 si es solo una transcripción)
      "width": 1920, "height": 1080, // opcionales
      "fps": 30                      // opcional (aún no se detecta; TODO(fase 4))
    },
    "settings": {
      "language": "auto",            // "auto" o un código ("es", "en"…)
      "minLen": 20, "maxLen": 60,    // duración de los Shorts, en segundos
      "style": "auto",               // auto | didactic | fun | opinion | stories
      "mode": "heuristic",           // heuristic (sin IA) | ai
      "engine": "local-base",        // local-tiny | local-base | groq | openai
      "ideaCount": "auto"            // "auto" o un número entre 1 y 200
    }
  },
  "transcript": {                    // o null si el proyecto aún no tiene
    "raw": { "text": "…", "format": "srt", "fileName": "charla.srt" },   // opcional
    "parsed": {                      // opcional: la transcripción interpretada, con tiempos
      "language": "es", "duration": 4324, "provider": "import-srt", "createdAt": "…",   // "import-srt", "import-vtt" o "local-whisper-tiny" / "local-whisper-base"
      "wordTimings": "estimated",    // opcional: "exact" (los dio el motor) o "estimated" (ver abajo). Ausente = exact
      "segments": [
        { "id": "s1", "start": 0, "end": 3, "text": "Hola a todos.", "speaker": "…",
          "words": [ { "text": "Hola", "start": 0, "end": 0.5, "confidence": 0.99 } ] }
      ]
    }
  },
  "ideas": [
    {
      "id": "…", "start": 725, "end": 768, "title": "…", "hook": "…",
      "why": ["@hook.question", "@number.concrete"], "tags": ["@question", "@number"],   // ver "Razones y etiquetas"
      "score": 92, "scoreBreakdown": { "hook": 0.8 },      // scoreBreakdown opcional
      "status": "new",               // new | favorite (heredado, ver abajo) | selected | discarded
      "favorite": true,              // opcional: marca de favorita, independiente del estado
      "origin": "heuristic",         // heuristic | ai | manual
      "edits": { /* ClipEdits, opcional: recorte, encuadre, subtítulos, gancho */ }
    }
  ]
}
```

Todos los tiempos están en **segundos**. Las ideas no llevan `projectId` en el archivo (se asigna al importar).

### Tiempos de palabra estimados (`wordTimings`)

Una transcripción importada de un SRT o VTT solo trae tiempos por subtítulo (cue), no por palabra. Tijo reparte la duración de cada cue entre sus palabras según su largo y marca la transcripción con `"wordTimings": "estimated"`. Sirve para ubicar ideas y mostrar el texto, pero un corte a mitad de cue puede errar por décimas de segundo. Las transcripciones de Whisper (Fase 4) traen tiempos reales y no llevan la marca.

### Transcripciones hechas por Whisper local

Una transcripción que Tijo hizo con Whisper **no tiene `raw`** (no hay un texto original que conservar), su `provider` es `local-whisper-tiny` o `local-whisper-base`, y sus tiempos por palabra son **exactos** (`wordTimings` ausente). Los tiempos ya llevan la corrección de retraso del modelo (ver `DECISIONS.md`, Fase 4).

### Lo que el archivo NO lleva de la Fase 4

El **audio extraído** (16 kHz en bloques de 5 min, ~115 MB por hora), la **curva de energía** y los **bloques transcritos a medias** son datos de trabajo de este navegador (IndexedDB): no se exportan. Al importar el proyecto en otro navegador hay que volver a elegir el video, y como no hay curva de energía el criterio de energía del puntaje no suma ni resta hasta que se vuelva a procesar el video. Lo que sí va es la transcripción terminada y las ideas.

### Razones y etiquetas (`why` y `tags`)

Las ideas del modo sin IA guardan **códigos** con prefijo `@` (por ejemplo `@hook.claim`, `@closing.conclusion`, `@number.concrete`; etiquetas como `@question`, `@claim`, `@number`, `@conclusion`, `@list`) y la interfaz los traduce al idioma de quien los ve. La lista vive en `app/src/core/reasons.ts`. Un texto **sin** `@` (por ejemplo, el que escriba un modelo de IA en la Fase 7) se muestra tal cual. Un código desconocido se muestra sin el `@`.

### Favoritas y estado

`favorite` es una marca aparte del `status`: una idea puede ser favorita **y** estar en la cola de exportación (`status: "selected"`). El estado `"favorite"` viene de la primera versión del formato; se sigue leyendo como favorita pero ya no se escribe. Una idea cuenta como "tocada" (y no se reemplaza al cambiar la sensibilidad) si es favorita, está elegida o descartada, tiene `edits`, o su `title` ya no coincide con el que sale de su `hook`.

## Reglas de validación

- Se ignoran los campos desconocidos (no se guardan): un archivo con campos de más no mete datos ajenos.
- Límites razonables para evitar archivos absurdos: nombre ≤ 200 caracteres, hasta 5.000 ideas, hasta 50.000 segmentos, texto original ≤ 5 MB; la app rechaza archivos de más de 50 MB.
- Un `score` fuera de 0–100, un tiempo negativo o un estado desconocido hacen que el archivo se rechace, y el mensaje dice qué campo falló.

## Versionado y migraciones

- **`schemaVersion` del archivo:** forma de este JSON.
- **`project.schemaVersion`:** forma del objeto `Project` guardado en IndexedDB. Si cambia, se sube `PROJECT_SCHEMA_VERSION` en `src/core/types.ts` y se escribe una migración.
- **`DB_VERSION`** (en `src/storage/db.ts`): estructura de IndexedDB (almacenes e índices). Cada versión nueva añade un bloque `if (oldVersion < N)` en `upgrade`.
